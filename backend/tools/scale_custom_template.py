#!/usr/bin/env python3
"""
Scale one custom OMR form from its original page coordinate space to 1000x1414.

This script is intentionally non-destructive:
- reads mau_phieu_moi.template.json and mau_phieu_moi.areas.json
- writes mau_phieu_moi.template.SCALED.json and mau_phieu_moi.areas.SCALED.json
- prints a review summary
"""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
CUSTOM_FORMS = ROOT / "omr_core" / "custom_forms"
FORM_ID = "mau_phieu_moi"

SOURCE_W = 2480
SOURCE_H = 3508
TARGET_W = 1000
TARGET_H = 1414
SCALE_X = TARGET_W / SOURCE_W``
SCALE_Y = TARGET_H / SOURCE_H


def scaled_x(value: Any) -> int:
    return int(round(float(value) * SCALE_X))


def scaled_y(value: Any) -> int:
    return int(round(float(value) * SCALE_Y))


def scale_xy_pair(pair: Any) -> list[int]:
    if not isinstance(pair, list) or len(pair) < 2:
        raise ValueError(f"Expected [x, y], got {pair!r}")
    return [scaled_x(pair[0]), scaled_y(pair[1])]


def scale_wh_pair(pair: Any) -> list[int]:
    if not isinstance(pair, list) or len(pair) < 2:
        raise ValueError(f"Expected [w, h], got {pair!r}")
    return [max(1, scaled_x(pair[0])), max(1, scaled_y(pair[1]))]


def scale_box(box: Any) -> list[int]:
    if not isinstance(box, list) or len(box) < 4:
        raise ValueError(f"Expected [x1, y1, x2, y2], got {box!r}")
    return [scaled_x(box[0]), scaled_y(box[1]), scaled_x(box[2]), scaled_y(box[3])]


def read_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, data: Any) -> None:
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


def scale_template(template: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    scaled = copy.deepcopy(template)
    summary: list[str] = []

    old_dims = scaled.get("pageDimensions")
    scaled["pageDimensions"] = [TARGET_W, TARGET_H]
    summary.append(f"template.pageDimensions: {old_dims} -> {scaled['pageDimensions']}")

    field_blocks = scaled.get("fieldBlocks") or {}
    for block_name, block in field_blocks.items():
        if "origin" in block:
            old = block["origin"]
            block["origin"] = scale_xy_pair(old)
            summary.append(f"{block_name}.origin: {old} -> {block['origin']}")

        if "bubbleDimensions" in block:
            old = block["bubbleDimensions"]
            block["bubbleDimensions"] = scale_wh_pair(old)
            summary.append(f"{block_name}.bubbleDimensions: {old} -> {block['bubbleDimensions']}")

        if "bubblesGap" in block:
            old = block["bubblesGap"]
            block["bubblesGap"] = max(1, scaled_x(old))
            summary.append(f"{block_name}.bubblesGap: {old} -> {block['bubblesGap']}")

        if "labelsGap" in block:
            old = block["labelsGap"]
            block["labelsGap"] = max(1, scaled_y(old))
            summary.append(f"{block_name}.labelsGap: {old} -> {block['labelsGap']}")

    return scaled, summary


def scale_areas(areas: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[str]]:
    scaled = copy.deepcopy(areas)
    summary: list[str] = []

    for idx, area in enumerate(scaled, start=1):
        label = area.get("blockName") or area.get("key") or f"area_{idx}"

        if "box" in area and area["box"]:
            old = area["box"]
            area["box"] = scale_box(old)
            summary.append(f"{label}.box: {old} -> {area['box']}")

        if "origin" in area and area["origin"]:
            old = area["origin"]
            area["origin"] = scale_xy_pair(old)
            summary.append(f"{label}.origin: {old} -> {area['origin']}")

        if "bubbleDimensions" in area and area["bubbleDimensions"]:
            old = area["bubbleDimensions"]
            area["bubbleDimensions"] = scale_wh_pair(old)
            summary.append(f"{label}.bubbleDimensions: {old} -> {area['bubbleDimensions']}")

        if "bubblesGap" in area and area["bubblesGap"] is not None:
            old = area["bubblesGap"]
            area["bubblesGap"] = max(1, scaled_x(old))
            summary.append(f"{label}.bubblesGap: {old} -> {area['bubblesGap']}")

        if "labelsGap" in area and area["labelsGap"] is not None:
            old = area["labelsGap"]
            area["labelsGap"] = max(1, scaled_y(old))
            summary.append(f"{label}.labelsGap: {old} -> {area['labelsGap']}")

    return scaled, summary


def main() -> None:
    template_path = CUSTOM_FORMS / f"{FORM_ID}.template.json"
    areas_path = CUSTOM_FORMS / f"{FORM_ID}.areas.json"
    scaled_template_path = CUSTOM_FORMS / f"{FORM_ID}.template.SCALED.json"
    scaled_areas_path = CUSTOM_FORMS / f"{FORM_ID}.areas.SCALED.json"

    template = read_json(template_path)
    areas = read_json(areas_path)

    scaled_template, template_summary = scale_template(template)
    scaled_areas, areas_summary = scale_areas(areas)

    write_json(scaled_template_path, scaled_template)
    write_json(scaled_areas_path, scaled_areas)

    print("Custom form scale preview")
    print(f"form_id: {FORM_ID}")
    print(f"source: {SOURCE_W}x{SOURCE_H}")
    print(f"target: {TARGET_W}x{TARGET_H}")
    print(f"scaleX: {SCALE_X:.8f}")
    print(f"scaleY: {SCALE_Y:.8f}")
    print(f"wrote: {scaled_template_path}")
    print(f"wrote: {scaled_areas_path}")
    print()
    print("[template changes]")
    for item in template_summary:
        print(f"- {item}")
    print()
    print("[areas changes]")
    for item in areas_summary:
        print(f"- {item}")
    print()
    print("Original files were not modified.")


if __name__ == "__main__":
    main()
