import cv2
import json
import numpy as np
import os
import glob

# Find most recent job
jobs = sorted(glob.glob("backend/workdir/*/"), key=os.path.getmtime, reverse=True)
if not jobs:
    print("No jobs found")
    exit()

job = jobs[0]
print(f"Analyzing job: {job}")

# Find input image
images = glob.glob(f"{job}inputs/vju_omr/*.jpg") + glob.glob(f"{job}inputs/vju_omr/*.png")
if not images:
    print("No input image found")
    exit()

img_path = images[0]
print(f"Image: {img_path}")

img = cv2.imread(img_path, cv2.IMREAD_GRAYSCALE)
print(f"Image shape: {img.shape}")
print(f"Mean intensity (whole image): {np.mean(img):.2f}")
print(f"Std dev: {np.std(img):.2f}")
print(f"Min: {np.min(img)}, Max: {np.max(img)}")

# Load template
template_path = f"{job}inputs/vju_omr/template.json"
with open(template_path) as f:
    template = json.load(f)

bubble_w, bubble_h = template["bubbleDimensions"]
page_w, page_h = template["pageDimensions"]

# Resize image to match template coordinate space
img_resized = cv2.resize(img, (page_w, page_h))
print(f"\nResized to: {img_resized.shape}")

# Analyze CCCD block specifically
cccd = template["fieldBlocks"]["CCCD"]
ox, oy = cccd["origin"]
bubbles_gap = cccd["bubblesGap"]
labels_gap = cccd["labelsGap"]

print(f"\n=== CCCD Block Analysis ===")
print(f"Origin: {ox}, {oy}")
print(f"bubblesGap: {bubbles_gap}, labelsGap: {labels_gap}")

bubble_values = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"]
num_cols = 12  # cccd01..12

print(f"\nPer-bubble mean intensities (col x row):")
print(f"{'':8}", end="")
for v in bubble_values:
    print(f"{v:>7}", end="")
print()

suspicious = []
for col in range(num_cols):
    x = int(ox + col * labels_gap)
    print(f"col{col+1:02d}  ", end="")
    for row, val in enumerate(bubble_values):
        y = int(oy + row * bubbles_gap)
        roi = img_resized[y:y + bubble_h, x:x + bubble_w]
        if roi.size == 0:
            print(f"{'ERR':>7}", end="")
            continue
        mean = np.mean(roi)
        print(f"{mean:>7.1f}", end="")
        if mean < 127:  # likely marked
            suspicious.append((col + 1, val, mean, x, y))
    print()

print(f"\n=== Suspicious bubbles (mean < 127, likely detected as marked) ===")
for col, val, mean, x, y in suspicious:
    print(f"  col{col:02d} value={val}  mean={mean:.1f}  at pixel ({x},{y})")

print(f"\nTotal suspicious: {len(suspicious)} (expected ~12 for a 12-digit CCCD)")
