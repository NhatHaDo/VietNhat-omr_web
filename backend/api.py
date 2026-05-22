#!/usr/bin/env python3
"""
api.py — FastAPI backend cho VJU OMR Web
"""

import base64
import csv
import hashlib
import hmac
import glob
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import uuid
import copy
from datetime import datetime
from pathlib import Path

import cv2
import numpy as np

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile, Body
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

app = FastAPI(title="VJU OMR API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

BASE_DIR    = Path(__file__).parent
OMR_CORE    = BASE_DIR / "omr_core"
MAIN_PY     = BASE_DIR / "main.py"
GRADE_PY    = BASE_DIR / "grade.py"
OCR_AREAS   = OMR_CORE / "ocr_areas.json"
CUSTOM_FORMS = OMR_CORE / "custom_forms"
WORK_DIR    = BASE_DIR / "workdir"
DATA_DIR    = BASE_DIR / "data"
WORK_DIR.mkdir(exist_ok=True)
DATA_DIR.mkdir(exist_ok=True)
CUSTOM_FORMS.mkdir(exist_ok=True)
USERS_DB = DATA_DIR / "users.json"
REFRESH_DB = DATA_DIR / "refresh_tokens.json"
EXAMS_DB = DATA_DIR / "exams.json"
EXAM_PDF_DIR = DATA_DIR / "exam_pdfs"
EXAM_PDF_DIR.mkdir(exist_ok=True)
AUTH_SECRET = os.environ.get("AUTH_SECRET") or os.environ.get("SECRET_KEY") or "dev-change-me"
ACCESS_TOKEN_TTL_SECONDS = int(os.environ.get("ACCESS_TOKEN_TTL_SECONDS", "900"))
REFRESH_TOKEN_TTL_SECONDS = int(os.environ.get("REFRESH_TOKEN_TTL_SECONDS", str(60 * 60 * 24 * 30)))
PADDLE_CACHE_DIR = WORK_DIR / "paddlex_cache"
PADDLE_CACHE_DIR.mkdir(exist_ok=True)
os.environ.setdefault("PADDLE_PDX_CACHE_HOME", str(PADDLE_CACHE_DIR))
os.environ.setdefault("HF_HOME", str(WORK_DIR / "hf_cache"))
os.environ.setdefault("MODELSCOPE_CACHE", str(WORK_DIR / "modelscope_cache"))
try:
    import certifi
    os.environ.setdefault("SSL_CERT_FILE", certifi.where())
    os.environ.setdefault("REQUESTS_CA_BUNDLE", certifi.where())
except Exception:
    pass

if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))
from grade import grade_row, load_answer_key
from custom_omr_debug import save_custom_debug_outputs_for_csv
from src.core import ImageInstanceOps
from src.processors.manager import PROCESSOR_MANAGER
from src.template import Template
from src.utils.image import ImageUtils
from src.utils.parsing import open_config_with_defaults
from bubble_first.routes import router as bubble_first_router
import db as db_service

app.include_router(bubble_first_router)


@app.on_event("startup")
def startup_init_db():
    db_service.init_db()

PADDLE_OCR_CACHE = {}
EASYOCR_CACHE = {}


def load_json_file(path: Path, default):
    if not path.exists():
        return copy.deepcopy(default)
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return copy.deepcopy(default)


def save_json_file(path: Path, data):
    tmp_path = path.with_name(f"{path.name}.{uuid.uuid4().hex}.tmp")
    tmp_path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    tmp_path.replace(path)


def now_iso():
    return datetime.utcnow().replace(microsecond=0).isoformat() + "Z"


def validate_email(email: str) -> str:
    cleaned = (email or "").strip().lower()
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", cleaned):
        raise HTTPException(400, "Email không hợp lệ")
    return cleaned


def hash_password(password: str, salt: str | None = None) -> str:
    if not password or len(password) < 6:
        raise HTTPException(400, "Mật khẩu phải có ít nhất 6 ký tự")
    salt = salt or base64.urlsafe_b64encode(os.urandom(16)).decode("utf-8")
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120000)
    return f"pbkdf2_sha256$120000${salt}${base64.urlsafe_b64encode(digest).decode('utf-8')}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        algo, iterations, salt, digest = stored_hash.split("$", 3)
        if algo != "pbkdf2_sha256":
            return False
        raw = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), int(iterations))
        expected = base64.urlsafe_b64encode(raw).decode("utf-8")
        return hmac.compare_digest(expected, digest)
    except Exception:
        return False


def b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("utf-8").rstrip("=")


def b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def create_access_token(user_id: str, email: str) -> str:
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": user_id,
        "email": email,
        "iat": int(time.time()),
        "exp": int(time.time()) + ACCESS_TOKEN_TTL_SECONDS,
        "type": "access",
    }
    signing_input = f"{b64url_encode(json.dumps(header, separators=(',', ':')).encode())}.{b64url_encode(json.dumps(payload, separators=(',', ':')).encode())}"
    signature = hmac.new(AUTH_SECRET.encode("utf-8"), signing_input.encode("utf-8"), hashlib.sha256).digest()
    return f"{signing_input}.{b64url_encode(signature)}"


def decode_access_token(token: str) -> dict:
    try:
        header_b64, payload_b64, signature_b64 = token.split(".", 2)
        signing_input = f"{header_b64}.{payload_b64}"
        expected = b64url_encode(hmac.new(AUTH_SECRET.encode("utf-8"), signing_input.encode("utf-8"), hashlib.sha256).digest())
        if not hmac.compare_digest(expected, signature_b64):
            raise ValueError("bad signature")
        payload = json.loads(b64url_decode(payload_b64))
        if payload.get("type") != "access" or int(payload.get("exp", 0)) < int(time.time()):
            raise ValueError("expired")
        return payload
    except Exception:
        raise HTTPException(401, "Token không hợp lệ hoặc đã hết hạn")


def public_user(user: dict) -> dict:
    return {
        "id": user["id"],
        "email": user["email"],
        "name": user.get("name") or user["email"].split("@")[0],
        "created_at": user.get("created_at"),
    }


def issue_tokens(user: dict) -> dict:
    refresh_token = b64url_encode(os.urandom(32))
    refresh_tokens = load_json_file(REFRESH_DB, {})
    refresh_tokens[hashlib.sha256(refresh_token.encode("utf-8")).hexdigest()] = {
        "user_id": user["id"],
        "expires_at": int(time.time()) + REFRESH_TOKEN_TTL_SECONDS,
        "created_at": now_iso(),
    }
    save_json_file(REFRESH_DB, refresh_tokens)
    return {
        "access_token": create_access_token(user["id"], user["email"]),
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "expires_in": ACCESS_TOKEN_TTL_SECONDS,
        "user": public_user(user),
    }


def get_current_user(authorization: str | None = Header(default=None)) -> dict:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Thiếu access token")
    payload = decode_access_token(authorization.split(" ", 1)[1].strip())
    users = load_json_file(USERS_DB, {})
    user = users.get(payload["sub"])
    if not user:
        raise HTTPException(401, "Tài khoản không tồn tại")
    return user


def exam_belongs_to_user(exam: dict, user: dict) -> bool:
    return exam.get("owner_id") == user["id"]


def db_exam_or_404(exam_id: str, user: dict) -> dict:
    exam = db_service.get_exam(exam_id, user["id"])
    if not exam:
        raise HTTPException(404, "Không tìm thấy kỳ thi")
    return exam


def workdir_job_belongs_to_user(job_id: str, user: dict) -> bool:
    safe_job_id = Path(str(job_id or "")).name
    if not safe_job_id:
        return False
    meta = load_json_file(job_meta_path(WORK_DIR / safe_job_id), {})
    return meta.get("user_id") == user["id"]


@app.post("/auth/register")
def auth_register(payload: dict = Body(...)):
    email = validate_email(payload.get("email"))
    password = payload.get("password") or ""
    name = (payload.get("name") or "").strip()
    users = load_json_file(USERS_DB, {})
    if any(user.get("email") == email for user in users.values()):
        raise HTTPException(409, "Email đã được đăng ký")
    user_id = uuid.uuid4().hex
    user = {
        "id": user_id,
        "email": email,
        "name": name or email.split("@")[0],
        "password_hash": hash_password(password),
        "created_at": now_iso(),
        "updated_at": now_iso(),
    }
    users[user_id] = user
    save_json_file(USERS_DB, users)
    return issue_tokens(user)


@app.post("/auth/login")
def auth_login(payload: dict = Body(...)):
    email = validate_email(payload.get("email"))
    password = payload.get("password") or ""
    users = load_json_file(USERS_DB, {})
    user = next((item for item in users.values() if item.get("email") == email), None)
    if not user or not verify_password(password, user.get("password_hash", "")):
        raise HTTPException(401, "Email hoặc mật khẩu không đúng")
    return issue_tokens(user)


@app.post("/auth/refresh")
def auth_refresh(payload: dict = Body(...)):
    refresh_token = payload.get("refresh_token") or ""
    token_hash = hashlib.sha256(refresh_token.encode("utf-8")).hexdigest()
    refresh_tokens = load_json_file(REFRESH_DB, {})
    token_record = refresh_tokens.get(token_hash)
    if not token_record or int(token_record.get("expires_at", 0)) < int(time.time()):
        refresh_tokens.pop(token_hash, None)
        save_json_file(REFRESH_DB, refresh_tokens)
        raise HTTPException(401, "Refresh token không hợp lệ hoặc đã hết hạn")
    users = load_json_file(USERS_DB, {})
    user = users.get(token_record["user_id"])
    if not user:
        raise HTTPException(401, "Tài khoản không tồn tại")
    refresh_tokens.pop(token_hash, None)
    save_json_file(REFRESH_DB, refresh_tokens)
    return issue_tokens(user)


@app.get("/auth/me")
def auth_me(user: dict = Depends(get_current_user)):
    return {"user": public_user(user)}


@app.post("/auth/logout")
def auth_logout(payload: dict = Body(default={})):
    refresh_token = payload.get("refresh_token") or ""
    if refresh_token:
        refresh_tokens = load_json_file(REFRESH_DB, {})
        refresh_tokens.pop(hashlib.sha256(refresh_token.encode("utf-8")).hexdigest(), None)
        save_json_file(REFRESH_DB, refresh_tokens)
    return {"status": "ok"}


def sanitize_exam_payload(payload: dict, partial: bool = False) -> dict:
    fields = {}
    text_fields = ["name", "subject", "grade_level", "description"]
    numeric_fields = ["question_count", "max_score"]
    for key in text_fields:
        if key in payload:
            fields[key] = str(payload.get(key) or "").strip()
    for key in numeric_fields:
        if key in payload:
            try:
                value = float(payload.get(key))
                fields[key] = int(value) if key == "question_count" else value
            except (TypeError, ValueError):
                raise HTTPException(400, f"{key} không hợp lệ")
    if not partial:
        required = ["name", "subject", "grade_level", "question_count", "max_score"]
        missing = [key for key in required if key not in fields or fields[key] in ("", None)]
        if missing:
            raise HTTPException(400, "Thiếu thông tin kỳ thi: " + ", ".join(missing))
    if "question_count" in fields and fields["question_count"] <= 0:
        raise HTTPException(400, "Số câu hỏi phải lớn hơn 0")
    if "max_score" in fields and fields["max_score"] <= 0:
        raise HTTPException(400, "Thang điểm phải lớn hơn 0")
    return fields


@app.get("/exams")
def list_exams(user: dict = Depends(get_current_user)):
    exams = load_json_file(EXAMS_DB, {})
    rows = [exam for exam in exams.values() if exam_belongs_to_user(exam, user)]
    rows.sort(key=lambda item: item.get("created_at", ""), reverse=True)
    return {"exams": rows}


@app.get("/exam-history")
def exams_history(user: dict = Depends(get_current_user)):
    exams = load_json_file(EXAMS_DB, {})
    rows = [exam for exam in exams.values() if exam_belongs_to_user(exam, user)]
    rows.sort(key=lambda item: item.get("updated_at", ""), reverse=True)
    return {"history": rows}


@app.post("/exams")
def create_exam(payload: dict = Body(...), user: dict = Depends(get_current_user)):
    fields = sanitize_exam_payload(payload)
    exams = load_json_file(EXAMS_DB, {})
    exam_id = uuid.uuid4().hex
    exam = {
        "id": exam_id,
        "owner_id": user["id"],
        "name": fields["name"],
        "subject": fields["subject"],
        "grade_level": fields["grade_level"],
        "question_count": fields["question_count"],
        "max_score": fields["max_score"],
        "description": fields.get("description", ""),
        "created_at": now_iso(),
        "updated_at": now_iso(),
        "graded_count": 0,
    }
    exams[exam_id] = exam
    save_json_file(EXAMS_DB, exams)
    return {"exam": exam}


@app.get("/exams/{exam_id}")
def get_exam(exam_id: str, user: dict = Depends(get_current_user)):
    exam = load_json_file(EXAMS_DB, {}).get(exam_id)
    if not exam or not exam_belongs_to_user(exam, user):
        raise HTTPException(404, "Không tìm thấy kỳ thi")
    return {"exam": exam}


def read_exam_job_rows(job_id: str) -> list[dict]:
    if Path(job_id).name != job_id:
        return []
    csv_path = WORK_DIR / job_id / "scored.csv"
    if not csv_path.exists():
        return []
    with open(csv_path, newline="", encoding="utf-8") as f:
        rows = []
        for index, row in enumerate(csv.DictReader(f), start=1):
            clean_row = dict(row)
            clean_row.pop("checked_image", None)
            clean_row["job_id"] = job_id
            clean_row["row_index"] = index
            rows.append(clean_row)
        return rows


@app.get("/exams/{exam_id}/papers")
def list_exam_papers(exam_id: str, user: dict = Depends(get_current_user)):
    exam = load_json_file(EXAMS_DB, {}).get(exam_id)
    if not exam or not exam_belongs_to_user(exam, user):
        raise HTTPException(404, "Không tìm thấy kỳ thi")

    job_ids = []
    for job in exam.get("graded_jobs") or []:
        job_id = str(job.get("job_id") if isinstance(job, dict) else job or "").strip()
        if job_id and job_id not in job_ids:
            job_ids.append(job_id)
    last_job_id = str(exam.get("last_job_id") or "").strip()
    if last_job_id and last_job_id not in job_ids:
        job_ids.append(last_job_id)

    papers = []
    for job_id in job_ids:
        papers.extend(read_exam_job_rows(job_id))
    return {"exam": exam, "count": len(papers), "papers": papers}


@app.put("/exams/{exam_id}")
def update_exam(exam_id: str, payload: dict = Body(...), user: dict = Depends(get_current_user)):
    exams = load_json_file(EXAMS_DB, {})
    exam = exams.get(exam_id)
    if not exam or not exam_belongs_to_user(exam, user):
        raise HTTPException(404, "Không tìm thấy kỳ thi")
    exam.update(sanitize_exam_payload(payload, partial=True))
    exam["updated_at"] = now_iso()
    exams[exam_id] = exam
    save_json_file(EXAMS_DB, exams)
    return {"exam": exam}


@app.delete("/exams/{exam_id}")
def delete_exam(exam_id: str, user: dict = Depends(get_current_user)):
    exams = load_json_file(EXAMS_DB, {})
    exam = exams.get(exam_id)
    if not exam or not exam_belongs_to_user(exam, user):
        raise HTTPException(404, "Không tìm thấy kỳ thi")
    del exams[exam_id]
    save_json_file(EXAMS_DB, exams)
    pdf_path = EXAM_PDF_DIR / f"{exam_id}.pdf"
    if pdf_path.exists():
        pdf_path.unlink()
    return {"status": "ok"}


@app.get("/exams/{exam_id}/sheet.pdf")
def download_exam_sheet(exam_id: str, user: dict = Depends(get_current_user)):
    exam = load_json_file(EXAMS_DB, {}).get(exam_id)
    if not exam or not exam_belongs_to_user(exam, user):
        raise HTTPException(404, "Không tìm thấy kỳ thi")
    pdf_path = EXAM_PDF_DIR / f"{exam_id}.pdf"
    if not pdf_path.exists() or pdf_path.stat().st_mtime < time.time() - 2:
        generate_exam_sheet_pdf(exam, pdf_path)
    return FileResponse(str(pdf_path), filename=f"{safe_form_id(exam['name'])}_phieu_thi.pdf", media_type="application/pdf")


def generate_exam_sheet_pdf(exam: dict, output_path: Path):
    try:
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.units import mm
        from reportlab.pdfgen import canvas
    except Exception:
        raise HTTPException(500, "Thiếu thư viện reportlab. Cài dependency trong backend/requirements-paddle.txt rồi chạy lại server.")

    c = canvas.Canvas(str(output_path), pagesize=A4)
    width, height = A4
    margin = 18 * mm
    y = height - margin
    c.setFont("Helvetica-Bold", 16)
    c.drawString(margin, y, "PHIEU TRA LOI TRAC NGHIEM")
    y -= 8 * mm
    c.setFont("Helvetica", 10)
    c.drawString(margin, y, f"Ky thi: {exam.get('name', '')}")
    y -= 5 * mm
    c.drawString(margin, y, f"Mon hoc: {exam.get('subject', '')}    Khoi lop: {exam.get('grade_level', '')}    Thang diem: {exam.get('max_score', '')}")
    y -= 10 * mm
    c.setFont("Helvetica-Bold", 11)
    c.drawString(margin, y, "Thong tin thi sinh")
    y -= 7 * mm
    c.setFont("Helvetica", 10)
    for label in ["Ho va ten", "So bao danh", "Lop", "Ma de"]:
        c.drawString(margin, y, f"{label}:")
        c.line(margin + 25 * mm, y - 1 * mm, width - margin, y - 1 * mm)
        y -= 7 * mm
    y -= 4 * mm
    c.setFont("Helvetica-Bold", 11)
    c.drawString(margin, y, "Phan tra loi")
    y -= 7 * mm
    c.setFont("Helvetica", 9)
    q_count = int(exam.get("question_count") or 0)
    col_width = 42 * mm
    row_gap = 7 * mm
    bubble_gap = 7 * mm
    start_y = y
    for i in range(q_count):
        col = i // 25
        row = i % 25
        x = margin + col * col_width
        yy = start_y - row * row_gap
        if yy < margin:
            c.showPage()
            start_y = height - margin
            col = 0
            row = 0
            x = margin
            yy = start_y
        c.drawString(x, yy, f"{i + 1:02d}")
        for opt_idx, opt in enumerate(["A", "B", "C", "D"]):
            bx = x + 11 * mm + opt_idx * bubble_gap
            c.circle(bx, yy + 1.5 * mm, 2.2 * mm)
            c.drawCentredString(bx, yy - 3.7 * mm, opt)
    c.save()


def patch_config_no_display(config_path: Path):
    cfg = json.loads(config_path.read_text())
    original = cfg.get("show_image_level", 0)
    if original != 0:
        cfg["show_image_level"] = 0
        config_path.write_text(json.dumps(cfg, indent=2))
    return original


def restore_config(config_path: Path, original_level: int):
    cfg = json.loads(config_path.read_text())
    cfg["show_image_level"] = original_level
    config_path.write_text(json.dumps(cfg, indent=2))


def read_image_as_base64(image_path: str) -> str:
    """Đọc ảnh từ output_path trong CSV và encode base64."""
    try:
        p = Path(image_path)
        if p.exists():
            with open(p, "rb") as f:
                return base64.b64encode(f.read()).decode("utf-8")
    except Exception:
        pass
    return ""


def safe_form_id(value: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_-]+", "_", value or "").strip("_")
    return cleaned or "default"


DEFAULT_PAGE_SIZE = (1000, 1414)

MARKER_PREPROCESSOR = {
    "name": "CropOnMarkers",
    "options": {
        "relativePath": "omr_marker.jpg",
        "sheetToMarkerWidthRatio": 17,
        "min_matching_threshold": 0.27,
        "max_matching_variation": 0.45,
        "marker_rescale_range": [20, 150],
    },
}


def get_target_size(payload: dict | None = None, default=DEFAULT_PAGE_SIZE) -> tuple[int, int]:
    payload = payload or {}
    try:
        target_width = int(payload.get("target_width") or payload.get("page_width") or default[0])
        target_height = int(payload.get("target_height") or payload.get("page_height") or default[1])
    except (TypeError, ValueError):
        target_width, target_height = default
    target_width = max(1, target_width)
    target_height = max(1, target_height)
    return target_width, target_height


def normalize_image_with_markers(image, target_size=DEFAULT_PAGE_SIZE, file_path: str = "marker-preview"):
    if image is None:
        raise ValueError("Không đọc được ảnh")
    config_path = OMR_CORE / "config.json"
    tuning_config = open_config_with_defaults(config_path)
    image_ops = ImageInstanceOps(tuning_config)
    marker_processor_class = PROCESSOR_MANAGER.processors["CropOnMarkers"]
    marker_processor = marker_processor_class(
        options=MARKER_PREPROCESSOR["options"],
        relative_dir=OMR_CORE,
        image_instance_ops=image_ops,
    )
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if len(image.shape) == 3 else image
    before_size = [int(gray.shape[1]), int(gray.shape[0])]
    resized = ImageUtils.resize_util(
        gray,
        tuning_config.dimensions.processing_width,
        tuning_config.dimensions.processing_height,
    )
    normalized = marker_processor.apply_filter(resized, file_path)
    if normalized is None:
        print(f"[grade-normalized] before_size={before_size} after_size=None marker_detect_success=False")
        return None, {
            "before_size": before_size,
            "after_size": None,
            "marker_detect_success": False,
            "marker_centers": [],
            "transform_size": None,
        }
    transform_size = [int(normalized.shape[1]), int(normalized.shape[0])]
    normalized = cv2.resize(normalized, target_size)
    after_size = [int(normalized.shape[1]), int(normalized.shape[0])]
    info = {
        "before_size": before_size,
        "after_size": after_size,
        "marker_detect_success": True,
        "marker_centers": marker_processor.last_marker_centres,
        "transform_size": transform_size,
    }
    print(
        "[marker-detect]",
        {
            "marker_centers": info["marker_centers"],
            "transform_size": transform_size,
            "normalized_image_size": after_size,
        },
    )
    print(
        "[grade-normalized]",
        {
            "before_size": before_size,
            "after_size": after_size,
            "marker_detect_success": True,
        },
    )
    return normalized, info


def build_anchor_warp_geometry(image_path_or_img, anchor_points, target_size=DEFAULT_PAGE_SIZE):
    """
    anchor_points: [[x1,y1], [x2,y2], [x3,y3], [x4,y4]] 
    theo thứ tự: Top-Left, Top-Right, Bottom-Right, Bottom-Left
    """
    if isinstance(image_path_or_img, (str, Path)):
        img = cv2.imread(str(image_path_or_img))
    else:
        img = image_path_or_img
        
    if img is None:
        return None, None, None, None

    pts_src = np.array(anchor_points, dtype="float32")
    if pts_src.shape != (4, 2):
        raise ValueError("anchor_points must contain exactly 4 [x, y] points")
    if not np.isfinite(pts_src).all():
        raise ValueError("anchor_points contain invalid numeric values")
    if len({(round(float(x), 3), round(float(y), 3)) for x, y in pts_src}) != 4:
        raise ValueError("anchor_points must not contain duplicate points")

    polygon_area = abs(cv2.contourArea(pts_src.reshape((-1, 1, 2))))
    if polygon_area < 100:
        raise ValueError("anchor_points polygon area is too small")

    img_h, img_w = img.shape[:2]
    canonical_w, canonical_h = target_size
    max_x = float(np.max(pts_src[:, 0]))
    max_y = float(np.max(pts_src[:, 1]))

    # Frontend CalibrationWizard stores anchors in the current canonical
    # page coordinate space. Scale those anchors to the real source image pixels
    # before cv2.getPerspectiveTransform. If points already look like source
    # pixels, keep them unchanged for backward compatibility.
    image_is_canonical = abs(img_w - canonical_w) <= 2 and abs(img_h - canonical_h) <= 2
    anchors_look_canonical = max_x <= canonical_w and max_y <= canonical_h
    image_larger_than_canonical = img_w > canonical_w + 2 or img_h > canonical_h + 2
    if anchors_look_canonical and image_larger_than_canonical and not image_is_canonical:
        pts_src[:, 0] = pts_src[:, 0] * (img_w / canonical_w)
        pts_src[:, 1] = pts_src[:, 1] * (img_h / canonical_h)
    
    # Target coordinates on canonical page dimensions.
    pts_dst = np.array([
        [0, 0],
        [target_size[0] - 1, 0],
        [target_size[0] - 1, target_size[1] - 1],
        [0, target_size[1] - 1]
    ], dtype="float32")
    
    matrix = cv2.getPerspectiveTransform(pts_src, pts_dst)
    return img, matrix, pts_src, pts_dst


def warp_image_with_anchor(image_path_or_img, anchor_points, target_size=DEFAULT_PAGE_SIZE, return_matrix=False):
    img, matrix, _pts_src, _pts_dst = build_anchor_warp_geometry(
        image_path_or_img,
        anchor_points,
        target_size=target_size,
    )
    if img is None:
        return (None, None) if return_matrix else None
    warped = cv2.warpPerspective(img, matrix, target_size)
    
    if isinstance(image_path_or_img, (str, Path)):
        cv2.imwrite(str(image_path_or_img), warped)
    return (warped, matrix) if return_matrix else warped


def _positive_int(value, default=1, minimum=1) -> int:
    try:
        parsed = int(round(float(value)))
    except (TypeError, ValueError):
        parsed = int(default)
    return max(minimum, parsed)


def _scale_pair(value, scale_x: float, scale_y: float, *, minimum=0) -> list[int]:
    if not isinstance(value, (list, tuple)) or len(value) < 2:
        return value
    return [
        _positive_int(value[0] * scale_x, minimum, minimum),
        _positive_int(value[1] * scale_y, minimum, minimum),
    ]


def _scale_gap(value, scale_x: float, scale_y: float, axis: str):
    if isinstance(value, (list, tuple)) and len(value) >= 2:
        return _scale_pair(value, scale_x, scale_y, minimum=1)
    if isinstance(value, (int, float)):
        if axis == "x":
            scale = scale_x
        elif axis == "y":
            scale = scale_y
        else:
            scale = (scale_x + scale_y) / 2
        return _positive_int(value * scale, 1, 1)
    return value


def _builder_size_from_data(meta_data, areas_data, template_data) -> tuple[int | None, int | None, str]:
    key_pairs = (
        ("image_width", "image_height"),
        ("page_width", "page_height"),
        ("builder_width", "builder_height"),
    )
    for source_name, source in (("meta", meta_data), ("areas", areas_data)):
        if isinstance(source, dict):
            for width_key, height_key in key_pairs:
                width = source.get(width_key)
                height = source.get(height_key)
                if width and height:
                    return int(width), int(height), f"{source_name}.{width_key}/{height_key}"
    page_dimensions = template_data.get("pageDimensions") if isinstance(template_data, dict) else None
    if isinstance(page_dimensions, (list, tuple)) and len(page_dimensions) >= 2:
        return int(page_dimensions[0]), int(page_dimensions[1]), "template.pageDimensions"
    return None, None, "missing"


def scale_template_to_target(template_data, target_width, target_height, builder_width=None, builder_height=None):
    original_page_dimensions = template_data.get("pageDimensions") or []
    if not builder_width or not builder_height:
        if isinstance(original_page_dimensions, (list, tuple)) and len(original_page_dimensions) >= 2:
            builder_width, builder_height = original_page_dimensions[:2]
    if not builder_width or not builder_height:
        raise ValueError("Không xác định được builder_width/builder_height để scale template")

    target_width = int(target_width)
    target_height = int(target_height)
    builder_width = int(builder_width)
    builder_height = int(builder_height)
    scale_x = target_width / builder_width
    scale_y = target_height / builder_height

    scaled_template = copy.deepcopy(template_data)
    scaled_template["pageDimensions"] = [target_width, target_height]

    for block in (scaled_template.get("fieldBlocks") or {}).values():
        if not isinstance(block, dict):
            continue
        direction = str(block.get("direction") or block.get("orientation") or "").strip().lower()
        if not direction:
            field_type = str(block.get("fieldType") or "").strip()
            direction = FIELD_TYPE_DIRECTIONS.get(field_type, "")

        if "origin" in block:
            block["origin"] = _scale_pair(block["origin"], scale_x, scale_y, minimum=0)
        if "bubbleDimensions" in block:
            block["bubbleDimensions"] = _scale_pair(block["bubbleDimensions"], scale_x, scale_y, minimum=1)

        if direction == "horizontal":
            bubbles_axis = "x"
            labels_axis = "y"
        elif direction == "vertical":
            bubbles_axis = "y"
            labels_axis = "x"
        else:
            bubbles_axis = "avg"
            labels_axis = "avg"

        if "bubblesGap" in block:
            block["bubblesGap"] = _scale_gap(block["bubblesGap"], scale_x, scale_y, bubbles_axis)
        if "labelsGap" in block:
            block["labelsGap"] = _scale_gap(block["labelsGap"], scale_x, scale_y, labels_axis)

        for key in ("scanBox", "dimensions", "offset", "topLeft", "bottomRight", "size"):
            if key in block:
                block[key] = _scale_pair(block[key], scale_x, scale_y, minimum=0)

    return scaled_template, {
        "original_page_dimensions": original_page_dimensions,
        "target_size": [target_width, target_height],
        "builder_size": [builder_width, builder_height],
        "scale_x": scale_x,
        "scale_y": scale_y,
        "scaled_page_dimensions": scaled_template.get("pageDimensions"),
    }


def _scale_area_scalar(key: str, value, scale_x: float, scale_y: float):
    if not isinstance(value, (int, float)):
        return value
    key_lower = str(key or "").lower()
    if key_lower in {"x", "x1", "x2", "left", "right", "cx", "centerx"}:
        return _positive_int(value * scale_x, 0, 0)
    if key_lower in {"y", "y1", "y2", "top", "bottom", "cy", "centery"}:
        return _positive_int(value * scale_y, 0, 0)
    if key_lower in {"width", "w"}:
        return _positive_int(value * scale_x, 0, 0)
    if key_lower in {"height", "h"}:
        return _positive_int(value * scale_y, 0, 0)
    return value


def _scale_area_points(points, scale_x: float, scale_y: float):
    if not isinstance(points, list):
        return points
    scaled = []
    for point in points:
        if isinstance(point, (list, tuple)) and len(point) >= 2:
            scaled.append(_scale_pair(point, scale_x, scale_y, minimum=0))
        elif isinstance(point, dict):
            scaled.append(_scale_area_object(point, scale_x, scale_y))
        else:
            scaled.append(point)
    return scaled


def _scale_area_list(key: str, value, scale_x: float, scale_y: float):
    if not isinstance(value, list):
        return value
    key_lower = str(key or "").lower()
    if key_lower in {"box", "rect", "scanbox", "croprect", "crop_rect"} and len(value) >= 4:
        return [
            _positive_int(value[0] * scale_x, 0, 0),
            _positive_int(value[1] * scale_y, 0, 0),
            _positive_int(value[2] * scale_x, 0, 0),
            _positive_int(value[3] * scale_y, 0, 0),
            *value[4:],
        ]
    if key_lower in {"origin", "offset", "topleft", "bottomright", "size", "dimensions"} and len(value) >= 2:
        return _scale_pair(value, scale_x, scale_y, minimum=0)
    if key_lower in {"bubbledimensions"} and len(value) >= 2:
        return _scale_pair(value, scale_x, scale_y, minimum=1)
    if key_lower in {"polygon", "points"}:
        return _scale_area_points(value, scale_x, scale_y)
    return [
        _scale_area_object(item, scale_x, scale_y) if isinstance(item, dict) else item
        for item in value
    ]


def _scale_area_object(area_obj, scale_x: float, scale_y: float):
    if not isinstance(area_obj, dict):
        return area_obj
    scaled = {}
    direction = str(area_obj.get("direction") or area_obj.get("orientation") or "").strip().lower()
    if direction == "horizontal":
        bubbles_axis = "x"
        labels_axis = "y"
    elif direction == "vertical":
        bubbles_axis = "y"
        labels_axis = "x"
    else:
        bubbles_axis = "avg"
        labels_axis = "avg"
    for key, value in area_obj.items():
        if key == "bubblesGap":
            scaled[key] = _scale_gap(value, scale_x, scale_y, bubbles_axis)
        elif key == "labelsGap":
            scaled[key] = _scale_gap(value, scale_x, scale_y, labels_axis)
        elif isinstance(value, dict):
            scaled[key] = _scale_area_object(value, scale_x, scale_y)
        elif isinstance(value, list):
            scaled[key] = _scale_area_list(key, value, scale_x, scale_y)
        else:
            scaled[key] = _scale_area_scalar(key, value, scale_x, scale_y)
    return scaled


def scale_areas_to_target(areas_data, target_width, target_height, builder_width=None, builder_height=None):
    if not builder_width or not builder_height:
        raise ValueError("Không xác định được builder_width/builder_height để scale areas")

    target_width = int(target_width)
    target_height = int(target_height)
    builder_width = int(builder_width)
    builder_height = int(builder_height)
    scale_x = target_width / builder_width
    scale_y = target_height / builder_height

    scaled_areas = [
        _scale_area_object(area, scale_x, scale_y)
        for area in copy.deepcopy(areas_data or [])
    ]
    return scaled_areas, {
        "original_page_dimensions": [builder_width, builder_height],
        "runtime_page_dimensions": [target_width, target_height],
        "scale_x": scale_x,
        "scale_y": scale_y,
    }


def _dimensions_from_mapping(source: dict | None):
    if not isinstance(source, dict):
        return None
    for key in ("pageDimensions", "page_dimensions"):
        dims = source.get(key)
        if isinstance(dims, (list, tuple)) and len(dims) >= 2:
            try:
                return int(dims[0]), int(dims[1]), key
            except (TypeError, ValueError):
                pass
    key_pairs = (
        ("builder_width", "builder_height"),
        ("page_width", "page_height"),
        ("image_width", "image_height"),
    )
    for width_key, height_key in key_pairs:
        width = source.get(width_key)
        height = source.get(height_key)
        if width and height:
            try:
                return int(width), int(height), f"{width_key}/{height_key}"
            except (TypeError, ValueError):
                pass
    return None


def _max_area_coordinate(area: dict) -> tuple[int, int]:
    max_x, max_y = 0, 0
    if not isinstance(area, dict):
        return max_x, max_y
    for key in ("box", "rect", "scanBox", "cropRect", "crop_rect"):
        value = area.get(key)
        if isinstance(value, (list, tuple)) and len(value) >= 4:
            try:
                max_x = max(max_x, int(float(value[2])))
                max_y = max(max_y, int(float(value[3])))
            except (TypeError, ValueError):
                pass
    for key in ("origin", "topLeft", "bottomRight", "offset"):
        value = area.get(key)
        if isinstance(value, (list, tuple)) and len(value) >= 2:
            try:
                max_x = max(max_x, int(float(value[0])))
                max_y = max(max_y, int(float(value[1])))
            except (TypeError, ValueError):
                pass
    for key in ("polygon", "points"):
        points = area.get(key)
        if isinstance(points, list):
            for point in points:
                if isinstance(point, (list, tuple)) and len(point) >= 2:
                    try:
                        max_x = max(max_x, int(float(point[0])))
                        max_y = max(max_y, int(float(point[1])))
                    except (TypeError, ValueError):
                        pass
    return max_x, max_y


def preview_builder_size_from_payload(area: dict, payload: dict, target_width: int, target_height: int):
    sources = (
        ("area", area),
        ("payload", payload),
        ("payload.template", payload.get("template") if isinstance(payload, dict) else None),
    )
    for source_name, source in sources:
        dims = _dimensions_from_mapping(source)
        if dims:
            width, height, key = dims
            return width, height, f"{source_name}.{key}"

    max_x, max_y = _max_area_coordinate(area)
    if max_x > target_width or max_y > target_height:
        return 2480, 3508, "fallback_2480x3508_area_exceeds_target"
    return target_width, target_height, "target_size_area_already_runtime"


def scale_preview_area_to_target(area: dict, payload: dict, target_width: int, target_height: int):
    builder_width, builder_height, builder_source = preview_builder_size_from_payload(
        area,
        payload,
        target_width,
        target_height,
    )
    scaled_areas, info = scale_areas_to_target(
        [area],
        target_width,
        target_height,
        builder_width=builder_width,
        builder_height=builder_height,
    )
    info["builder_source"] = builder_source
    return (scaled_areas[0] if scaled_areas else copy.deepcopy(area)), info


def transform_point_by_homography(point, matrix) -> list[int]:
    if not isinstance(point, (list, tuple)) or len(point) < 2:
        return point
    pts = np.array([[[float(point[0]), float(point[1])]]], dtype="float32")
    transformed = cv2.perspectiveTransform(pts, np.array(matrix, dtype="float32"))[0][0]
    return [_positive_int(transformed[0], 0, 0), _positive_int(transformed[1], 0, 0)]


def transform_box_by_homography(box, matrix) -> list[int]:
    if not isinstance(box, (list, tuple)) or len(box) < 4:
        return box
    x1, y1, x2, y2 = [float(v) for v in box[:4]]
    corners = np.array([[
        [x1, y1],
        [x2, y1],
        [x2, y2],
        [x1, y2],
    ]], dtype="float32")
    transformed = cv2.perspectiveTransform(corners, np.array(matrix, dtype="float32"))[0]
    min_x = np.min(transformed[:, 0])
    min_y = np.min(transformed[:, 1])
    max_x = np.max(transformed[:, 0])
    max_y = np.max(transformed[:, 1])
    return [
        _positive_int(min_x, 0, 0),
        _positive_int(min_y, 0, 0),
        _positive_int(max_x, 0, 0),
        _positive_int(max_y, 0, 0),
    ]


def transform_preview_area_by_homography(area: dict, matrix):
    transformed = copy.deepcopy(area)
    if "box" in transformed:
        transformed["box"] = transform_box_by_homography(transformed.get("box"), matrix)
    if "origin" in transformed:
        transformed["origin"] = transform_point_by_homography(transformed.get("origin"), matrix)
    for key in ("polygon", "points"):
        points = transformed.get(key)
        if isinstance(points, list):
            transformed[key] = [
                transform_point_by_homography(point, matrix)
                if isinstance(point, (list, tuple)) and len(point) >= 2
                else point
                for point in points
            ]
    return transformed


def expand_preview_area_box(area: dict, target_width: int, target_height: int):
    if not isinstance(area, dict):
        return area
    box = area.get("box")
    if not isinstance(box, list) or len(box) < 4:
        return area
    bubble_dimensions = area.get("bubbleDimensions") or [0, 0]
    max_bubble = 0
    if isinstance(bubble_dimensions, (list, tuple)) and len(bubble_dimensions) >= 2:
        try:
            max_bubble = max(float(bubble_dimensions[0]), float(bubble_dimensions[1]))
        except (TypeError, ValueError):
            max_bubble = 0
    pad = max(4, int(math.ceil(max_bubble / 4)))
    expanded = copy.deepcopy(area)
    x1, y1, x2, y2 = [int(v) for v in box[:4]]
    expanded["box"] = [
        max(0, x1 - pad),
        max(0, y1 - pad),
        min(int(target_width), x2 + pad),
        min(int(target_height), y2 + pad),
    ]
    expanded["_previewBoxPadding"] = pad
    return expanded


def autofit_preview_area_geometry(area: dict):
    if not isinstance(area, dict) or not bool_from_payload(area.get("autoFit"), False):
        return area
    fitted = autofit_geometry_from_box(
        area,
        direction=str(area.get("direction") or "horizontal"),
        field_type=str(area.get("fieldType") or ""),
        physical_rows=parse_positive_int(area.get("physicalRows"), 1),
        physical_cols=parse_positive_int(area.get("physicalCols"), 1),
    )
    next_area = copy.deepcopy(area)
    for key in ("origin", "bubbleDimensions", "bubblesGap", "labelsGap"):
        next_area[key] = fitted[key]
    return next_area


def transform_runtime_areas_by_homography(areas_data, matrix):
    transformed = []
    for area in copy.deepcopy(areas_data or []):
        if not isinstance(area, dict):
            transformed.append(area)
            continue
        next_area = transform_preview_area_by_homography(area, matrix)
        if bool_from_payload(next_area.get("autoFit"), False):
            next_area = autofit_preview_area_geometry(next_area)
        transformed.append(next_area)
    return transformed


def transform_template_to_target_by_homography(template_data, matrix, target_width, target_height, transformed_areas=None):
    transformed_template = copy.deepcopy(template_data)
    transformed_template["pageDimensions"] = [int(target_width), int(target_height)]
    area_lookup = {}
    for area in transformed_areas or []:
        if not isinstance(area, dict):
            continue
        for key in (area.get("blockName"), area.get("key"), area.get("label")):
            text = str(key or "").strip()
            if text:
                area_lookup[text] = area
    for block_name, block in (transformed_template.get("fieldBlocks") or {}).items():
        if not isinstance(block, dict):
            continue
        if "origin" in block:
            block["origin"] = transform_point_by_homography(block.get("origin"), matrix)
        for key in ("box", "scanBox", "rect", "cropRect", "crop_rect"):
            if key in block:
                block[key] = transform_box_by_homography(block.get(key), matrix)
        area = area_lookup.get(str(block_name))
        if area:
            if isinstance(area.get("origin"), (list, tuple)):
                block["origin"] = [int(area["origin"][0]), int(area["origin"][1])]
            for key in ("bubbleDimensions", "bubblesGap", "labelsGap"):
                if area.get(key) is not None:
                    block[key] = area[key]
    return transformed_template


def expand_field_label(label: str) -> list[str]:
    text = str(label or "").strip()
    match = re.match(r"^(.*?)(\d+)\.\.(\d+)$", text)
    if not match:
        return [text] if text else []
    prefix, start_raw, end_raw = match.groups()
    start = int(start_raw)
    end = int(end_raw)
    width = len(start_raw)
    step = 1 if start <= end else -1
    return [f"{prefix}{str(n).zfill(width)}" for n in range(start, end + step, step)]


def save_upload_as_images(upload: UploadFile, input_dir: Path, data: bytes | None = None) -> list[Path]:
    filename = Path(upload.filename or "input").name
    suffix = Path(filename).suffix.lower()
    if data is None:
        data = upload.file.read()
    if suffix == ".pdf" or upload.content_type == "application/pdf":
        try:
            import fitz
        except Exception:
            raise HTTPException(400, "Chưa cài PyMuPDF để đọc PDF. Cài: pip install PyMuPDF")
        pdf_path = input_dir / filename
        pdf_path.write_bytes(data)
        saved = []
        doc = fitz.open(stream=data, filetype="pdf")
        for page_index in range(len(doc)):
            page = doc[page_index]
            pix = page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
            out_path = input_dir / f"{pdf_path.stem}_page_{page_index + 1}.jpg"
            pix.save(str(out_path))
            saved.append(out_path)
        doc.close()
        return saved
    dest = input_dir / filename
    dest.write_bytes(data)
    return [dest]


def pdf_first_page_to_png_base64(data: bytes) -> str:
    try:
        import fitz
    except Exception:
        raise HTTPException(400, "Chưa cài PyMuPDF để đọc PDF. Cài: pip install PyMuPDF")
    doc = fitz.open(stream=data, filetype="pdf")
    if len(doc) == 0:
        doc.close()
        raise HTTPException(400, "PDF không có trang nào")
    pix = doc[0].get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
    png_bytes = pix.tobytes("png")
    doc.close()
    return base64.b64encode(png_bytes).decode("utf-8")


def write_upload_to_image_temp(data: bytes, filename: str | None) -> Path:
    suffix = Path(filename or "sample.jpg").suffix.lower() or ".jpg"
    if suffix == ".pdf":
        try:
            import fitz
        except Exception:
            raise HTTPException(400, "Chưa cài PyMuPDF để đọc PDF. Cài: pip install PyMuPDF")
        doc = fitz.open(stream=data, filetype="pdf")
        if len(doc) == 0:
            doc.close()
            raise HTTPException(400, "PDF không có trang nào")
        pix = doc[0].get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
        with tempfile.NamedTemporaryFile(delete=False, suffix=".png") as tmp:
            tmp_path = Path(tmp.name)
        pix.save(str(tmp_path))
        doc.close()
        return tmp_path
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp_path = Path(tmp.name)
        tmp.write(data)
    return tmp_path


def normalize_ocr_text(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def strip_vietnamese_accents(text: str) -> str:
    table = str.maketrans(
        "àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ"
        "ÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ",
        "aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd"
        "AAAAAAAAAAAAAAAAAEEEEEEEEEEEIIIIIOOOOOOOOOOOOOOOOOUUUUUUUUUUUYYYYYD",
    )
    return text.translate(table)


def postprocess_vietnamese_ocr(text: str) -> str:
    return normalize_ocr_text(text)


def is_printed_template_text(text: str) -> bool:
    folded = strip_vietnamese_accents(normalize_ocr_text(text)).lower()
    compact = re.sub(r"[^a-z0-9]+", "", folded)
    printed_terms = (
        "phieutraloitracnghiem",
        "truongdaihocvietnhat",
        "hoidongtuyensinh",
        "namhoc",
        "machuongtrinhdaotao",
        "chuongtrinhdaotao",
    )
    return any(term in compact for term in printed_terms)


def clean_area_ocr_text(area: dict, text: str) -> str:
    text = normalize_ocr_text(text)
    area_name = strip_vietnamese_accents(f"{area.get('key', '')} {area.get('label', '')}").lower()
    if any(term in area_name for term in ("ngay thi", "ho ten", "hoten")) and is_printed_template_text(text):
        return ""
    return text


def image_to_base64(image) -> str:
    try:
        import cv2
    except ImportError:
        return ""
    ok, buf = cv2.imencode(".jpg", image)
    if not ok:
        return ""
    return base64.b64encode(buf.tobytes()).decode("utf-8")


def qr_decode_variants(crop):
    if crop is None or not getattr(crop, "size", 0):
        return []

    variants = [("opencv_qr", crop)]
    h, w = crop.shape[:2]
    min_side = max(1, min(h, w))
    if min_side < 160:
        scale = max(2, min(8, math.ceil(160 / min_side)))
        variants.append((f"opencv_qr_up{scale}x", cv2.resize(crop, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)))

    pad = max(12, int(max(h, w) * 0.20))
    variants.append((
        "opencv_qr_padded",
        cv2.copyMakeBorder(crop, pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=(255, 255, 255)),
    ))

    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY) if len(crop.shape) == 3 else crop
    _, otsu = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    variants.append(("opencv_qr_otsu", otsu))
    variants.append((
        "opencv_qr_otsu_padded",
        cv2.copyMakeBorder(otsu, pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=255),
    ))

    return variants


def decode_qr(crop, *, debug_name: str = "qr", save_debug: bool = True) -> tuple[str, str]:
    debug_path = WORK_DIR / "qr_debug_last.jpg"
    try:
        shape = None if crop is None else tuple(int(v) for v in crop.shape)
        print(f"[qr-detect] {debug_name} crop.shape={shape} debug_crop={debug_path}")
        if save_debug and crop is not None and getattr(crop, "size", 0):
            cv2.imwrite(str(debug_path), crop)
    except Exception as exc:
        print(f"[qr-detect] failed to save debug crop: {exc}")

    if crop is None or not getattr(crop, "size", 0):
        return "", "qr_empty_crop"

    try:
        detector = cv2.QRCodeDetector()
        for provider, variant in qr_decode_variants(crop):
            qr_text, _, _ = detector.detectAndDecode(variant)
            qr_text = normalize_ocr_text(qr_text)
            if qr_text:
                print(
                    "[qr-detect-success]",
                    {
                        "debug_name": debug_name,
                        "provider": provider,
                        "variant_shape": None if variant is None else tuple(int(v) for v in variant.shape),
                    },
                )
                return qr_text, provider
    except Exception as exc:
        print(f"[qr-detect] opencv error: {exc}")

    try:
        from pyzbar.pyzbar import decode as pyzbar_decode
        for provider, variant in qr_decode_variants(crop):
            decoded = pyzbar_decode(variant)
            for item in decoded:
                raw_data = getattr(item, "data", b"")
                if isinstance(raw_data, bytes):
                    text = raw_data.decode("utf-8", errors="replace")
                else:
                    text = str(raw_data)
                text = normalize_ocr_text(text)
                if text:
                    return text, provider.replace("opencv", "pyzbar")
        return "", "qr_not_detected"
    except Exception as exc:
        print(f"[qr-detect] pyzbar unavailable/error: {exc}")
        return "", "pyzbar_unavailable"


def load_ocr_areas() -> list[dict]:
    if not OCR_AREAS.exists():
        return []
    try:
        return json.loads(OCR_AREAS.read_text(encoding="utf-8"))
    except Exception:
        return []


FIELD_TYPE_VALUES = {
    "QTYPE_INT": ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
    "QTYPE_INT_FROM_1": ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
    "QTYPE_MCQ4": ["A", "B", "C", "D"],
    "QTYPE_MCQ5": ["A", "B", "C", "D", "E"],
    "QTYPE_MCQ4_RTL": ["D", "C", "B", "A"],
    "QTYPE_MCQ5_RTL": ["E", "D", "C", "B", "A"],
    "QTYPE_TRUE_FALSE": ["Đúng", "Sai"],
    "QTYPE_YES_NO": ["Yes", "No"],
}

FIELD_TYPE_DIRECTIONS = {
    "QTYPE_INT": "vertical",
    "QTYPE_INT_FROM_1": "vertical",
    "QTYPE_MCQ4": "horizontal",
    "QTYPE_MCQ5": "horizontal",
    "QTYPE_MCQ4_RTL": "horizontal",
    "QTYPE_MCQ5_RTL": "horizontal",
    "QTYPE_TRUE_FALSE": "horizontal",
    "QTYPE_YES_NO": "horizontal",
}

SEMANTIC_PRESETS = {
    "CCCD": {"fieldType": "QTYPE_INT", "labelPrefix": "cccd", "physicalRows": 10, "physicalCols": 12},
    "SBD": {"fieldType": "QTYPE_INT", "labelPrefix": "sbd", "physicalRows": 10, "physicalCols": 4},
    "MA_DE": {"fieldType": "QTYPE_INT", "labelPrefix": "made", "physicalRows": 10, "physicalCols": 3},
    "CA_THI": {"fieldType": "QTYPE_INT", "labelPrefix": "cathi", "physicalRows": 10, "physicalCols": 2},
    "MCQ4": {"fieldType": "QTYPE_MCQ4", "labelPrefix": "q", "physicalRows": 10, "physicalCols": 4},
    "TRUE_FALSE": {"fieldType": "QTYPE_TRUE_FALSE", "labelPrefix": "ds", "physicalRows": 10, "physicalCols": 2},
    "YES_NO": {"fieldType": "QTYPE_YES_NO", "labelPrefix": "yn", "physicalRows": 10, "physicalCols": 2},
}


def make_field_labels_range(prefix: str, start: int, count: int) -> str:
    safe_prefix = str(prefix or "q").strip() or "q"
    safe_start = max(1, int(start or 1))
    safe_count = max(1, int(count or 1))
    return f"{safe_prefix}{safe_start}..{safe_start + safe_count - 1}"


def is_int_field_type(field_type: str) -> bool:
    return str(field_type or "") in {"QTYPE_INT", "QTYPE_INT_FROM_1"}


def bool_from_payload(value, default=False) -> bool:
    if isinstance(value, bool):
        return value
    if value is None:
        return default
    if isinstance(value, str):
        return value.strip().lower() not in {"", "0", "false", "no", "off"}
    return bool(value)


def autofit_geometry_from_box(area: dict, *, direction: str, field_type: str, physical_rows: int, physical_cols: int):
    box = area.get("box") or []
    if not isinstance(box, (list, tuple)) or len(box) != 4:
        raise ValueError("autoFit=true cần box [x1,y1,x2,y2]")
    bx1, by1, bx2, by2 = [int(v) for v in box]
    box_w = max(1, bx2 - bx1)
    box_h = max(1, by2 - by1)
    rows = 10 if is_int_field_type(field_type) else max(1, int(physical_rows or 1))
    cols = max(1, int(physical_cols or 1))
    bubble_width = max(1, int(np.floor((box_w / cols) * 0.75)))
    bubble_height = max(1, int(np.floor((box_h / rows) * 0.75)))
    if direction == "vertical":
        bubbles_gap = int(np.floor((box_h - bubble_height) / 9)) if is_int_field_type(field_type) else (
            int(np.floor((box_h - bubble_height) / (rows - 1))) if rows > 1 else 0
        )
        labels_gap = int(np.floor((box_w - bubble_width) / (cols - 1))) if cols > 1 else 0
    else:
        bubbles_gap = int(np.floor((box_w - bubble_width) / (cols - 1))) if cols > 1 else 0
        labels_gap = int(np.floor((box_h - bubble_height) / (rows - 1))) if rows > 1 else 0
    return {
        "origin": [bx1, by1],
        "bubbleDimensions": [bubble_width, bubble_height],
        "bubblesGap": max(0, bubbles_gap),
        "labelsGap": max(0, labels_gap),
        "physicalRows": rows,
        "physicalCols": cols,
        "box": [bx1, by1, bx2, by2],
    }


def cap_gap_to_axis(requested_gap: int, available: int, count: int, bubble_size: int) -> int:
    requested_gap = max(1, int(requested_gap or 1))
    available = max(1, int(available or 1))
    count = max(1, int(count or 1))
    bubble_size = max(1, int(bubble_size or 1))
    if count <= 1:
        return requested_gap
    max_gap = (available - bubble_size) // (count - 1)
    return max(1, min(requested_gap, max_gap))


def fit_omr_geometry_to_box(
    *,
    direction: str,
    box_w: int,
    box_h: int,
    requested_bubbles_gap: int,
    requested_labels_gap: int,
    requested_bubble_dimensions: list[int] | tuple[int, int] | None,
    bubble_count: int,
    label_count: int,
) -> tuple[int, int, int, int]:
    direction = "vertical" if direction == "vertical" else "horizontal"
    box_w = max(1, int(box_w))
    box_h = max(1, int(box_h))
    bubble_count = max(1, int(bubble_count))
    label_count = max(1, int(label_count))

    raw_bw, raw_bh = requested_bubble_dimensions or [19, 19]
    raw_bw = max(5, int(raw_bw or 19))
    raw_bh = max(5, int(raw_bh or 19))

    if direction == "horizontal":
        bubbles_axis = box_w
        labels_axis = box_h
        bubble_axis_size = min(raw_bw, bubbles_axis)
        label_axis_size = min(raw_bh, labels_axis)
    else:
        bubbles_axis = box_h
        labels_axis = box_w
        bubble_axis_size = min(raw_bh, bubbles_axis)
        label_axis_size = min(raw_bw, labels_axis)

    bubbles_gap = cap_gap_to_axis(
        requested_bubbles_gap, bubbles_axis, bubble_count, min(5, bubble_axis_size)
    )
    labels_gap = cap_gap_to_axis(
        requested_labels_gap, labels_axis, label_count, min(5, label_axis_size)
    )

    # Keep bubbles inside the drawn area and below the step size so adjacent
    # bubbles do not overlap after OMRChecker expands the block dimensions.
    fitted_bubble_axis_size = min(
        bubble_axis_size,
        bubbles_axis,
        max(5, int(bubbles_gap * 0.85)),
    )
    fitted_label_axis_size = min(
        label_axis_size,
        labels_axis,
        max(5, int(labels_gap * 0.85)),
    )

    bubbles_gap = cap_gap_to_axis(
        bubbles_gap, bubbles_axis, bubble_count, fitted_bubble_axis_size
    )
    labels_gap = cap_gap_to_axis(
        labels_gap, labels_axis, label_count, fitted_label_axis_size
    )

    if direction == "horizontal":
        bw, bh = fitted_bubble_axis_size, fitted_label_axis_size
    else:
        bw, bh = fitted_label_axis_size, fitted_bubble_axis_size

    return int(bubbles_gap), int(labels_gap), int(bw), int(bh)


def parse_positive_int(value, default: int, *, minimum: int = 1) -> int:
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        parsed = int(default)
    return max(minimum, parsed)


def parse_origin(area: dict, page_w: int, page_h: int) -> list[int] | None:
    raw_origin = area.get("origin")
    if isinstance(raw_origin, (list, tuple)) and len(raw_origin) >= 2:
        try:
            origin = [int(raw_origin[0]), int(raw_origin[1])]
        except (TypeError, ValueError):
            origin = None
        else:
            return origin
    box = area.get("box", [])
    if isinstance(box, (list, tuple)) and len(box) == 4:
        try:
            return [int(box[0]), int(box[1])]
        except (TypeError, ValueError):
            return None
    return None


def parse_bubble_dimensions(value, default=(19, 19)) -> list[int]:
    if not isinstance(value, (list, tuple)) or len(value) < 2:
        value = default
    return [
        parse_positive_int(value[0], default[0]),
        parse_positive_int(value[1], default[1]),
    ]


def block_geometry_size(
    *,
    direction: str,
    bubble_dimensions: list[int],
    bubbles_gap: int,
    labels_gap: int,
    bubble_count: int,
    label_count: int,
) -> tuple[int, int]:
    direction = "vertical" if direction == "vertical" else "horizontal"
    bw, bh = bubble_dimensions
    if direction == "vertical":
        values_dimension = bubbles_gap * (bubble_count - 1) + bh
        fields_dimension = labels_gap * (label_count - 1) + bw
        return int(fields_dimension), int(values_dimension)
    values_dimension = bubbles_gap * (bubble_count - 1) + bw
    fields_dimension = labels_gap * (label_count - 1) + bh
    return int(values_dimension), int(fields_dimension)


def build_template_from_omr_areas(areas: list[dict], page_dimensions=DEFAULT_PAGE_SIZE, use_crop_on_markers: bool = False) -> dict:
    page_w, page_h = page_dimensions
    template = {
        "pageDimensions": [int(page_w), int(page_h)],
        "bubbleDimensions": [19, 19],
        "preProcessors": [],
        "use_markers": bool(use_crop_on_markers),
        "marker_type": "square" if use_crop_on_markers else "",
        "fieldBlocks": {},
    }
    if use_crop_on_markers:
        template["preProcessors"].append(MARKER_PREPROCESSOR)
    used_field_labels = set()
    used_block_names = set()
    errors = []
    for area in areas:
        if area.get("type") != "omr":
            continue
        key = str(area.get("blockName") or area.get("key", "")).strip()
        if not key:
            errors.append("OMR block thiếu blockName/key")
            continue
        if key in used_block_names:
            errors.append(f"{key}: blockName bị trùng")
            continue
        used_block_names.add(key)

        origin = parse_origin(area, page_w, page_h)
        if origin is None:
            errors.append(f"{key}: thiếu origin hoặc box hợp lệ")
            continue
        x1, y1 = origin
        if x1 < 0 or y1 < 0 or x1 >= page_w or y1 >= page_h:
            errors.append(f"{key}: origin {origin} nằm ngoài pageDimensions {[page_w, page_h]}")
            continue

        semantic_type = str(area.get("semanticType", "") or "").strip().upper()
        semantic_enabled = "semanticType" in area and semantic_type != ""
        semantic_preset = SEMANTIC_PRESETS.get(semantic_type)
        field_type = str(area.get("fieldType", "")).strip()
        if semantic_preset:
            field_type = semantic_preset["fieldType"]
        if field_type.upper() in {"CUSTOM", "__CUSTOM__"}:
            field_type = ""
        if field_type and field_type not in FIELD_TYPE_VALUES:
            errors.append(f"{key}: fieldType không hợp lệ: {field_type}")
            continue
        bubble_values = [v.strip() for v in str(area.get("bubbleValues", "")).split(",") if v.strip()]
        if field_type:
            effective_bubble_values = FIELD_TYPE_VALUES[field_type]
            direction = FIELD_TYPE_DIRECTIONS.get(field_type, "horizontal")
        else:
            if not bubble_values:
                errors.append(f"{key}: custom field cần bubbleValues")
                continue
            effective_bubble_values = bubble_values
            direction = str(area.get("direction", "horizontal")).strip() or "horizontal"
            direction = "vertical" if direction == "vertical" else "horizontal"

        physical_rows = parse_positive_int(area.get("physicalRows"), semantic_preset.get("physicalRows", len(effective_bubble_values)) if semantic_preset else len(effective_bubble_values))
        if semantic_enabled and is_int_field_type(field_type):
            physical_rows = 10
        physical_cols = parse_positive_int(area.get("physicalCols"), semantic_preset.get("physicalCols", len(effective_bubble_values)) if semantic_preset else len(effective_bubble_values))
        expected_label_count = physical_cols if direction == "vertical" else physical_rows
        label_prefix = str(area.get("labelPrefix") or (semantic_preset or {}).get("labelPrefix") or "q").strip() or "q"
        label_start = parse_positive_int(area.get("labelStart"), 1)
        if is_custom_composite_int_answer_block(key, field_type, area):
            raw_field_labels = composite_digit_field_labels(key, expected_label_count)
        elif semantic_enabled and (semantic_preset or bool_from_payload(area.get("autoFit"), False)):
            raw_field_labels = [make_field_labels_range(label_prefix, label_start, expected_label_count)]
        else:
            raw_field_labels = parse_field_labels_raw(area.get("fieldLabels"))
        field_labels = []
        for value in raw_field_labels:
            field_labels.extend(expand_field_label(value))
        if not field_labels:
            errors.append(f"{key}: fieldLabels rỗng hoặc không expand được")
            continue
        if semantic_enabled and len(field_labels) != expected_label_count:
            errors.append(
                f"{key}: fieldLabels count={len(field_labels)} không khớp physical grid "
                f"(expected={expected_label_count}, direction={direction}, rows={physical_rows}, cols={physical_cols})"
            )
            continue
        duplicates = sorted(label for label in field_labels if label in used_field_labels)
        if duplicates:
            errors.append(f"{key}: fieldLabels bị trùng với block khác: {', '.join(duplicates)}")
            continue
        for label in field_labels:
            used_field_labels.add(label)

        geometry_complete = (
            isinstance(area.get("origin"), (list, tuple))
            and len(area.get("origin") or []) >= 2
            and isinstance(area.get("bubbleDimensions"), (list, tuple))
            and len(area.get("bubbleDimensions") or []) >= 2
            and area.get("bubblesGap") is not None
            and area.get("labelsGap") is not None
        )
        if semantic_enabled and bool_from_payload(area.get("autoFit"), False) and not geometry_complete:
            try:
                fitted = autofit_geometry_from_box(
                    area,
                    direction=direction,
                    field_type=field_type,
                    physical_rows=physical_rows,
                    physical_cols=physical_cols,
                )
            except Exception as exc:
                errors.append(f"{key}: {exc}")
                continue
            origin = fitted["origin"]
            x1, y1 = origin
            physical_rows = fitted["physicalRows"]
            physical_cols = fitted["physicalCols"]
            bubbles_gap = fitted["bubblesGap"]
            labels_gap = fitted["labelsGap"]
            bubble_dimensions = fitted["bubbleDimensions"]
        else:
            bubbles_gap = parse_positive_int(area.get("bubblesGap"), 18)
            labels_gap = parse_positive_int(area.get("labelsGap"), 21)
            bubble_dimensions = parse_bubble_dimensions(area.get("bubbleDimensions"), template["bubbleDimensions"])
        block_w, block_h = block_geometry_size(
            direction=direction,
            bubble_dimensions=bubble_dimensions,
            bubbles_gap=bubbles_gap,
            labels_gap=labels_gap,
            bubble_count=len(effective_bubble_values),
            label_count=len(field_labels),
        )
        if x1 + block_w >= page_w or y1 + block_h >= page_h:
            errors.append(
                f"{key}: bubble grid overflow pageDimensions {[page_w, page_h]} "
                f"(origin={origin}, size={[block_w, block_h]})"
            )
            continue
        if semantic_enabled and bool_from_payload(area.get("autoFit"), False):
            box = area.get("box") or []
            if not isinstance(box, (list, tuple)) or len(box) != 4:
                errors.append(f"{key}: autoFit=true cần box [x1,y1,x2,y2]")
                continue
            try:
                bx1, by1, bx2, by2 = [int(v) for v in box]
            except (TypeError, ValueError):
                errors.append(f"{key}: box không hợp lệ")
                continue
            for label_index, field_label in enumerate(field_labels):
                for value_index, value in enumerate(effective_bubble_values):
                    if direction == "vertical":
                        bubble_x = x1 + label_index * labels_gap
                        bubble_y = y1 + value_index * bubbles_gap
                    else:
                        bubble_x = x1 + value_index * bubbles_gap
                        bubble_y = y1 + label_index * labels_gap
                    if (
                        bubble_x < bx1
                        or bubble_y < by1
                        or bubble_x + bubble_dimensions[0] > bx2
                        or bubble_y + bubble_dimensions[1] > by2
                    ):
                        errors.append(
                            f"{key}: bubble {field_label}:{value} vượt box "
                            f"(bubble={[bubble_x, bubble_y, bubble_dimensions[0], bubble_dimensions[1]]}, box={[bx1, by1, bx2, by2]})"
                        )
                        break
                if errors and errors[-1].startswith(f"{key}: bubble "):
                    break
            if errors and errors[-1].startswith(f"{key}: bubble "):
                continue

        block = {
            "origin": [int(x1), int(y1)],
            "bubblesGap": int(bubbles_gap),
            "labelsGap": int(labels_gap),
            "fieldLabels": raw_field_labels,
            "bubbleDimensions": bubble_dimensions,
        }
        if field_type:
            block["fieldType"] = field_type
        else:
            block["bubbleValues"] = effective_bubble_values
            block["direction"] = direction
            block["emptyValue"] = str(area.get("emptyValue", "") or "")

        template["fieldBlocks"][key] = block
    if errors:
        raise HTTPException(400, {"message": "Template OMR không hợp lệ", "errors": errors})
    return template


def template_without_crop_on_markers(template: dict) -> dict:
    if not isinstance(template, dict):
        return {}
    cleaned = json.loads(json.dumps(template))
    cleaned["preProcessors"] = [
        proc for proc in cleaned.get("preProcessors", [])
        if str((proc or {}).get("name", "")) != "CropOnMarkers"
    ]
    cleaned["use_markers"] = False
    cleaned["marker_type"] = ""
    return cleaned


def build_custom_config(payload: dict | None = None) -> dict:
    payload = payload or {}
    base_path = OMR_CORE / "config.json"
    config = json.loads(base_path.read_text(encoding="utf-8"))
    custom_config = payload.get("config")
    if isinstance(custom_config, dict):
        for section in ("dimensions", "outputs", "threshold_params", "alignment_params"):
            if isinstance(custom_config.get(section), dict):
                config.setdefault(section, {}).update(custom_config[section])
    return config


def parse_field_labels_raw(value) -> list[str]:
    if isinstance(value, list):
        values = value
    else:
        values = re.split(r"[,;]", str(value or ""))
    return [str(item).strip() for item in values if str(item).strip()]


def zero_padding_warnings(field_labels: list[str]) -> list[str]:
    warnings = []
    for label in field_labels:
        match = re.match(r"^([^\.\d]+)(0\d+)\.{2,3}(\d+)$", label)
        if match:
            prefix, start_raw, end_raw = match.groups()
            warnings.append(
                f'fieldLabels "{label}" sẽ được core expand thành '
                f'"{prefix}{int(start_raw)}..{prefix}{int(end_raw)}" (không giữ zero padding).'
            )
    return warnings


NON_ANSWER_SEMANTIC_TYPES = {"SBD", "CCCD", "MA_DE", "CA_THI", "MADE", "SOBAODANH"}
ANSWER_FIELD_TYPES = {
    "QTYPE_MCQ4",
    "QTYPE_MCQ5",
    "QTYPE_MCQ4_RTL",
    "QTYPE_MCQ5_RTL",
    "QTYPE_TRUE_FALSE",
    "QTYPE_YES_NO",
}
NON_ANSWER_FIELD_TYPES = {"QTYPE_INT", "QTYPE_INT_FROM_1"}


def answer_label_for_key(field_key: str) -> str:
    match = re.search(r"(\d+)$", str(field_key or ""))
    if match:
        return f"Câu {int(match.group(1))}"
    return str(field_key or "")


def norm_key(key: str) -> str:
    return re.sub(r"(\d+)$", lambda match: str(int(match.group(1))), str(key or "").strip().lower())


def is_custom_composite_int_answer_block(block_name: str, field_type: str, area: dict | None = None) -> bool:
    if str(field_type or "").strip() not in NON_ANSWER_FIELD_TYPES:
        return False
    return should_include_answer_block(block_name, {"fieldType": field_type, "bubbleValues": []}, area)


def composite_digit_field_labels(block_name: str, count: int) -> list[str]:
    safe_prefix = re.sub(r"[^a-zA-Z0-9_]+", "_", str(block_name or "digit")).strip("_").lower() or "digit"
    return [f"{safe_prefix}_d1..{max(1, int(count or 1))}"]


def template_block_options(block: dict) -> list[str]:
    field_type = str(block.get("fieldType", "") or "").strip()
    if field_type in FIELD_TYPE_VALUES:
        return list(FIELD_TYPE_VALUES[field_type])
    bubble_values = block.get("bubbleValues") or []
    if isinstance(bubble_values, str):
        bubble_values = [item.strip() for item in re.split(r"[,;]", bubble_values) if item.strip()]
    if isinstance(bubble_values, (list, tuple)):
        return [str(item) for item in bubble_values if str(item) != ""]
    return []


def expand_template_field_labels(field_labels) -> list[str]:
    labels = []
    for raw_label in parse_field_labels_raw(field_labels):
        labels.extend(expand_field_label(raw_label))
    return labels


def build_area_answer_lookup(areas) -> dict[str, dict]:
    lookup = {}
    if not isinstance(areas, list):
        return lookup
    for area in areas:
        if not isinstance(area, dict):
            continue
        for key in (area.get("blockName"), area.get("key"), area.get("label")):
            text = str(key or "").strip()
            if text:
                lookup[text] = area
                lookup[text.lower()] = area
    return lookup


def should_include_answer_block(block_name: str, block: dict, area: dict | None) -> bool:
    semantic_type = str((area or {}).get("semanticType", "") or "").strip().upper()
    block_key = str(block_name or "").strip().upper()
    if semantic_type in NON_ANSWER_SEMANTIC_TYPES or block_key in NON_ANSWER_SEMANTIC_TYPES:
        return False

    if area:
        if "includeInAnswerKey" in area:
            return bool(area.get("includeInAnswerKey"))
        if "excludeFromAnswerKey" in area:
            return not bool(area.get("excludeFromAnswerKey"))

    field_type = str(block.get("fieldType", "") or "").strip()
    if field_type in NON_ANSWER_FIELD_TYPES:
        return False
    if field_type in ANSWER_FIELD_TYPES:
        return True
    return bool(template_block_options(block))


def extract_answer_fields_from_template(template: dict, areas=None) -> list[dict]:
    """Return custom-form answer fields without touching legacy VJU answer flow."""
    if not isinstance(template, dict):
        return []
    field_blocks = template.get("fieldBlocks") or {}
    if not isinstance(field_blocks, dict):
        return []

    area_by_key = build_area_answer_lookup(areas)
    answer_fields = []
    for block_name, block in field_blocks.items():
        if not isinstance(block, dict):
            continue
        area = area_by_key.get(str(block_name)) or area_by_key.get(str(block_name).lower())
        if not should_include_answer_block(block_name, block, area):
            continue
        labels = expand_template_field_labels(block.get("fieldLabels"))
        options = template_block_options(block)
        if not labels or not options:
            continue
        field_type = str(block.get("fieldType", "") or "").strip()
        if field_type in NON_ANSWER_FIELD_TYPES:
            answer_fields.append({
                "key": str(block_name),
                "label": str((area or {}).get("label") or block_name),
                "blockName": str(block_name),
                "options": [],
                "inputType": "text",
                "sourceFields": [norm_key(label) for label in labels],
                "composite": True,
            })
            continue
        for field_key in labels:
            answer_fields.append({
                "key": field_key,
                "label": answer_label_for_key(field_key),
                "blockName": str(block_name),
                "options": options,
            })
    return answer_fields


def custom_composite_answer_fields(template: dict, areas=None) -> list[dict]:
    if not isinstance(template, dict):
        return []
    field_blocks = template.get("fieldBlocks") or {}
    if not isinstance(field_blocks, dict):
        return []
    area_by_key = build_area_answer_lookup(areas)
    composites = []
    for block_name, block in field_blocks.items():
        if not isinstance(block, dict):
            continue
        area = area_by_key.get(str(block_name)) or area_by_key.get(str(block_name).lower())
        if not should_include_answer_block(block_name, block, area):
            continue
        field_type = str(block.get("fieldType", "") or "").strip()
        if field_type not in NON_ANSWER_FIELD_TYPES:
            continue
        labels = [norm_key(label) for label in expand_template_field_labels(block.get("fieldLabels"))]
        if labels:
            composites.append({"key": norm_key(str(block_name)), "sourceFields": labels})
    return composites


def write_custom_composite_results_csv(source_csv: Path, output_csv: Path, composites: list[dict]) -> Path:
    if not composites:
        return source_csv
    with open(source_csv, newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        rows = list(reader)
        fieldnames = list(reader.fieldnames or [])
    if not rows:
        return source_csv

    added = []
    for composite in composites:
        key = norm_key(composite.get("key", ""))
        source_fields = [norm_key(label) for label in composite.get("sourceFields", []) if label]
        if not key or not source_fields:
            continue
        if key not in fieldnames:
            fieldnames.append(key)
            added.append(key)
        for row in rows:
            parts = []
            for source_field in source_fields:
                value = str(row.get(source_field, row.get(source_field.upper(), "")) or "").strip()
                if value:
                    parts.append(value)
            row[key] = "".join(parts)

    if not added:
        return source_csv
    with open(output_csv, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)
    return output_csv


def build_preview_field_block(area: dict) -> tuple[str, dict, list[str]]:
    warnings = []
    block_name = str(area.get("blockName") or area.get("key") or "preview").strip()
    if not block_name:
        raise HTTPException(400, {"message": "blockName không được rỗng"})

    field_labels = parse_field_labels_raw(area.get("fieldLabels"))
    if not field_labels:
        raise HTTPException(400, {"message": "fieldLabels không được rỗng"})
    warnings.extend(zero_padding_warnings(field_labels))

    origin = area.get("origin")
    if not isinstance(origin, (list, tuple)) or len(origin) < 2:
        raise HTTPException(400, {"message": "origin phải là [x, y]"})
    try:
        origin = [int(origin[0]), int(origin[1])]
    except (TypeError, ValueError):
        raise HTTPException(400, {"message": "origin phải là số nguyên"})

    bubble_dimensions = parse_bubble_dimensions(area.get("bubbleDimensions"), [19, 19])
    bubbles_gap = parse_positive_int(area.get("bubblesGap"), 18)
    labels_gap = parse_positive_int(area.get("labelsGap"), 21)

    field_type = str(area.get("fieldType", "") or "").strip()
    if field_type.upper() in {"CUSTOM", "__CUSTOM__"}:
        field_type = ""

    block = {
        "fieldLabels": field_labels,
        "origin": origin,
        "bubbleDimensions": bubble_dimensions,
        "bubblesGap": bubbles_gap,
        "labelsGap": labels_gap,
    }

    if field_type:
        if field_type not in FIELD_TYPE_VALUES:
            raise HTTPException(400, {"message": f"fieldType không hợp lệ: {field_type}"})
        block["fieldType"] = field_type
    else:
        bubble_values = [v.strip() for v in str(area.get("bubbleValues", "")).split(",") if v.strip()]
        direction = str(area.get("direction", "") or "").strip()
        if direction not in {"horizontal", "vertical"}:
            raise HTTPException(400, {"message": "CUSTOM cần direction là horizontal hoặc vertical"})
        if not bubble_values:
            raise HTTPException(400, {"message": "CUSTOM cần bubbleValues"})
        block["bubbleValues"] = bubble_values
        block["direction"] = direction
        block["emptyValue"] = str(area.get("emptyValue", "") or "")

    return block_name, block, warnings


def build_preview_grid_fallback(block_name: str, field_block: dict, page_w: int, page_h: int, warnings: list[str]) -> dict:
    labels = []
    for raw_label in field_block.get("fieldLabels") or []:
        labels.extend(expand_field_label(raw_label))
    field_type = str(field_block.get("fieldType", "") or "")
    if field_type:
        values = FIELD_TYPE_VALUES.get(field_type, [])
        direction = FIELD_TYPE_DIRECTIONS.get(field_type, "horizontal")
    else:
        values = field_block.get("bubbleValues") or []
        direction = str(field_block.get("direction") or "horizontal")
    ox, oy = [int(v) for v in field_block["origin"]]
    bw, bh = [int(v) for v in field_block["bubbleDimensions"]]
    bubbles_gap = int(field_block["bubblesGap"])
    labels_gap = int(field_block["labelsGap"])
    block_w, block_h = block_geometry_size(
        direction=direction,
        bubble_dimensions=[bw, bh],
        bubbles_gap=bubbles_gap,
        labels_gap=labels_gap,
        bubble_count=len(values),
        label_count=len(labels),
    )
    bubbles = []
    for label_idx, field_label in enumerate(labels):
        for value_idx, value in enumerate(values):
            if direction == "vertical":
                x = ox + label_idx * labels_gap
                y = oy + value_idx * bubbles_gap
            else:
                x = ox + value_idx * bubbles_gap
                y = oy + label_idx * labels_gap
            if x < 0 or y < 0 or x >= page_w or y >= page_h or x + bw > page_w or y + bh > page_h:
                if "Một phần preview grid nằm ngoài pageDimensions." not in warnings:
                    warnings.append("Một phần preview grid nằm ngoài pageDimensions.")
            bubbles.append({
                "fieldLabel": field_label,
                "value": value,
                "x": int(x),
                "y": int(y),
                "w": int(bw),
                "h": int(bh),
                "centerX": float(x + bw / 2),
                "centerY": float(y + bh / 2),
            })
    return {
        "blockName": block_name,
        "pageDimensions": [page_w, page_h],
        "block": {"x": int(ox), "y": int(oy), "w": int(block_w), "h": int(block_h)},
        "bubbles": bubbles,
        "warnings": warnings,
    }


@app.post("/api/template-preview-grid")
@app.post("/template-preview-grid")
def template_preview_grid(payload: dict = Body(...)):
    area = payload.get("area") or {}
    if not isinstance(area, dict):
        raise HTTPException(400, {"message": "area không hợp lệ"})

    page_dimensions = payload.get("pageDimensions") or [
        payload.get("target_width", DEFAULT_PAGE_SIZE[0]),
        payload.get("target_height", DEFAULT_PAGE_SIZE[1]),
    ]
    if not isinstance(page_dimensions, (list, tuple)) or len(page_dimensions) < 2:
        raise HTTPException(400, {"message": "pageDimensions phải là [width, height]"})
    try:
        page_w, page_h = int(page_dimensions[0]), int(page_dimensions[1])
    except (TypeError, ValueError):
        raise HTTPException(400, {"message": "pageDimensions phải là số nguyên"})
    if page_w <= 0 or page_h <= 0:
        raise HTTPException(400, {"message": "pageDimensions phải > 0"})

    block_name, field_block, warnings = build_preview_field_block(area)
    ox, oy = field_block["origin"]
    if ox < 0 or oy < 0 or ox >= page_w or oy >= page_h:
        warnings.append(f"origin {field_block['origin']} nằm ngoài pageDimensions {[page_w, page_h]}; preview vẫn trả grid để bạn chỉnh lại tọa độ.")

    template_object = {
        "pageDimensions": [page_w, page_h],
        "bubbleDimensions": [19, 19],
        "preProcessors": [],
        "fieldBlocks": {block_name: field_block},
    }

    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile("w", suffix=".template.json", delete=False, encoding="utf-8") as tmp:
            tmp_path = Path(tmp.name)
            json.dump(template_object, tmp, ensure_ascii=False)
        tuning_config = open_config_with_defaults(OMR_CORE / "config.json")
        template = Template(tmp_path, tuning_config)
        field_block_instance = template.field_blocks[0]
    except HTTPException:
        raise
    except Exception as exc:
        warnings.append(f"Core preview fallback: {exc}")
        return build_preview_grid_fallback(block_name, field_block, page_w, page_h, warnings)
    finally:
        if tmp_path:
            try:
                tmp_path.unlink(missing_ok=True)
            except Exception:
                pass

    bw, bh = field_block_instance.bubble_dimensions
    bubbles = []
    for field_bubbles in field_block_instance.traverse_bubbles:
        for bubble in field_bubbles:
            x, y = int(bubble.x), int(bubble.y)
            if x < 0 or y < 0 or x >= page_w or y >= page_h or x + bw > page_w or y + bh > page_h:
                if "Một phần preview grid nằm ngoài pageDimensions." not in warnings:
                    warnings.append("Một phần preview grid nằm ngoài pageDimensions.")
            bubbles.append({
                "fieldLabel": bubble.field_label,
                "value": bubble.field_value,
                "x": x,
                "y": y,
                "w": int(bw),
                "h": int(bh),
                "centerX": int(round(x + bw / 2)),
                "centerY": int(round(y + bh / 2)),
            })

    bx, by = field_block_instance.origin
    block_w, block_h = field_block_instance.dimensions
    return {
        "blockName": block_name,
        "pageDimensions": [page_w, page_h],
        "block": {"x": int(bx), "y": int(by), "w": int(block_w), "h": int(block_h)},
        "bubbles": bubbles,
        "warnings": warnings,
    }


def draw_template_debug_overlay(image, template: dict, output_path: Path) -> None:
    if image is None:
        return
    overlay = cv2.cvtColor(image, cv2.COLOR_GRAY2BGR) if len(image.shape) == 2 else image.copy()
    global_dims = template.get("bubbleDimensions") or [19, 19]
    for block_name, block in (template.get("fieldBlocks") or {}).items():
        origin = block.get("origin") or [0, 0]
        bubble_dimensions = parse_bubble_dimensions(block.get("bubbleDimensions"), global_dims)
        field_type = str(block.get("fieldType", "") or "")
        if field_type:
            values = FIELD_TYPE_VALUES.get(field_type, [])
            direction = FIELD_TYPE_DIRECTIONS.get(field_type, "horizontal")
        else:
            values = block.get("bubbleValues") or []
            direction = str(block.get("direction") or "horizontal")
        labels = []
        for raw_label in block.get("fieldLabels") or []:
            labels.extend(expand_field_label(raw_label))
        bubbles_gap = parse_positive_int(block.get("bubblesGap"), 18)
        labels_gap = parse_positive_int(block.get("labelsGap"), 21)
        if not labels or not values:
            continue
        block_w, block_h = block_geometry_size(
            direction=direction,
            bubble_dimensions=bubble_dimensions,
            bubbles_gap=bubbles_gap,
            labels_gap=labels_gap,
            bubble_count=len(values),
            label_count=len(labels),
        )
        ox, oy = int(origin[0]), int(origin[1])
        cv2.rectangle(overlay, (ox, oy), (ox + block_w, oy + block_h), (0, 180, 255), 2)
        cv2.putText(
            overlay,
            str(block_name),
            (ox, max(12, oy - 6)),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.45,
            (0, 120, 255),
            1,
            cv2.LINE_AA,
        )
        for label_idx, label in enumerate(labels):
            for value_idx, value in enumerate(values):
                if direction == "vertical":
                    cx = ox + label_idx * labels_gap + bubble_dimensions[0] / 2
                    cy = oy + value_idx * bubbles_gap + bubble_dimensions[1] / 2
                else:
                    cx = ox + value_idx * bubbles_gap + bubble_dimensions[0] / 2
                    cy = oy + label_idx * labels_gap + bubble_dimensions[1] / 2
                cv2.circle(overlay, (int(round(cx)), int(round(cy))), 4, (0, 255, 0), -1)
            cv2.putText(
                overlay,
                str(label),
                (ox, int(oy + label_idx * labels_gap + bubble_dimensions[1] + 10)),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.32,
                (255, 0, 0),
                1,
                cv2.LINE_AA,
            )
    output_path.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(output_path), overlay)


def is_static_ocr_area(area: dict) -> bool:
    key = normalize_ocr_text(str(area.get("key", ""))).lower()
    label = normalize_ocr_text(str(area.get("label", ""))).lower()
    text = f"{key} {label}"
    static_terms = (
        "tieu_de",
        "tiêu đề",
        "chuong trinh dao tao",
        "chương trình đào tạo",
        "mã chương trình",
        "ma chuong trinh",
    )
    return any(term in text for term in static_terms)


def get_paddle_ocr(lang: str):
    lang = lang or "vi"
    if lang in PADDLE_OCR_CACHE:
        return PADDLE_OCR_CACHE[lang]
    try:
        from paddleocr import PaddleOCR
    except Exception:
        PADDLE_OCR_CACHE[lang] = None
        return None

    try:
        # PaddleOCR v4/v5 new API (PaddleX-based) — đây là code gốc đang hoạt động
        ocr = PaddleOCR(
            lang=lang,
            use_doc_orientation_classify=False,
            use_doc_unwarping=False,
            use_textline_orientation=False,
        )
        PADDLE_OCR_CACHE[lang] = ocr
        return ocr
    except TypeError:
        # Fallback old API nếu version cũ hơn
        pass
    except Exception as e:
        import sys
        print(f"[PaddleOCR init error] {e}", file=sys.stderr)
        # KHÔNG catch ở đây — để model tự download nếu cần
        pass

    try:
        ocr = PaddleOCR(lang=lang, use_angle_cls=False, show_log=False)
        PADDLE_OCR_CACHE[lang] = ocr
        return ocr
    except Exception as e:
        import sys
        print(f"[PaddleOCR fallback error] {e}", file=sys.stderr)
        PADDLE_OCR_CACHE[lang] = None
        return None


def get_easy_ocr(lang: str):
    lang = lang or "vi"
    try:
        import easyocr
    except Exception:
        EASYOCR_CACHE["missing"] = None
        return None

    requested = (lang or "vi").strip().lower()
    language_candidates = [["vi", "en"], ["en"]] if requested in {"vi", "vn", "vie"} else [[requested], ["en"]]
    for langs in language_candidates:
        cache_key = "_".join(langs)
        if EASYOCR_CACHE.get(cache_key) is not None:
            return EASYOCR_CACHE[cache_key]
        try:
            reader = easyocr.Reader(langs, gpu=False, verbose=False)
            EASYOCR_CACHE[cache_key] = reader
            if langs == ["en"] and requested not in {"en"}:
                print("[EasyOCR warning] Vietnamese reader failed; using English-only OCR", file=sys.stderr)
            return reader
        except Exception as e:
            print(f"[EasyOCR init error] langs={langs}: {e}", file=sys.stderr)
            EASYOCR_CACHE[cache_key] = None
    return None


# ── FIX: parse_paddle_result với visited guard + early return tránh duplicate ─
def parse_paddle_result(raw_result) -> str:
    texts = []
    visited = set()

    def walk(node, depth=0):
        if depth > 8 or id(node) in visited:
            return
        visited.add(id(node))

        if isinstance(node, dict):
            # PaddleOCR mới trả về rec_texts — lấy xong return ngay tránh duplicate
            for key in ("rec_texts",):
                values = node.get(key)
                if isinstance(values, list):
                    texts.extend(str(v) for v in values if str(v).strip())
                    return
            for value in node.values():
                walk(value, depth + 1)
        elif isinstance(node, (list, tuple)):
            # PaddleOCR cũ: [[box, (text, score)], ...]
            if (
                len(node) == 2
                and isinstance(node[1], (list, tuple))
                and node[1]
                and isinstance(node[1][0], str)
            ):
                texts.append(node[1][0])
                return
            for item in node:
                walk(item, depth + 1)

    walk(raw_result)
    return normalize_ocr_text(" ".join(texts))


def ocr_text_quality(text: str) -> int:
    text = normalize_ocr_text(text)
    if not text:
        return -100000
    score = len(text)
    score += sum(2 for ch in text if ch in "ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵĂÂĐÊÔƠƯÁÀẢÃẠẤẦẨẪẬẮẰẲẴẶÉÈẺẼẸẾỀỂỄỆÍÌỈĨỊÓÒỎÕỌỐỒỔỖỘỚỜỞỠỢÚÙỦŨỤỨỪỬỮỰÝỲỶỸỴ")
    score -= len(re.findall(r"\b[A-Za-z]{1}\b", text)) * 4
    score -= len(re.findall(r"[A-Za-z]{12,}", text)) * 3
    score -= text.count("|") * 8
    return score


def prepare_ocr_variants(crop):
    try:
        import cv2
    except ImportError:
        return [crop]

    if crop is None or crop.size == 0:
        return [crop]

    if len(crop.shape) == 3:
        gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
        color = crop
    else:
        gray = crop.copy()
        color = cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)

    h, w = gray.shape[:2]
    scale = 5 if min(h, w) < 45 else 4 if min(h, w) < 80 else 3
    enlarged_gray = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    enlarged_color = cv2.resize(color, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    blur = cv2.GaussianBlur(enlarged_gray, (0, 0), 1.0)
    sharp = cv2.addWeighted(enlarged_gray, 1.8, blur, -0.8, 0)
    adaptive = cv2.adaptiveThreshold(
        sharp, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 31, 9
    )
    _, otsu = cv2.threshold(sharp, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)

    variants = [enlarged_color, enlarged_gray, sharp, adaptive, otsu]
    padded = []
    for image in variants:
        ih, iw = image.shape[:2]
        pad_x = max(20, int(iw * 0.05))
        pad_y = max(18, int(ih * 0.12))
        value = [255, 255, 255] if len(image.shape) == 3 else 255
        padded.append(cv2.copyMakeBorder(image, pad_y, pad_y, pad_x, pad_x, cv2.BORDER_CONSTANT, value=value))
    return padded


def run_paddle_ocr(crop, lang: str = "vi") -> tuple[str, str]:
    ocr = get_paddle_ocr(lang)
    if ocr is None:
        return "", "paddleocr_not_installed"

    try:
        import cv2
    except ImportError:
        return "", "cv2_not_installed"

    best_text = ""
    best_score = -100000
    had_error = False
    for variant in prepare_ocr_variants(crop):
        with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tmp:
            tmp_path = tmp.name
        try:
            cv2.imwrite(tmp_path, variant)
            raw_result = ocr.predict(tmp_path) if hasattr(ocr, "predict") else ocr.ocr(tmp_path, cls=False)
            text = parse_paddle_result(raw_result)
            score = ocr_text_quality(text)
            if score > best_score:
                best_text = text
                best_score = score
        except Exception as e:
            had_error = True
            import sys
            print(f"[OCR ERROR] {e}", file=sys.stderr)
        finally:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass
    return postprocess_vietnamese_ocr(best_text), "paddleocr_multi" if not had_error or best_text else "paddleocr_error"


def run_easy_ocr(crop, lang: str = "vi") -> tuple[str, str]:
    reader = get_easy_ocr(lang)
    if reader is None:
        return "", "easyocr_not_installed"

    best_text = ""
    best_score = -100000
    had_error = False
    for variant in prepare_ocr_variants(crop):
        try:
            raw = reader.readtext(variant, detail=0, paragraph=True)
            text = normalize_ocr_text(" ".join(str(item) for item in raw if str(item).strip()))
            score = ocr_text_quality(text)
            if score > best_score:
                best_text = text
                best_score = score
        except Exception as e:
            had_error = True
            import sys
            print(f"[EasyOCR ERROR] {e}", file=sys.stderr)
    return postprocess_vietnamese_ocr(best_text), "easyocr_vi" if not had_error or best_text else "easyocr_error"


def parse_easyocr_detail(raw_result) -> tuple[str, float | None, list[dict]]:
    def jsonable_point(value):
        if isinstance(value, np.generic):
            return value.item()
        if isinstance(value, np.ndarray):
            return value.tolist()
        if isinstance(value, (list, tuple)):
            return [jsonable_point(item) for item in value]
        return value

    parts = []
    confidences = []
    boxes = []
    for item in raw_result or []:
        if not isinstance(item, (list, tuple)) or len(item) < 2:
            continue
        box = item[0]
        text = str(item[1] or "").strip()
        confidence = None
        if len(item) >= 3:
            try:
                confidence = float(item[2])
            except (TypeError, ValueError):
                confidence = None
        if text:
            parts.append(text)
        if confidence is not None:
            confidences.append(confidence)
        boxes.append({
            "box": jsonable_point(box),
            "text": text,
            "confidence": confidence,
        })
    avg_confidence = float(sum(confidences) / len(confidences)) if confidences else None
    return normalize_ocr_text(" ".join(parts)), avg_confidence, boxes


def run_easy_ocr_detailed(crop, lang: str = "vi", fast: bool = False) -> dict:
    reader = get_easy_ocr(lang)
    if reader is None:
        return {
            "ok": False,
            "text": "",
            "engine": "easyocr",
            "provider": "easyocr_not_installed",
            "confidence": None,
            "boxes": [],
            "error": "ocr_engine_not_installed",
            "message": "Chưa cài OCR engine",
        }

    best_text = ""
    best_score = -100000
    best_confidence = None
    best_boxes = []
    had_error = False
    variants = prepare_fast_ocr_variants(crop) if fast else prepare_ocr_variants(crop)
    for variant in variants:
        try:
            raw = reader.readtext(variant, detail=1, paragraph=False)
            text, confidence, boxes = parse_easyocr_detail(raw)
            score = ocr_text_quality(text) + int((confidence or 0) * 25)
            if score > best_score:
                best_text = text
                best_score = score
                best_confidence = confidence
                best_boxes = boxes
        except Exception as e:
            had_error = True
            print(f"[EasyOCR DETAIL ERROR] {e}", file=sys.stderr)

    provider = "easyocr" if not had_error or best_text else "easyocr_error"
    text = postprocess_vietnamese_ocr(best_text)
    return {
        "ok": bool(text),
        "text": text,
        "engine": "easyocr",
        "provider": provider,
        "confidence": best_confidence,
        "boxes": best_boxes,
        "error": None if text else "no_text_detected",
        "message": "" if text else "Không đọc được text",
    }


def prepare_fast_ocr_variants(crop):
    try:
        h, w = crop.shape[:2]
    except Exception:
        return [crop]

    fast_crop = crop
    if w > 600:
        scale = 600 / float(w)
        fast_crop = cv2.resize(
            crop,
            (600, max(1, int(round(h * scale)))),
            interpolation=cv2.INTER_AREA,
        )

    h, w = fast_crop.shape[:2]
    if w >= 300 or h >= 300:
        return [fast_crop]
    return prepare_ocr_variants(fast_crop)[:1]


def run_paddle_ocr_fast(crop, lang: str = "vi") -> tuple[str, str]:
    ocr = get_paddle_ocr(lang)
    if ocr is None:
        return "", "paddleocr_not_installed"

    best_text = ""
    best_score = -100000
    had_error = False
    for variant in prepare_fast_ocr_variants(crop):
        with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tmp:
            tmp_path = tmp.name
        try:
            cv2.imwrite(tmp_path, variant)
            raw_result = ocr.predict(tmp_path) if hasattr(ocr, "predict") else ocr.ocr(tmp_path, cls=False)
            text = parse_paddle_result(raw_result)
            score = ocr_text_quality(text)
            if score > best_score:
                best_text = text
                best_score = score
        except Exception as e:
            had_error = True
            import sys
            print(f"[OCR FAST ERROR] {e}", file=sys.stderr)
        finally:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass
    return postprocess_vietnamese_ocr(best_text), "paddleocr_fast" if not had_error or best_text else "paddleocr_fast_error"


def run_easy_ocr_fast(crop, lang: str = "vi") -> tuple[str, str]:
    reader = get_easy_ocr(lang)
    if reader is None:
        return "", "easyocr_not_installed"

    best_text = ""
    best_score = -100000
    had_error = False
    for variant in prepare_fast_ocr_variants(crop):
        try:
            raw = reader.readtext(variant, detail=0, paragraph=True)
            text = normalize_ocr_text(" ".join(str(item) for item in raw if str(item).strip()))
            score = ocr_text_quality(text)
            if score > best_score:
                best_text = text
                best_score = score
        except Exception as e:
            had_error = True
            import sys
            print(f"[EasyOCR FAST ERROR] {e}", file=sys.stderr)
    return postprocess_vietnamese_ocr(best_text), "easyocr_fast" if not had_error or best_text else "easyocr_fast_error"


def run_fast_ocr(crop, lang: str = "vi") -> tuple[str, str]:
    import time

    t0 = time.time()
    provider = "ocr_unavailable"
    try:
        cache_key = "vi_en" if (lang or "vi") == "vi" else (lang or "vi")
        if EASYOCR_CACHE.get(cache_key) is not None:
            text, provider = run_easy_ocr_fast(crop, lang)
            return text, provider
        text, provider = run_paddle_ocr_fast(crop, lang)
        if text or provider not in {"paddleocr_not_installed", "paddleocr_fast_error"}:
            return text, provider
        text, provider = run_easy_ocr_fast(crop, lang)
        return text, provider
    finally:
        try:
            print(f"[OCR timing] crop size: {crop.shape}, provider: {provider}, time: {time.time()-t0:.2f}s")
        except Exception:
            pass


def run_best_ocr(crop, lang: str = "vi") -> tuple[str, str]:
    candidates = [
        run_easy_ocr(crop, lang),
        run_paddle_ocr(crop, lang),
    ]
    best_text = ""
    best_provider = "ocr_unavailable"
    best_score = -100000
    for text, provider in candidates:
        score = ocr_text_quality(text)
        if score > best_score:
            best_text = text
            best_provider = provider
            best_score = score
    return postprocess_vietnamese_ocr(best_text), best_provider


# ── FIX: prepare_ocr_crop — giữ dấu tiếng Việt ───────────────────────────────
def prepare_ocr_crop(crop):
    """
    Preprocessing tối giản — chỉ scale + pad.
    Không binarize, không CLAHE để tránh xoá nét dấu tiếng Việt.
    Model sẽ nhận ảnh grayscale sạch nhất có thể.
    """
    try:
        import cv2
    except ImportError:
        return crop

    if crop is None or crop.size == 0:
        return crop

    # Grayscale
    if len(crop.shape) == 3:
        gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    else:
        gray = crop.copy()

    h, w = gray.shape[:2]

    # Scale lên để nét dấu rõ hơn
    scale = 4 if min(h, w) < 60 else 3
    enlarged = cv2.resize(
        gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC
    )

    # Padding trắng đơn giản
    eh, ew = enlarged.shape[:2]
    pad_x = max(10, int(ew * 0.05))
    pad_y = max(10, int(eh * 0.10))
    padded = cv2.copyMakeBorder(
        enlarged, pad_y, pad_y, pad_x, pad_x,
        cv2.BORDER_CONSTANT, value=255,
    )
    return padded


def is_static_ocr_area(area: dict) -> bool:
    key = strip_vietnamese_accents(str(area.get("key", ""))).lower()
    label = strip_vietnamese_accents(str(area.get("label", ""))).lower()
    text = f"{key} {label}"
    static_terms = (
        "lop",
        "ngay sinh",
        "gioi tinh",
        "dan toc",
        "ton giao",
        "huyen",
        "xa",
        "thi sinh",
        "so bao danh",
        "ho va ten",
    )
    return any(term in text for term in static_terms)


def is_identifier_area(area: dict) -> bool:
    key = strip_vietnamese_accents(str(area.get("key", ""))).lower()
    label = strip_vietnamese_accents(str(area.get("label", ""))).lower()
    text = f"{key} {label}"
    terms = (
        "sbd",
        "so bao danh",
        "cccd",
        "ma de",
        "made",
        "ca thi",
        "cathi",
        "ma ctdt",
        "mactdt",
        "tu chon",
        "tuchon",
        "tieu de",
        "phan",
    )
    return any(term in text for term in terms)


def extract_ocr_and_qr(image_path: Path, areas: list[dict] | None = None, page_dimensions: tuple[int, int] | None = None) -> dict:
    if not image_path.exists():
        return {}

    try:
        import cv2
    except ImportError:
        return {}

    image = cv2.imread(str(image_path))
    if image is None:
        return {}

    img_h, img_w = image.shape[:2]
    max_box_x, max_box_y = img_w, img_h
    for area in (areas if areas is not None else load_ocr_areas()):
        box = area.get("box", []) if isinstance(area, dict) else []
        if isinstance(box, (list, tuple)) and len(box) == 4:
            try:
                max_box_x = max(max_box_x, int(box[2]))
                max_box_y = max(max_box_y, int(box[3]))
            except (TypeError, ValueError):
                pass
    if page_dimensions and page_dimensions[0] > 0 and page_dimensions[1] > 0:
        page_w, page_h = int(page_dimensions[0]), int(page_dimensions[1])
    else:
        page_w, page_h = max_box_x, max_box_y
    scale_x = img_w / max(1, page_w)
    scale_y = img_h / max(1, page_h)
    # ── FIX: Xoá 2 dòng tạo gray nhưng không dùng (bug cũ) ──────────────────
    # gray = cv2.cvtColor(resized, cv2.COLOR_BGR2GRAY)       ← đã xoá
    # gray = cv2.threshold(gray, 0, 255, ...)[1]             ← đã xoá
    # prepare_ocr_crop() sẽ tự xử lý gray + threshold trên từng crop
    # ─────────────────────────────────────────────────────────────────────────

    result = {}
    providers = set()
    for area in (areas if areas is not None else load_ocr_areas()):
        key = area.get("key")
        area_type = area.get("type", "ocr")
        if area_type in ("ocr", "open_question") and is_static_ocr_area(area):
            continue
        box = area.get("box", [])
        if not key or len(box) != 4:
            continue
        x1, y1, x2, y2 = [int(v) for v in box]
        crop_rect = [
            max(0, min(img_w, int(round(x1 * scale_x)))),
            max(0, min(img_h, int(round(y1 * scale_y)))),
            max(0, min(img_w, int(round(x2 * scale_x)))),
            max(0, min(img_h, int(round(y2 * scale_y)))),
        ]
        print(
            "[ocr-extract-crop]",
            {
                "area_key": key,
                "area_type": area_type,
                "area_box": box,
                "page_dimensions": [page_w, page_h],
                "image_size": [img_w, img_h],
                "crop_rect": crop_rect,
            },
        )
        crop = image[crop_rect[1]:crop_rect[3], crop_rect[0]:crop_rect[2]]
        if crop.size == 0:
            continue

        if area_type in ("ocr", "open_question"):
            text, provider = run_best_ocr(crop, area.get("lang", "vi"))
            text = clean_area_ocr_text(area, text)
            result[key] = text
            providers.add(provider)
        elif area_type == "qr":
            qr_text, provider = decode_qr(crop, debug_name=str(key))
            result[key] = qr_text
            if qr_text and not result.get("qr_data"):
                result["qr_data"] = qr_text
            providers.add(provider)

    qr_text, provider = decode_qr(image, debug_name="full_page", save_debug=False)
    if qr_text or "qr_data" not in result:
        result["qr_data"] = qr_text
    providers.add(provider)

    if providers:
        result["ocr_provider"] = ", ".join(sorted(providers))

    return result


def read_template_image(image_path: Path, target_size=DEFAULT_PAGE_SIZE):
    try:
        import cv2
    except ImportError:
        return None, None

    image = cv2.imread(str(image_path))
    if image is None:
        return None, None

    page_w, page_h = target_size
    return cv2.resize(image, (page_w, page_h)), cv2


def extract_area_value(image_path: Path, area: dict, target_size=DEFAULT_PAGE_SIZE, fast: bool = False) -> dict:
    resized, cv2 = read_template_image(image_path, target_size)
    if resized is None:
        return {"text": "", "provider": "image_read_error"}

    key = area.get("key", "ocr_test")
    area_type = area.get("type", "ocr")
    box = area.get("box", [])
    if len(box) != 4:
        return {"key": key, "text": "", "provider": "invalid_box"}

    page_w, page_h = target_size
    x1, y1, x2, y2 = [int(v) for v in box]
    crop_rect = [max(0, x1), max(0, y1), min(page_w, x2), min(page_h, y2)]
    print(
        "[ocr-test]",
        {
            "area_key": key,
            "area_box": box,
            "target_size": [page_w, page_h],
            "crop_rect": crop_rect,
            "resized_shape": [resized.shape[1], resized.shape[0]],
        },
    )
    crop = resized[crop_rect[1]:crop_rect[3], crop_rect[0]:crop_rect[2]]
    if crop.size == 0:
        return {"key": key, "text": "", "provider": "empty_crop"}

    if area_type in ("ocr", "open_question"):
        prepared = prepare_ocr_variants(crop)[0]
        ocr_result = run_easy_ocr_detailed(crop, area.get("lang", "vi"), fast=fast)
        if not ocr_result.get("text") and ocr_result.get("provider") == "easyocr_not_installed":
            text, provider = run_fast_ocr(crop, area.get("lang", "vi")) if fast else run_best_ocr(crop, area.get("lang", "vi"))
            ocr_result = {
                "ok": bool(text),
                "text": text,
                "engine": "paddleocr" if str(provider).startswith("paddle") else "easyocr",
                "provider": provider,
                "confidence": None,
                "boxes": [],
                "error": "ocr_engine_not_installed" if provider in {"easyocr_not_installed", "paddleocr_not_installed", "ocr_unavailable"} else None,
                "message": "Chưa cài OCR engine" if provider in {"easyocr_not_installed", "paddleocr_not_installed", "ocr_unavailable"} else "",
            }
        text = clean_area_ocr_text(area, ocr_result.get("text", ""))
        ocr_result["text"] = text
        ocr_result["ok"] = bool(text)
        return {
            "key": key,
            "text": text,
            "ok": bool(text),
            "engine": ocr_result.get("engine", "easyocr"),
            "provider": ocr_result.get("provider", "easyocr"),
            "confidence": ocr_result.get("confidence"),
            "boxes": ocr_result.get("boxes", []),
            "error": ocr_result.get("error"),
            "message": ocr_result.get("message", ""),
            "crop_image": image_to_base64(prepared),
            "raw_crop_image": image_to_base64(crop),
            "debug": {
                "area_key": key,
                "area_box": box,
                "target_width": page_w,
                "target_height": page_h,
                "crop_rect": crop_rect,
                "resized_width": resized.shape[1],
                "resized_height": resized.shape[0],
            },
        }

    if area_type == "qr":
        qr_text, provider = decode_qr(crop, debug_name=str(key))
        return {
            "key": key,
            "text": qr_text,
            "ok": bool(qr_text),
            "engine": provider,
            "provider": provider,
            "confidence": None,
            "boxes": [],
            "crop_image": image_to_base64(crop),
            "debug": {
                "area_key": key,
                "area_box": box,
                "target_width": page_w,
                "target_height": page_h,
                "crop_rect": crop_rect,
                "resized_width": resized.shape[1],
                "resized_height": resized.shape[0],
            },
        }

    return {"key": key, "text": "", "provider": "unsupported_area_type"}


def write_scored_files(csv_path: Path, fieldnames: list[str], rows: list[dict]):
    with open(csv_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)

    try:
        import openpyxl
        from openpyxl.styles import Font, PatternFill, Alignment

        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Kết quả chấm"

        header_fill = PatternFill("solid", fgColor="1F4E79")
        header_font = Font(bold=True, color="FFFFFF", size=11)

        ws.append(fieldnames)
        for cell in ws[1]:
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = Alignment(horizontal="center")

        for row in rows:
            ws.append([row.get(f, "") for f in fieldnames])

        wb.save(csv_path.with_suffix(".xlsx"))
    except ImportError:
        pass


def read_csv_dicts(csv_path: Path) -> tuple[list[str], list[dict]]:
    if not csv_path.exists():
        return [], []
    with open(csv_path, newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        return reader.fieldnames or [], list(reader)


def normalize_answer_key_payload(key_data: dict) -> dict:
    normalized_answers = {}
    for k, v in (key_data.get("answers") or {}).items():
        nk = re.sub(r'(\d+)$', lambda m: str(int(m.group(1))), k.lower())
        normalized_answers[nk] = str(v).strip().upper()
    return normalized_answers


def job_meta_path(job_dir: Path) -> Path:
    return job_dir / "job.json"


def corrections_path(job_dir: Path) -> Path:
    return job_dir / "manual_corrections.json"


def auto_scored_path(job_dir: Path) -> Path:
    return job_dir / "auto_scored.csv"


def ensure_auto_scored_snapshot(job_dir: Path):
    src = job_dir / "scored.csv"
    dest = auto_scored_path(job_dir)
    if src.exists() and not dest.exists():
        shutil.copy(src, dest)


def row_image_urls(job_id: str, file_id: str) -> dict:
    safe_job_id = Path(str(job_id or "")).name
    safe_file_id = Path(str(file_id or "")).name
    if not safe_job_id or not safe_file_id:
        return {
            "original_image_url": "",
            "checked_image_url": "",
            "original_image_exists": False,
            "checked_image_exists": False,
        }

    original_path = WORK_DIR / safe_job_id / "inputs" / "vju_omr" / safe_file_id
    checked_path = WORK_DIR / safe_job_id / "outputs" / "CheckedOMRs" / safe_file_id
    return {
        "original_image_url": f"/jobs/{safe_job_id}/original-images/{safe_file_id}",
        "checked_image_url": f"/jobs/{safe_job_id}/images/{safe_file_id}",
        "original_image_exists": original_path.exists() and original_path.is_file(),
        "checked_image_exists": checked_path.exists() and checked_path.is_file(),
        "original_image_path": str(original_path),
        "checked_image_path": str(checked_path),
    }


INFO_FIELD_LABELS = {
    "cccd": "CCCD",
    "sbd": "SBD",
    "sobaodanh": "SBD",
    "made": "Mã đề",
    "ma_de": "Mã đề",
    "cathi": "Ca thi",
    "ca_thi": "Ca thi",
    "mactdt": "Mã CTĐT",
    "tuchon": "Tự chọn",
    "tu_chon": "Tự chọn",
}


def info_label_for_block(block_name: str, first_key: str = "") -> str:
    raw = str(block_name or first_key or "").strip()
    compact = re.sub(r"[^a-z0-9]+", "", raw.lower())
    for key, label in INFO_FIELD_LABELS.items():
        if compact == re.sub(r"[^a-z0-9]+", "", key.lower()) or compact.startswith(re.sub(r"[^a-z0-9]+", "", key.lower())):
            return label
    prefix = re.sub(r"\d+$", "", str(first_key or "").strip().lower())
    if prefix in INFO_FIELD_LABELS:
        return INFO_FIELD_LABELS[prefix]
    return raw or prefix or "Thông tin"


def template_info_fields(job_dir: Path, answer_sections: dict) -> list[dict]:
    template = load_json_file(job_dir / "inputs" / "vju_omr" / "template.json", {})
    answer_keys = {
        norm_key(str(field))
        for fields in (answer_sections or {}).values()
        for field in (fields or [])
    }
    info_fields = []
    for block_name, block in (template.get("fieldBlocks") or {}).items():
        field_type = str(block.get("fieldType") or "")
        if field_type != "QTYPE_INT":
            continue
        keys = []
        for label in block.get("fieldLabels") or []:
            keys.extend(expand_field_label(str(label)))
        keys = [norm_key(key) for key in keys if norm_key(key)]
        if not keys or any(key in answer_keys for key in keys):
            continue
        info_fields.append({
            "label": info_label_for_block(block_name, keys[0]),
            "blockName": block_name,
            "fieldType": field_type,
            "keys": keys,
        })
    return info_fields


def job_template_context(job_id: str) -> dict:
    safe_job_id = Path(str(job_id or "")).name
    if not safe_job_id:
        return {}
    job_dir = WORK_DIR / safe_job_id
    job_meta = load_json_file(job_meta_path(job_dir), {})
    answer_key = load_json_file(job_dir / "answer_key.json", {})
    answer_sections = answer_key.get("answerSections") or {}
    return {
        "templateMode": job_meta.get("template_mode") or job_meta.get("templateMode") or "",
        "customFormId": job_meta.get("custom_form_id") or job_meta.get("customFormId") or "",
        "answerSections": answer_sections,
        "answers": answer_key.get("answers") or {},
        "scoring": answer_key.get("scoring") or {},
        "infoFields": template_info_fields(job_dir, answer_sections),
    }


def row_with_checked_image(row: dict, job_id: str | None = None) -> dict:
    response_row = dict(row)
    if job_id and not response_row.get("job_id"):
        response_row["job_id"] = job_id
    response_row.update(row_image_urls(response_row.get("job_id", "") or job_id or "", response_row.get("file_id", "")))
    response_row["checked_image"] = read_image_as_base64(response_row.get("output_path", ""))
    return response_row


def remove_file_from_scored_csv(job_id: str, file_id: str) -> bool:
    safe_job_id = Path(str(job_id or "")).name
    safe_file_id = Path(str(file_id or "")).name
    if not safe_job_id or not safe_file_id:
        return False
    csv_path = WORK_DIR / safe_job_id / "scored.csv"
    if not csv_path.exists():
        return False
    with open(csv_path, newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        fieldnames = reader.fieldnames or []
        rows = list(reader)
    kept = [row for row in rows if Path(str(row.get("file_id") or "")).name != safe_file_id]
    if len(kept) == len(rows):
        return False
    write_scored_files(csv_path, fieldnames, kept)
    return True


def load_job_corrections(job_dir: Path) -> dict:
    return load_json_file(corrections_path(job_dir), {})


def save_job_corrections(job_dir: Path, corrections: dict):
    save_json_file(corrections_path(job_dir), corrections)


def find_row_by_file_id(rows: list[dict], file_id: str) -> dict | None:
    if not file_id:
        return None
    for row in rows:
        if row.get("file_id") == file_id:
            return row
    return None


def load_known_upload_hashes() -> dict:
    known = {}
    for hash_path in WORK_DIR.glob("*/upload_hashes.json"):
        job_id = hash_path.parent.name
        data = load_json_file(hash_path, {})
        for item in data.get("files") or []:
            sha = str(item.get("sha256") or "").strip()
            if not sha:
                continue
            known.setdefault(sha, {
                "job_id": job_id,
                "name": item.get("name") or "",
            })
    return known


def remove_existing_upload_hash_records(file_hash: str, user_id: str | None = None):
    def matches_upload_name(file_id: str, upload_names: set[str]) -> bool:
        if file_id in upload_names:
            return True
        for upload_name in upload_names:
            stem = Path(upload_name).stem
            if stem and (file_id.startswith(f"{stem}_page") or file_id.startswith(f"{stem}-page")):
                return True
        return False

    for hash_path in WORK_DIR.glob("*/upload_hashes.json"):
        job_dir = hash_path.parent
        data = load_json_file(hash_path, {})
        if user_id and data.get("user_id") != user_id:
            continue
        files = data.get("files") or []
        matched = [item for item in files if str(item.get("sha256") or "") == file_hash]
        if not matched:
            continue

        matched_names = {Path(str(item.get("name") or "")).name for item in matched if item.get("name")}
        for csv_path in [job_dir / "scored.csv", auto_scored_path(job_dir)]:
            fieldnames, rows = read_csv_dicts(csv_path)
            if not fieldnames:
                continue
            kept_rows = []
            removed_file_ids = []
            for row in rows:
                file_id = Path(str(row.get("file_id") or "")).name
                if matches_upload_name(file_id, matched_names):
                    removed_file_ids.append(file_id)
                    continue
                kept_rows.append(row)
            if len(kept_rows) != len(rows):
                write_scored_files(csv_path, fieldnames, kept_rows)
                corrections = load_job_corrections(job_dir)
                for file_id in removed_file_ids:
                    corrections.pop(file_id, None)
                    for folder in [
                        job_dir / "outputs" / "CheckedOMRs",
                        job_dir / "inputs" / "vju_omr",
                    ]:
                        path = folder / file_id
                        if path.exists() and path.is_file():
                            path.unlink()
                save_job_corrections(job_dir, corrections)

        data["files"] = [item for item in files if str(item.get("sha256") or "") != file_hash]
        data["updated_at"] = now_iso()
        save_json_file(hash_path, data)


def read_job_payload(job_id: str) -> dict:
    if Path(job_id).name != job_id:
        raise HTTPException(400, "Job id không hợp lệ")
    job_dir = WORK_DIR / job_id
    csv_path = job_dir / "scored.csv"
    key_path = job_dir / "answer_key.json"
    if not csv_path.exists():
        raise HTTPException(404, "Không tìm thấy kết quả chấm")

    _, rows = read_csv_dicts(csv_path)
    saved_corrections = load_job_corrections(job_dir)
    display_rows = []
    for index, row in enumerate(rows):
        row["job_id"] = job_id
        display_row = row_with_checked_image(row, job_id)
        display_row["manual_corrections"] = saved_corrections.get(row.get("file_id", "") or str(index), {})
        display_rows.append(display_row)
    key_data = load_json_file(key_path, {}) if key_path.exists() else {}
    meta = load_json_file(job_meta_path(job_dir), {})
    return {
        "job_id": job_id,
        "count": len(display_rows),
        "rows": display_rows,
        "answers": normalize_answer_key_payload(key_data),
        "answerSections": key_data.get("answerSections"),
        "scoring": key_data.get("scoring"),
        "templateMode": meta.get("template_mode") or meta.get("templateMode") or "vju",
        "customFormId": meta.get("custom_form_id") or "default",
        "templateLabel": meta.get("template_label") or ("Mẫu phiếu VJU" if (meta.get("template_mode") or "vju") == "vju" else "Mẫu phiếu khác"),
        "manual_corrections": saved_corrections,
        "created_at": meta.get("created_at"),
        "updated_at": meta.get("updated_at"),
    }


@app.post("/grade")
async def grade_papers(
    images: list[UploadFile] = File(...),
    answer_key: str = Form(...),
    template_mode: str = Form("vju"),
    custom_form_id: str = Form("default"),
    exam_id: str = Form(""),
    debug: bool = Form(False),
    force_regrade: bool = Form(False),
    user: dict = Depends(get_current_user),
):
    exam_id = str(exam_id or "").strip()
    if not exam_id:
        raise HTTPException(400, "Vui lòng chọn kỳ thi trước khi chấm")
    db_exam_or_404(exam_id, user)

    job_id  = uuid.uuid4().hex[:8]
    job_dir = WORK_DIR / job_id
    input_dir  = job_dir / "inputs" / "vju_omr"
    output_dir = job_dir / "outputs"
    input_dir.mkdir(parents=True)
    output_dir.mkdir(parents=True)

    try:
        # 1. Lưu ảnh upload
        saved_inputs = []
        seen_upload_hashes = {}
        duplicate_in_batch = []
        already_graded = []
        pending_uploads = []
        for img in images:
            data = await img.read()
            file_hash = hashlib.sha256(data).hexdigest()
            filename = Path(img.filename or "input").name
            if file_hash in seen_upload_hashes:
                duplicate_in_batch.append({
                    "name": filename,
                    "sha256": file_hash,
                    "duplicate_of": seen_upload_hashes[file_hash],
                    "reason": "duplicate_in_batch",
                })
                continue
            seen_upload_hashes[file_hash] = filename
            existing_for_exam = db_service.find_uploaded_by_hash(exam_id, file_hash, user["id"])
            if existing_for_exam:
                duplicate = existing_for_exam[0]
                already_graded.append({
                    "name": filename,
                    "sha256": file_hash,
                    "old_name": duplicate.get("file_name") or "",
                    "job_id": duplicate.get("job_id"),
                    "reason": "already_graded",
                })
                if not force_regrade:
                    continue
            pending_uploads.append((img, data, file_hash, filename))

        if already_graded and not force_regrade:
            return JSONResponse(
                status_code=409,
                content={
                    "status": "already_graded",
                    "message": "Các file này đã chấm trong kỳ thi này",
                    "already_graded": already_graded,
                    "duplicate_in_batch": duplicate_in_batch,
                },
            )

        if force_regrade:
            for item in already_graded:
                db_service.remove_uploaded_hash_for_exam(exam_id, item["sha256"], user["id"])
                remove_existing_upload_hash_records(item["sha256"], user_id=user["id"])

        for img, data, file_hash, filename in pending_uploads:
            saved_inputs.extend(save_upload_as_images(img, input_dir, data=data))
        if not saved_inputs:
            duplicate_names = ", ".join(item["name"] for item in duplicate_in_batch)
            detail = "File bị trùng" if duplicate_names else "Không có ảnh/PDF hợp lệ để chấm"
            if duplicate_names:
                detail += f": {duplicate_names}"
            return JSONResponse(
                status_code=400,
                content={
                    "detail": detail,
                    "duplicate_in_batch": duplicate_in_batch,
                    "already_graded": already_graded,
                },
            )
        save_json_file(job_dir / "upload_hashes.json", {
            "user_id": user["id"],
            "created_at": now_iso(),
            "files": [{"name": name, "sha256": sha} for sha, name in seen_upload_hashes.items()],
            "duplicate_in_batch": duplicate_in_batch,
            "already_graded_replaced": already_graded if force_regrade else [],
        })
        input_sizes_before = {}
        for img_path in saved_inputs:
            img_before = cv2.imread(str(img_path))
            input_sizes_before[img_path.name] = None if img_before is None else [
                int(img_before.shape[1]),
                int(img_before.shape[0]),
            ]

        # 2. Copy template, config, marker
        selected_template = OMR_CORE / "template.json"
        selected_config = OMR_CORE / "config.json"
        custom_debug_requested = (
            bool_from_payload(debug, False)
            or os.environ.get("DEBUG_CUSTOM_OMR", "").strip().lower() in {"1", "true", "yes", "on"}
        )
        custom_debug_enabled = template_mode == "custom"
        custom_alignment_by_file = {}
        selected_template_data = None
        custom_use_markers = False
        custom_areas = []
        runtime_page_dimensions = None
        runtime_homography_matrix = None
        homography_template_source = None
        homography_areas_source = None
        alignment_status = None
        alignment_warning = ""
        custom_response_warnings = []
        if template_mode == "custom":
            print("[CUSTOM_GRADE] template_mode=", template_mode)
            print("[CUSTOM_GRADE] custom_form_id=", custom_form_id)
            print("[CUSTOM_GRADE] DEBUG_CUSTOM_OMR=", os.getenv("DEBUG_CUSTOM_OMR"))
            print("[CUSTOM_GRADE] debug_requested=", custom_debug_requested)
            print("[CUSTOM_GRADE] debug_enabled=", custom_debug_enabled)
            print("[CUSTOM_GRADE] job_dir=", job_dir)
            print("[CUSTOM_GRADE] output_dir=", output_dir)
            form_id = safe_form_id(custom_form_id)
            candidate = CUSTOM_FORMS / f"{form_id}.template.json"
            custom_config_path = CUSTOM_FORMS / f"{form_id}.config.json"
            calib_path = CUSTOM_FORMS / f"{form_id}.calibration.json"
            meta_path = CUSTOM_FORMS / f"{form_id}.meta.json"
            custom_areas_path = CUSTOM_FORMS / f"{form_id}.areas.json"
            meta_data = {}
            calib_data = None
            calibration_target_size = None
            anchor_pts = None
            if meta_path.exists():
                try:
                    meta_data = json.loads(meta_path.read_text(encoding="utf-8"))
                    custom_use_markers = bool(
                        meta_data.get("useCropOnMarkers")
                        or meta_data.get("use_crop_on_markers")
                    )
                except Exception:
                    custom_use_markers = False
            if calib_path.exists():
                custom_use_markers = False
                try:
                    calib_data = json.loads(calib_path.read_text())
                    calibration_target_size = get_target_size(calib_data)
                    anchor_pts = calib_data.get("anchor_points")
                except Exception as calib_read_err:
                    print(f"[grade] Calibration read failed: {calib_read_err}")
                    calib_data = None
                    calibration_target_size = None
                    anchor_pts = None
            if not candidate.exists():
                raise HTTPException(404, f"Không tìm thấy mẫu phiếu khác: {form_id}")
            selected_template = candidate
            if custom_config_path.exists():
                selected_config = custom_config_path
            try:
                selected_template_data = json.loads(selected_template.read_text(encoding="utf-8"))
            except Exception as e:
                raise HTTPException(400, f"Template custom không đọc được: {e}")
            config_data_for_debug = {}
            try:
                config_data_for_debug = json.loads(selected_config.read_text(encoding="utf-8"))
            except Exception as config_debug_err:
                print(f"[grade-debug-custom] cannot read config for debug: {config_debug_err}")
            def has_crop_on_markers_preprocessor(data):
                pre_processors = (data or {}).get("preProcessors") or (data or {}).get("preprocessors") or []
                if not isinstance(pre_processors, list):
                    return False
                for processor in pre_processors:
                    if isinstance(processor, dict) and processor.get("name") == "CropOnMarkers":
                        return True
                    if isinstance(processor, str) and processor == "CropOnMarkers":
                        return True
                return False

            meta_has_markers = bool(
                meta_data.get("useCropOnMarkers")
                or meta_data.get("use_crop_on_markers")
                or meta_data.get("use_markers")
            )
            template_has_markers = has_crop_on_markers_preprocessor(selected_template_data)
            config_has_markers = has_crop_on_markers_preprocessor(config_data_for_debug)
            has_markers_alignment = bool(custom_use_markers or meta_has_markers or template_has_markers or config_has_markers)
            has_calibration_alignment = calib_path.exists()
            custom_use_markers = has_markers_alignment
            if has_markers_alignment and has_calibration_alignment:
                alignment_status = "markers"
                print(
                    f"[CUSTOM_ALIGNMENT] form_id={form_id} markers and calibration present; "
                    "alignment_status=markers (markers preferred)"
                )
            elif has_markers_alignment:
                alignment_status = "markers"
            elif has_calibration_alignment:
                alignment_status = "calibration"
            else:
                alignment_status = "no_alignment"
                alignment_warning = (
                    "Custom form has no markers/calibration; images are only resized, "
                    "so perspective/skew may cause wrong detection."
                )
                custom_response_warnings.append(alignment_warning)
                print(f"[CUSTOM_ALIGNMENT][WARN] form_id={form_id} no markers/calibration")
            print(
                "[grade-debug-custom]",
                {
                    "form_id": form_id,
                    "template_pageDimensions": selected_template_data.get("pageDimensions"),
                    "config_processing_size": [
                        (config_data_for_debug.get("dimensions") or {}).get("processing_width"),
                        (config_data_for_debug.get("dimensions") or {}).get("processing_height"),
                    ],
                    "config_display_size": [
                        (config_data_for_debug.get("dimensions") or {}).get("display_width"),
                        (config_data_for_debug.get("dimensions") or {}).get("display_height"),
                    ],
                    "template_path": str(selected_template),
                    "config_path": str(selected_config),
                },
            )
            if not custom_use_markers:
                selected_template_data = template_without_crop_on_markers(selected_template_data)
            if not selected_template_data.get("fieldBlocks"):
                raise HTTPException(400, f"Mẫu phiếu '{form_id}' không có fieldBlocks. Hãy cấu hình vùng trong Form Builder.")
            if custom_areas_path.exists():
                try:
                    loaded_custom_areas = json.loads(custom_areas_path.read_text(encoding="utf-8"))
                    custom_areas = loaded_custom_areas if isinstance(loaded_custom_areas, list) else []
                except Exception:
                    custom_areas = []
            homography_template_source = copy.deepcopy(selected_template_data)
            homography_areas_source = copy.deepcopy(custom_areas)
            for img_p in saved_inputs:
                custom_alignment_by_file[img_p.name] = {
                    "method": "crop_on_markers" if custom_use_markers else "fallback_resize",
                    "success": True,
                    "fallback_reason": "" if custom_use_markers else "no custom calibration anchors",
                }
            if calibration_target_size:
                first_before = None
                field_blocks_before = selected_template_data.get("fieldBlocks") or {}
                if field_blocks_before:
                    first_key_before = next(iter(field_blocks_before))
                    first_before = {first_key_before: field_blocks_before.get(first_key_before)}
                builder_width, builder_height, builder_source = _builder_size_from_data(
                    meta_data,
                    custom_areas,
                    selected_template_data,
                )
                target_width, target_height = calibration_target_size
                selected_template_data, scale_info = scale_template_to_target(
                    selected_template_data,
                    target_width,
                    target_height,
                    builder_width=builder_width,
                    builder_height=builder_height,
                )
                first_after = None
                field_blocks_after = selected_template_data.get("fieldBlocks") or {}
                if field_blocks_after:
                    first_key_after = next(iter(field_blocks_after))
                    first_after = {first_key_after: field_blocks_after.get(first_key_after)}
                print(f"[custom-scale] original pageDimensions: {scale_info['original_page_dimensions']}")
                print(f"[custom-scale] calibration target_size: {scale_info['target_size']}")
                print(f"[custom-scale] builder size: {scale_info['builder_size']} source={builder_source}")
                print(f"[custom-scale] scale_x/scale_y: {scale_info['scale_x']:.8f}/{scale_info['scale_y']:.8f}")
                print(f"[custom-scale] scaled pageDimensions: {scale_info['scaled_page_dimensions']}")
                print(f"[custom-scale] first fieldBlock before: {first_before}")
                print(f"[custom-scale] first fieldBlock after: {first_after}")
                runtime_page_dimensions = (target_width, target_height)
                if custom_areas:
                    first_area_before = copy.deepcopy(custom_areas[0])
                    custom_areas, area_scale_info = scale_areas_to_target(
                        custom_areas,
                        target_width,
                        target_height,
                        builder_width=builder_width,
                        builder_height=builder_height,
                    )
                    first_area_after = custom_areas[0] if custom_areas else None
                    print(f"[custom-area-scale] original page_dimensions: {area_scale_info['original_page_dimensions']}")
                    print(f"[custom-area-scale] runtime page_dimensions: {area_scale_info['runtime_page_dimensions']}")
                    print(f"[custom-area-scale] first area before: {first_area_before}")
                    print(f"[custom-area-scale] first area after: {first_area_after}")
            print(f"[grade] Using custom template: {selected_template}")
            print(f"[grade] Using custom config: {selected_config}")
            
            # --- Tích hợp Warp Perspective nếu có Calibration ---
            if calib_path.exists() and calib_data:
                try:
                    target_size = calibration_target_size or get_target_size(calib_data)
                    if anchor_pts and len(anchor_pts) == 4:
                        print(f"[grade] Applying Warp Perspective for {len(saved_inputs)} images using anchors from {form_id}")
                        print(
                            "[grade-debug-custom-calibration]",
                            {
                                "form_id": form_id,
                                "target_size": list(target_size),
                                "anchor_points": anchor_pts,
                            },
                        )
                        for img_p in saved_inputs:
                            before_img = cv2.imread(str(img_p))
                            before_size = None if before_img is None else [int(before_img.shape[1]), int(before_img.shape[0])]
                            warped_img, warp_matrix = warp_image_with_anchor(
                                img_p,
                                anchor_pts,
                                target_size=target_size,
                                return_matrix=True,
                            )
                            if runtime_homography_matrix is None and warp_matrix is not None:
                                runtime_homography_matrix = warp_matrix
                            after_size = None if warped_img is None else [int(warped_img.shape[1]), int(warped_img.shape[0])]
                            custom_alignment_by_file[img_p.name] = {
                                "method": "manual_anchor_warp",
                                "success": warped_img is not None,
                                "fallback_reason": "" if warped_img is not None else "warp returned empty image",
                            }
                            if warped_img is not None:
                                cv2.imwrite(str(WORK_DIR / "debug_warped.jpg"), warped_img)
                            print(
                                "[grade-debug-custom-warp]",
                                {
                                    "file": str(img_p),
                                    "before_size": before_size,
                                    "after_size": after_size,
                                    "debug_warped": str(WORK_DIR / "debug_warped.jpg"),
                                    "has_matrix": warp_matrix is not None,
                                },
                            )
                        if len(saved_inputs) > 1:
                            print(
                                "[custom-homography] multi-image warning: current patch assumes same calibration geometry for all images; using first image matrix for runtime template/areas"
                            )
                except Exception as calib_err:
                    print(f"[grade] Calibration warp failed: {calib_err}")
                    for img_p in saved_inputs:
                        custom_alignment_by_file[img_p.name] = {
                            "method": "fallback_resize",
                            "success": True,
                            "fallback_reason": f"manual calibration warp failed: {calib_err}",
                        }
            if calibration_target_size:
                target_width, target_height = calibration_target_size
                first_fb_before = None
                first_fb_after = None
                first_area_before = copy.deepcopy((homography_areas_source or [None])[0]) if homography_areas_source else None
                first_area_after = None
                source_blocks = (homography_template_source or {}).get("fieldBlocks") or {}
                if source_blocks:
                    first_key = next(iter(source_blocks))
                    first_fb_before = {first_key: source_blocks.get(first_key)}
                print(f"[custom-homography] using matrix {runtime_homography_matrix is not None}")
                print(f"[custom-homography] target_size {[target_width, target_height]}")
                if runtime_homography_matrix is not None:
                    custom_areas = transform_runtime_areas_by_homography(
                        homography_areas_source or custom_areas,
                        runtime_homography_matrix,
                    )
                    selected_template_data = transform_template_to_target_by_homography(
                        homography_template_source or selected_template_data,
                        runtime_homography_matrix,
                        target_width,
                        target_height,
                        transformed_areas=custom_areas,
                    )
                    runtime_page_dimensions = (target_width, target_height)
                    first_area_after = custom_areas[0] if custom_areas else None
                    after_blocks = selected_template_data.get("fieldBlocks") or {}
                    if after_blocks:
                        first_key_after = next(iter(after_blocks))
                        first_fb_after = {first_key_after: after_blocks.get(first_key_after)}
                else:
                    after_blocks = selected_template_data.get("fieldBlocks") or {}
                    if after_blocks:
                        first_key_after = next(iter(after_blocks))
                        first_fb_after = {first_key_after: after_blocks.get(first_key_after)}
                    first_area_after = custom_areas[0] if custom_areas else None
                print(f"[custom-homography] first fieldBlock before: {first_fb_before}")
                print(f"[custom-homography] first fieldBlock after: {first_fb_after}")
                print(f"[custom-homography] first area before: {first_area_before}")
                print(f"[custom-homography] first area after: {first_area_after}")
        else:
            print(f"[grade] Using default VJU template: {selected_template}")
        shutil.copy(selected_config, input_dir / "config.json")
        marker_src = OMR_CORE / "omr_marker.jpg"
        if marker_src.exists():
            shutil.copy(marker_src, input_dir / "omr_marker.jpg")
        if template_mode == "custom" and selected_template_data:
            job_template_path = input_dir / "template.json"
            job_template_path.write_text(
                json.dumps(selected_template_data, indent=2, ensure_ascii=False),
                encoding="utf-8",
            )
            print(f"[custom-scale] final job template path: {job_template_path}")
            print(f"[custom-scale] final preProcessors: {selected_template_data.get('preProcessors')}")
        else:
            shutil.copy(selected_template, input_dir / "template.json")
        if template_mode == "custom" and selected_template_data and saved_inputs:
            try:
                overlay_source = cv2.imread(str(saved_inputs[0]))
                if custom_use_markers:
                    normalized_overlay, _ = normalize_image_with_markers(
                        overlay_source,
                        target_size=tuple(selected_template_data.get("pageDimensions") or DEFAULT_PAGE_SIZE),
                        file_path=str(saved_inputs[0]),
                    )
                    overlay_source = normalized_overlay if normalized_overlay is not None else overlay_source
                draw_template_debug_overlay(
                    overlay_source,
                    selected_template_data,
                    job_dir / "debug_template_overlay.jpg",
                )
                print(f"[grade] Saved custom template overlay: {job_dir / 'debug_template_overlay.jpg'}")
            except Exception as overlay_err:
                print(f"[grade] debug_template_overlay failed: {overlay_err}", file=sys.stderr)

        # 3. Parse answer_key
        try:
            key_data = json.loads(answer_key)
        except json.JSONDecodeError:
            raise HTTPException(400, "answer_key không hợp lệ JSON")
        key_path = job_dir / "answer_key.json"
        key_path.write_text(json.dumps(key_data, ensure_ascii=False, indent=2))

        # 4. Patch config
        config_path = input_dir / "config.json"
        original_level = patch_config_no_display(config_path)

        # 5. Chạy OMRChecker
        env = os.environ.copy()
        env["PYTHONPATH"] = str(BASE_DIR)
        result = subprocess.run(
            [sys.executable, str(MAIN_PY),
             "--inputDir", str(input_dir),
             "--outputDir", str(output_dir)],
            cwd=str(BASE_DIR),
            env=env,
            capture_output=True, text=True
        )
        restore_config(config_path, original_level)

        print(f"[grade] OMRChecker output:\n{result.stdout}")
        if result.stderr:
            print(f"[grade] OMRChecker errors:\n{result.stderr}")

        if result.returncode != 0:
            raise HTTPException(500, f"OMRChecker lỗi:\n{result.stderr}")

        # 6. Tìm CSV output
        csv_files = sorted(glob.glob(str(output_dir / "**" / "Results_*.csv"), recursive=True))
        if not csv_files:
            raise HTTPException(500, "Không tìm thấy CSV output")
        latest_csv = csv_files[-1]
        print(f"[grade] Found OMRChecker CSV: {latest_csv}")

        with open(latest_csv, encoding="utf-8") as f:
            reader = csv.DictReader(f)
            first_row = next(reader, None)
            if first_row:
                print(f"[grade] OMRChecker First Row: { {k: v for k, v in list(first_row.items())[:5]} } ...")
            else:
                print("[grade] OMRChecker CSV is EMPTY!")
                error_files = sorted(glob.glob(str(output_dir / "**" / "ErrorFiles.csv"), recursive=True))
                error_hint = ""
                if error_files:
                    with open(error_files[-1], encoding="utf-8") as ef:
                        error_reader = csv.DictReader(ef)
                        error_row = next(error_reader, None)
                        if error_row:
                            error_hint = f" File bị đưa vào Manual/ErrorFiles: {error_row.get('file_id', '')}."
                            print(f"[grade] OMRChecker ErrorFiles first row: { {k: v for k, v in list(error_row.items())[:5]} } ...")
                raise HTTPException(
                    500,
                    "OMRChecker không tạo dòng dữ liệu trong Results CSV. "
                    "Thường do marker normalization/CropOnMarkers fail hoặc ảnh bị chuyển sang Manual/ErrorFiles."
                    + error_hint,
                )

        if custom_debug_enabled:
            try:
                print("[CUSTOM_DEBUG] calling helper")
                written_debug = save_custom_debug_outputs_for_csv(
                    latest_csv=Path(latest_csv),
                    input_dir=input_dir,
                    template_path=input_dir / "template.json",
                    config_path=input_dir / "config.json",
                    output_dir=job_dir / "debug",
                    answer_key_data=key_data,
                    image_sizes_before=input_sizes_before,
                    alignment_by_file=custom_alignment_by_file,
                )
                print(
                    "[custom-debug]",
                    {
                        "job_id": job_id,
                        "debug_dir": str(job_dir / "debug"),
                        "files": written_debug,
                    },
                )
            except Exception as e:
                print("[CUSTOM_DEBUG][ERROR]", repr(e))

        grading_csv = latest_csv
        if template_mode == "custom":
            try:
                composite_fields = custom_composite_answer_fields(selected_template_data or {}, custom_areas)
                grading_csv = str(write_custom_composite_results_csv(
                    Path(latest_csv),
                    job_dir / "custom_results_with_composites.csv",
                    composite_fields,
                ))
                if composite_fields:
                    print(
                        "[CUSTOM_COMPOSITE]",
                        {
                            "job_id": job_id,
                            "fields": composite_fields,
                            "grading_csv": grading_csv,
                        },
                    )
            except Exception as composite_err:
                print("[CUSTOM_COMPOSITE][ERROR]", repr(composite_err))
                grading_csv = latest_csv

        # 7. Chạy grade.py
        out_csv  = str(job_dir / "scored.csv")
        result2  = subprocess.run(
            [sys.executable, str(GRADE_PY),
             "--results", grading_csv,
             "--key", str(key_path),
             "--out", out_csv],
            cwd=str(BASE_DIR),
            capture_output=True, text=True
        )
        if result2.returncode != 0:
            raise HTTPException(500, f"grade.py lỗi:\n{result2.stderr}")
        
        print(f"[grade] grade.py output: {result2.stdout}")
        with open(out_csv, encoding="utf-8") as f:
            reader = csv.DictReader(f)
            first_row = next(reader, None)
            if first_row:
                 print(f"[grade] Scored First Row: { {k: v for k, v in list(first_row.items())[:5]} } ...")

        # 8. Đọc CSV → thêm checked_image base64 + OCR/QR
        rows = []
        persisted_rows = []
        with open(out_csv, newline="", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                output_path = row.get("output_path", "")
                original_path = input_dir / row.get("file_id", "")
                row["input_path"] = str(original_path)
                row["output_path"] = output_path
                if custom_areas:
                    row.update(extract_ocr_and_qr(
                        original_path,
                        areas=custom_areas,
                        page_dimensions=runtime_page_dimensions,
                    ))
                persisted_rows.append(dict(row))
                display_row = dict(row)
                display_row["checked_image"] = read_image_as_base64(output_path)
                rows.append(display_row)

        if persisted_rows:
            fieldnames = list(persisted_rows[0].keys())
            write_scored_files(Path(out_csv), fieldnames, persisted_rows)
            ensure_auto_scored_snapshot(job_dir)
            db_service.create_job(
                job_id,
                exam_id,
                status="completed",
                template_type=template_mode,
                total_files=len(rows),
                workdir=str(job_dir),
                user_id=user["id"],
            )
            for _, data, file_hash, filename in pending_uploads:
                db_service.store_uploaded_file(exam_id, job_id, filename, len(data), file_hash, user["id"])
            for idx, row in enumerate(persisted_rows):
                db_service.store_sheet(exam_id=exam_id, job_id=job_id, row_index=idx, row=row, user_id=user["id"])
            save_json_file(job_meta_path(job_dir), {
                "id": job_id,
                "user_id": user["id"],
                "created_at": now_iso(),
                "updated_at": now_iso(),
                "status": "completed",
                "exam_id": exam_id,
                "template_mode": template_mode,
                "custom_form_id": custom_form_id,
                "total_files": len(rows),
            })

        # 9. Normalize answers để trả về frontend
        normalized_answers = normalize_answer_key_payload(key_data)

        linked_exam = None
        clean_exam_id = safe_form_id(exam_id) if exam_id else ""
        if clean_exam_id:
            exams = load_json_file(EXAMS_DB, {})
            exam = exams.get(clean_exam_id)
            if exam:
                exam["graded_count"] = int(exam.get("graded_count") or 0) + len(rows)
                exam["last_job_id"] = job_id
                exam["last_graded_at"] = now_iso()
                graded_jobs = exam.get("graded_jobs") if isinstance(exam.get("graded_jobs"), list) else []
                graded_jobs.append({
                    "job_id": job_id,
                    "graded_at": exam["last_graded_at"],
                    "paper_count": len(rows),
                    "template_mode": template_mode,
                    "custom_form_id": custom_form_id,
                })
                exam["graded_jobs"] = graded_jobs
                exam["updated_at"] = now_iso()
                exams[clean_exam_id] = exam
                save_json_file(EXAMS_DB, exams)
                linked_exam = exam

        response_payload = {
            "job_id":  job_id,
            "count":   len(rows),
            "rows":    rows,
            "answers": normalized_answers,
            "exam_id": exam_id,
            "answerSections": key_data.get("answerSections"),
            "scoring": key_data.get("scoring"),
            "templateMode": template_mode,
            "customFormId": custom_form_id,
            "duplicate_in_batch": duplicate_in_batch,
            "already_graded_replaced": already_graded if force_regrade else [],
        }
        if linked_exam:
            response_payload["exam"] = linked_exam
        if template_mode == "custom":
            response_payload["alignment_status"] = alignment_status
            response_payload["alignment_warning"] = alignment_warning
            response_payload["warnings"] = custom_response_warnings

        return JSONResponse(response_payload)

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(500, str(e))


@app.get("/download/{job_id}")
def download_excel(job_id: str):
    xlsx = WORK_DIR / job_id / "scored.xlsx"
    if not xlsx.exists():
        raise HTTPException(404, "File không tồn tại")
    return FileResponse(
        str(xlsx),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        filename=f"ketqua_{job_id}.xlsx"
    )


@app.get("/download/{job_id}/csv")
def download_csv(job_id: str):
    csv_path = WORK_DIR / job_id / "scored.csv"
    if not csv_path.exists():
        raise HTTPException(404, "File không tồn tại")
    return FileResponse(
        str(csv_path),
        media_type="text/csv; charset=utf-8",
        filename=f"ketqua_{job_id}.csv"
    )


def clean_exam_payload(payload: dict) -> dict:
    cleaned = {
        "name": payload.get("name"),
        "subject_name": payload.get("subject_name"),
        "subject_code": payload.get("subject_code"),
        "semester": payload.get("semester"),
        "academic_year": payload.get("academic_year"),
        "lecturer_title": payload.get("lecturer_title"),
        "lecturer_name": payload.get("lecturer_name"),
        "student_count": payload.get("student_count"),
        "class_name": payload.get("class_name"),
        "faculty": payload.get("faculty"),
        "training_program": payload.get("training_program"),
        "exam_date": payload.get("exam_date"),
        "exam_time": payload.get("exam_time"),
        "room": payload.get("room"),
        "shift": payload.get("shift"),
        "student_list_path": payload.get("student_list_path"),
        "notes": payload.get("notes"),
    }
    text = {key: str(value or "").strip() for key, value in cleaned.items()}
    required_messages = [
        ("name", "Vui lòng nhập tên kỳ thi"),
        ("subject_name", "Vui lòng nhập tên môn học"),
        ("subject_code", "Vui lòng nhập mã môn học"),
        ("semester", "Vui lòng chọn học kỳ"),
        ("faculty", "Vui lòng chọn khoa/viện"),
        ("training_program", "Vui lòng chọn chương trình đào tạo"),
    ]
    for key, message in required_messages:
        if not text.get(key):
            raise ValueError(message)
    if not re.match(r"^20\d{2}/20\d{2}$", text.get("academic_year", "")):
        raise ValueError("Năm học phải có dạng 2025/2026")
    if text.get("student_count"):
        try:
            student_count = int(text["student_count"])
        except ValueError:
            raise ValueError("Sĩ số lớp phải là số nguyên lớn hơn 0")
        if student_count < 1 or str(student_count) != text["student_count"]:
            raise ValueError("Sĩ số lớp phải là số nguyên lớn hơn 0")
        cleaned["student_count"] = student_count
    else:
        cleaned["student_count"] = ""
    return cleaned


@app.get("/api/exams")
def api_list_exams(user: dict = Depends(get_current_user)):
    return {"exams": db_service.list_exams(user["id"])}


@app.post("/api/exams")
def api_create_exam(payload: dict = Body(...), user: dict = Depends(get_current_user)):
    try:
        exam = db_service.save_exam(clean_exam_payload(payload), user_id=user["id"])
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {"exam": exam}


@app.get("/api/exams/{exam_id}")
def api_get_exam(exam_id: str, user: dict = Depends(get_current_user)):
    return {"exam": db_exam_or_404(exam_id, user)}


@app.patch("/api/exams/{exam_id}")
def api_update_exam(exam_id: str, payload: dict = Body(...), user: dict = Depends(get_current_user)):
    db_exam_or_404(exam_id, user)
    try:
        exam = db_service.save_exam(clean_exam_payload(payload), exam_id=exam_id, user_id=user["id"])
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {"exam": exam}


@app.delete("/api/exams/{exam_id}")
def api_delete_exam(exam_id: str, user: dict = Depends(get_current_user)):
    db_exam_or_404(exam_id, user)
    db_service.delete_exam(exam_id, user["id"])
    return {"status": "ok"}


@app.get("/api/exams/{exam_id}/summary")
def api_exam_summary(exam_id: str, user: dict = Depends(get_current_user)):
    db_exam_or_404(exam_id, user)
    return {"summary": db_service.exam_summary(exam_id, user["id"])}


@app.get("/api/exams/{exam_id}/sheets")
def api_exam_sheets(exam_id: str, user: dict = Depends(get_current_user)):
    db_exam_or_404(exam_id, user)
    sheets = []
    for sheet in db_service.list_sheets(exam_id, user["id"]):
        urls = row_image_urls(sheet.get("job_id", ""), sheet.get("file_id", ""))
        template_context = job_template_context(sheet.get("job_id", ""))
        sheet.update({
            "original_image_url": urls["original_image_url"],
            "checked_image_url": urls["checked_image_url"],
            **template_context,
        })
        for result_key in ("auto_result", "corrected_result"):
            result_obj = sheet.get(result_key)
            if result_key == "corrected_result" and not result_obj:
                continue
            if isinstance(result_obj, dict):
                result_obj.setdefault("file_id", sheet.get("file_id", ""))
                result_obj.setdefault("row_index", sheet.get("row_index", 0))
                result_obj.setdefault("exam_id", sheet.get("exam_id", ""))
                result_obj.setdefault("job_id", sheet.get("job_id", ""))
                result_obj.setdefault("__sheet_id", sheet.get("id", ""))
                result_obj.setdefault("templateMode", template_context.get("templateMode", ""))
                result_obj.setdefault("customFormId", template_context.get("customFormId", ""))
                result_obj.setdefault("answerSections", template_context.get("answerSections", {}))
                result_obj.setdefault("answers", template_context.get("answers", {}))
                result_obj.setdefault("scoring", template_context.get("scoring", {}))
                result_obj.setdefault("infoFields", template_context.get("infoFields", []))
                result_obj.setdefault("original_image_url", urls["original_image_url"])
                result_obj.setdefault("checked_image_url", urls["checked_image_url"])
        print(
            "[image-url-map]",
            f"job_id={sheet.get('job_id')}",
            f"file_id={sheet.get('file_id')}",
            f"original_image_url={urls['original_image_url']}",
            f"checked_image_url={urls['checked_image_url']}",
            f"original_exists={urls['original_image_exists']}",
            f"checked_exists={urls['checked_image_exists']}",
            f"original_path={urls['original_image_path']}",
            f"checked_path={urls['checked_image_path']}",
        )
        sheets.append(sheet)
    return {"sheets": sheets}


@app.get("/api/exams/{exam_id}/jobs")
def api_exam_jobs(exam_id: str, user: dict = Depends(get_current_user)):
    db_exam_or_404(exam_id, user)
    return {"jobs": db_service.list_jobs(exam_id, user["id"])}


@app.get("/api/jobs")
def api_jobs(exam_id: str = "", user: dict = Depends(get_current_user)):
    return {"jobs": db_service.list_jobs(exam_id or None, user["id"])}


@app.get("/api/jobs/{job_id}")
def api_job(job_id: str, user: dict = Depends(get_current_user)):
    if not workdir_job_belongs_to_user(job_id, user):
        raise HTTPException(404, "Không tìm thấy kết quả chấm")
    return get_job(job_id)


@app.get("/api/sheets/{sheet_id}")
def api_sheet(sheet_id: str, user: dict = Depends(get_current_user)):
    sheet = db_service.get_sheet(sheet_id, user["id"])
    if not sheet:
        raise HTTPException(404, "Không tìm thấy phiếu")
    urls = row_image_urls(sheet.get("job_id", ""), sheet.get("file_id", ""))
    template_context = job_template_context(sheet.get("job_id", ""))
    sheet.update({
        "original_image_url": urls["original_image_url"],
        "checked_image_url": urls["checked_image_url"],
        **template_context,
    })
    for result_key in ("auto_result", "corrected_result"):
        result_obj = sheet.get(result_key)
        if result_key == "corrected_result" and not result_obj:
            continue
        if isinstance(result_obj, dict):
            result_obj.setdefault("file_id", sheet.get("file_id", ""))
            result_obj.setdefault("row_index", sheet.get("row_index", 0))
            result_obj.setdefault("exam_id", sheet.get("exam_id", ""))
            result_obj.setdefault("job_id", sheet.get("job_id", ""))
            result_obj.setdefault("__sheet_id", sheet.get("id", ""))
            result_obj.setdefault("templateMode", template_context.get("templateMode", ""))
            result_obj.setdefault("customFormId", template_context.get("customFormId", ""))
            result_obj.setdefault("answerSections", template_context.get("answerSections", {}))
            result_obj.setdefault("answers", template_context.get("answers", {}))
            result_obj.setdefault("scoring", template_context.get("scoring", {}))
            result_obj.setdefault("infoFields", template_context.get("infoFields", []))
            result_obj.setdefault("original_image_url", urls["original_image_url"])
            result_obj.setdefault("checked_image_url", urls["checked_image_url"])
    return {"sheet": sheet}


@app.delete("/api/sheets/{sheet_id}")
def api_delete_sheet(sheet_id: str, user: dict = Depends(get_current_user)):
    sheet = db_service.delete_sheet(sheet_id, user["id"])
    if not sheet:
        raise HTTPException(404, "Không tìm thấy phiếu")
    csv_updated = remove_file_from_scored_csv(sheet.get("job_id", ""), sheet.get("file_id", ""))
    return {
        "status": "ok",
        "deleted": sheet.get("file_id", ""),
        "sheet_id": sheet_id,
        "csv_updated": csv_updated,
    }


@app.get("/jobs")
def list_jobs(user: dict = Depends(get_current_user)):
    jobs = []
    for job_dir in sorted(WORK_DIR.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
        if not job_dir.is_dir():
            continue
        csv_path = job_dir / "scored.csv"
        if not csv_path.exists():
            continue
        _, rows = read_csv_dicts(csv_path)
        meta = load_json_file(job_meta_path(job_dir), {})
        if meta.get("user_id") != user["id"]:
            continue
        jobs.append({
            "id": job_dir.name,
            "job_id": job_dir.name,
            "created_at": meta.get("created_at") or datetime.fromtimestamp(job_dir.stat().st_mtime).isoformat(),
            "updated_at": meta.get("updated_at") or datetime.fromtimestamp(csv_path.stat().st_mtime).isoformat(),
            "status": meta.get("status") or "completed",
            "template_mode": meta.get("template_mode") or "vju",
            "custom_form_id": meta.get("custom_form_id") or "default",
            "total_files": meta.get("total_files") or len(rows),
            "count": len(rows),
        })
    return {"jobs": jobs, "count": len(jobs)}


@app.get("/jobs/{job_id}")
def get_job(job_id: str, user: dict = Depends(get_current_user)):
    if not workdir_job_belongs_to_user(job_id, user):
        raise HTTPException(404, "Không tìm thấy kết quả chấm")
    return read_job_payload(job_id)


@app.get("/jobs/{job_id}/images")
def list_job_images(job_id: str):
    checked_dir = WORK_DIR / job_id / "outputs" / "CheckedOMRs"
    if not checked_dir.exists():
        raise HTTPException(404, "Không tìm thấy ảnh visual check")

    images = []
    for image_path in sorted(checked_dir.glob("*")):
        if image_path.is_file() and image_path.suffix.lower() in {".jpg", ".jpeg", ".png"}:
            images.append({
                "name": image_path.name,
                "url": f"/jobs/{job_id}/images/{image_path.name}",
            })
    return {"job_id": job_id, "count": len(images), "images": images}


@app.get("/jobs/{job_id}/images/{image_name}")
def get_job_image(job_id: str, image_name: str):
    if Path(image_name).name != image_name:
        raise HTTPException(400, "Tên ảnh không hợp lệ")
    image_path = WORK_DIR / job_id / "outputs" / "CheckedOMRs" / image_name
    if not image_path.exists() or not image_path.is_file():
        print(f"[checked-image-missing] job_id={job_id} image_name={image_name} expected_path={image_path}")
        raise HTTPException(404, "Không tìm thấy ảnh visual check")
    media_type = "image/png" if image_path.suffix.lower() == ".png" else "image/jpeg"
    return FileResponse(str(image_path), media_type=media_type, filename=image_path.name)


@app.get("/jobs/{job_id}/original-images/{image_name}")
def get_job_original_image(job_id: str, image_name: str):
    if Path(image_name).name != image_name:
        raise HTTPException(400, "Tên ảnh không hợp lệ")
    image_path = WORK_DIR / job_id / "inputs" / "vju_omr" / image_name
    if not image_path.exists() or not image_path.is_file():
        print(f"[original-image-missing] job_id={job_id} image_name={image_name} expected_path={image_path}")
        raise HTTPException(404, "Không tìm thấy ảnh gốc")
    media_type = "image/png" if image_path.suffix.lower() == ".png" else "image/jpeg"
    return FileResponse(str(image_path), media_type=media_type, filename=image_path.name)


@app.get("/debug-files/{job_id}")
def list_debug_files(job_id: str):
    if Path(job_id).name != job_id:
        raise HTTPException(400, "Job id không hợp lệ")
    debug_dir = WORK_DIR / job_id / "debug"
    if not debug_dir.exists() or not debug_dir.is_dir():
        raise HTTPException(404, "Không tìm thấy debug files")

    files = []
    for file_path in sorted(debug_dir.iterdir()):
        if not file_path.is_file():
            continue
        files.append({
            "name": file_path.name,
            "size": file_path.stat().st_size,
            "url": f"/debug-files/{job_id}/{file_path.name}",
        })
    return {"job_id": job_id, "count": len(files), "files": files}


@app.get("/debug-files/{job_id}/{filename}")
def get_debug_file(job_id: str, filename: str):
    if Path(job_id).name != job_id:
        raise HTTPException(400, "Job id không hợp lệ")
    if Path(filename).name != filename:
        raise HTTPException(400, "Tên file không hợp lệ")
    file_path = WORK_DIR / job_id / "debug" / filename
    if not file_path.exists() or not file_path.is_file():
        raise HTTPException(404, "Không tìm thấy debug file")

    suffix = file_path.suffix.lower()
    media_type = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".json": "application/json; charset=utf-8",
    }.get(suffix, "application/octet-stream")
    return FileResponse(str(file_path), media_type=media_type, filename=file_path.name)


@app.delete("/jobs/{job_id}/rows/{row_index}")
def delete_scored_row(job_id: str, row_index: int, user: dict = Depends(get_current_user)):
    if not workdir_job_belongs_to_user(job_id, user):
        raise HTTPException(404, "Không tìm thấy kết quả chấm")
    csv_path = WORK_DIR / job_id / "scored.csv"
    if not csv_path.exists():
        raise HTTPException(404, "Không tìm thấy kết quả chấm")

    with open(csv_path, newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        fieldnames = reader.fieldnames or []
        rows = list(reader)

    if row_index < 0 or row_index >= len(rows):
        raise HTTPException(404, "Dòng cần xoá không tồn tại")

    deleted = rows.pop(row_index)
    write_scored_files(csv_path, fieldnames, rows)

    return {
        "status": "ok",
        "deleted": deleted.get("file_id", ""),
        "count": len(rows),
    }


@app.patch("/jobs/{job_id}/rows/{row_index}")
def update_scored_row(job_id: str, row_index: int, payload: dict = Body(...), user: dict = Depends(get_current_user)):
    if not workdir_job_belongs_to_user(job_id, user):
        raise HTTPException(404, "Không tìm thấy kết quả chấm")
    job_dir = WORK_DIR / job_id
    csv_path = job_dir / "scored.csv"
    key_path = job_dir / "answer_key.json"

    if not csv_path.exists():
        raise HTTPException(404, "Không tìm thấy kết quả chấm")
    if not key_path.exists():
        raise HTTPException(404, "Không tìm thấy đáp án của lần chấm")

    corrections = payload.get("corrections", {})
    if not isinstance(corrections, dict):
        raise HTTPException(400, "corrections không hợp lệ")

    ensure_auto_scored_snapshot(job_dir)
    fieldnames, rows = read_csv_dicts(csv_path)

    if row_index < 0 or row_index >= len(rows):
        raise HTTPException(404, "Dòng cần sửa không tồn tại")

    current_row = dict(rows[row_index])
    file_id = current_row.get("file_id", "")
    _, auto_rows = read_csv_dicts(auto_scored_path(job_dir))
    auto_row = find_row_by_file_id(auto_rows, file_id) or (auto_rows[row_index] if row_index < len(auto_rows) else current_row)
    row = dict(auto_row)
    for key, value in corrections.items():
        if key in fieldnames:
            row[key] = str(value).strip().upper()

    answers, scoring, sections = load_answer_key(str(key_path))
    updated = grade_row(row, answers, scoring, sections)
    rows[row_index] = updated
    write_scored_files(csv_path, fieldnames, rows)

    saved_corrections = load_job_corrections(job_dir)
    saved_corrections[file_id or str(row_index)] = {
        key: str(value).strip().upper()
        for key, value in corrections.items()
        if key in fieldnames
    }
    save_job_corrections(job_dir, saved_corrections)
    db_service.update_sheet_correction(job_id, row_index, updated, saved_corrections.get(file_id or str(row_index), {}), user["id"])
    meta = load_json_file(job_meta_path(job_dir), {})
    meta["updated_at"] = now_iso()
    save_json_file(job_meta_path(job_dir), meta)

    response_row = row_with_checked_image(updated, job_id)
    response_row["manual_corrections"] = saved_corrections.get(file_id or str(row_index), {})
    return {
        "status": "ok",
        "row": response_row,
        "count": len(rows),
    }


@app.post("/jobs/{job_id}/rows/{row_index}/reset")
def reset_scored_row(job_id: str, row_index: int, user: dict = Depends(get_current_user)):
    if not workdir_job_belongs_to_user(job_id, user):
        raise HTTPException(404, "Không tìm thấy kết quả chấm")
    job_dir = WORK_DIR / job_id
    csv_path = job_dir / "scored.csv"
    if not csv_path.exists():
        raise HTTPException(404, "Không tìm thấy kết quả chấm")

    ensure_auto_scored_snapshot(job_dir)
    fieldnames, rows = read_csv_dicts(csv_path)
    _, auto_rows = read_csv_dicts(auto_scored_path(job_dir))
    if row_index < 0 or row_index >= len(rows):
        raise HTTPException(404, "Dòng cần reset không tồn tại")

    current_row = rows[row_index]
    file_id = current_row.get("file_id", "")
    auto_row = find_row_by_file_id(auto_rows, file_id) or (auto_rows[row_index] if row_index < len(auto_rows) else None)
    if not auto_row:
        raise HTTPException(404, "Không tìm thấy kết quả tự động gốc")

    rows[row_index] = dict(auto_row)
    write_scored_files(csv_path, fieldnames, rows)

    saved_corrections = load_job_corrections(job_dir)
    saved_corrections.pop(file_id or str(row_index), None)
    save_job_corrections(job_dir, saved_corrections)
    db_service.reset_sheet_correction(job_id, row_index, user["id"])
    meta = load_json_file(job_meta_path(job_dir), {})
    meta["updated_at"] = now_iso()
    save_json_file(job_meta_path(job_dir), meta)

    return {
        "status": "ok",
        "row": {**row_with_checked_image(rows[row_index], job_id), "manual_corrections": {}},
        "count": len(rows),
    }


@app.get("/health")
def health():
    return {"status": "ok"}


@app.put("/config")
def update_detection_config(config: dict = Body(...)):
    """Cập nhật threshold OMR từ tab Detection trong React."""
    config_path = OMR_CORE / "config.json"

    if config_path.exists():
        existing = json.loads(config_path.read_text())
    else:
        existing = {}

    THRESHOLD_KEYS = {"MIN_JUMP", "JUMP_DELTA", "MIN_GAP", "CONFIDENT_SURPLUS"}

    if "threshold_params" not in existing:
        existing["threshold_params"] = {}
    if "alignment_params" not in existing:
        existing["alignment_params"] = {}
    if "outputs" not in existing:
        existing["outputs"] = {}

    for key in THRESHOLD_KEYS:
        if key in config:
            existing["threshold_params"][key] = int(max(10, min(100, config[key])))

    if "auto_align" in config:
        existing["alignment_params"]["auto_align"] = bool(config["auto_align"])
    if "save_detections" in config:
        existing["outputs"]["save_detections"] = bool(config["save_detections"])

    config_path.write_text(json.dumps(existing, indent=2, ensure_ascii=False))

    return {
        "status": "ok",
        "message": "Cấu hình đã lưu. Áp dụng cho lần chấm tiếp theo.",
    }


@app.get("/config")
def get_detection_config():
    """Đọc config hiện tại để hiển thị trong tab Detection."""
    config_path = OMR_CORE / "config.json"
    if not config_path.exists():
        return {"MIN_JUMP": 20, "JUMP_DELTA": 30,
                "MIN_GAP": 20, "CONFIDENT_SURPLUS": 10,
                "auto_align": False, "save_detections": True}

    cfg = json.loads(config_path.read_text())
    tp  = cfg.get("threshold_params", {})

    return {
        "MIN_JUMP":               tp.get("MIN_JUMP",               20),
        "JUMP_DELTA":             tp.get("JUMP_DELTA",             30),
        "MIN_GAP":                tp.get("MIN_GAP",                20),
        "CONFIDENT_SURPLUS":      tp.get("CONFIDENT_SURPLUS",      10),
        "auto_align":             cfg.get("alignment_params", {}).get("auto_align", False),
        "save_detections":        cfg.get("outputs", {}).get("save_detections", True),
    }


@app.get("/ocr-areas")
def get_ocr_areas():
    return {"areas": load_ocr_areas()}


@app.get("/ocr-status")
def get_ocr_status():
    try:
        import paddleocr  # noqa: F401
        import paddle  # noqa: F401
        paddle_ready = True
    except Exception:
        paddle_ready = False
    try:
        import easyocr  # noqa: F401
        easy_ready = True
    except Exception:
        easy_ready = False
    engines = []
    if easy_ready:
        engines.append("EasyOCR vi/en")
    if paddle_ready:
        engines.append("PaddleOCR")
    return {
        "paddleocr": paddle_ready,
        "easyocr": easy_ready,
        "default_lang": "vi",
        "message": " + ".join(engines) + " sẵn sàng" if engines else "⚠️ Chưa cài OCR engine - Cài đặt: pip install -r backend/requirements-paddle.txt",
    }


@app.put("/ocr-areas")
def update_ocr_areas(payload: dict = Body(...)):
    areas = payload.get("areas", [])
    if not isinstance(areas, list):
        raise HTTPException(400, "areas không hợp lệ")

    cleaned = []
    for area in areas:
        if not isinstance(area, dict):
            continue
        key = str(area.get("key", "")).strip()
        label = str(area.get("label", key)).strip()
        box = area.get("box", [])
        if not key or len(box) != 4:
            continue
        try:
            clean_box = [int(v) for v in box]
        except (TypeError, ValueError):
            continue
        area_type = str(area.get("type", "ocr")).strip() or "ocr"
        if area_type not in {"ocr", "qr", "open_question", "omr"}:
            area_type = "ocr"
        cleaned_area = {
            "key": key,
            "label": label or key,
            "type": area_type,
            "box": clean_box,
            "lang": str(area.get("lang", "vi")).strip() or "vi",
        }
        if area_type == "omr":
            bubble_dimensions = parse_bubble_dimensions(area.get("bubbleDimensions"), [19, 19])
            origin = parse_origin(area, DEFAULT_PAGE_SIZE[0], DEFAULT_PAGE_SIZE[1])
            cleaned_area.update({
                "blockName": str(area.get("blockName") or key).strip() or key,
                "semanticType": str(area.get("semanticType", "")).strip(),
                "labelPrefix": str(area.get("labelPrefix", "")).strip(),
                "labelStart": int(area.get("labelStart", 1) or 1),
                "labelCount": int(area.get("labelCount", 1) or 1),
                "physicalRows": int(area.get("physicalRows", 0) or 0),
                "physicalCols": int(area.get("physicalCols", 0) or 0),
                "autoFit": bool_from_payload(area.get("autoFit"), False),
                "direction": str(area.get("direction", "horizontal")).strip() or "horizontal",
                "fieldType": str(area.get("fieldType", "")).strip(),
                "fieldLabels": str(area.get("fieldLabels", "")).strip(),
                "bubbleValues": str(area.get("bubbleValues", "")).strip(),
                "bubblesGap": int(area.get("bubblesGap", 18) or 18),
                "labelsGap": int(area.get("labelsGap", 21) or 21),
                "bubbleDimensions": bubble_dimensions,
                "origin": origin or clean_box[:2],
                "emptyValue": str(area.get("emptyValue", "") or ""),
                "excludeFromAnswerKey": bool(area.get("excludeFromAnswerKey", False)),
                "includeInAnswerKey": bool(area.get("includeInAnswerKey", not bool(area.get("excludeFromAnswerKey", False)))),
                "fieldLabelsManual": bool(area.get("fieldLabelsManual", False)),
            })
            if bool(area.get("originEdited", False)):
                cleaned_area["originEdited"] = True
        cleaned.append(cleaned_area)

    OCR_AREAS.write_text(json.dumps(cleaned, indent=2, ensure_ascii=False), encoding="utf-8")
    return {"status": "ok", "areas": cleaned}


@app.put("/template-from-areas")
def update_template_from_areas(payload: dict = Body(...)):
    areas = payload.get("areas", load_ocr_areas())
    form_id = safe_form_id(str(payload.get("form_id", "default")))
    form_name = str(payload.get("form_name", form_id)).strip() or form_id
    target_size = get_target_size(payload)
    page_w, page_h = target_size
    normalized = bool(payload.get("normalized") or payload.get("calibrated"))
    use_markers = bool(
        payload.get("useCropOnMarkers")
        or payload.get("use_crop_on_markers")
        or False
    )
    normalization_mode = str(payload.get("normalization_mode") or ("marker" if use_markers else "manual"))
    if not isinstance(areas, list):
        raise HTTPException(400, "areas không hợp lệ")
    
    # Clamp boxes before building template
    for area in areas:
        if "box" in area and len(area["box"]) == 4:
            x1, y1, x2, y2 = area["box"]
            area["box"] = [
                max(0, min(int(x1), page_w - 1)),
                max(0, min(int(y1), page_h - 1)),
                max(1, min(int(x2), page_w)),
                max(1, min(int(y2), page_h)),
            ]

    template = build_template_from_omr_areas(areas, target_size, use_crop_on_markers=use_markers)
    if not template["fieldBlocks"]:
        raise HTTPException(400, "Chưa có vùng OMR hợp lệ để tạo template")
    custom_config = build_custom_config(payload)
    print(
        "[custom-template]",
        {
            "pageDimensions": template.get("pageDimensions"),
            "preProcessors": template.get("preProcessors"),
            "use_markers": use_markers,
            "normalization_mode": normalization_mode,
        },
    )
    template_path = CUSTOM_FORMS / f"{form_id}.template.json"
    areas_path = CUSTOM_FORMS / f"{form_id}.areas.json"
    config_path = CUSTOM_FORMS / f"{form_id}.config.json"
    meta_path = CUSTOM_FORMS / f"{form_id}.meta.json"

    template_path.write_text(json.dumps(template, indent=2, ensure_ascii=False), encoding="utf-8")
    areas_path.write_text(json.dumps(areas, indent=2, ensure_ascii=False), encoding="utf-8")
    config_path.write_text(json.dumps(custom_config, indent=2, ensure_ascii=False), encoding="utf-8")
    meta_path.write_text(json.dumps({
        "id": form_id,
        "name": form_name,
        "target_width": page_w,
        "target_height": page_h,
        "coordinate_space": f"canonical_{page_w}x{page_h}" if normalized else f"template_{page_w}x{page_h}",
        "normalized": normalized,
        "calibrated": normalized,
        "use_markers": use_markers,
        "useCropOnMarkers": use_markers,
        "use_crop_on_markers": use_markers,
        "marker_type": "square" if use_markers else "",
        "normalization_mode": normalization_mode,
        "template_path": str(template_path),
        "config_path": str(config_path),
    }, indent=2, ensure_ascii=False), encoding="utf-8")
    answer_fields = extract_answer_fields_from_template(template, areas)
    return {
        "status": "ok",
        "form_id": form_id,
        "form_name": form_name,
        "template": template,
        "config": custom_config,
        "areas": areas,
        "answerFields": answer_fields,
    }


@app.get("/custom-forms")
def list_custom_forms():
    forms = []
    for template_path in sorted(CUSTOM_FORMS.glob("*.template.json")):
        form_id = template_path.name.replace(".template.json", "")
        meta_path = CUSTOM_FORMS / f"{form_id}.meta.json"
        areas_path = CUSTOM_FORMS / f"{form_id}.areas.json"
        calib_path = CUSTOM_FORMS / f"{form_id}.calibration.json"
        name = form_id
        meta = {}
        if meta_path.exists():
            try:
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
                name = meta.get("name", form_id)
            except Exception:
                name = form_id
                meta = {}
        area_count = 0
        if areas_path.exists():
            try:
                areas_data = json.loads(areas_path.read_text(encoding="utf-8"))
                area_count = len(areas_data) if isinstance(areas_data, list) else 0
            except Exception:
                area_count = 0
        related_paths = [
            template_path,
            areas_path,
            meta_path,
            CUSTOM_FORMS / f"{form_id}.config.json",
            calib_path,
        ]
        existing_paths = [p for p in related_paths if p.exists()]
        updated_at = None
        if existing_paths:
            updated_at = datetime.fromtimestamp(max(p.stat().st_mtime for p in existing_paths)).isoformat(timespec="seconds")
        forms.append({
            "id": form_id,
            "name": name,
            "area_count": area_count,
            "has_calibration": calib_path.exists(),
            "updated_at": updated_at,
            "target_width": meta.get("target_width"),
            "target_height": meta.get("target_height"),
        })
    return {"forms": forms}


@app.get("/custom-forms/{form_id}")
def get_custom_form(form_id: str):
    cleaned_id = safe_form_id(form_id)
    areas_path = CUSTOM_FORMS / f"{cleaned_id}.areas.json"
    template_path = CUSTOM_FORMS / f"{cleaned_id}.template.json"
    meta_path = CUSTOM_FORMS / f"{cleaned_id}.meta.json"
    config_path = CUSTOM_FORMS / f"{cleaned_id}.config.json"
    calib_path = CUSTOM_FORMS / f"{cleaned_id}.calibration.json"
    if not template_path.exists():
        raise HTTPException(404, "Không tìm thấy mẫu phiếu")
    areas = []
    if areas_path.exists():
        try:
            areas = json.loads(areas_path.read_text(encoding="utf-8"))
        except Exception:
            areas = []
    template = {}
    try:
        template = json.loads(template_path.read_text(encoding="utf-8"))
    except Exception:
        template = {}
    meta = {}
    config = {}
    calibration = {}
    if meta_path.exists():
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
        except Exception:
            meta = {}
    if config_path.exists():
        try:
            config = json.loads(config_path.read_text(encoding="utf-8"))
        except Exception:
            config = {}
    if calib_path.exists():
        try:
            calibration = json.loads(calib_path.read_text(encoding="utf-8"))
        except Exception:
            calibration = {}
    answer_fields = extract_answer_fields_from_template(template, areas)
    return {
        "id": cleaned_id,
        "name": meta.get("name", cleaned_id),
        "areas": areas,
        "template": template,
        "answerFields": answer_fields,
        "meta": meta,
        "config": config,
        "calibration": calibration,
    }


@app.put("/custom-forms/{form_id}")
def rename_custom_form(form_id: str, payload: dict = Body(...)):
    cleaned_id = safe_form_id(form_id)
    template_path = CUSTOM_FORMS / f"{cleaned_id}.template.json"
    meta_path = CUSTOM_FORMS / f"{cleaned_id}.meta.json"
    if not template_path.exists():
        raise HTTPException(404, "Không tìm thấy mẫu phiếu")
    new_name = str(payload.get("name", "")).strip()
    if not new_name:
        raise HTTPException(400, "Tên mẫu phiếu không được để trống")
    meta = {"id": cleaned_id}
    if meta_path.exists():
        try:
            existing = json.loads(meta_path.read_text(encoding="utf-8"))
            if isinstance(existing, dict):
                meta.update(existing)
        except Exception:
            pass
    meta["id"] = cleaned_id
    meta["name"] = new_name
    meta_path.write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")
    return {"status": "ok", "id": cleaned_id, "name": new_name, "meta": meta}


@app.delete("/custom-forms/{form_id}")
def delete_custom_form(form_id: str):
    cleaned_id = safe_form_id(form_id)
    related_paths = [
        CUSTOM_FORMS / f"{cleaned_id}.template.json",
        CUSTOM_FORMS / f"{cleaned_id}.areas.json",
        CUSTOM_FORMS / f"{cleaned_id}.meta.json",
        CUSTOM_FORMS / f"{cleaned_id}.config.json",
        CUSTOM_FORMS / f"{cleaned_id}.calibration.json",
    ]
    if not any(p.exists() for p in related_paths):
        raise HTTPException(404, "Không tìm thấy mẫu phiếu để xóa")
    deleted = []
    for path in related_paths:
        if path.exists():
            path.unlink()
            deleted.append(path.name)
    return {"status": "ok", "id": cleaned_id, "deleted": deleted}


@app.post("/custom-forms/{form_id}/duplicate")
def duplicate_custom_form(form_id: str):
    cleaned_id = safe_form_id(form_id)
    template_path = CUSTOM_FORMS / f"{cleaned_id}.template.json"
    if not template_path.exists():
        raise HTTPException(404, "Không tìm thấy mẫu phiếu để nhân bản")
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    new_id = safe_form_id(f"{cleaned_id}_copy_{timestamp}")
    suffixes = [".template.json", ".areas.json", ".meta.json", ".config.json", ".calibration.json"]
    copied = []
    for suffix in suffixes:
        src = CUSTOM_FORMS / f"{cleaned_id}{suffix}"
        dst = CUSTOM_FORMS / f"{new_id}{suffix}"
        if src.exists():
            shutil.copy2(src, dst)
            copied.append(dst.name)
    meta_path = CUSTOM_FORMS / f"{new_id}.meta.json"
    meta = {"id": new_id, "name": new_id}
    if meta_path.exists():
        try:
            existing = json.loads(meta_path.read_text(encoding="utf-8"))
            if isinstance(existing, dict):
                meta.update(existing)
        except Exception:
            pass
    meta["id"] = new_id
    meta["name"] = f"{meta.get('name') or cleaned_id} Copy"
    meta_path.write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")
    return get_custom_form(new_id) | {"status": "ok", "form_id": new_id, "copied": copied}


@app.get("/debug/template/{form_id}")
def debug_custom_template(form_id: str):
    cleaned_id = safe_form_id(form_id)
    areas_path = CUSTOM_FORMS / f"{cleaned_id}.areas.json"
    if not areas_path.exists():
        raise HTTPException(404, f"Không tìm thấy areas cho {cleaned_id}")
    try:
        areas_data = json.loads(areas_path.read_text(encoding="utf-8"))
        template = build_template_from_omr_areas(areas_data)
        return {
            "form_id": cleaned_id,
            "num_fields": len(template.get("fieldBlocks", {})),
            "template": template
        }
    except Exception as e:
        raise HTTPException(500, str(e))


@app.post("/pdf-preview")
async def pdf_preview(file: UploadFile = File(...)):
    data = await file.read()
    image = pdf_first_page_to_png_base64(data)
    return {"image": image, "mime": "image/png"}


@app.post("/ocr-test")
async def test_ocr_area(
    image: UploadFile = File(...),
    area: str = Form(...),
    page_width: int = Form(1000),
    page_height: int = Form(1414),
    fast: bool = Form(False),
):
    try:
        area_data = json.loads(area)
    except json.JSONDecodeError:
        raise HTTPException(400, "area không hợp lệ JSON")

    target_size = get_target_size({"target_width": page_width, "target_height": page_height})
    tmp_path = write_upload_to_image_temp(await image.read(), image.filename)
    decoded = cv2.imread(str(tmp_path))
    decoded_shape = None if decoded is None else [decoded.shape[1], decoded.shape[0]]
    print(
        "[ocr-test-request]",
        {
            "area_key": area_data.get("key"),
            "area_type": area_data.get("type"),
            "area_box": area_data.get("box"),
            "fast": fast,
            "image_size_after_decode": decoded_shape,
            "target_size": list(target_size),
        },
    )

    try:
        return extract_area_value(tmp_path, area_data, target_size, fast=fast)
    finally:
        try:
            tmp_path.unlink()
        except OSError:
            pass


async def read_ocr_region_impl(
    image: UploadFile,
    x1: int,
    y1: int,
    x2: int,
    y2: int,
    page_width: int,
    page_height: int,
    lang: str,
):
    area_data = {
        "key": "ocr_region",
        "label": "OCR Region",
        "type": "ocr",
        "box": [x1, y1, x2, y2],
        "lang": lang or "vi",
    }
    target_size = get_target_size({"target_width": page_width, "target_height": page_height})
    tmp_path = write_upload_to_image_temp(await image.read(), image.filename)
    try:
        result = extract_area_value(tmp_path, area_data, target_size, fast=True)
        return {
            "ok": bool(result.get("ok")),
            "text": result.get("text", ""),
            "engine": result.get("engine", "easyocr"),
            "confidence": result.get("confidence"),
            "boxes": result.get("boxes", []),
            "error": result.get("error"),
            "message": result.get("message", ""),
            "provider": result.get("provider"),
            "debug": result.get("debug", {}),
        }
    finally:
        try:
            tmp_path.unlink()
        except OSError:
            pass


@app.post("/api/ocr/read-region")
async def read_ocr_region_api(
    image: UploadFile = File(...),
    x1: int = Form(...),
    y1: int = Form(...),
    x2: int = Form(...),
    y2: int = Form(...),
    page_width: int = Form(1000),
    page_height: int = Form(1414),
    lang: str = Form("vi"),
):
    return await read_ocr_region_impl(image, x1, y1, x2, y2, page_width, page_height, lang)


@app.post("/ocr/read-region")
async def read_ocr_region(
    image: UploadFile = File(...),
    x1: int = Form(...),
    y1: int = Form(...),
    x2: int = Form(...),
    y2: int = Form(...),
    page_width: int = Form(1000),
    page_height: int = Form(1414),
    lang: str = Form("vi"),
):
    return await read_ocr_region_impl(image, x1, y1, x2, y2, page_width, page_height, lang)


@app.post("/ocr-extract")
async def extract_uploaded_ocr(
    images: list[UploadFile] = File(...),
    areas: str = Form("[]"),
    page_width: int = Form(0),
    page_height: int = Form(0),
):
    try:
        area_data = json.loads(areas)
    except json.JSONDecodeError:
        raise HTTPException(400, "areas không hợp lệ JSON")
    if not isinstance(area_data, list):
        raise HTTPException(400, "areas phải là danh sách")

    rows = []
    page_dimensions = get_target_size({"target_width": page_width, "target_height": page_height}) if page_width and page_height else None
    for image in images:
        tmp_path = write_upload_to_image_temp(await image.read(), image.filename)
        try:
            row = {"file_id": image.filename or tmp_path.name}
            row.update(extract_ocr_and_qr(tmp_path, area_data, page_dimensions=page_dimensions))
            rows.append(row)
        finally:
            try:
                tmp_path.unlink()
            except OSError:
                pass

    return {"count": len(rows), "rows": rows}


@app.post("/calibrate/anchor")
def calibrate_anchor(payload: dict = Body(...)):
    image_data = payload.get("image")
    points = payload.get("anchor_points") or payload.get("points")
    target_size = DEFAULT_PAGE_SIZE
    target_width, target_height = target_size
    if not image_data or not points or len(points) != 4:
        raise HTTPException(400, "Thiếu ảnh hoặc tọa độ 4 điểm anchor")
    try:
        nparr = np.frombuffer(base64.b64decode(image_data.split(",")[-1]), np.uint8)
        img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        source_img, matrix, source_points, target_points = build_anchor_warp_geometry(
            img,
            points,
            target_size=target_size,
        )
        warped = None if source_img is None else cv2.warpPerspective(source_img, matrix, target_size)
        if warped is None: raise HTTPException(500, "Không thể warp ảnh")
        _, buffer = cv2.imencode(".jpg", warped)
        return {
            "warped_image": base64.b64encode(buffer).decode("utf-8"),
            "homography_matrix": matrix.tolist(),
            "source_points": source_points.tolist(),
            "target_points": target_points.tolist(),
            "target_width": target_width,
            "target_height": target_height,
            "coordinate_space": f"canonical_{target_width}x{target_height}",
        }
    except Exception as e:
        raise HTTPException(500, str(e))


@app.post("/warp-preview")
def warp_preview(payload: dict = Body(...)):
    return calibrate_anchor(payload)


@app.get("/marker-image")
def marker_image():
    marker_path = OMR_CORE / "omr_marker.jpg"
    if not marker_path.exists():
        raise HTTPException(404, "Không tìm thấy marker")
    return FileResponse(marker_path)


@app.post("/marker-normalize-preview")
def marker_normalize_preview(payload: dict = Body(...)):
    image_data = payload.get("image")
    target_size = DEFAULT_PAGE_SIZE
    target_width, target_height = target_size
    if not image_data:
        raise HTTPException(400, "Thiếu ảnh")
    try:
        nparr = np.frombuffer(base64.b64decode(image_data.split(",")[-1]), np.uint8)
        img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        normalized, info = normalize_image_with_markers(img, target_size=target_size)
        if normalized is None:
            return {
                "marker_detect_success": False,
                "detail": "Không detect đủ 4 marker. Có thể dùng manual calibration fallback.",
                "target_width": target_width,
                "target_height": target_height,
                "coordinate_space": f"canonical_{target_width}x{target_height}",
                **info,
            }
        _, buffer = cv2.imencode(".jpg", normalized)
        return {
            "marker_detect_success": True,
            "normalized_image": base64.b64encode(buffer).decode("utf-8"),
            "target_width": target_width,
            "target_height": target_height,
            "coordinate_space": f"canonical_{target_width}x{target_height}",
            **info,
        }
    except Exception as e:
        raise HTTPException(500, str(e))


@app.post("/calibrate/preview-grid")
def calibrate_preview_grid(payload: dict = Body(...)):
    image_data = payload.get("image")
    area = payload.get("area")
    homography_matrix = payload.get("homography_matrix")
    target_size = get_target_size(payload)
    if not image_data or not area: raise HTTPException(400, "Thiếu dữ liệu")
    try:
        nparr = np.frombuffer(base64.b64decode(image_data.split(",")[-1]), np.uint8)
        img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        if img is None:
            raise ValueError("Không decode được ảnh preview")
        target_width, target_height = target_size
        print(
            "[preview-grid-debug]",
            {
                "payload_keys": sorted(payload.keys()),
                "area": area,
                "image_size": [int(img.shape[1]), int(img.shape[0])],
                "target_size": [target_width, target_height],
            },
        )
        img = cv2.resize(img, target_size)
        using_homography = isinstance(homography_matrix, (list, tuple))
        print(f"[preview-grid-homography] using matrix {using_homography}")
        print(f"[preview-grid-homography] area before: {area}")
        if using_homography:
            scaled_area = transform_preview_area_by_homography(area, homography_matrix)
            area_scale_info = {
                "original_page_dimensions": ["homography"],
                "runtime_page_dimensions": [target_width, target_height],
                "builder_source": "homography_matrix",
            }
        else:
            scaled_area, area_scale_info = scale_preview_area_to_target(
                area,
                payload,
                target_width,
                target_height,
            )
        print(f"[preview-grid-homography] area after: {scaled_area}")
        print(
            "[preview-grid-autofit] before geometry",
            {
                "origin": scaled_area.get("origin"),
                "box": scaled_area.get("box"),
                "bubbleDimensions": scaled_area.get("bubbleDimensions"),
                "bubblesGap": scaled_area.get("bubblesGap"),
                "labelsGap": scaled_area.get("labelsGap"),
                "autoFit": scaled_area.get("autoFit"),
            },
        )
        fitted_area = autofit_preview_area_geometry(scaled_area)
        print(
            "[preview-grid-autofit] after geometry",
            {
                "origin": fitted_area.get("origin"),
                "box": fitted_area.get("box"),
                "bubbleDimensions": fitted_area.get("bubbleDimensions"),
                "bubblesGap": fitted_area.get("bubblesGap"),
                "labelsGap": fitted_area.get("labelsGap"),
                "autoFit": fitted_area.get("autoFit"),
            },
        )
        preview_area = expand_preview_area_box(fitted_area, target_width, target_height)
        print(f"[preview-grid-scale] area before: {area}")
        print(
            "[preview-grid-scale] builder size:",
            area_scale_info["original_page_dimensions"],
            f"source={area_scale_info.get('builder_source')}",
        )
        print(f"[preview-grid-scale] target size: {area_scale_info['runtime_page_dimensions']}")
        print(f"[preview-grid-scale] area after: {scaled_area}")
        print(f"[preview-grid-scale] preview area padded: {preview_area}")
        temp_template = build_template_from_omr_areas([preview_area], target_size)
        for block in temp_template.get("fieldBlocks", {}).values():
            origin = block.get("origin"); gap = block.get("bubblesGap"); lgap = block.get("labelsGap")
            bw, bh = block.get("bubbleDimensions", [19, 19])
            labels = block.get("fieldLabels") or []
            field_type = str(block.get("fieldType") or "").strip()
            if field_type:
                bvals = FIELD_TYPE_VALUES.get(field_type, [])
                direction = FIELD_TYPE_DIRECTIONS.get(field_type, "horizontal")
            else:
                bvals = block.get("bubbleValues") or ["A", "B", "C", "D"]
                direction = block.get("direction", "horizontal")
            print(
                "[preview-grid-fieldtype]",
                {
                    "block": next(
                        (name for name, item in temp_template.get("fieldBlocks", {}).items() if item is block),
                        "",
                    ),
                    "fieldType": field_type or None,
                    "direction": direction,
                    "values": bvals,
                    "labels": labels,
                },
            )
            total_q = sum(len(expand_field_label(l)) for l in labels)
            for q_idx in range(total_q):
                for opt_idx in range(len(bvals)):
                    if direction == "horizontal":
                        cx = origin[0] + opt_idx * gap + (bw // 2)
                        cy = origin[1] + q_idx * lgap + (bh // 2)
                    else:
                        cx = origin[0] + q_idx * lgap + (bw // 2)
                        cy = origin[1] + opt_idx * gap + (bh // 2)
                    cv2.circle(img, (int(cx), int(cy)), 4, (0, 255, 0), -1)
                    cv2.circle(img, (int(cx), int(cy)), int(bw/2), (0, 0, 255), 1)
        _, buffer = cv2.imencode(".jpg", img)
        return {"grid_image": base64.b64encode(buffer).decode("utf-8")}
    except HTTPException as e:
        print(
            "[preview-grid-error]",
            {
                "exception_type": type(e).__name__,
                "status_code": e.status_code,
                "exception_message": str(e.detail),
                "payload_keys": sorted(payload.keys()) if isinstance(payload, dict) else None,
                "area": area,
                "target_size": list(target_size),
            },
        )
        raise
    except Exception as e:
        import traceback
        tb = traceback.extract_tb(e.__traceback__)
        crash = tb[-1] if tb else None
        print(
            "[preview-grid-error]",
            {
                "exception_type": type(e).__name__,
                "exception_message": str(e),
                "crash_line": None if crash is None else f"{crash.filename}:{crash.lineno} in {crash.name}",
                "payload_keys": sorted(payload.keys()) if isinstance(payload, dict) else None,
                "area": area,
                "target_size": list(target_size),
            },
        )
        traceback.print_exc()
        raise HTTPException(500, str(e))


@app.post("/calibrate/test-detect")
def calibrate_test_detect(payload: dict = Body(...)):
    test_image_data = payload.get("test_image")
    anchor_points = payload.get("anchor_points")
    areas = payload.get("areas")
    target_size = get_target_size(payload)
    if not test_image_data or not areas: raise HTTPException(400, "Thiếu dữ liệu")
    try:
        nparr = np.frombuffer(base64.b64decode(test_image_data.split(",")[-1]), np.uint8)
        img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        if anchor_points and len(anchor_points) == 4:
            warped = warp_image_with_anchor(img, anchor_points, target_size=target_size)
        else:
            warped = cv2.resize(img, target_size)
        gray = cv2.cvtColor(warped, cv2.COLOR_BGR2GRAY)
        _, thresh = cv2.threshold(gray, 150, 255, cv2.THRESH_BINARY_INV)
        temp_template = build_template_from_omr_areas(areas, target_size)
        detected_results = {}
        for block in temp_template.get("fieldBlocks", {}).values():
            origin = block.get("origin"); gap = block.get("bubblesGap"); lgap = block.get("labelsGap")
            bw, bh = block.get("bubbleDimensions", [19, 19]); direction = block.get("direction", "horizontal")
            labels = block.get("fieldLabels")
            bvals = block.get("bubbleValues") or ["A", "B", "C", "D"]
            flat_labels = []
            for l in labels: flat_labels.extend(expand_field_label(l))
            for q_idx, q_label in enumerate(flat_labels):
                best_opt = None; max_black = -1
                for opt_idx, opt_val in enumerate(bvals):
                    if direction == "horizontal":
                        bx = origin[0] + opt_idx * gap; by = origin[1] + q_idx * lgap
                    else:
                        bx = origin[0] + q_idx * lgap; by = origin[1] + opt_idx * gap
                    roi = thresh[int(by):int(by+bh), int(bx):int(bx+bw)]
                    black_px = cv2.countNonZero(roi) if roi.size > 0 else 0
                    color = (180, 180, 180)
                    if black_px > (bw * bh * 0.25):
                        if black_px > max_black:
                            max_black = black_px; best_opt = opt_val
                        color = (0, 255, 0)
                    cv2.rectangle(warped, (int(bx), int(by)), (int(bx+bw), int(by+bh)), color, 1)
                if best_opt: detected_results[q_label] = best_opt
        _, buffer = cv2.imencode(".jpg", warped)
        return {"overlay_image": base64.b64encode(buffer).decode("utf-8"), "detected": detected_results}
    except Exception as e:
        raise HTTPException(500, str(e))


@app.put("/calibrate/save")
def calibrate_save(payload: dict = Body(...)):
    payload = payload or {}
    form_id = safe_form_id(payload.get("form_id"))
    anchor_points = payload.get("anchor_points")
    areas = payload.get("areas") or []
    if not form_id:
        raise HTTPException(400, "form_id không hợp lệ")
    if not isinstance(anchor_points, list) or len(anchor_points) != 4:
        raise HTTPException(400, "anchor_points phải có đúng 4 điểm")
    if not isinstance(areas, list):
        raise HTTPException(400, "areas không hợp lệ")

    def read_positive_size(data: dict | None, width_keys, height_keys):
        if not isinstance(data, dict):
            return None
        width_raw = next((data.get(key) for key in width_keys if data.get(key) is not None), None)
        height_raw = next((data.get(key) for key in height_keys if data.get(key) is not None), None)
        try:
            width = int(width_raw)
            height = int(height_raw)
        except (TypeError, ValueError):
            return None
        if width <= 0 or height <= 0:
            return None
        return width, height

    meta_path = CUSTOM_FORMS / f"{form_id}.meta.json"
    template_path = CUSTOM_FORMS / f"{form_id}.template.json"
    meta_data = {}
    template_data = {}
    if meta_path.exists():
        try:
            meta_data = json.loads(meta_path.read_text(encoding="utf-8"))
        except Exception as meta_err:
            print(f"[CUSTOM_CALIBRATION][WARN] form_id={form_id} cannot read meta: {meta_err}")
    if template_path.exists():
        try:
            template_data = json.loads(template_path.read_text(encoding="utf-8"))
        except Exception as template_err:
            print(f"[CUSTOM_CALIBRATION][WARN] form_id={form_id} cannot read template: {template_err}")

    target_size = read_positive_size(
        payload,
        ("target_width", "page_width", "pageWidth"),
        ("target_height", "page_height", "pageHeight"),
    )
    target_source = "request" if target_size else ""
    if target_size is None:
        target_size = read_positive_size(
            meta_data,
            ("target_width", "page_width", "pageWidth"),
            ("target_height", "page_height", "pageHeight"),
        )
        target_source = "meta" if target_size else ""
    if target_size is None:
        page_dimensions = template_data.get("pageDimensions") if isinstance(template_data, dict) else None
        if isinstance(page_dimensions, list) and len(page_dimensions) >= 2:
            target_size = read_positive_size(
                {"width": page_dimensions[0], "height": page_dimensions[1]},
                ("width",),
                ("height",),
            )
            target_source = "template" if target_size else ""
    if target_size is None:
        target_size = DEFAULT_PAGE_SIZE
        target_source = "default"

    target_width, target_height = target_size
    template_page_size = None
    template_page_dimensions = template_data.get("pageDimensions") if isinstance(template_data, dict) else None
    if isinstance(template_page_dimensions, list) and len(template_page_dimensions) >= 2:
        template_page_size = read_positive_size(
            {"width": template_page_dimensions[0], "height": template_page_dimensions[1]},
            ("width",),
            ("height",),
        )
    if template_page_size and template_page_size != target_size:
        print(
            "[CUSTOM_CALIBRATION][WARN] "
            f"form_id={form_id} calibration target_size={list(target_size)} "
            f"differs from template pageDimensions={list(template_page_size)} "
            f"source={target_source}"
        )

    coordinate_space = str(meta_data.get("coordinate_space") or "").strip()
    if not coordinate_space or target_source != "meta":
        coordinate_space = (
            f"canonical_{target_width}x{target_height}"
            if target_source == "default"
            else f"template_{target_width}x{target_height}"
        )

    calib_path = CUSTOM_FORMS / f"{form_id}.calibration.json"
    calib_data = {
        "form_id": form_id,
        "anchor_points": anchor_points,
        "areas": areas,
        "target_width": target_width,
        "target_height": target_height,
        "coordinate_space": coordinate_space,
        "source": target_source,
    }
    calib_path.write_text(json.dumps(calib_data, indent=2, ensure_ascii=False), encoding="utf-8")
    return {
        "status": "ok",
        "message": f"Đã lưu calibration cho {form_id}",
        "form_id": form_id,
        "calibration_path": str(calib_path),
        "anchor_count": len(anchor_points),
        "area_count": len(areas),
        "target_width": target_width,
        "target_height": target_height,
        "coordinate_space": coordinate_space,
        "source": target_source,
    }
