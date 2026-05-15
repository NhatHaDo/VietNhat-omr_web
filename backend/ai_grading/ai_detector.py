import base64
import json
import shutil
import uuid
from pathlib import Path

import cv2

from .ai_parser import parse_ai_grade_json
from .gemini_client import GeminiClient
from .prompts import AI_GRADING_PROMPT, JSON_REPAIR_PROMPT
from .schemas import AIGradeResponse


BASE_DIR = Path(__file__).resolve().parent
DEBUG_DIR = BASE_DIR / "debug"
TEMP_DIR = BASE_DIR / "temp"
DEBUG_DIR.mkdir(exist_ok=True)
TEMP_DIR.mkdir(exist_ok=True)


def _resize_for_gemini(src_path: Path, dst_path: Path, max_width: int = 1800) -> None:
    image = cv2.imread(str(src_path))
    if image is None:
        raise ValueError("Không đọc được ảnh upload")
    h, w = image.shape[:2]
    if w > max_width:
        scale = max_width / float(w)
        image = cv2.resize(image, (max_width, max(1, int(round(h * scale)))), interpolation=cv2.INTER_AREA)
    cv2.imwrite(str(dst_path), image, [int(cv2.IMWRITE_JPEG_QUALITY), 90])


def _read_b64(path: Path) -> str:
    return base64.b64encode(path.read_bytes()).decode("utf-8")


def grade_image_with_ai(upload_path: Path, original_filename: str = "") -> AIGradeResponse:
    job_id = uuid.uuid4().hex[:8]
    job_dir = DEBUG_DIR / job_id
    job_dir.mkdir(parents=True, exist_ok=True)

    upload_debug = job_dir / "upload.jpg"
    gemini_input = job_dir / "gemini_input.jpg"
    shutil.copyfile(upload_path, upload_debug)
    _resize_for_gemini(upload_path, gemini_input)

    client = GeminiClient()
    image_b64 = _read_b64(gemini_input)
    raw_text = ""
    parsed_raw = {}
    warnings = []

    try:
        raw_text = client.generate_json_from_image(image_b64, "image/jpeg", AI_GRADING_PROMPT)
        (job_dir / "raw_response_1.txt").write_text(raw_text, encoding="utf-8")
        result, parsed_raw = parse_ai_grade_json(raw_text)
    except Exception as first_error:
        warnings.append(f"Retry parse Gemini: {first_error}")
        if raw_text:
            (job_dir / "raw_response_1.txt").write_text(raw_text, encoding="utf-8")
        retry_prompt = f"{JSON_REPAIR_PROMPT}\n\nPrevious response:\n{raw_text}"
        retry_text = client.generate_json_from_image(image_b64, "image/jpeg", retry_prompt)
        (job_dir / "raw_response_2.txt").write_text(retry_text, encoding="utf-8")
        result, parsed_raw = parse_ai_grade_json(retry_text)

    if warnings:
        result.warnings.extend(warnings)

    parsed_payload = result.dict()
    parsed_payload["source_filename"] = original_filename
    (job_dir / "parsed.json").write_text(
        json.dumps(parsed_payload, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )

    return AIGradeResponse(
        job_id=job_id,
        **result.dict(),
        raw=parsed_raw,
        debug={
            "upload": f"/ai-grading/debug/{job_id}/upload",
            "input": f"/ai-grading/debug/{job_id}/input",
            "parsed": f"/ai-grading/debug/{job_id}/parsed",
            "raw": f"/ai-grading/debug/{job_id}/raw",
        },
    )
