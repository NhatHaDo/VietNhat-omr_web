from __future__ import annotations

import base64
import math
from typing import Any

import cv2
import numpy as np

from .cluster import cluster_1d, nearest_index
from .debug import draw_overlay
from .fill import fill_ratio, status_for_ratio


def decode_image_base64(image_base64: str):
    raw = str(image_base64 or "").strip()
    if "," in raw:
        raw = raw.split(",", 1)[1]
    data = base64.b64decode(raw)
    arr = np.frombuffer(data, np.uint8)
    image = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("Không decode được image_base64")
    return image


def as_int(value: Any, default: int, minimum: int | None = None, maximum: int | None = None) -> int:
    try:
        parsed = int(float(str(value).replace(",", ".")))
    except (TypeError, ValueError):
        parsed = default
    if minimum is not None:
        parsed = max(minimum, parsed)
    if maximum is not None:
        parsed = min(maximum, parsed)
    return parsed


def as_float(value: Any, default: float, minimum: float | None = None, maximum: float | None = None) -> float:
    try:
        parsed = float(str(value).replace(",", "."))
    except (TypeError, ValueError):
        parsed = default
    if minimum is not None:
        parsed = max(minimum, parsed)
    if maximum is not None:
        parsed = min(maximum, parsed)
    return parsed


def clamp_bbox(bbox: dict, image_shape) -> dict:
    img_h, img_w = image_shape[:2]
    x = as_int(bbox.get("x"), 0)
    y = as_int(bbox.get("y"), 0)
    w = as_int(bbox.get("w"), img_w, minimum=1)
    h = as_int(bbox.get("h"), img_h, minimum=1)
    x1 = max(0, min(img_w - 1, x))
    y1 = max(0, min(img_h - 1, y))
    x2 = max(x1 + 1, min(img_w, x1 + w))
    y2 = max(y1 + 1, min(img_h, y1 + h))
    return {"x": x1, "y": y1, "w": x2 - x1, "h": y2 - y1}


def candidate_key(cx: float, cy: float, bucket: int = 4) -> tuple[int, int]:
    return round(cx / bucket), round(cy / bucket)


def threshold_variants(gray):
    blurred = cv2.GaussianBlur(gray, (3, 3), 0)
    _, otsu_inv = cv2.threshold(blurred, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    adaptive_inv = cv2.adaptiveThreshold(
        blurred,
        255,
        cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv2.THRESH_BINARY_INV,
        31,
        8,
    )
    kernel = np.ones((2, 2), np.uint8)
    return [
        cv2.morphologyEx(otsu_inv, cv2.MORPH_OPEN, kernel),
        cv2.morphologyEx(adaptive_inv, cv2.MORPH_OPEN, kernel),
    ]


def default_reject_stats() -> dict[str, int]:
    return {
        "circularity": 0,
        "aspect_ratio": 0,
        "ring_structure": 0,
        "border_touch": 0,
        "duplicate": 0,
        "radius_outlier": 0,
    }


def ring_metrics(gray, cx: float, cy: float, radius: float) -> dict[str, float]:
    h, w = gray.shape[:2]
    r = max(2.0, float(radius))
    pad = max(2, int(round(r * 1.35)))
    x1 = max(0, int(round(cx - pad)))
    y1 = max(0, int(round(cy - pad)))
    x2 = min(w, int(round(cx + pad + 1)))
    y2 = min(h, int(round(cy + pad + 1)))
    roi = gray[y1:y2, x1:x2]
    if roi.size == 0:
        return {"inner_mean": 255.0, "outer_mean": 255.0, "contrast": 0.0, "edge_strength": 0.0, "inner_dark": 0.0}

    yy, xx = np.ogrid[:roi.shape[0], :roi.shape[1]]
    local_cx = float(cx - x1)
    local_cy = float(cy - y1)
    dist = np.sqrt((xx - local_cx) ** 2 + (yy - local_cy) ** 2)
    inner_mask = dist <= r * 0.48
    outer_mask = (dist >= r * 0.70) & (dist <= r * 1.08)
    if not np.any(inner_mask) or not np.any(outer_mask):
        return {"inner_mean": 255.0, "outer_mean": 255.0, "contrast": 0.0, "edge_strength": 0.0, "inner_dark": 0.0}

    inner_mean = float(np.mean(roi[inner_mask]))
    outer_mean = float(np.mean(roi[outer_mask]))
    contrast = abs(inner_mean - outer_mean)
    edges = cv2.Canny(cv2.GaussianBlur(roi, (3, 3), 0), 50, 130)
    edge_strength = float(cv2.countNonZero(edges[outer_mask.astype(np.uint8) > 0])) / float(max(1, np.count_nonzero(outer_mask)))
    inner_dark = float(np.mean(roi[inner_mask] < 140))
    return {
        "inner_mean": inner_mean,
        "outer_mean": outer_mean,
        "contrast": contrast,
        "edge_strength": edge_strength,
        "inner_dark": inner_dark,
    }


def is_border_touch(item: dict, gray_shape) -> bool:
    h, w = gray_shape[:2]
    margin = max(2.0, float(item["r"]) * 0.5)
    return (
        item["cx"] < margin
        or item["cy"] < margin
        or item["cx"] > w - margin
        or item["cy"] > h - margin
    )


def build_candidate(
    gray,
    *,
    cx: float,
    cy: float,
    r: float,
    x: int,
    y: int,
    w: int,
    h: int,
    source: str,
    area_ratio: float = 0.72,
    circularity: float = 1.0,
) -> dict:
    metrics = ring_metrics(gray, cx, cy, r)
    contrast_score = min(1.0, metrics["contrast"] / 35.0)
    edge_score = min(1.0, metrics["edge_strength"] * 6.0)
    circularity_score = max(0.0, 1.0 - abs(1.0 - circularity))
    area_score = max(0.0, 1.0 - abs(0.72 - area_ratio))
    filled_bonus = min(0.35, metrics["inner_dark"] * 0.35)
    score = (circularity_score * 2.0) + (contrast_score * 1.4) + (edge_score * 1.2) + (area_score * 0.7) + filled_bonus
    return {
        "cx": float(cx),
        "cy": float(cy),
        "r": float(r),
        "x": int(x),
        "y": int(y),
        "w": int(w),
        "h": int(h),
        "source": source,
        "score": float(score),
        "circularity": float(circularity),
        "area_ratio": float(area_ratio),
        "ring_contrast": float(metrics["contrast"]),
        "edge_strength": float(metrics["edge_strength"]),
        "inner_dark": float(metrics["inner_dark"]),
    }


def validate_candidate(item: dict, gray_shape, reject_stats: dict[str, int], rejected: list[dict]) -> bool:
    circularity = float(item.get("circularity", 0.0))
    if circularity < 0.65 or circularity > 1.35:
        reject_stats["circularity"] += 1
        rejected.append({**item, "reject_reason": "circularity"})
        return False

    aspect = float(item["w"]) / float(max(1, item["h"]))
    if aspect < 0.75 or aspect > 1.25:
        reject_stats["aspect_ratio"] += 1
        rejected.append({**item, "reject_reason": "aspect_ratio"})
        return False

    if is_border_touch(item, gray_shape):
        reject_stats["border_touch"] += 1
        rejected.append({**item, "reject_reason": "border_touch"})
        return False

    # Empty bubbles need ring/inner contrast. Filled bubbles can have less
    # ring contrast, but should still produce a strong circular edge or dark center.
    if item.get("ring_contrast", 0.0) < 4.0 and item.get("edge_strength", 0.0) < 0.12 and item.get("inner_dark", 0.0) < 0.45:
        reject_stats["ring_structure"] += 1
        rejected.append({**item, "reject_reason": "ring_structure"})
        return False

    return True


def contour_candidates(gray, min_radius: int, max_radius: int, reject_stats: dict[str, int], rejected: list[dict]) -> tuple[list[dict], int]:
    min_size = max(2, min_radius * 2)
    max_size = max(min_size + 1, max_radius * 2)
    raw_count = 0
    by_center: dict[tuple[int, int], dict] = {}
    for binary in threshold_variants(gray):
        contours, _ = cv2.findContours(binary, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        raw_count += len(contours)
        for contour in contours:
            x, y, w, h = cv2.boundingRect(contour)
            if w < min_size or h < min_size or w > max_size or h > max_size:
                continue
            aspect = w / float(max(1, h))
            if aspect < 0.75 or aspect > 1.25:
                reject_stats["aspect_ratio"] += 1
                continue
            area = cv2.contourArea(contour)
            rect_area = float(w * h)
            if rect_area <= 0:
                continue
            area_ratio = area / rect_area
            if area_ratio < 0.16 or area_ratio > 0.90:
                continue
            peri = cv2.arcLength(contour, True)
            circularity = 0.0 if peri <= 0 else (4.0 * math.pi * area) / (peri * peri)
            if circularity < 0.65 or circularity > 1.35:
                reject_stats["circularity"] += 1
                continue
            cx = x + w / 2.0
            cy = y + h / 2.0
            r = (w + h) / 4.0
            item = build_candidate(
                gray,
                cx=cx,
                cy=cy,
                r=r,
                x=x,
                y=y,
                w=w,
                h=h,
                source="contour",
                area_ratio=area_ratio,
                circularity=circularity,
            )
            if not validate_candidate(item, gray.shape, reject_stats, rejected):
                continue
            key = candidate_key(cx, cy)
            previous = by_center.get(key)
            if previous is None or item["score"] > previous["score"]:
                by_center[key] = item
    return list(by_center.values()), raw_count


def hough_candidates(gray, min_radius: int, max_radius: int, reject_stats: dict[str, int], rejected: list[dict]) -> tuple[list[dict], int]:
    blurred = cv2.GaussianBlur(gray, (5, 5), 0)
    equalized = cv2.equalizeHist(blurred)
    circles = cv2.HoughCircles(
        equalized,
        cv2.HOUGH_GRADIENT,
        dp=1.2,
        minDist=max(10, int(round(min_radius * 4.0))),
        param1=70,
        param2=23,
        minRadius=max(2, min_radius),
        maxRadius=max(max_radius, min_radius + 1),
    )
    if circles is None:
        return [], 0
    out = []
    for cx, cy, r in np.round(circles[0, :]).astype(int):
        if r < min_radius or r > max_radius:
            continue
        item = build_candidate(
            gray,
            cx=float(cx),
            cy=float(cy),
            r=float(r),
            x=int(cx - r),
            y=int(cy - r),
            w=int(r * 2),
            h=int(r * 2),
            source="hough",
            area_ratio=0.72,
            circularity=1.0,
        )
        if validate_candidate(item, gray.shape, reject_stats, rejected):
            out.append(item)
    return out, len(out)


def merge_candidates(candidates: list[dict], reject_stats: dict[str, int], rejected: list[dict]) -> list[dict]:
    merged: list[dict] = []
    for item in sorted(candidates, key=lambda c: c.get("score", 0.0), reverse=True):
        duplicate_idx = None
        for idx, existing in enumerate(merged):
            distance = math.hypot(item["cx"] - existing["cx"], item["cy"] - existing["cy"])
            if distance < max(4.0, min(item["r"], existing["r"]) * 0.8):
                duplicate_idx = idx
                break
        if duplicate_idx is None:
            merged.append(item)
            continue
        existing = merged[duplicate_idx]
        reject_stats["duplicate"] += 1
        if item.get("score", 0) > existing.get("score", 0):
            merged[duplicate_idx] = item
            rejected.append({**existing, "reject_reason": "duplicate"})
        else:
            rejected.append({**item, "reject_reason": "duplicate"})
    return merged


def reject_radius_outliers(candidates: list[dict], reject_stats: dict[str, int], rejected: list[dict]) -> list[dict]:
    if len(candidates) < 6:
        return candidates
    median_radius = float(np.median([item["r"] for item in candidates]))
    low = median_radius * 0.50
    high = median_radius * 2.0
    kept = []
    for item in candidates:
        if item["r"] < low or item["r"] > high:
            reject_stats["radius_outlier"] += 1
            rejected.append({**item, "reject_reason": "radius_outlier"})
        else:
            item["radius_median"] = median_radius
            # radius consistency term requested in score; apply after median exists.
            consistency = max(0.0, 1.0 - abs(item["r"] - median_radius) / max(median_radius, 0.001))
            item["score"] = float(item.get("score", 0.0) + consistency)
            kept.append(item)
    return sorted(kept, key=lambda item: item.get("score", 0.0), reverse=True)


def detect(payload: dict) -> dict:
    image = decode_image_base64(payload.get("image_base64", ""))
    bbox = clamp_bbox(payload.get("bbox") or {}, image.shape)
    threshold = as_float(payload.get("threshold"), 0.4, minimum=0.01, maximum=0.99)
    min_radius = as_int(payload.get("min_radius"), 4, minimum=2)
    max_radius = as_int(payload.get("max_radius"), 30, minimum=min_radius + 1)
    mode = str(payload.get("mode") or "raw")

    crop = image[bbox["y"]:bbox["y"] + bbox["h"], bbox["x"]:bbox["x"] + bbox["w"]]
    if crop.size == 0:
        raise ValueError("bbox không tạo được crop hợp lệ")

    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    reject_stats = default_reject_stats()
    rejected: list[dict] = []
    contour_items, contour_raw = contour_candidates(gray, min_radius, max_radius, reject_stats, rejected)
    hough_items, hough_raw = hough_candidates(gray, min_radius, max_radius, reject_stats, rejected)
    kept = merge_candidates(contour_items + hough_items, reject_stats, rejected)
    kept = reject_radius_outliers(kept, reject_stats, rejected)

    rows = cluster_1d([item["cy"] for item in kept])
    cols = cluster_1d([item["cx"] for item in kept])

    bubbles = []
    for item in kept:
        ratio = fill_ratio(gray, int(round(item["cx"])), int(round(item["cy"])), int(round(item["r"])))
        status = status_for_ratio(ratio, threshold)
        row = nearest_index(item["cy"], rows)
        col = nearest_index(item["cx"], cols)
        bubbles.append({
            "cx": int(round(bbox["x"] + item["cx"])),
            "cy": int(round(bbox["y"] + item["cy"])),
            "r": round(float(item["r"]), 2),
            "row": row,
            "col": col,
            "fill_ratio": round(float(ratio), 4),
            "status": status,
            "source": item.get("source") or "contour",
        })
    bubbles.sort(key=lambda b: (b.get("row") if b.get("row") is not None else 9999, b.get("col") if b.get("col") is not None else 9999, b["cy"], b["cx"]))

    filled_count = len([item for item in bubbles if item["status"] == "FILLED"])
    empty_count = len([item for item in bubbles if item["status"] == "EMPTY"])
    uncertain_count = len([item for item in bubbles if item["status"] == "UNCERTAIN"])
    return {
        "ok": True,
        "mode": mode,
        "bbox": bbox,
        "bubbles": bubbles,
        "rows": [round(bbox["y"] + value, 2) for value in rows],
        "cols": [round(bbox["x"] + value, 2) for value in cols],
        "debug": {
            "raw_candidates": len(contour_items) + len(hough_items),
            "scanned_candidates": contour_raw + hough_raw,
            "contour_raw": contour_raw,
            "hough_raw": hough_raw,
            "kept_candidates": len(kept),
            "filled_count": filled_count,
            "empty_count": empty_count,
            "uncertain_count": uncertain_count,
            "reject_stats": reject_stats,
        },
        "overlay_image_base64": draw_overlay(image, bbox, bubbles, rejected),
    }
