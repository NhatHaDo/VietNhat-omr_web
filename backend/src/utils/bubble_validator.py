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

    # 4. Quadrant imbalance — tập trung ở một góc (dấu tích / X)
    qratio = _quadrant_ratio(binary)
    if qratio > QUAD_RATIO_MAX:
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