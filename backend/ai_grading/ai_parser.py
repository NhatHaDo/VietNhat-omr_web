import json
import re
from typing import Any

from .schemas import AIGradeResult


def _extract_json_object(text: str) -> str:
    value = (text or "").strip()
    if value.startswith("```"):
        value = re.sub(r"^```(?:json)?\s*", "", value, flags=re.IGNORECASE)
        value = re.sub(r"\s*```$", "", value)
    if value.startswith("{") and value.endswith("}"):
        return value
    start = value.find("{")
    end = value.rfind("}")
    if start >= 0 and end > start:
        return value[start:end + 1]
    raise ValueError("Gemini response does not contain a JSON object")


def parse_ai_grade_json(text: str) -> tuple[AIGradeResult, dict[str, Any]]:
    raw = json.loads(_extract_json_object(text))
    if not isinstance(raw, dict):
        raise ValueError("Gemini JSON root must be an object")

    normalized = {
        "student_id": str(raw.get("student_id") or raw.get("sbd") or raw.get("SBD") or ""),
        "exam_code": str(raw.get("exam_code") or raw.get("ma_de") or raw.get("MaDe") or ""),
        "answers": raw.get("answers") if isinstance(raw.get("answers"), dict) else {},
        "true_false": raw.get("true_false") if isinstance(raw.get("true_false"), dict) else {},
        "confidence": raw.get("confidence") if isinstance(raw.get("confidence"), (int, float)) else 0.0,
        "warnings": raw.get("warnings") if isinstance(raw.get("warnings"), list) else [],
    }
    normalized["answers"] = {
        str(k): str(v).strip()
        for k, v in normalized["answers"].items()
    }
    normalized["true_false"] = {
        str(k): str(v).strip()
        for k, v in normalized["true_false"].items()
    }
    normalized["confidence"] = max(0.0, min(1.0, float(normalized["confidence"])))
    normalized["warnings"] = [str(item) for item in normalized["warnings"]]
    return AIGradeResult(**normalized), raw
