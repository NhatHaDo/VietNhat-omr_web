import cv2
import numpy as np
import json, glob, os, sys
sys.path.insert(0, "backend")

from src.utils.bubble_validator import _get_binary, _fill_ratio
from src.utils.parsing import parse_field_string

# Find latest job
jobs = sorted(glob.glob("backend/workdir/*/"), key=os.path.getmtime, reverse=True)
job = jobs[0]
print(f"Job: {job}")

images = [f for f in glob.glob(f"{job}inputs/vju_omr/*.jpg")
          if "marker" not in f.lower()]
img_path = images[0]
print(f"Image: {img_path}")

img = cv2.imread(img_path, cv2.IMREAD_GRAYSCALE)

with open(f"{job}inputs/vju_omr/template.json") as f:
    template = json.load(f)

with open("backend/omr_core/config.json") as f:
    config = json.load(f)

page_w, page_h = template["pageDimensions"]
img_r = cv2.resize(img, (page_w, page_h))

# Apply CLAHE if enabled
if config.get("ENABLE_CLAHE", False):
    clahe = cv2.createCLAHE(
        clipLimit=config.get("CLAHE_CLIP_LIMIT", 2.0),
        tileGridSize=(config.get("CLAHE_TILE_GRID_SIZE", 8),
                      config.get("CLAHE_TILE_GRID_SIZE", 8))
    )
    detection_img = clahe.apply(img_r)
    print("CLAHE: ON")
else:
    detection_img = img_r
    print("CLAHE: OFF")

false_positive_cols = 0
uncertain_cols = 0
total_cols = 0

for block_name, block in template["fieldBlocks"].items():
    if block.get("fieldType") != "QTYPE_INT":
        continue

    ox, oy = block["origin"]
    bg = block["bubblesGap"]
    lg = block["labelsGap"]
    bw, bh = block.get("bubbleDimensions",
              template.get("bubbleDimensions", [19, 19]))

    bubble_values = ["1","2","3","4","5","6","7","8","9","0"]
    expanded_labels = []
    for field_label in block.get("fieldLabels", []):
        expanded_labels.extend(parse_field_string(field_label))
    num_cols = len(expanded_labels)

    print(f"\n{'='*60}")
    print(f"Block: {block_name} | bubble={bw}x{bh} | cols={num_cols}")
    print(f"{'='*60}")

    for col in range(num_cols):
        x0 = int(ox + col * lg)
        total_cols += 1

        full_means = []
        inner_means = []
        fill_ratios = []

        pad = max(3, bw // 6)

        for row, val in enumerate(bubble_values):
            y0 = int(oy + row * bg)
            roi_full = detection_img[y0:y0+bh, x0:x0+bw]
            if roi_full.size == 0:
                full_means.append(255)
                inner_means.append(255)
                fill_ratios.append(0)
                continue

            # Full ROI mean
            full_mean = np.mean(roi_full)

            # Inner ROI (crop border)
            y1, y2 = pad, bh - pad
            x1, x2 = pad, bw - pad
            roi_inner = roi_full[y1:y2, x1:x2]
            inner_mean = np.mean(roi_inner) if roi_inner.size > 0 else 255

            # Fill ratio on inner
            binary = _get_binary(roi_inner) if roi_inner.size > 0 else np.zeros((1,1))
            fr = _fill_ratio(binary)

            full_means.append(full_mean)
            inner_means.append(inner_mean)
            fill_ratios.append(fr)

        # Rank by inner mean (lower = darker = more likely marked)
        ranked = sorted(zip(inner_means, bubble_values, full_means, fill_ratios),
                       key=lambda x: x[0])

        best_val = ranked[0][1]
        best_inner = ranked[0][0]
        best_full = ranked[0][2]
        best_fr = ranked[0][3]
        second_inner = ranked[1][0] if len(ranked) > 1 else 255
        median_inner = ranked[len(ranked)//2][0]

        gap_best_second = second_inner - best_inner
        gap_best_median = median_inner - best_inner

        # Flags
        is_fp = best_inner > 180
        is_uncertain = gap_best_second < 15

        if is_fp:
            false_positive_cols += 1
        if is_uncertain:
            uncertain_cols += 1

        flag = ""
        if is_fp:
            flag += " *** FALSE_POSITIVE"
        if is_uncertain:
            flag += " *** UNCERTAIN"

        print(f"\n  Col {col+1:02d} | best={best_val} "
              f"inner={best_inner:.1f} full={best_full:.1f} "
              f"fr={best_fr:.2f} "
              f"gap2nd={gap_best_second:.1f} "
              f"gap_med={gap_best_median:.1f}{flag}")

        # Print all 10 sorted
        for rank, (im, val, fm, fr) in enumerate(ranked):
            marker = " <-- SELECTED" if rank == 0 else ""
            print(f"    rank{rank+1} val={val} "
                  f"inner={im:.1f} full={fm:.1f} "
                  f"fr={fr:.2f}{marker}")

print(f"\n{'='*60}")
print(f"SUMMARY")
print(f"Total columns: {total_cols}")
print(f"False positive columns (best inner > 180): {false_positive_cols}")
print(f"Uncertain columns (gap < 15): {uncertain_cols}")
print(f"{'='*60}")
