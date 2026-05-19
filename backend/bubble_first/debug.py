from __future__ import annotations

import base64

import cv2


STATUS_COLORS = {
    "FILLED": (34, 197, 94),
    "EMPTY": (245, 158, 11),
    "UNCERTAIN": (234, 179, 8),
}


def image_to_data_url(image) -> str:
    ok, buf = cv2.imencode(".png", image)
    if not ok:
        return ""
    return "data:image/png;base64," + base64.b64encode(buf.tobytes()).decode("utf-8")


def draw_overlay(image, bbox: dict, bubbles: list[dict], rejected: list[dict] | None = None) -> str:
    overlay = image.copy()
    x = int(bbox["x"])
    y = int(bbox["y"])
    w = int(bbox["w"])
    h = int(bbox["h"])
    cv2.rectangle(overlay, (x, y), (x + w, y + h), (59, 130, 246), 2)
    for item in rejected or []:
        cx = int(round(x + item.get("cx", 0)))
        cy = int(round(y + item.get("cy", 0)))
        r = max(2, int(round(item.get("r", 2))))
        cv2.circle(overlay, (cx, cy), r, (0, 0, 255), 1)
    for bubble in bubbles:
        color = STATUS_COLORS.get(bubble.get("status"), (148, 163, 184))
        cx = int(bubble["cx"])
        cy = int(bubble["cy"])
        r = max(2, int(round(bubble["r"])))
        cv2.circle(overlay, (cx, cy), r, color, 2)
        if bubble.get("status") == "FILLED":
            cv2.circle(overlay, (cx, cy), max(2, int(r * 0.3)), color, -1)
    return image_to_data_url(overlay)
