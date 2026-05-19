"""
bubble_validator.py — VJU OMR Invalid Mark Detector
====================================================
Phát hiện các mẫu điền KHÔNG HỢP LỆ trong bubble OMR:
  - Dấu tích ✓  (checkmark)
  - Dấu X  ✗
  - Tô nửa ô  ◑
  - Tô nhẹ / chỉ viền  ◎

Cách dùng: import và gọi is_bubble_valid(roi) trước khi chấp nhận một bubble.
"""

import cv2
import numpy as np


# ── Tunable constants ──────────────────────────────────────────────────────────
# Tỉ lệ pixel tối / tổng pixel trong ROI → bubble được coi là "có tô"
FILL_RATIO_LOW   = 0.10   # dưới mức này = chưa tô (bỏ trống)
FILL_RATIO_HIGH  = 0.85   # trên mức này = hợp lệ (tô đặc)

# Tô đủ đặc nhưng phân bố không đều → nghi dấu tích / X / viết chữ
SPATIAL_STD_MAX  = 72.0   # std-dev của ma trận pixel tối; > ngưỡng này → không đều

# Quadrant imbalance: tỉ lệ tối nhất / nhạt nhất trong 4 góc ô
# Dấu tích / X thường tập trung ở 1-2 góc → imbalance cao
QUAD_RATIO_MAX   = 4.5    # > ngưỡng → lệch quá, coi là invalid
QUAD_SOFT_FILL_MIN = 0.28
QUAD_SOFT_FILL_MAX = 0.75
QUAD_RATIO_SOFT_MAX = 8.0

# Center-dot invalid mark: một chấm nhỏ ở giữa không phải tô bubble.
CENTER_DOT_MIN_FILL_RATIO = 0.10
CENTER_DOT_MAX_FILL_RATIO = 0.25
CENTER_DOT_MIN_CENTER_SHARE = 0.55
CENTER_DOT_SPATIAL_STD_MAX = 4.0

# Half-filled invalid mark: chỉ tô rõ một nửa trái/phải hoặc trên/dưới.
HALF_FILL_MIN_FILL_RATIO = 0.20
HALF_FILL_MAX_FILL_RATIO = 0.75
HALF_FILL_IMBALANCE_RATIO = 3.0
HALF_FILL_TB_IMBALANCE_RATIO = 3.25
HALF_FILL_MIN_DARK_HALF_RATIO = 0.35

# Thin stroke invalid mark: checkmark / X / diagonal hatching.
STROKE_MAX_FILL_RATIO = 0.60
STROKE_MIN_BBOX_COVERAGE = 0.50
STROKE_MAX_CONTOUR_EXTENT = 0.35

# Contour-based: nếu có nhiều blob tối tách biệt → dấu X / gạch chéo
MAX_DARK_BLOBS   = 2      # > số này → invalid

# Ngưỡng pixel được coi là "tối" (grayscale, ảnh đã invert nếu nền trắng)
DARK_PIXEL_THR   = 80     # pixel < giá trị này (sau normalize) là tối


def _get_binary(roi: np.ndarray) -> np.ndarray:
    """Chuyển ROI sang binary: pixel tối = 255, sáng = 0."""
    # Normalize về 0-255
    norm = cv2.normalize(roi, None, 0, 255, cv2.NORM_MINMAX).astype(np.uint8)
    # Otsu threshold — tự động tìm ngưỡng tốt nhất
    _, binary = cv2.threshold(norm, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    return binary


def _fill_ratio(binary: np.ndarray) -> float:
    """Tỉ lệ pixel tối trong ROI."""
    total = binary.size
    if total == 0:
        return 0.0
    return float(np.count_nonzero(binary)) / total


def _spatial_std(binary: np.ndarray) -> float:
    """
    Std-dev của vị trí các pixel tối.
    Tô đặc đều → std nhỏ (tâm phân bố đều).
    Dấu tích / gạch chéo → pixel tối tập trung ở một phía → std lớn.
    """
    ys, xs = np.where(binary > 0)
    if len(xs) < 5:
        return 0.0
    return float(np.std(xs) + np.std(ys))


def _quadrant_ratio(binary: np.ndarray) -> float:
    """
    Chia ROI thành 4 góc, so sánh góc tối nhất / góc nhạt nhất.
    Dấu tích / X → lệch mạnh → ratio cao.
    """
    h, w = binary.shape
    mh, mw = h // 2, w // 2
    quads = [
        binary[:mh, :mw],    # top-left
        binary[:mh, mw:],    # top-right
        binary[mh:, :mw],    # bottom-left
        binary[mh:, mw:],    # bottom-right
    ]
    counts = [float(np.count_nonzero(q)) for q in quads]
    max_c, min_c = max(counts), min(counts)
    if min_c < 1:
        min_c = 1.0
    return max_c / min_c


def _dark_blob_count(binary: np.ndarray) -> int:
    """
    Đếm số vùng tối tách biệt (connected components).
    Tô đặc → 1 blob lớn.
    Dấu X → 2 blob (hai đường chéo).
    Dấu tích → 2 blob hoặc 1 blob hình chữ V.
    """
    # Làm mịn nhẹ để nối các pixel rời nhau
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    closed = cv2.morphologyEx(binary, cv2.MORPH_CLOSE, kernel)
    num_labels, _, stats, _ = cv2.connectedComponentsWithStats(closed)
    # Bỏ background (label 0), chỉ đếm component đủ lớn
    min_area = max(4, binary.size * 0.01)   # ≥ 1% diện tích ROI
    significant = sum(
        1 for i in range(1, num_labels)
        if stats[i, cv2.CC_STAT_AREA] >= min_area
    )
    return significant


def _is_center_dot(binary: np.ndarray, fill_ratio: float) -> bool:
    if not (CENTER_DOT_MIN_FILL_RATIO <= fill_ratio <= CENTER_DOT_MAX_FILL_RATIO):
        return False

    total_dark = int(np.count_nonzero(binary))
    if total_dark == 0:
        return False

    h, w = binary.shape
    center_w = max(1, int(round(w * 0.40)))
    center_h = max(1, int(round(h * 0.40)))
    x1 = max(0, (w - center_w) // 2)
    y1 = max(0, (h - center_h) // 2)
    center = binary[y1 : y1 + center_h, x1 : x1 + center_w]
    center_share = float(np.count_nonzero(center)) / float(total_dark)
    if center_share >= CENTER_DOT_MIN_CENTER_SHARE:
        return True
    return _spatial_std(binary) < CENTER_DOT_SPATIAL_STD_MAX


def _is_half_filled(binary: np.ndarray, fill_ratio: float) -> bool:
    if not (HALF_FILL_MIN_FILL_RATIO <= fill_ratio < HALF_FILL_MAX_FILL_RATIO):
        return False

    h, w = binary.shape
    mh, mw = h // 2, w // 2
    left = binary[:, :mw]
    right = binary[:, mw:]
    top = binary[:mh, :]
    bottom = binary[mh:, :]

    left_ratio = float(np.count_nonzero(left)) / float(max(1, left.size))
    right_ratio = float(np.count_nonzero(right)) / float(max(1, right.size))
    top_ratio = float(np.count_nonzero(top)) / float(max(1, top.size))
    bottom_ratio = float(np.count_nonzero(bottom)) / float(max(1, bottom.size))

    lr_ratio = max(left_ratio, right_ratio) / (min(left_ratio, right_ratio) + 1e-6)
    tb_ratio = max(top_ratio, bottom_ratio) / (min(top_ratio, bottom_ratio) + 1e-6)
    darkest_half = max(left_ratio, right_ratio, top_ratio, bottom_ratio)

    return (
        darkest_half >= HALF_FILL_MIN_DARK_HALF_RATIO
        and (
            lr_ratio >= HALF_FILL_IMBALANCE_RATIO
            or tb_ratio >= HALF_FILL_TB_IMBALANCE_RATIO
        )
    )


def _is_stroke_mark(binary: np.ndarray, fill_ratio: float) -> bool:
    if fill_ratio >= STROKE_MAX_FILL_RATIO:
        return False

    contours, _ = cv2.findContours(binary, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return False

    largest = max(contours, key=cv2.contourArea)
    contour_area = float(cv2.contourArea(largest))
    x, y, w, h = cv2.boundingRect(largest)
    bbox_area = float(max(1, w * h))
    bubble_area = float(max(1, binary.shape[0] * binary.shape[1]))
    bbox_coverage = bbox_area / bubble_area
    contour_extent = contour_area / bbox_area

    return (
        bbox_coverage > STROKE_MIN_BBOX_COVERAGE
        and contour_extent < STROKE_MAX_CONTOUR_EXTENT
    )


def _allow_soft_quadrant_imbalance(fill_ratio: float, qratio: float) -> bool:
    return (
        QUAD_SOFT_FILL_MIN <= fill_ratio < QUAD_SOFT_FILL_MAX
        and qratio <= QUAD_RATIO_SOFT_MAX
    )


def is_bubble_valid(roi: np.ndarray) -> tuple[bool, str]:
    """
    Kiểm tra xem một bubble ROI có phải mẫu điền hợp lệ không.

    Parameters
    ----------
    roi : np.ndarray
        Vùng ảnh grayscale của bubble (đã cắt ra từ phiếu).

    Returns
    -------
    (is_valid, reason) : tuple[bool, str]
        is_valid = True  → tô đặc hợp lệ
        is_valid = False → không hợp lệ, reason giải thích lý do
    """
    if roi is None or roi.size == 0:
        return False, "empty_roi"

    binary = _get_binary(roi)
    ratio  = _fill_ratio(binary)

    # 1. Quá nhạt → chưa tô (bỏ trống) — OMRChecker thường lọc trước,
    #    nhưng thêm để chắc chắn
    if ratio < FILL_RATIO_LOW:
        return False, "too_light"

    # 2. Tô đặc hoàn toàn (≥ 85%) → chắc chắn hợp lệ, không cần check thêm
    if ratio >= FILL_RATIO_HIGH:
        return True, "fully_filled"

    # --- Vùng xám 10%–85%: cần kiểm tra thêm ---

    # 3. Spatial std-dev — phân bố pixel tối không đều
    spatial = _spatial_std(binary)
    if spatial > SPATIAL_STD_MAX:
        return False, f"uneven_distribution(std={spatial:.1f})"

    if _is_center_dot(binary, ratio):
        return False, "center_dot"

    if _is_half_filled(binary, ratio):
        return False, "half_fill"

    if _is_stroke_mark(binary, ratio):
        return False, "stroke_mark"

    # 4. Quadrant imbalance — tập trung ở một góc (dấu tích / X).
    # Bubbles filled by hand can be slightly off-center. If the mark has enough
    # fill to look like a real MCQ mark and the imbalance is only moderately
    # above the old threshold, keep checking instead of rejecting immediately.
    qratio = _quadrant_ratio(binary)
    if qratio > QUAD_RATIO_MAX and not _allow_soft_quadrant_imbalance(ratio, qratio):
        return False, f"corner_concentrated(ratio={qratio:.1f})"

    # 5. Nhiều blob tối → dấu X / gạch chéo
    blobs = _dark_blob_count(binary)
    if blobs > MAX_DARK_BLOBS:
        return False, f"multiple_blobs({blobs})"

    return True, "valid"


def classify_bubble_roi(roi: np.ndarray) -> str:
    """
    Trả về nhãn phân loại cho bubble:
      'valid'   → tô đặc hợp lệ
      'empty'   → bỏ trống
      'invalid' → mẫu điền không hợp lệ (dấu tích, X, nửa tô, v.v.)
    """
    if roi is None or roi.size == 0:
        return "empty"
    binary = _get_binary(roi)
    ratio  = _fill_ratio(binary)
    if ratio < FILL_RATIO_LOW:
        return "empty"
    valid, _ = is_bubble_valid(roi)
    return "valid" if valid else "invalid"
