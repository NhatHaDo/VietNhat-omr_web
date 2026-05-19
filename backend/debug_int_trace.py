#!/usr/bin/env python3
"""Focused QTYPE_INT block trace for one explicit job/image."""

from __future__ import annotations

import argparse
from pathlib import Path

import cv2
import numpy as np
import sys

BACKEND_DIR = Path(__file__).resolve().parent
REPO_DIR = BACKEND_DIR.parent
sys.path.insert(0, str(BACKEND_DIR))

from debug_question_trace import (
    apply_alignment_shifts,
    collect_threshold_context,
    list_images,
    load_config,
    print_job_rows,
    resolve_image,
    resolve_job_dir,
)
from src.template import Template
from src.utils.image import ImageUtils


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Trace one QTYPE_INT block")
    parser.add_argument("--job-id")
    parser.add_argument("--job-dir")
    parser.add_argument("--image-name")
    parser.add_argument("--page-index", type=int)
    parser.add_argument("--block-name", default="SoBaoDanh")
    parser.add_argument("--expected", default="")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    job_dir, auto_job = resolve_job_dir(args)
    if auto_job:
        print("WARNING: using latest job automatically")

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
    if args.expected:
        print(f"Expected visual digits: {args.expected}")

    input_dir = job_dir / "inputs" / "vju_omr"
    config, config_path, config_error = load_config(job_dir)
    if config_error is not None:
        print(f"WARNING: job config failed validation: {config_error}")
        print(f"WARNING: using fallback config: {config_path}")
    else:
        print(f"Config: {config_path}")

    template = Template(input_dir / "template.json", config)
    image_ops = template.image_instance_ops
    img0 = cv2.imread(str(image_path), cv2.IMREAD_GRAYSCALE)
    if img0 is None:
        raise SystemExit(f"Cannot read image: {image_path}")
    img0 = image_ops.apply_preprocessors(str(image_path), img0, template)
    img = ImageUtils.resize_util(img0, template.page_dimensions[0], template.page_dimensions[1])
    if img.max() > img.min():
        img = ImageUtils.normalize_util(img)
    detection_img = image_ops.preprocess_gray_for_detection(img, config)
    apply_alignment_shifts(image_ops, config, template, img)

    strips, all_q_std_vals, global_std_thresh, global_thr = collect_threshold_context(
        template, detection_img, img, image_ops, config
    )

    target = next((block for block in template.field_blocks if block.name == args.block_name), None)
    if target is None:
        raise SystemExit(f"Block not found: {args.block_name}")

    threshold_params = getattr(config, "threshold_params", {})
    max_inner_mean = float(getattr(threshold_params, "INT_BLOCK_MAX_INNER_MEAN", 175))
    min_gap = float(getattr(threshold_params, "INT_BLOCK_MIN_GAP", 15))
    print(f"\nINT guards: INT_BLOCK_MAX_INNER_MEAN={max_inner_mean} INT_BLOCK_MIN_GAP={min_gap}")
    print(f"global_threshold={global_thr:.2f} global_std_threshold={global_std_thresh:.2f}")
    print(f"block_shift={target.shift}")

    selected_digits = []
    for col_index, strip in enumerate(target.traverse_bubbles, start=1):
        strip_tuple = None
        strip_index = None
        for idx, item in enumerate(strips):
            field_block, item_strip, vals, raw_vals = item
            if field_block is target and item_strip is strip:
                strip_tuple = item
                strip_index = idx
                break
        if strip_tuple is None:
            raise SystemExit("Internal error: strip not found")

        _, _, enhanced_means, raw_means = strip_tuple
        no_outliers = all_q_std_vals[strip_index] < global_std_thresh
        local_threshold = image_ops.get_local_threshold(
            enhanced_means,
            global_thr,
            no_outliers,
            plot_show=False,
        )

        metrics = []
        box_w, box_h = target.bubble_dimensions
        for idx, bubble in enumerate(strip):
            x, y = int(bubble.x + target.shift), int(bubble.y)
            inner = image_ops.get_inner_bubble_metrics(detection_img, x, y, box_w, box_h)
            metrics.append({
                "bubble": bubble,
                "value": bubble.field_value,
                "x": x,
                "y": y,
                "w": box_w,
                "h": box_h,
                "inner_mean": inner["mean"],
                "full_mean": raw_means[idx],
                "enhanced_full_mean": enhanced_means[idx],
                "fill_ratio": inner["fill_ratio"],
            })

        ranked = sorted(metrics, key=lambda item: (item["inner_mean"], -item["fill_ratio"]))
        best = ranked[0]
        second = ranked[1] if len(ranked) > 1 else None
        median_mean = float(np.median([m["inner_mean"] for m in metrics]))
        median_fill = float(np.median([m["fill_ratio"] for m in metrics]))
        gap = second["inner_mean"] - best["inner_mean"] if second else 0.0
        median_gap = median_mean - best["inner_mean"]
        fill_gap = best["fill_ratio"] - median_fill
        passes_guards = best["inner_mean"] <= max_inner_mean and gap >= min_gap
        selected = (
            passes_guards
            and median_gap >= 12.0
            and (fill_gap >= 0.03 or best["fill_ratio"] >= median_fill * 1.25)
        )

        if selected:
            decision = "selected"
            selected_digits.append(best["value"])
        elif best["inner_mean"] > max_inner_mean:
            decision = "rejected_too_light_or_empty"
            selected_digits.append("")
        elif gap < min_gap:
            decision = "rejected_uncertain_gap"
            selected_digits.append("")
        else:
            decision = "rejected_not_enough_group_contrast"
            selected_digits.append("")

        expected_digit = args.expected[col_index - 1] if col_index <= len(args.expected) else ""
        print(f"\nColumn {col_index:02d}")
        if expected_digit:
            print(f"  expected_digit={expected_digit}")
        print(f"  best_digit={best['value']}")
        print(f"  best_inner={best['inner_mean']:.2f}")
        print(f"  second_inner={second['inner_mean']:.2f}" if second else "  second_inner=N/A")
        print(f"  gap={gap:.2f}")
        print(f"  median_inner={median_mean:.2f}")
        print(f"  median_gap={median_gap:.2f}")
        print(f"  median_fill={median_fill:.3f}")
        print(f"  fill_gap={fill_gap:.3f}")
        print(f"  local_threshold={local_threshold:.2f}")
        print(f"  guard_decision={decision}")
        print(f"  final_selected_digit={best['value'] if selected else ''}")
        print(f"  drawn_on_checked_image={selected}")
        print("  ranked candidates:")
        for rank, item in enumerate(ranked, start=1):
            print(
                f"    rank{rank:02d} digit={item['value']} "
                f"roi=({item['x']},{item['y']},{item['w']},{item['h']}) "
                f"inner_mean={item['inner_mean']:.2f} "
                f"full_mean={item['full_mean']:.2f} "
                f"enhanced_full_mean={item['enhanced_full_mean']:.2f} "
                f"fill_ratio={item['fill_ratio']:.3f}"
            )

    print("\nFinal block result:")
    print(f"  {args.block_name}={''.join(selected_digits)}")


if __name__ == "__main__":
    main()
