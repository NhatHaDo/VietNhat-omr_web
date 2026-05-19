from __future__ import annotations

import cv2
import numpy as np


def fill_ratio(gray, cx: int, cy: int, radius: int) -> float:
    h, w = gray.shape[:2]
    r = max(2, int(radius))
    pad = max(2, int(round(r * 1.2)))
    x1 = max(0, int(cx - pad))
    y1 = max(0, int(cy - pad))
    x2 = min(w, int(cx + pad + 1))
    y2 = min(h, int(cy + pad + 1))
    roi = gray[y1:y2, x1:x2]
    if roi.size == 0:
        return 0.0

    blurred = cv2.GaussianBlur(roi, (3, 3), 0)
    _, binary = cv2.threshold(blurred, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    mask = np.zeros(binary.shape[:2], np.uint8)
    center = (int(round(cx - x1)), int(round(cy - y1)))
    inner_radius = max(1, int(round(r * 0.70)))
    cv2.circle(mask, center, inner_radius, 255, -1)
    total = max(1, cv2.countNonZero(mask))
    dark = cv2.countNonZero(cv2.bitwise_and(binary, binary, mask=mask))
    return float(dark) / float(total)


def status_for_ratio(ratio: float, threshold: float) -> str:
    band = max(0.04, min(0.12, threshold * 0.18))
    if abs(ratio - threshold) <= band:
        return "UNCERTAIN"
    return "FILLED" if ratio >= threshold else "EMPTY"

