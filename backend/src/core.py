import os
from collections import defaultdict
from typing import Any

import cv2
import matplotlib.pyplot as plt
import numpy as np

from src.constants.common import (
    CLR_BLACK,
    CLR_DARK_GRAY,
    CLR_GRAY,
    GLOBAL_PAGE_THRESHOLD_BLACK,
    GLOBAL_PAGE_THRESHOLD_WHITE,
    TEXT_SIZE,
)
from src.logger import logger
from src.utils.image import CLAHE_HELPER, ImageUtils
from src.utils.interaction import InteractionUtils

# ── VJU patch: import bubble validator ────────────────────────────────────────
from src.utils.bubble_validator import _fill_ratio, _get_binary, is_bubble_valid

# Màu vẽ cho bubble bị đánh dấu là INVALID (màu cam)
CLR_INVALID = (0, 140, 255)   # BGR
# ──────────────────────────────────────────────────────────────────────────────


class ImageInstanceOps:
    """Class to hold fine-tuned utilities for a group of images. One instance for each processing directory."""

    save_img_list: Any = defaultdict(list)

    def __init__(self, tuning_config):
        super().__init__()
        self.tuning_config = tuning_config
        self.save_image_level = tuning_config.outputs.save_image_level

    def apply_preprocessors(self, file_path, in_omr, template):
        tuning_config = self.tuning_config
        # resize to conform to template
        in_omr = ImageUtils.resize_util(
            in_omr,
            tuning_config.dimensions.processing_width,
            tuning_config.dimensions.processing_height,
        )

        # run pre_processors in sequence
        for pre_processor in template.pre_processors:
            before_shape = None if in_omr is None else [int(in_omr.shape[1]), int(in_omr.shape[0])]
            in_omr = pre_processor.apply_filter(in_omr, file_path)
            after_shape = None if in_omr is None else [int(in_omr.shape[1]), int(in_omr.shape[0])]
            logger.info(
                f"[grade-normalized] processor={pre_processor.__class__.__name__} before_size={before_shape} after_size={after_shape} marker_detect_success={in_omr is not None}"
            )
        return in_omr

    def preprocess_gray_for_detection(self, gray, config):
        """Enhance grayscale contrast for detection without changing geometry."""
        if gray is None or len(gray.shape) != 2:
            raise ValueError("preprocess_gray_for_detection expects a grayscale image")

        threshold_params = config.threshold_params
        enable_denoise = bool(threshold_params.get("ENABLE_DETECTION_DENOISE", True))
        enable_clahe = bool(threshold_params.get("ENABLE_CLAHE", True))
        clip_limit = float(threshold_params.get("CLAHE_CLIP_LIMIT", 2.0))
        tile_grid_size = int(threshold_params.get("CLAHE_TILE_GRID_SIZE", 8))
        tile_grid_size = max(1, tile_grid_size)

        logger.info(
            "[detection-preprocess] denoise=%s clahe=%s clip_limit=%s tile_grid_size=%s",
            enable_denoise,
            enable_clahe,
            clip_limit,
            tile_grid_size,
        )

        detection_gray = gray.copy()
        if enable_denoise:
            detection_gray = cv2.medianBlur(detection_gray, 3)
        if enable_clahe:
            clahe = cv2.createCLAHE(
                clipLimit=clip_limit,
                tileGridSize=(tile_grid_size, tile_grid_size),
            )
            detection_gray = clahe.apply(detection_gray)

        return detection_gray

    @staticmethod
    def is_integer_bubble_strip(field_block_bubbles):
        return (
            bool(field_block_bubbles)
            and field_block_bubbles[0].field_type in {"QTYPE_INT", "QTYPE_INT_FROM_1"}
        )

    @staticmethod
    def get_inner_bubble_metrics(gray, x, y, box_w, box_h):
        """Sample only the inner bubble area to reduce border/grid/digit noise."""
        roi = gray[y : y + box_h, x : x + box_w]
        if roi.size == 0:
            return {"mean": 255.0, "fill_ratio": 0.0}

        pad = 3
        if roi.shape[0] > pad * 2 and roi.shape[1] > pad * 2:
            roi = roi[pad : roi.shape[0] - pad, pad : roi.shape[1] - pad]

        inner_mean = float(np.mean(roi)) if roi.size else 255.0

        norm = cv2.normalize(roi, None, 0, 255, cv2.NORM_MINMAX).astype(np.uint8)
        _, binary = cv2.threshold(
            norm, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU
        )
        return {
            "mean": inner_mean,
            "fill_ratio": float(np.count_nonzero(binary)) / float(max(1, binary.size)),
        }

    @staticmethod
    def get_threshold_debug_metrics(q_vals):
        """Return the largest local-threshold jump used by get_local_threshold."""
        sorted_vals = sorted(q_vals)
        if len(sorted_vals) < 3:
            return {
                "max_jump": 0.0,
                "jump_threshold": float(np.mean(sorted_vals)) if sorted_vals else 255.0,
                "spread": float(np.max(sorted_vals) - np.min(sorted_vals)) if sorted_vals else 0.0,
            }

        max_jump, jump_threshold = 0.0, 255.0
        for i in range(1, len(sorted_vals) - 1):
            jump = sorted_vals[i + 1] - sorted_vals[i - 1]
            if jump > max_jump:
                max_jump = jump
                jump_threshold = sorted_vals[i - 1] + jump / 2

        return {
            "max_jump": float(max_jump),
            "jump_threshold": float(jump_threshold),
            "spread": float(np.max(sorted_vals) - np.min(sorted_vals)),
        }

    def select_integer_bubble(
        self,
        field_block,
        field_block_bubbles,
        detection_img,
        box_w,
        box_h,
        per_q_strip_threshold,
        block_q_strip_no,
    ):
        threshold_params = getattr(self.tuning_config, "threshold_params", {})
        INT_BLOCK_MAX_INNER_MEAN = float(
            getattr(threshold_params, "INT_BLOCK_MAX_INNER_MEAN", 175)
        )
        INT_BLOCK_MIN_GAP = float(
            getattr(threshold_params, "INT_BLOCK_MIN_GAP", 15)
        )
        INT_BLOCK_RELAXED_MAX_INNER_MEAN = float(
            getattr(threshold_params, "INT_BLOCK_RELAXED_MAX_INNER_MEAN", 205)
        )
        INT_BLOCK_STRONG_GAP = float(
            getattr(threshold_params, "INT_BLOCK_STRONG_GAP", 20)
        )
        INT_BLOCK_STRONG_GAP_TO_MEDIAN = float(
            getattr(threshold_params, "INT_BLOCK_STRONG_GAP_TO_MEDIAN", 20)
        )
        metrics = []
        for index, bubble in enumerate(field_block_bubbles):
            x, y = int(bubble.x + field_block.shift), int(bubble.y)
            inner = self.get_inner_bubble_metrics(detection_img, x, y, box_w, box_h)
            metrics.append(
                {
                    "bubble": bubble,
                    "index": index,
                    "x": x,
                    "y": y,
                    "mean": inner["mean"],
                    "fill_ratio": inner["fill_ratio"],
                    "absolute": per_q_strip_threshold > inner["mean"],
                }
            )

        if not metrics:
            return [], [], metrics

        ranked = sorted(metrics, key=lambda item: (item["mean"], -item["fill_ratio"]))
        means = [item["mean"] for item in metrics]
        fills = [item["fill_ratio"] for item in metrics]
        best = ranked[0]
        second = ranked[1] if len(ranked) > 1 else None
        median_mean = float(np.median(means))
        median_fill = float(np.median(fills))
        median_gap = median_mean - best["mean"]
        second_gap = (second["mean"] - best["mean"]) if second else median_gap
        fill_gap = best["fill_ratio"] - median_fill

        # Conservative QTYPE_INT guards for printed digit bubbles. Empty printed
        # digits often have dark text/outline noise, but they remain light and
        # very close to the next candidate within the same column.
        passes_primary_guards = (
            best["mean"] <= INT_BLOCK_MAX_INNER_MEAN
            and second_gap >= INT_BLOCK_MIN_GAP
        )
        passes_relaxed_strong_gap = (
            best["mean"] <= INT_BLOCK_RELAXED_MAX_INNER_MEAN
            and second_gap >= INT_BLOCK_STRONG_GAP
            and median_gap >= INT_BLOCK_STRONG_GAP_TO_MEDIAN
        )
        passes_int_guards = passes_primary_guards or passes_relaxed_strong_gap
        # For small printed digit bubbles (CCCD/SBD), fill_ratio is noisy:
        # printed numbers and circle borders can have a higher fill ratio than
        # a real but compact mark. When the primary dark/gap guards pass, mean
        # contrast is a safer signal than fill spread. Keep the fill check for
        # relaxed/light candidates so old high-mean, tiny-gap false positives
        # stay rejected.
        passes_primary_clear_mark = passes_primary_guards and median_gap >= 12.0
        passes_relaxed_clear_mark = (
            passes_relaxed_strong_gap
            and not passes_primary_guards
            and median_gap >= 12.0
            and (fill_gap >= 0.03 or best["fill_ratio"] >= median_fill * 1.25)
        )
        clearly_marked = passes_primary_clear_mark or passes_relaxed_clear_mark

        close_strong = [
            item
            for item in ranked
            if median_mean - item["mean"] >= 12.0
            and item["mean"] <= best["mean"] + 5.0
        ]

        selected = [best["bubble"]] if clearly_marked else []
        invalid = []
        if passes_int_guards and not selected and len(close_strong) > 1:
            invalid = [(item["bubble"], "integer_multi_close") for item in close_strong]

        for rank, item in enumerate(ranked, start=1):
            item["rank"] = rank
            item["selected"] = item is best and bool(selected)
            item["second_gap"] = second_gap
            item["median_gap"] = median_gap
            item["passes_int_guards"] = passes_int_guards
            item["passes_primary_guards"] = passes_primary_guards
            item["passes_relaxed_strong_gap"] = passes_relaxed_strong_gap
            if item is not best:
                item["decision"] = "not_best_candidate"
                item["rejection_reason"] = "ranked_below_best"
            elif clearly_marked:
                item["decision"] = "selected"
                item["rejection_reason"] = ""
            elif best["mean"] > INT_BLOCK_RELAXED_MAX_INNER_MEAN:
                item["decision"] = "rejected_too_light"
                item["rejection_reason"] = (
                    f"best_inner>{INT_BLOCK_RELAXED_MAX_INNER_MEAN:g}"
                )
            elif second_gap < INT_BLOCK_MIN_GAP:
                item["decision"] = "rejected_uncertain"
                item["rejection_reason"] = (
                    f"gap_second<{INT_BLOCK_MIN_GAP:g}"
                )
            elif not passes_int_guards:
                item["decision"] = "rejected_uncertain"
                item["rejection_reason"] = (
                    f"needs primary mean<={INT_BLOCK_MAX_INNER_MEAN:g}/gap>={INT_BLOCK_MIN_GAP:g} "
                    f"or relaxed mean<={INT_BLOCK_RELAXED_MAX_INNER_MEAN:g}/"
                    f"gap>={INT_BLOCK_STRONG_GAP:g}/median_gap>={INT_BLOCK_STRONG_GAP_TO_MEDIAN:g}"
                )
            else:
                item["decision"] = "rejected_uncertain"
                item["rejection_reason"] = "weak_fill_or_median_separation"

        logger.info(
            f"[integer-column] block={field_block.name} col={block_q_strip_no} "
            f"best_digit={best['bubble'].field_value} "
            f"best_inner={best['mean']:.2f} "
            f"second_inner={(second['mean'] if second else 255):.2f} "
            f"median_inner={median_mean:.2f} "
            f"gap_second={second_gap:.2f} gap_median={median_gap:.2f} "
            f"fill_ratio={best['fill_ratio']:.3f} "
            f"decision={best['decision']} reason={best['rejection_reason']} "
            f"passes_primary={passes_primary_guards} "
            f"passes_relaxed={passes_relaxed_strong_gap} "
            f"primary_clear={passes_primary_clear_mark} "
            f"relaxed_clear={passes_relaxed_clear_mark}"
        )
        for item in sorted(metrics, key=lambda data: data["index"]):
            bubble = item["bubble"]
            logger.info(
                f"[integer-detect] block={field_block.name} "
                f"col={block_q_strip_no} digit={bubble.field_value} "
                f"xywh=({item['x']},{item['y']},{box_w},{box_h}) "
                f"mean={item['mean']:.2f} fill={item['fill_ratio']:.3f} "
                f"absolute={item['absolute']} selected={item['selected']} "
                f"rank={item['rank']} median_gap={item['median_gap']:.2f} "
                f"second_gap={item['second_gap']:.2f} "
                f"decision={item['decision']} reason={item['rejection_reason']} "
                f"INT_BLOCK_MAX_INNER_MEAN={INT_BLOCK_MAX_INNER_MEAN:.2f} "
                f"INT_BLOCK_MIN_GAP={INT_BLOCK_MIN_GAP:.2f} "
                f"INT_BLOCK_RELAXED_MAX_INNER_MEAN={INT_BLOCK_RELAXED_MAX_INNER_MEAN:.2f} "
                f"INT_BLOCK_STRONG_GAP={INT_BLOCK_STRONG_GAP:.2f} "
                f"INT_BLOCK_STRONG_GAP_TO_MEDIAN={INT_BLOCK_STRONG_GAP_TO_MEDIAN:.2f} "
                f"passes_int_guards={item['passes_int_guards']}"
            )

        return selected, invalid, metrics

    def read_omr_response(self, template, image, name, save_dir=None):
        config = self.tuning_config
        auto_align = config.alignment_params.auto_align
        try:
            img = image.copy()
            img = ImageUtils.resize_util(
                img, template.page_dimensions[0], template.page_dimensions[1]
            )
            if img.max() > img.min():
                img = ImageUtils.normalize_util(img)
            detection_img = self.preprocess_gray_for_detection(img, config)
            transp_layer = img.copy()
            final_marked = img.copy()

            morph = img.copy()
            self.append_save_img(3, morph)

            if auto_align:
                morph = CLAHE_HELPER.apply(morph)
                self.append_save_img(3, morph)
                morph = ImageUtils.adjust_gamma(
                    morph, config.threshold_params.GAMMA_LOW
                )
                _, morph = cv2.threshold(morph, 220, 220, cv2.THRESH_TRUNC)
                morph = ImageUtils.normalize_util(morph)
                self.append_save_img(3, morph)
                if config.outputs.show_image_level >= 4:
                    InteractionUtils.show("morph1", morph, 0, 1, config)

            alpha = 0.65
            omr_response = {}
            multi_marked, multi_roll = 0, 0
            debug_draw_all_bubbles = bool(
                getattr(config.outputs, "DEBUG_DRAW_ALL_BUBBLES", False)
            )

            if config.outputs.show_image_level >= 5:
                all_c_box_vals = {"int": [], "mcq": []}
                q_nums = {"int": [], "mcq": []}

            if auto_align:
                v_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (2, 10))
                morph_v = cv2.morphologyEx(
                    morph, cv2.MORPH_OPEN, v_kernel, iterations=3
                )
                _, morph_v = cv2.threshold(morph_v, 200, 200, cv2.THRESH_TRUNC)
                morph_v = 255 - ImageUtils.normalize_util(morph_v)

                if config.outputs.show_image_level >= 3:
                    InteractionUtils.show(
                        "morphed_vertical", morph_v, 0, 1, config=config
                    )

                self.append_save_img(3, morph_v)

                morph_thr = 60
                _, morph_v = cv2.threshold(morph_v, morph_thr, 255, cv2.THRESH_BINARY)
                morph_v = cv2.erode(morph_v, np.ones((5, 5), np.uint8), iterations=2)

                self.append_save_img(3, morph_v)

                if config.outputs.show_image_level >= 3:
                    InteractionUtils.show(
                        "morph_thr_eroded", morph_v, 0, 1, config=config
                    )

                self.append_save_img(6, morph_v)

                for field_block in template.field_blocks:
                    s, d = field_block.origin, field_block.dimensions

                    match_col, max_steps, align_stride, thk = map(
                        config.alignment_params.get,
                        [
                            "match_col",
                            "max_steps",
                            "stride",
                            "thickness",
                        ],
                    )
                    shift, steps = 0, 0
                    while steps < max_steps:
                        left_mean = np.mean(
                            morph_v[
                                s[1] : s[1] + d[1],
                                s[0] + shift - thk : -thk + s[0] + shift + match_col,
                            ]
                        )
                        right_mean = np.mean(
                            morph_v[
                                s[1] : s[1] + d[1],
                                s[0]
                                + shift
                                - match_col
                                + d[0]
                                + thk : thk
                                + s[0]
                                + shift
                                + d[0],
                            ]
                        )

                        left_shift, right_shift = left_mean > 100, right_mean > 100
                        if left_shift:
                            if right_shift:
                                break
                            else:
                                shift -= align_stride
                        else:
                            if right_shift:
                                shift += align_stride
                            else:
                                break
                        steps += 1

                    field_block.shift = shift

            final_align = None
            if config.outputs.show_image_level >= 2:
                initial_align = self.draw_template_layout(img, template, shifted=False)
                final_align = self.draw_template_layout(
                    img, template, shifted=True, draw_qvals=True
                )
                self.append_save_img(2, initial_align)
                self.append_save_img(2, final_align)

                if auto_align:
                    final_align = np.hstack((initial_align, final_align))
            self.append_save_img(5, img)

            # Get mean bubbleValues n other stats
            all_q_vals, all_q_strip_arrs = [], []
            all_q_strip_raw_arrs, all_q_std_vals = [], []
            total_q_strip_no = 0
            for field_block in template.field_blocks:
                box_w, box_h = field_block.bubble_dimensions
                q_std_vals = []
                for field_block_bubbles in field_block.traverse_bubbles:
                    q_strip_vals = []
                    q_strip_raw_vals = []
                    for pt in field_block_bubbles:
                        x, y = (pt.x + field_block.shift, pt.y)
                        rect = [y, y + box_h, x, x + box_w]
                        q_strip_vals.append(
                            cv2.mean(
                                detection_img[rect[0] : rect[1], rect[2] : rect[3]]
                            )[0]
                        )
                        q_strip_raw_vals.append(
                            cv2.mean(img[rect[0] : rect[1], rect[2] : rect[3]])[0]
                        )
                    q_std_vals.append(round(np.std(q_strip_vals), 2))
                    all_q_strip_arrs.append(q_strip_vals)
                    all_q_strip_raw_arrs.append(q_strip_raw_vals)
                    all_q_vals.extend(q_strip_vals)
                    total_q_strip_no += 1
                all_q_std_vals.extend(q_std_vals)

            global_std_thresh, _, _ = self.get_global_threshold(all_q_std_vals)

            global_thr, _, _ = self.get_global_threshold(all_q_vals, looseness=4)

            logger.info(
                f"Thresholding: \tglobal_thr: {round(global_thr, 2)} \tglobal_std_THR: {round(global_std_thresh, 2)}\t{'(Looks like a Xeroxed OMR)' if (global_thr == 255) else ''}"
            )

            per_omr_threshold_avg, total_q_strip_no, total_q_box_no = 0, 0, 0
            for field_block in template.field_blocks:
                block_q_strip_no = 1
                box_w, box_h = field_block.bubble_dimensions
                shift = field_block.shift
                s, d = field_block.origin, field_block.dimensions
                key = field_block.name[:3]

                for field_block_bubbles in field_block.traverse_bubbles:
                    no_outliers = all_q_std_vals[total_q_strip_no] < global_std_thresh
                    per_q_strip_threshold = self.get_local_threshold(
                        all_q_strip_arrs[total_q_strip_no],
                        global_thr,
                        no_outliers,
                        f"Mean Intensity Histogram for {key}.{field_block_bubbles[0].field_label}.{block_q_strip_no}",
                        config.outputs.show_image_level >= 6,
                    )
                    if config.outputs.show_image_level >= 5:
                        logger.info(
                            "[detection-preprocess] %s.%s raw_means=%s enhanced_means=%s",
                            key,
                            field_block_bubbles[0].field_label,
                            [round(v, 1) for v in all_q_strip_raw_arrs[total_q_strip_no]],
                            [round(v, 1) for v in all_q_strip_arrs[total_q_strip_no]],
                        )
                    threshold_debug = self.get_threshold_debug_metrics(
                        all_q_strip_arrs[total_q_strip_no]
                    )
                    per_omr_threshold_avg += per_q_strip_threshold

                    detected_bubbles = []
                    # ── VJU patch: track invalid bubbles separately ────────────
                    invalid_bubbles = []
                    # ──────────────────────────────────────────────────────────

                    if self.is_integer_bubble_strip(field_block_bubbles):
                        detected_bubbles, invalid_bubbles, _ = self.select_integer_bubble(
                            field_block,
                            field_block_bubbles,
                            detection_img,
                            box_w,
                            box_h,
                            per_q_strip_threshold,
                            block_q_strip_no,
                        )
                        total_q_box_no += len(field_block_bubbles)

                        for bubble in detected_bubbles:
                            x, y, field_value = (
                                int(bubble.x + field_block.shift),
                                int(bubble.y),
                                bubble.field_value,
                            )
                            cv2.rectangle(
                                final_marked,
                                (int(x + box_w / 12), int(y + box_h / 12)),
                                (
                                    int(x + box_w - box_w / 12),
                                    int(y + box_h - box_h / 12),
                                ),
                                CLR_DARK_GRAY,
                                3,
                            )
                            cv2.putText(
                                final_marked,
                                str(field_value),
                                (x, y),
                                cv2.FONT_HERSHEY_SIMPLEX,
                                TEXT_SIZE,
                                (20, 20, 10),
                                int(1 + 3.5 * TEXT_SIZE),
                            )

                        for bubble, _reason in invalid_bubbles:
                            x, y = int(bubble.x + field_block.shift), int(bubble.y)
                            cv2.rectangle(
                                final_marked,
                                (int(x + box_w / 12), int(y + box_h / 12)),
                                (
                                    int(x + box_w - box_w / 12),
                                    int(y + box_h - box_h / 12),
                                ),
                                CLR_INVALID,
                                3,
                            )
                            cv2.putText(
                                final_marked,
                                "?",
                                (x + box_w // 4, y + box_h // 2 + 4),
                                cv2.FONT_HERSHEY_SIMPLEX,
                                TEXT_SIZE * 0.8,
                                CLR_INVALID,
                                int(1 + 2.5 * TEXT_SIZE),
                            )

                        for bubble in detected_bubbles:
                            field_label, field_value = (
                                bubble.field_label,
                                bubble.field_value,
                            )
                            multi_marked_local = field_label in omr_response
                            omr_response[field_label] = (
                                (omr_response[field_label] + field_value)
                                if multi_marked_local
                                else field_value
                            )
                            multi_marked = multi_marked or multi_marked_local

                        if len(detected_bubbles) == 0 and len(invalid_bubbles) > 0:
                            field_label = field_block_bubbles[0].field_label
                            invalid_vals = "".join(
                                b.field_value for b, _ in invalid_bubbles
                            )
                            omr_response[field_label] = invalid_vals
                            multi_marked = multi_marked or len(invalid_bubbles) > 1
                            logger.info(
                                f"[InvalidMark] {field_label} → '{invalid_vals}' (treated as empty)"
                            )

                        if len(detected_bubbles) == 0 and len(invalid_bubbles) == 0:
                            field_label = field_block_bubbles[0].field_label
                            omr_response[field_label] = field_block.empty_val

                        if config.outputs.show_image_level >= 5:
                            if key in all_c_box_vals:
                                q_nums[key].append(
                                    f"{key[:2]}_c{str(block_q_strip_no)}"
                                )
                                all_c_box_vals[key].append(
                                    all_q_strip_arrs[total_q_strip_no]
                                )

                        block_q_strip_no += 1
                        total_q_strip_no += 1
                        continue

                    for option_index, bubble in enumerate(field_block_bubbles):
                        x, y, field_value = (
                            int(bubble.x + field_block.shift),
                            int(bubble.y),
                            bubble.field_value,
                        )
                        enhanced_mean = all_q_strip_arrs[total_q_strip_no][option_index]
                        raw_mean = all_q_strip_raw_arrs[total_q_strip_no][option_index]
                        bubble_is_marked = (
                            per_q_strip_threshold > enhanced_mean
                        )
                        total_q_box_no += 1
                        debug_toan12 = (
                            field_block.name == "BatBuoc_Toan"
                            and bubble.field_label in {"toan12", "toan012"}
                        )
                        roi = detection_img[y : y + box_h, x : x + box_w]
                        validator_fill_ratio = 0.0
                        debug_validator_valid = None
                        debug_invalid_reason = ""
                        if debug_toan12:
                            if roi.size > 0:
                                validator_fill_ratio = _fill_ratio(_get_binary(roi))
                                debug_validator_valid, debug_invalid_reason = is_bubble_valid(roi)
                            logger.info(
                                f"[Toan12Trace] option={field_value} "
                                f"roi=(x={x},y={y},w={box_w},h={box_h}) "
                                f"raw_mean={raw_mean:.2f} enhanced_mean={enhanced_mean:.2f} "
                                f"fill_ratio={validator_fill_ratio:.3f} "
                                f"local_threshold={per_q_strip_threshold:.2f} "
                                f"global_threshold={global_thr:.2f} "
                                f"final_threshold={per_q_strip_threshold:.2f} "
                                f"local_contrast={threshold_debug['spread']:.2f} "
                                f"max_jump={threshold_debug['max_jump']:.2f} "
                                f"jump_threshold={threshold_debug['jump_threshold']:.2f} "
                                f"detected_by_threshold={bubble_is_marked} "
                                f"validator_valid={debug_validator_valid} "
                                f"invalid_reason={debug_invalid_reason}"
                            )

                        if bubble_is_marked:
                            # ── VJU patch: validate bubble shape ──────────────
                            bubble_valid, invalid_reason = is_bubble_valid(roi)

                            if not bubble_valid:
                                # Đánh dấu màu cam cho invalid bubble trên ảnh
                                cv2.rectangle(
                                    final_marked,
                                    (int(x + box_w / 12), int(y + box_h / 12)),
                                    (
                                        int(x + box_w - box_w / 12),
                                        int(y + box_h - box_h / 12),
                                    ),
                                    CLR_INVALID,
                                    3,
                                )
                                cv2.putText(
                                    final_marked,
                                    "?",
                                    (x + box_w // 4, y + box_h // 2 + 4),
                                    cv2.FONT_HERSHEY_SIMPLEX,
                                    TEXT_SIZE * 0.8,
                                    CLR_INVALID,
                                    int(1 + 2.5 * TEXT_SIZE),
                                )
                                invalid_bubbles.append((bubble, invalid_reason))
                                logger.debug(
                                    f"[InvalidBubble] {bubble.field_label}={field_value} "
                                    f"reason={invalid_reason}"
                                )
                                if debug_toan12:
                                    logger.info(
                                        f"[Toan12Trace] option={field_value} "
                                        "added_to_detected_bubbles=False "
                                        "added_to_marked_options=False "
                                        "drawn_on_checked_image=True "
                                        "stage=rejected_by_validator "
                                        f"invalid_reason={invalid_reason}"
                                    )
                                # Không thêm vào detected_bubbles → coi như bỏ trống
                                continue
                            # ── end VJU patch ─────────────────────────────────

                            detected_bubbles.append(bubble)
                            if debug_toan12:
                                logger.info(
                                    f"[Toan12Trace] option={field_value} "
                                    "added_to_detected_bubbles=True "
                                    "added_to_marked_options=pending_grouping "
                                    "drawn_on_checked_image=True stage=accepted"
                                )
                            cv2.rectangle(
                                final_marked,
                                (int(x + box_w / 12), int(y + box_h / 12)),
                                (
                                    int(x + box_w - box_w / 12),
                                    int(y + box_h - box_h / 12),
                                ),
                                CLR_DARK_GRAY,
                                3,
                            )
                            cv2.putText(
                                final_marked,
                                str(field_value),
                                (x, y),
                                cv2.FONT_HERSHEY_SIMPLEX,
                                TEXT_SIZE,
                                (20, 20, 10),
                                int(1 + 3.5 * TEXT_SIZE),
                            )
                        else:
                            if debug_toan12:
                                logger.info(
                                    f"[Toan12Trace] option={field_value} "
                                    "added_to_detected_bubbles=False "
                                    "added_to_marked_options=False "
                                    "drawn_on_checked_image=False "
                                    "stage=rejected_by_threshold"
                                )
                            if debug_draw_all_bubbles:
                                cv2.rectangle(
                                    final_marked,
                                    (int(x + box_w / 10), int(y + box_h / 10)),
                                    (
                                        int(x + box_w - box_w / 10),
                                        int(y + box_h - box_h / 10),
                                    ),
                                    CLR_GRAY,
                                    -1,
                                )

                    detected_by_label = defaultdict(list)
                    for bubble in detected_bubbles:
                        detected_by_label[bubble.field_label].append(bubble)

                    for field_label, bubbles in detected_by_label.items():
                        marked_options = [bubble.field_value for bubble in bubbles]
                        selected_answer = "".join(marked_options)
                        omr_response[field_label] = selected_answer
                        if len(marked_options) >= 2:
                            multi_marked = 1
                        if field_block.name == "BatBuoc_Toan" and field_label in {"toan12", "toan012"}:
                            logger.info(
                                f"[MCQMultiDebug] question=12 marked_options={marked_options} "
                                f"selected_answer={selected_answer} "
                                f"status={'multi_mark' if len(marked_options) >= 2 else 'valid'} "
                                f"invalid_reason={'multiple_answers' if len(marked_options) >= 2 else ''}"
                            )

                    # ── VJU patch: nếu chỉ có invalid mà không có valid ───────
                    # → ghi nhận là "multi_marked" style string để grade.py
                    #   biết đây là invalid, không phải empty bình thường
                    if len(detected_bubbles) == 0 and len(invalid_bubbles) > 0:
                        field_label = field_block_bubbles[0].field_label
                        # Ghi chuỗi ghép các giá trị invalid (vd "AB") →
                        # grade.py sẽ nhận biết len > 1 và coi là bỏ trống
                        invalid_vals = "".join(
                            b.field_value for b, _ in invalid_bubbles
                        )
                        omr_response[field_label] = invalid_vals
                        logger.info(
                            f"[InvalidMark] {field_label} → '{invalid_vals}' (treated as empty)"
                        )
                    # ── end VJU patch ─────────────────────────────────────────

                    if len(detected_bubbles) == 0 and len(invalid_bubbles) == 0:
                        field_label = field_block_bubbles[0].field_label
                        omr_response[field_label] = field_block.empty_val

                    if config.outputs.show_image_level >= 5:
                        if key in all_c_box_vals:
                            q_nums[key].append(f"{key[:2]}_c{str(block_q_strip_no)}")
                            all_c_box_vals[key].append(
                                all_q_strip_arrs[total_q_strip_no]
                            )

                    block_q_strip_no += 1
                    total_q_strip_no += 1

            per_omr_threshold_avg /= total_q_strip_no
            per_omr_threshold_avg = round(per_omr_threshold_avg, 2)
            cv2.addWeighted(
                final_marked, alpha, transp_layer, 1 - alpha, 0, final_marked
            )

            if config.outputs.show_image_level >= 6:
                f, axes = plt.subplots(len(all_c_box_vals), sharey=True)
                f.canvas.manager.set_window_title(name)
                ctr = 0
                type_name = {
                    "int": "Integer",
                    "mcq": "MCQ",
                    "med": "MED",
                    "rol": "Roll",
                }
                for k, boxvals in all_c_box_vals.items():
                    axes[ctr].title.set_text(type_name[k] + " Type")
                    axes[ctr].boxplot(boxvals)
                    axes[ctr].set_ylabel("Intensity")
                    axes[ctr].set_xticklabels(q_nums[k])
                    ctr += 1
                plt.tight_layout(pad=0.5)
                plt.show()

            if config.outputs.show_image_level >= 3 and final_align is not None:
                final_align = ImageUtils.resize_util_h(
                    final_align, int(config.dimensions.display_height)
                )
                InteractionUtils.show(
                    "Template Alignment Adjustment", final_align, 0, 0, config=config
                )

            if config.outputs.save_detections and save_dir is not None:
                if multi_roll:
                    save_dir = save_dir.joinpath("_MULTI_")
                image_path = str(save_dir.joinpath(name))
                ImageUtils.save_img(image_path, final_marked)

            self.append_save_img(2, final_marked)

            if save_dir is not None:
                for i in range(config.outputs.save_image_level):
                    self.save_image_stacks(i + 1, name, save_dir)

            return omr_response, final_marked, multi_marked, multi_roll

        except Exception as e:
            raise e

    @staticmethod
    def draw_template_layout(img, template, shifted=True, draw_qvals=False, border=-1):
        img = ImageUtils.resize_util(
            img, template.page_dimensions[0], template.page_dimensions[1]
        )
        final_align = img.copy()
        for field_block in template.field_blocks:
            s, d = field_block.origin, field_block.dimensions
            box_w, box_h = field_block.bubble_dimensions
            shift = field_block.shift
            if shifted:
                cv2.rectangle(
                    final_align,
                    (s[0] + shift, s[1]),
                    (s[0] + shift + d[0], s[1] + d[1]),
                    CLR_BLACK,
                    3,
                )
            else:
                cv2.rectangle(
                    final_align,
                    (s[0], s[1]),
                    (s[0] + d[0], s[1] + d[1]),
                    CLR_BLACK,
                    3,
                )
            for field_block_bubbles in field_block.traverse_bubbles:
                for pt in field_block_bubbles:
                    x, y = (pt.x + field_block.shift, pt.y) if shifted else (pt.x, pt.y)
                    cv2.rectangle(
                        final_align,
                        (int(x + box_w / 10), int(y + box_h / 10)),
                        (int(x + box_w - box_w / 10), int(y + box_h - box_h / 10)),
                        CLR_GRAY,
                        border,
                    )
                    if draw_qvals:
                        rect = [y, y + box_h, x, x + box_w]
                        cv2.putText(
                            final_align,
                            f"{int(cv2.mean(img[rect[0] : rect[1], rect[2] : rect[3]])[0])}",
                            (rect[2] + 2, rect[0] + (box_h * 2) // 3),
                            cv2.FONT_HERSHEY_SIMPLEX,
                            0.6,
                            CLR_BLACK,
                            2,
                        )
            if shifted:
                text_in_px = cv2.getTextSize(
                    field_block.name, cv2.FONT_HERSHEY_SIMPLEX, TEXT_SIZE, 4
                )
                cv2.putText(
                    final_align,
                    field_block.name,
                    (int(s[0] + d[0] - text_in_px[0][0]), int(s[1] - text_in_px[0][1])),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    TEXT_SIZE,
                    CLR_BLACK,
                    4,
                )
        return final_align

    def get_global_threshold(
        self,
        q_vals_orig,
        plot_title=None,
        plot_show=True,
        sort_in_plot=True,
        looseness=1,
    ):
        config = self.tuning_config
        PAGE_TYPE_FOR_THRESHOLD, MIN_JUMP, JUMP_DELTA = map(
            config.threshold_params.get,
            [
                "PAGE_TYPE_FOR_THRESHOLD",
                "MIN_JUMP",
                "JUMP_DELTA",
            ],
        )

        global_default_threshold = (
            GLOBAL_PAGE_THRESHOLD_WHITE
            if PAGE_TYPE_FOR_THRESHOLD == "white"
            else GLOBAL_PAGE_THRESHOLD_BLACK
        )

        q_vals = sorted(q_vals_orig)
        ls = (looseness + 1) // 2
        l = len(q_vals) - ls
        max1, thr1 = MIN_JUMP, global_default_threshold
        for i in range(ls, l):
            jump = q_vals[i + ls] - q_vals[i - ls]
            if jump > max1:
                max1 = jump
                thr1 = q_vals[i - ls] + jump / 2

        max2, thr2 = MIN_JUMP, global_default_threshold
        for i in range(ls, l):
            jump = q_vals[i + ls] - q_vals[i - ls]
            new_thr = q_vals[i - ls] + jump / 2
            if jump > max2 and abs(thr1 - new_thr) > JUMP_DELTA:
                max2 = jump
                thr2 = new_thr

        global_thr, j_low, j_high = thr1, thr1 - max1 // 2, thr1 + max1 // 2

        if plot_title:
            _, ax = plt.subplots()
            ax.bar(range(len(q_vals_orig)), q_vals if sort_in_plot else q_vals_orig)
            ax.set_title(plot_title)
            thrline = ax.axhline(global_thr, color="green", ls="--", linewidth=5)
            thrline.set_label("Global Threshold")
            thrline = ax.axhline(thr2, color="red", ls=":", linewidth=3)
            thrline.set_label("THR2 Line")
            ax.set_ylabel("Values")
            ax.set_xlabel("Position")
            ax.legend()
            if plot_show:
                plt.title(plot_title)
                plt.show()

        return global_thr, j_low, j_high

    def get_local_threshold(
        self, q_vals, global_thr, no_outliers, plot_title=None, plot_show=True
    ):
        config = self.tuning_config
        q_vals = sorted(q_vals)

        if len(q_vals) < 3:
            thr1 = (
                global_thr
                if np.max(q_vals) - np.min(q_vals) < config.threshold_params.MIN_GAP
                else np.mean(q_vals)
            )
        else:
            l = len(q_vals) - 1
            max1, thr1 = config.threshold_params.MIN_JUMP, 255
            for i in range(1, l):
                jump = q_vals[i + 1] - q_vals[i - 1]
                if jump > max1:
                    max1 = jump
                    thr1 = q_vals[i - 1] + jump / 2

            confident_jump = (
                config.threshold_params.MIN_JUMP
                + config.threshold_params.CONFIDENT_SURPLUS
            )
            if max1 < confident_jump:
                if no_outliers:
                    thr1 = global_thr
                else:
                    pass

        if plot_show and plot_title is not None:
            _, ax = plt.subplots()
            ax.bar(range(len(q_vals)), q_vals)
            thrline = ax.axhline(thr1, color="green", ls=("-."), linewidth=3)
            thrline.set_label("Local Threshold")
            thrline = ax.axhline(global_thr, color="red", ls=":", linewidth=5)
            thrline.set_label("Global Threshold")
            ax.set_title(plot_title)
            ax.set_ylabel("Bubble Mean Intensity")
            ax.set_xlabel("Bubble Number(sorted)")
            ax.legend()
            if plot_show:
                plt.show()
        return thr1

    def append_save_img(self, key, img):
        if self.save_image_level >= int(key):
            self.save_img_list[key].append(img.copy())

    def save_image_stacks(self, key, filename, save_dir):
        config = self.tuning_config
        if self.save_image_level >= int(key) and self.save_img_list[key] != []:
            name = os.path.splitext(filename)[0]
            stack_items = [
                ImageUtils.resize_util_h(img, config.dimensions.display_height)
                for img in self.save_img_list[key]
            ]
            logger.info(
                "[debug-stack] before key=%s items=%s",
                key,
                [
                    {
                        "shape": tuple(img.shape),
                        "dtype": str(img.dtype),
                        "ndim": int(img.ndim),
                    }
                    for img in stack_items
                ],
            )
            if any(img.ndim == 3 for img in stack_items):
                stack_items = [
                    cv2.cvtColor(img, cv2.COLOR_GRAY2BGR) if img.ndim == 2 else img
                    for img in stack_items
                ]
                logger.info(
                    "[debug-stack] after key=%s items=%s",
                    key,
                    [
                        {
                            "shape": tuple(img.shape),
                            "dtype": str(img.dtype),
                            "ndim": int(img.ndim),
                        }
                        for img in stack_items
                    ],
                )
            result = np.hstack(
                tuple(stack_items)
            )
            result = ImageUtils.resize_util(
                result,
                min(
                    len(self.save_img_list[key]) * config.dimensions.display_width // 3,
                    int(config.dimensions.display_width * 2.5),
                ),
            )
            ImageUtils.save_img(f"{save_dir}stack/{name}_{str(key)}_stack.jpg", result)

    def reset_all_save_img(self):
        for i in range(self.save_image_level):
            self.save_img_list[i + 1] = []
