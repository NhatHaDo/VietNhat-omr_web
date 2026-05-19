import csv
import json
import re
import tempfile
from collections import Counter
from pathlib import Path

import cv2
import numpy as np

from src.template import Template
from src.utils.image import ImageUtils
from src.utils.parsing import open_config_with_defaults


def _safe_name(filename: str) -> str:
    path_name = Path(str(filename or "unknown")).name
    return re.sub(r"[^A-Za-z0-9._-]+", "_", path_name) or "unknown"


def _image_size(image):
    if image is None:
        return None
    return [int(image.shape[1]), int(image.shape[0])]


def _norm_key(key: str) -> str:
    return re.sub(r"(\d+)$", lambda match: str(int(match.group(1))), str(key or "").strip().lower())


def _fill_ratio(gray, box):
    x, y, w, h = [int(round(v)) for v in box]
    roi = gray[max(0, y):max(0, y + h), max(0, x):max(0, x + w)]
    if roi.size == 0:
        return 0.0
    blurred = cv2.GaussianBlur(roi, (3, 3), 0)
    _, binary = cv2.threshold(blurred, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    return round(float(cv2.countNonZero(binary)) / float(max(1, binary.size)), 4)


def _question_status(selected: str, choices: list[dict]) -> tuple[str, float]:
    selected = str(selected or "").strip()
    ratios = sorted((float(choice["fill_ratio"]) for choice in choices), reverse=True)
    best = ratios[0] if ratios else 0.0
    second = ratios[1] if len(ratios) > 1 else 0.0
    confidence = round(max(0.0, min(1.0, best - second)), 4)
    if not choices:
        return "recognition_error", 0.0
    if not selected:
        return "empty", confidence
    if len(selected) > 1:
        return "multiple", confidence
    if confidence < 0.08:
        return "low_confidence", confidence
    return "ok", confidence


def _draw_text(image, text, x, y, color):
    cv2.putText(
        image,
        str(text),
        (int(x), int(y)),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.38,
        color,
        1,
        cv2.LINE_AA,
    )


def _open_config_for_debug(config_path: Path):
    try:
        return open_config_with_defaults(config_path)
    except Exception:
        config_data = json.loads(config_path.read_text(encoding="utf-8"))
        config_data.pop("show_image_level", None)
        with tempfile.TemporaryDirectory(prefix="custom_omr_debug_") as tmp_dir:
            sanitized_path = Path(tmp_dir) / "config.json"
            sanitized_path.write_text(
                json.dumps(config_data, indent=2, ensure_ascii=False),
                encoding="utf-8",
            )
            return open_config_with_defaults(sanitized_path)


def _template_question_keys(template: Template) -> list[str]:
    keys = []
    for field_block in template.field_blocks:
        for field_bubbles in field_block.traverse_bubbles:
            if field_bubbles:
                keys.append(_norm_key(field_bubbles[0].field_label))
    return keys


def _student_answers_from_row(row: dict, question_keys: set[str]) -> dict:
    skip = {"file_id", "input_path", "output_path", "score", "TOTAL"}
    answers = {}
    for key, value in row.items():
        norm = _norm_key(key)
        if key in skip or norm in skip:
            continue
        text = str(value or "").strip()
        if norm in question_keys or text:
            answers[norm] = text.upper()
    return answers


def save_custom_debug_outputs(
    *,
    image_path: Path,
    template_path: Path,
    config_path: Path,
    output_dir: Path,
    omr_row: dict,
    answer_key_data: dict,
    image_size_before=None,
    alignment=None,
):
    output_dir.mkdir(parents=True, exist_ok=True)
    filename = Path(str(omr_row.get("file_id") or image_path.name)).name
    safe_filename = _safe_name(filename)
    warnings = []
    alignment = {
        "method": "fallback_resize",
        "success": True,
        "fallback_reason": "",
        **(alignment or {}),
    }
    if alignment.get("method") == "fallback_resize":
        warnings.append("alignment fallback resize")

    config = _open_config_for_debug(config_path)
    template = Template(template_path, config)

    gray = cv2.imread(str(image_path), cv2.IMREAD_GRAYSCALE)
    color = cv2.imread(str(image_path), cv2.IMREAD_COLOR)
    if gray is None or color is None:
        debug_json = {
            "mode": "custom",
            "filename": filename,
            "template_path": str(template_path),
            "image_size_before": image_size_before,
            "image_size_after": None,
            "alignment": {**alignment, "success": False, "fallback_reason": "image_read_error"},
            "warnings": ["recognition error: cannot read image"],
            "fields": [],
            "scoring": {
                "answer_key_used": answer_key_data.get("answers", {}),
                "student_answers": {},
                "missing_keys_in_answer_key": [],
                "extra_student_answer_keys": [],
                "duplicate_question_keys": [],
            },
        }
        (output_dir / f"read_debug_{safe_filename}.json").write_text(
            json.dumps(debug_json, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )
        return debug_json

    processed = template.image_instance_ops.apply_preprocessors(str(image_path), gray, template)
    if processed is None:
        processed = gray
        alignment = {**alignment, "success": False, "fallback_reason": alignment.get("fallback_reason") or "preprocessor_failed"}
        warnings.append("recognition error: preprocessor failed")

    image_size_after = _image_size(processed)
    aligned_gray = ImageUtils.resize_util(processed, template.page_dimensions[0], template.page_dimensions[1])
    if aligned_gray.max() > aligned_gray.min():
        aligned_gray = ImageUtils.normalize_util(aligned_gray)
    aligned_color = cv2.cvtColor(aligned_gray, cv2.COLOR_GRAY2BGR)
    grid_overlay = aligned_color.copy()

    fields = []
    question_keys = _template_question_keys(template)
    duplicate_question_keys = sorted(key for key, count in Counter(question_keys).items() if count > 1)
    if duplicate_question_keys:
        warnings.append(f"duplicate question key: {', '.join(duplicate_question_keys)}")
    question_key_set = set(question_keys)

    for field_block in template.field_blocks:
        bx, by = [int(v) for v in field_block.origin]
        bw, bh = [int(v) for v in field_block.dimensions]
        box_w, box_h = [int(v) for v in field_block.bubble_dimensions]
        field = {
            "field_key": field_block.name,
            "field_type": "",
            "region": {"x": bx, "y": by, "w": bw, "h": bh},
            "questions": [],
        }
        if bx < 0 or by < 0 or bx + bw > aligned_gray.shape[1] or by + bh > aligned_gray.shape[0]:
            warnings.append(f"grid box outside image: {field_block.name}")

        for field_bubbles in field_block.traverse_bubbles:
            if not field_bubbles:
                continue
            question_key = _norm_key(field_bubbles[0].field_label)
            selected = str(omr_row.get(question_key, omr_row.get(field_bubbles[0].field_label, "")) or "").strip().upper()
            choices = []
            for bubble in field_bubbles:
                x = int(bubble.x + field_block.shift)
                y = int(bubble.y)
                box = [x, y, box_w, box_h]
                if x < 0 or y < 0 or x + box_w > aligned_gray.shape[1] or y + box_h > aligned_gray.shape[0]:
                    warnings.append(f"grid box outside image: {question_key}:{bubble.field_value}")
                ratio = _fill_ratio(aligned_gray, box)
                choices.append({
                    "choice": str(bubble.field_value),
                    "box": box,
                    "fill_ratio": ratio,
                })
                color_box = (0, 180, 0) if str(bubble.field_value).upper() in selected else (0, 120, 255)
                cv2.rectangle(grid_overlay, (x, y), (x + box_w, y + box_h), color_box, 1)
                _draw_text(
                    grid_overlay,
                    f"{field_block.name}/{question_key}/{bubble.field_value}",
                    x,
                    max(10, y - 3),
                    color_box,
                )

            status, confidence = _question_status(selected, choices)
            field["questions"].append({
                "question_key": question_key,
                "choices": choices,
                "selected": selected,
                "status": status,
                "confidence": confidence,
            })
        fields.append(field)

    answer_key_used = {_norm_key(k): str(v).strip().upper() for k, v in (answer_key_data.get("answers") or {}).items()}
    student_answers = _student_answers_from_row(omr_row, question_key_set)
    missing_keys = sorted(key for key in question_keys if key not in answer_key_used)
    extra_student_keys = sorted(key for key in student_answers if key not in answer_key_used)
    if missing_keys:
        warnings.append(f"answer key missing question key: {', '.join(missing_keys)}")
    if extra_student_keys:
        warnings.append(f"student answer has key not in answer key: {', '.join(extra_student_keys)}")

    debug_json = {
        "mode": "custom",
        "filename": filename,
        "template_path": str(template_path),
        "image_size_before": image_size_before,
        "image_size_after": image_size_after,
        "alignment": alignment,
        "warnings": sorted(set(warnings)),
        "fields": fields,
        "scoring": {
            "answer_key_used": answer_key_used,
            "student_answers": student_answers,
            "missing_keys_in_answer_key": sorted(set(missing_keys)),
            "extra_student_answer_keys": extra_student_keys,
            "duplicate_question_keys": duplicate_question_keys,
        },
    }

    cv2.imwrite(str(output_dir / f"aligned_{safe_filename}.png"), aligned_color)
    cv2.imwrite(str(output_dir / f"grid_overlay_{safe_filename}.png"), grid_overlay)
    (output_dir / f"read_debug_{safe_filename}.json").write_text(
        json.dumps(debug_json, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    return debug_json


def save_custom_debug_outputs_for_csv(
    *,
    latest_csv: Path,
    input_dir: Path,
    template_path: Path,
    config_path: Path,
    output_dir: Path,
    answer_key_data: dict,
    image_sizes_before: dict | None = None,
    alignment_by_file: dict | None = None,
):
    written = []
    image_sizes_before = image_sizes_before or {}
    alignment_by_file = alignment_by_file or {}
    with open(latest_csv, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            filename = Path(str(row.get("file_id") or "")).name
            image_path = input_dir / filename
            debug_json = save_custom_debug_outputs(
                image_path=image_path,
                template_path=template_path,
                config_path=config_path,
                output_dir=output_dir,
                omr_row=row,
                answer_key_data=answer_key_data,
                image_size_before=image_sizes_before.get(filename),
                alignment=alignment_by_file.get(filename),
            )
            written.append(debug_json.get("filename", filename))
    return written
