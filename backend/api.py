#!/usr/bin/env python3
"""
api.py — FastAPI backend cho VJU OMR Web
"""

import base64
import csv
import glob
import json
import os
import shutil
import subprocess
import sys
import uuid
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile, Body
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
WORK_DIR    = BASE_DIR / "workdir"
WORK_DIR.mkdir(exist_ok=True)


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


@app.post("/grade")
async def grade_papers(
    images: list[UploadFile] = File(...),
    answer_key: str = Form(...),
):
    job_id  = uuid.uuid4().hex[:8]
    job_dir = WORK_DIR / job_id
    input_dir  = job_dir / "inputs" / "vju_omr"
    output_dir = job_dir / "outputs"
    input_dir.mkdir(parents=True)
    output_dir.mkdir(parents=True)

    try:
        # 1. Lưu ảnh upload
        for img in images:
            dest = input_dir / img.filename
            with open(dest, "wb") as f:
                f.write(await img.read())

        # 2. Copy template, config, marker
        for fname in ["template.json", "config.json", "omr_marker.jpg"]:
            src = OMR_CORE / fname
            if src.exists():
                shutil.copy(src, input_dir / fname)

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

        if result.returncode != 0:
            raise HTTPException(500, f"OMRChecker lỗi:\n{result.stderr}")

        # 6. Tìm CSV output
        csv_files = sorted(glob.glob(str(output_dir / "**" / "Results_*.csv"), recursive=True))
        if not csv_files:
            raise HTTPException(500, "Không tìm thấy CSV output")
        latest_csv = csv_files[-1]

        # 7. Chạy grade.py
        out_csv  = str(job_dir / "scored.csv")
        result2  = subprocess.run(
            [sys.executable, str(GRADE_PY),
             "--results", latest_csv,
             "--key", str(key_path),
             "--out", out_csv],
            cwd=str(BASE_DIR),
            capture_output=True, text=True
        )
        if result2.returncode != 0:
            raise HTTPException(500, f"grade.py lỗi:\n{result2.stderr}")

        # 8. Đọc CSV → thêm checked_image base64
        rows = []
        with open(out_csv, newline="", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                output_path = row.get("output_path", "")
                row["checked_image"] = read_image_as_base64(output_path)
                rows.append(row)

        # 9. Normalize answers để trả về frontend
        import re
        normalized_answers = {}
        for k, v in key_data.get("answers", {}).items():
            nk = re.sub(r'(\d+)$', lambda m: str(int(m.group(1))), k.lower())
            normalized_answers[nk] = str(v).strip().upper()

        return JSONResponse({
            "job_id":  job_id,
            "count":   len(rows),
            "rows":    rows,
            "answers": normalized_answers,
        })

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

    THRESHOLD_KEYS = {"GLOBAL_THRESHOLD_VALUE", "MIN_JUMP", "JUMP_DELTA", "MIN_GAP"}
    BOOL_KEYS      = {"auto_align", "save_detections"}

    if "threshold_params" not in existing:
        existing["threshold_params"] = {}

    for key in THRESHOLD_KEYS:
        if key in config:
            existing["threshold_params"][key] = config[key]

    for key in BOOL_KEYS:
        if key in config:
            existing[key] = config[key]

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
        return {"GLOBAL_THRESHOLD_VALUE": 200, "MIN_JUMP": 155,
                "JUMP_DELTA": 20, "MIN_GAP": 30,
                "auto_align": False, "save_detections": True}

    cfg = json.loads(config_path.read_text())
    tp  = cfg.get("threshold_params", {})

    return {
        "GLOBAL_THRESHOLD_VALUE": tp.get("GLOBAL_THRESHOLD_VALUE", 200),
        "MIN_JUMP":               tp.get("MIN_JUMP",               155),
        "JUMP_DELTA":             tp.get("JUMP_DELTA",              20),
        "MIN_GAP":                tp.get("MIN_GAP",                 30),
        "auto_align":             cfg.get("auto_align",            False),
        "save_detections":        cfg.get("save_detections",       True),
    }