import tempfile
from pathlib import Path

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, PlainTextResponse

from .ai_detector import DEBUG_DIR, TEMP_DIR, grade_image_with_ai


router = APIRouter(prefix="/ai-grading", tags=["ai-grading"])


@router.post("/grade")
async def ai_grade(image: UploadFile = File(...)):
    suffix = Path(image.filename or "sheet.jpg").suffix.lower() or ".jpg"
    if suffix not in {".jpg", ".jpeg", ".png", ".webp"}:
        raise HTTPException(400, "Chỉ hỗ trợ ảnh JPG/PNG/WebP cho Chấm bằng AI")
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix, dir=TEMP_DIR) as tmp:
            tmp.write(await image.read())
            tmp_path = Path(tmp.name)
        return grade_image_with_ai(tmp_path, image.filename or "")
    except RuntimeError as exc:
        raise HTTPException(502, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"AI grading lỗi: {exc}") from exc
    finally:
        if tmp_path is not None:
            try:
                tmp_path.unlink(missing_ok=True)
            except Exception:
                pass


def _job_path(job_id: str, name: str) -> Path:
    safe_id = "".join(ch for ch in job_id if ch.isalnum() or ch in "_-")
    path = DEBUG_DIR / safe_id / name
    if not path.exists() or not path.is_file():
        raise HTTPException(404, "Không tìm thấy debug file")
    return path


@router.get("/debug/{job_id}/upload")
def ai_debug_upload(job_id: str):
    return FileResponse(_job_path(job_id, "upload.jpg"), media_type="image/jpeg")


@router.get("/debug/{job_id}/input")
def ai_debug_input(job_id: str):
    return FileResponse(_job_path(job_id, "gemini_input.jpg"), media_type="image/jpeg")


@router.get("/debug/{job_id}/parsed")
def ai_debug_parsed(job_id: str):
    return FileResponse(_job_path(job_id, "parsed.json"), media_type="application/json")


@router.get("/debug/{job_id}/raw")
def ai_debug_raw(job_id: str):
    safe_id = "".join(ch for ch in job_id if ch.isalnum() or ch in "_-")
    raw_2 = DEBUG_DIR / safe_id / "raw_response_2.txt"
    raw_1 = DEBUG_DIR / safe_id / "raw_response_1.txt"
    path = raw_2 if raw_2.exists() else raw_1
    if not path.exists():
        raise HTTPException(404, "Không tìm thấy raw response")
    return PlainTextResponse(path.read_text(encoding="utf-8"))
