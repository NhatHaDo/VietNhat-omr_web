from __future__ import annotations

import numpy as np


def cluster_1d(values: list[float]) -> list[float]:
    if not values:
        return []
    values = sorted(float(v) for v in values)
    if len(values) == 1:
        return values

    gaps = np.diff(values)
    positive = [float(g) for g in gaps if g > 1]
    median_gap = float(np.median(positive)) if positive else 1.0
    split_gap = max(6.0, median_gap * 0.55)
    groups = [[values[0]]]
    for value, gap in zip(values[1:], gaps):
        if gap > split_gap:
            groups.append([value])
        else:
            groups[-1].append(value)
    return [sum(group) / len(group) for group in groups]


def nearest_index(value: float, centers: list[float]) -> int | None:
    if not centers:
        return None
    return min(range(len(centers)), key=lambda idx: abs(float(value) - centers[idx]))

