#!/usr/bin/env python3
"""Focused OMR trace for one question on one explicit job/image.

This script is debug-only. It does not change app behavior, scoring, templates,
or validator logic.
"""

from __future__ import annotations

import argparse
import csv
import tempfile
from pathlib import Path

import cv2
import numpy as np

import sys

BACKEND_DIR = Path(__file__).resolve().parent
REPO_DIR = BACKEND_DIR.parent
sys.path.insert(0, str(BACKEND_DIR))

from src.template import Template
from src.utils.bubble_validator import _fill_ratio, _get_binary, is_bubble_valid
from src.utils.image import CLAHE_HELPER, ImageUtils
from src.utils.parsing import open_config_with_defaults


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Trace one OMR question on one explicit workdir image."
    )
    parser.add_argument("--job-id", help="Job id under backend/workdir")
    parser.add_argument("--job-dir", help="Full or repo-relative job directory")
    parser.add_argument("--image-name", help="Exact image filename, e.g. baidato_page-0001.jpg")
    parser.add_argument("--page-index", type=int, help="1-based index in sorted job images")
    parser.add_argument("--block-name", default="BatBuoc_Toan")
    parser.add_argument("--question-number", type=int, default=12)
    return parser.parse_args()


def resolve_job_dir(args: argparse.Namespace) -> tuple[Path, bool]:
    if args.job_dir:
        job_dir = Path(args.job_dir)
        if not job_dir.is_absolute():
            job_dir = REPO_DIR / job_dir
        return job_dir.resolve(), False
    if args.job_id:
        return (BACKEND_DIR / "workdir" / args.job_id).resolve(), False

    jobs = [
        p for p in (BACKEND_DIR / "workdir").iterdir()
        if p.is_dir() and (p / "inputs" / "vju_omr").exists()
    ]
    if not jobs:
        raise SystemExit("No jobs found in backend/workdir")
    return max(jobs, key=lambda p: p.stat().st_mtime).resolve(), True


def list_images(job_dir: Path) -> list[Path]:
    input_dir = job_dir / "inputs" / "vju_omr"
    images = []
    for pattern in ("*.jpg", "*.jpeg", "*.png"):
        images.extend(input_dir.glob(pattern))
    return sorted(
        [p for p in images if "marker" not in p.name.lower()],
        key=lambda p: p.name,
    )


def resolve_image(args: argparse.Namespace, images: list[Path]) -> Path:
    if not images:
        raise SystemExit("No input images found in selected job")
    if args.image_name:
        for image in images:
            if image.name == args.image_name:
                return image
        available = "\n".join(f"  - {p.name}" for p in images)
        raise SystemExit(f"Image not found: {args.image_name}\nAvailable:\n{available}")
    if args.page_index is not None:
        if args.page_index < 1 or args.page_index > len(images):
            raise SystemExit(f"--page-index must be 1..{len(images)}")
        return images[args.page_index - 1]
    return images[0]


def load_config(job_dir: Path):
    job_config = job_dir / "inputs" / "vju_omr" / "config.json"
    try:
        return open_config_with_defaults(job_config), job_config, None
    except Exception as exc:
        fallback = BACKEND_DIR / "omr_core" / "config.json"
        return open_config_with_defaults(fallback), fallback, exc


def print_job_rows(job_dir: Path) -> None:
    scored = job_dir / "scored.csv"
    if not scored.exists():
        return
    print("\nScored rows / UI mapping:")
    with scored.open(newline="", encoding="utf-8") as f:
        for idx, row in enumerate(csv.DictReader(f), start=1):
            print(f"  Phiếu {idx:02d}: file_id={row.get('file_id', '')}")


def apply_alignment_shifts(image_ops, config, template, img: np.ndarray) -> None:
    if not config.alignment_params.auto_align:
        for field_block in template.field_blocks:
            field_block.shift = 0
        return

    morph = CLAHE_HELPER.apply(img.copy())
    morph = ImageUtils.adjust_gamma(morph, config.threshold_params.GAMMA_LOW)
    _, morph = cv2.threshold(morph, 220, 220, cv2.THRESH_TRUNC)
    morph = ImageUtils.normalize_util(morph)

    v_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (2, 10))
    morph_v = cv2.morphologyEx(morph, cv2.MORPH_OPEN, v_kernel, iterations=3)
    _, morph_v = cv2.threshold(morph_v, 200, 200, cv2.THRESH_TRUNC)
    morph_v = 255 - ImageUtils.normalize_util(morph_v)
    _, morph_v = cv2.threshold(morph_v, 60, 255, cv2.THRESH_BINARY)
    morph_v = cv2.erode(morph_v, np.ones((5, 5), np.uint8), iterations=2)

    match_col, max_steps, align_stride, thk = map(
        config.alignment_params.get,
        ["match_col", "max_steps", "stride", "thickness"],
    )
    for field_block in template.field_blocks:
        s, d = field_block.origin, field_block.dimensions
        shift, steps = 0, 0
        while steps < max_steps:
            left_mean = np.mean(
                morph_v[
                    s[1] : s[1] + d[1],
                    s[0] + shift - thk : -thk + s[0] + shift + match_col,
                ]
            )
            right_mean = np.mean(
                morph_v[
                    s[1] : s[1] + d[1],
                    s[0] + shift - match_col + d[0] + thk : thk + s[0] + shift + d[0],
                ]
            )
            left_shift, right_shift = left_mean > 100, right_mean > 100
            if left_shift:
                if right_shift:
                    break
                shift -= align_stride
            else:
                if right_shift:
                    shift += align_stride
                else:
                    break
            steps += 1
        field_block.shift = shift


def collect_threshold_context(template, detection_img, raw_img, image_ops, config):
    all_q_vals, all_q_raw_vals, all_q_std_vals, strips = [], [], [], []
    for field_block in template.field_blocks:
        box_w, box_h = field_block.bubble_dimensions
        for strip in field_block.traverse_bubbles:
            vals, raw_vals = [], []
            for bubble in strip:
                x, y = int(bubble.x + field_block.shift), int(bubble.y)
                vals.append(float(cv2.mean(detection_img[y : y + box_h, x : x + box_w])[0]))
                raw_vals.append(float(cv2.mean(raw_img[y : y + box_h, x : x + box_w])[0]))
            all_q_vals.extend(vals)
            all_q_raw_vals.extend(raw_vals)
            all_q_std_vals.append(round(float(np.std(vals)), 2))
            strips.append((field_block, strip, vals, raw_vals))

    global_std_thresh, _, _ = image_ops.get_global_threshold(all_q_std_vals)
    global_thr, _, _ = image_ops.get_global_threshold(all_q_vals, looseness=4)
    return strips, all_q_std_vals, global_std_thresh, global_thr


def save_crop(job_dir: Path, image_name: str, block_name: str, question_number: int, img, field_block, strip):
    box_w, box_h = field_block.bubble_dimensions
    points = [(int(b.x + field_block.shift), int(b.y), b.field_value) for b in strip]
    min_x = max(0, min(x for x, _, _ in points) - 24)
    min_y = max(0, min(y for _, y, _ in points) - 24)
    max_x = min(img.shape[1], max(x + box_w for x, _, _ in points) + 24)
    max_y = min(img.shape[0], max(y + box_h for _, y, _ in points) + 24)

    out = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
    for x, y, value in points:
        cv2.rectangle(out, (x, y), (x + box_w, y + box_h), (0, 0, 255), 2)
        cv2.putText(out, str(value), (x, y - 5), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 0, 255), 1)

    crop = out[min_y:max_y, min_x:max_x]
    if crop.size:
        crop = cv2.resize(crop, (crop.shape[1] * 4, crop.shape[0] * 4), interpolation=cv2.INTER_NEAREST)
    safe_name = Path(image_name).stem.replace(" ", "_")
    job_id = job_dir.name
    path = Path(tempfile.gettempdir()) / f"debug_{job_id}_{safe_name}_{block_name}_q{question_number}.jpg"
    cv2.imwrite(str(path), crop)
    return path


def main() -> None:
    args = parse_args()
    job_dir, auto_job = resolve_job_dir(args)
    if auto_job:
        print("WARNING: using latest job automatically")

    input_dir = job_dir / "inputs" / "vju_omr"
    template_path = input_dir / "template.json"
    if not template_path.exists():
        raise SystemExit(f"Missing template: {template_path}")

    images = list_images(job_dir)
    print(f"Job: {job_dir}")
    print("\nAvailable images:")
    for index, image in enumerate(images, start=1):
        print(f"  {index:02d}. {image.name}")
    print_job_rows(job_dir)

    image_path = resolve_image(args, images)
    if not args.image_name and args.page_index is None:
        print("WARNING: no --image-name/--page-index provided; using first sorted image")
    print(f"\nDebug image: {image_path.name}")
    print(f"Block: {args.block_name}")
    print(f"Question number: {args.question_number}")

    config, config_path, config_error = load_config(job_dir)
    if config_error is not None:
        print(f"WARNING: job config failed validation: {config_error}")
        print(f"WARNING: using fallback config: {config_path}")
    else:
        print(f"Config: {config_path}")

    template = Template(template_path, config)
    image_ops = template.image_instance_ops

    in_omr = cv2.imread(str(image_path), cv2.IMREAD_GRAYSCALE)
    if in_omr is None:
        raise SystemExit(f"Cannot read image: {image_path}")
    in_omr = image_ops.apply_preprocessors(str(image_path), in_omr, template)
    img = ImageUtils.resize_util(in_omr, template.page_dimensions[0], template.page_dimensions[1])
    if img.max() > img.min():
        img = ImageUtils.normalize_util(img)
    detection_img = image_ops.preprocess_gray_for_detection(img, config)

    apply_alignment_shifts(image_ops, config, template, img)
    strips, all_q_std_vals, global_std_thresh, global_thr = collect_threshold_context(
        template, detection_img, img, image_ops, config
    )

    target_block = None
    for field_block in template.field_blocks:
        if field_block.name == args.block_name:
            target_block = field_block
            break
    if target_block is None:
        names = ", ".join(b.name for b in template.field_blocks)
        raise SystemExit(f"Block not found: {args.block_name}. Available: {names}")

    if args.question_number < 1 or args.question_number > len(target_block.traverse_bubbles):
        raise SystemExit(
            f"Question {args.question_number} outside block range 1..{len(target_block.traverse_bubbles)}"
        )

    target_strip = target_block.traverse_bubbles[args.question_number - 1]
    target_tuple = None
    target_strip_index = None
    for index, item in enumerate(strips):
        field_block, strip, vals, raw_vals = item
        if field_block is target_block and strip is target_strip:
            target_tuple = item
            target_strip_index = index
            break
    if target_tuple is None:
        raise SystemExit("Internal error: target strip not found")

    _, _, enhanced_means, raw_means = target_tuple
    no_outliers = all_q_std_vals[target_strip_index] < global_std_thresh
    local_threshold = image_ops.get_local_threshold(
        enhanced_means,
        global_thr,
        no_outliers,
        plot_show=False,
    )
    threshold_debug = image_ops.get_threshold_debug_metrics(enhanced_means)
    box_w, box_h = target_block.bubble_dimensions

    detected = []
    invalid = []
    rows = []
    for idx, bubble in enumerate(target_strip):
        x, y = int(bubble.x + target_block.shift), int(bubble.y)
        roi = detection_img[y : y + box_h, x : x + box_w]
        fill_ratio = _fill_ratio(_get_binary(roi)) if roi.size else 0.0
        detected_by_threshold = local_threshold > enhanced_means[idx]
        validator_valid, invalid_reason = (None, "")
        added_to_detected = False
        drawn = False
        if detected_by_threshold:
            validator_valid, invalid_reason = is_bubble_valid(roi)
            drawn = True
            if validator_valid:
                detected.append(bubble)
                added_to_detected = True
            else:
                invalid.append((bubble, invalid_reason))
        else:
            validator_valid, invalid_reason = is_bubble_valid(roi) if roi.size else (False, "empty_roi")

        rows.append({
            "option": bubble.field_value,
            "field_label": bubble.field_label,
            "x": x,
            "y": y,
            "w": box_w,
            "h": box_h,
            "raw_mean": raw_means[idx],
            "enhanced_mean": enhanced_means[idx],
            "fill_ratio": fill_ratio,
            "detected_by_threshold": detected_by_threshold,
            "validator_valid": validator_valid,
            "invalid_reason": invalid_reason,
            "added_to_detected_bubbles": added_to_detected,
            "drawn_on_checked_image": drawn,
        })

    marked_options = [b.field_value for b in detected]
    selected_answer = "".join(marked_options)
    if len(marked_options) == 0:
        status, grouped_reason = "blank", ""
    elif len(marked_options) == 1:
        status, grouped_reason = "valid", ""
    else:
        status, grouped_reason = "multi_mark", "multiple_answers"

    crop_path = save_crop(job_dir, image_path.name, args.block_name, args.question_number, img, target_block, target_strip)

    print("\nThreshold context:")
    print(f"  global_threshold={global_thr:.2f}")
    print(f"  global_std_threshold={global_std_thresh:.2f}")
    print(f"  local_threshold={local_threshold:.2f}")
    print(f"  local_contrast={threshold_debug['spread']:.2f}")
    print(f"  max_jump={threshold_debug['max_jump']:.2f}")
    print(f"  jump_threshold={threshold_debug['jump_threshold']:.2f}")
    print(f"  no_outliers={no_outliers}")
    print(f"  block_shift={target_block.shift}")
    print(f"  crop={crop_path}")

    print(f"\n{args.block_name} question {args.question_number}:")
    for row in rows:
        added_to_marked = row["option"] in marked_options
        print(f"{row['option']}:")
        print(f"  field_label={row['field_label']}")
        print(f"  ROI x={row['x']} y={row['y']} w={row['w']} h={row['h']}")
        print(f"  raw_mean={row['raw_mean']:.2f}")
        print(f"  enhanced_mean={row['enhanced_mean']:.2f}")
        print(f"  fill_ratio={row['fill_ratio']:.3f}")
        print(f"  detected_by_threshold={row['detected_by_threshold']}")
        print(f"  validator_valid={row['validator_valid']}")
        print(f"  invalid_reason={row['invalid_reason']}")
        print(f"  added_to_detected_bubbles={row['added_to_detected_bubbles']}")
        print(f"  added_to_marked_options={added_to_marked}")
        print(f"  drawn_on_checked_image={row['drawn_on_checked_image']}")

    print("\nFinal grouped result:")
    print(f"  marked_options={marked_options}")
    print(f"  selected_answer={selected_answer}")
    print(f"  status={status}")
    print(f"  invalid_reason={grouped_reason}")


if __name__ == "__main__":
    main()
