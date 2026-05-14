import os
from pathlib import Path

import cv2
import numpy as np

from src.constants.image_processing import (
    DEFAULT_BLACK_COLOR,
    DEFAULT_BORDER_REMOVE,
    DEFAULT_GAUSSIAN_BLUR_PARAMS_MARKER,
    DEFAULT_LINE_WIDTH,
    DEFAULT_NORMALIZE_PARAMS,
    DEFAULT_WHITE_COLOR,
    ERODE_RECT_COLOR,
    EROSION_PARAMS,
    MARKER_RECTANGLE_COLOR,
    NORMAL_RECT_COLOR,
    QUADRANT_DIVISION,
)
from src.logger import logger
from src.processors.interfaces.ImagePreprocessor import ImagePreprocessor
from src.utils.image import ImageUtils
from src.utils.interaction import InteractionUtils


class CropOnMarkers(ImagePreprocessor):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        config = self.tuning_config
        marker_ops = self.options
        self.threshold_circles = []
        # img_utils = ImageUtils()

        # options with defaults
        self.marker_path = os.path.join(
            self.relative_dir, marker_ops.get("relativePath", "omr_marker.jpg")
        )
        self.min_matching_threshold = marker_ops.get("min_matching_threshold", 0.3)
        self.max_matching_variation = marker_ops.get("max_matching_variation", 0.41)
        self.marker_rescale_range = tuple(
            int(r) for r in marker_ops.get("marker_rescale_range", (35, 100))
        )
        self.marker_rescale_steps = int(marker_ops.get("marker_rescale_steps", 10))
        self.apply_erode_subtract = marker_ops.get("apply_erode_subtract", True)
        self.marker = self.load_marker(marker_ops, config)
        self.last_marker_centres = []
        self.last_transform_size = None

    def __str__(self):
        return self.marker_path

    def exclude_files(self):
        return [self.marker_path]

    def apply_filter(self, image, file_path):
        config = self.tuning_config
        image_instance_ops = self.image_instance_ops
        contour_result = self.detect_corner_markers_by_contour(image, file_path)
        if contour_result is None:
            logger.error(
                f"[marker-detect] failed file={file_path}. No valid corner marker in all 4 quadrants."
            )
            return None

        centres, debug_overlay = contour_result
        self.last_marker_centres = centres
        image = ImageUtils.four_point_transform(image, np.array(centres, dtype="float32"))
        self.last_transform_size = [int(image.shape[1]), int(image.shape[0])]
        logger.info(
            f"[marker-detect] centers={centres} transform_size={self.last_transform_size}"
        )
        image_instance_ops.append_save_img(2, debug_overlay)
        return image

    def detect_corner_markers_by_contour(self, image, file_path):
        gray = image if len(image.shape) == 2 else cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        h, w = gray.shape[:2]
        image_area = float(w * h)
        blurred = cv2.GaussianBlur(gray, (5, 5), 0)
        _, binary = cv2.threshold(
            blurred, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU
        )
        contours, _ = cv2.findContours(binary, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

        debug = cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)
        min_area = image_area * 0.00012
        max_area = image_area * 0.04
        center_left, center_right = w * 0.2, w * 0.8
        center_top, center_bottom = h * 0.2, h * 0.8
        outer_left, outer_right = w * 0.35, w * 0.65
        outer_top, outer_bottom = h * 0.35, h * 0.65
        expected_corners = {
            "TL": (0.0, 0.0),
            "TR": (float(w), 0.0),
            "BL": (0.0, float(h)),
            "BR": (float(w), float(h)),
        }
        quadrant_candidates = {"TL": [], "TR": [], "BL": [], "BR": []}
        rejected = []

        for contour in contours:
            area = cv2.contourArea(contour)
            x, y, bw, bh = cv2.boundingRect(contour)
            if bw <= 0 or bh <= 0:
                rejected.append((contour, "size"))
                continue
            cx, cy = x + bw / 2.0, y + bh / 2.0
            aspect = bw / float(bh)
            fill_ratio = area / float(bw * bh)
            peri = cv2.arcLength(contour, True)
            approx = cv2.approxPolyDP(contour, 0.04 * peri, True)

            reject_reason = None
            if area < min_area or area > max_area:
                reject_reason = "area"
            elif not (0.8 < aspect < 1.2):
                reject_reason = "aspect"
            elif not (0.35 < fill_ratio <= 1.05):
                reject_reason = "fill"
            elif len(approx) < 4 or len(approx) > 10:
                reject_reason = "shape"
            elif center_left < cx < center_right and center_top < cy < center_bottom:
                reject_reason = "center"

            if reject_reason:
                rejected.append((contour, reject_reason))
                continue

            if cx < w / 2 and cy < h / 2:
                quadrant = "TL"
            elif cx >= w / 2 and cy < h / 2:
                quadrant = "TR"
            elif cx < w / 2 and cy >= h / 2:
                quadrant = "BL"
            else:
                quadrant = "BR"

            in_outer_corner = (
                (quadrant == "TL" and cx <= outer_left and cy <= outer_top)
                or (quadrant == "TR" and cx >= outer_right and cy <= outer_top)
                or (quadrant == "BL" and cx <= outer_left and cy >= outer_bottom)
                or (quadrant == "BR" and cx >= outer_right and cy >= outer_bottom)
            )
            if not in_outer_corner:
                rejected.append((contour, "inner"))
                continue

            ex, ey = expected_corners[quadrant]
            corner_distance = np.hypot(cx - ex, cy - ey)
            normalized_distance = corner_distance / max(1.0, np.hypot(w, h))
            score = area * fill_ratio / (1.0 + normalized_distance * 8.0)
            quadrant_candidates[quadrant].append({
                "contour": contour,
                "center": [float(cx), float(cy)],
                "box": [int(x), int(y), int(bw), int(bh)],
                "area": float(area),
                "fill_ratio": float(fill_ratio),
                "score": float(score),
            })

        for contour, reason in rejected:
            cv2.drawContours(debug, [contour], -1, (0, 0, 255), 1)
            x, y, bw, bh = cv2.boundingRect(contour)
            if bw >= 8 and bh >= 8:
                cv2.putText(
                    debug,
                    reason,
                    (x, max(10, y - 3)),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.35,
                    (0, 0, 255),
                    1,
                    cv2.LINE_AA,
                )

        selected = {}
        for quadrant, candidates in quadrant_candidates.items():
            if not candidates:
                continue
            candidates.sort(key=lambda item: item["score"], reverse=True)
            selected[quadrant] = candidates[0]
            for candidate in candidates[1:]:
                cv2.drawContours(debug, [candidate["contour"]], -1, (0, 165, 255), 1)

        if set(selected.keys()) != {"TL", "TR", "BL", "BR"}:
            logger.warning(
                f"[marker-detect] incomplete quadrants file={file_path} found={sorted(selected.keys())}"
            )
            self.save_marker_debug_image(debug, file_path)
            return None

        label_order = ["TL", "TR", "BR", "BL"]
        centres = []
        for label in label_order:
            candidate = selected[label]
            cx, cy = candidate["center"]
            centres.append([cx, cy])
            cv2.drawContours(debug, [candidate["contour"]], -1, (0, 255, 0), 3)
            cv2.circle(debug, (int(round(cx)), int(round(cy))), 7, (255, 0, 0), -1)
            cv2.putText(
                debug,
                label,
                (int(round(cx)) + 8, int(round(cy)) - 8),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.75,
                (0, 255, 0),
                2,
                cv2.LINE_AA,
            )

        logger.info(
            "[marker-detect] accepted="
            + str({
                label: {
                    "center": selected[label]["center"],
                    "box": selected[label]["box"],
                    "area": round(selected[label]["area"], 2),
                    "fill_ratio": round(selected[label]["fill_ratio"], 3),
                    "score": round(selected[label]["score"], 2),
                }
                for label in label_order
            })
        )
        self.save_marker_debug_image(debug, file_path)
        return centres, debug

    @staticmethod
    def save_marker_debug_image(debug_image, file_path):
        try:
            path = Path(str(file_path))
            out_path = path.with_name("debug_marker_detect.jpg")
            cv2.imwrite(str(out_path), debug_image)
            logger.info(f"[marker-detect] debug_overlay={out_path}")
        except Exception as exc:
            logger.warning(f"[marker-detect] failed to save debug overlay: {exc}")

    def apply_filter_template_match_legacy(self, image, file_path):
        config = self.tuning_config
        image_instance_ops = self.image_instance_ops
        image_eroded_sub = ImageUtils.normalize_util(
            image
            if self.apply_erode_subtract
            else (
                image
                - cv2.erode(
                    image,
                    kernel=np.ones(EROSION_PARAMS["kernel_size"]),
                    iterations=EROSION_PARAMS["iterations"],
                )
            )
        )
        # Quads on warped image
        quads = {}
        h1, w1 = image_eroded_sub.shape[:2]
        midh, midw = (
            h1 // QUADRANT_DIVISION["height_factor"],
            w1 // QUADRANT_DIVISION["width_factor"],
        )
        origins = [[0, 0], [midw, 0], [0, midh], [midw, midh]]
        quads[0] = image_eroded_sub[0:midh, 0:midw]
        quads[1] = image_eroded_sub[0:midh, midw:w1]
        quads[2] = image_eroded_sub[midh:h1, 0:midw]
        quads[3] = image_eroded_sub[midh:h1, midw:w1]

        # Draw Quadlines
        image_eroded_sub[:, midw : midw + 2] = DEFAULT_WHITE_COLOR
        image_eroded_sub[midh : midh + 2, :] = DEFAULT_WHITE_COLOR

        best_scale, all_max_t = self.getBestMatch(image_eroded_sub)
        if best_scale is None:
            if config.outputs.show_image_level >= 1:
                InteractionUtils.show("Quads", image_eroded_sub, config=config)
            return None

        optimal_marker = ImageUtils.resize_util_h(
            self.marker, u_height=int(self.marker.shape[0] * best_scale)
        )
        _h, w = optimal_marker.shape[:2]
        centres = []
        sum_t, max_t = 0, 0
        quarter_match_log = "Matching Marker:  "
        for k in range(0, 4):
            res = cv2.matchTemplate(quads[k], optimal_marker, cv2.TM_CCOEFF_NORMED)
            max_t = res.max()
            quarter_match_log += f"Quarter{str(k + 1)}: {str(round(max_t, 3))}\t"
            if (
                max_t < self.min_matching_threshold
                or abs(all_max_t - max_t) >= self.max_matching_variation
            ):
                logger.error(
                    file_path,
                    "\nError: No circle found in Quad",
                    k + 1,
                    "\n\t min_matching_threshold",
                    self.min_matching_threshold,
                    "\t max_matching_variation",
                    self.max_matching_variation,
                    "\t max_t",
                    max_t,
                    "\t all_max_t",
                    all_max_t,
                )
                if config.outputs.show_image_level >= 1:
                    InteractionUtils.show(
                        f"No markers: {file_path}",
                        image_eroded_sub,
                        0,
                        config=config,
                    )
                    InteractionUtils.show(
                        f"res_Q{str(k + 1)} ({str(max_t)})",
                        res,
                        1,
                        config=config,
                    )
                return None

            pt = np.argwhere(res == max_t)[0]
            pt = [pt[1], pt[0]]
            pt[0] += origins[k][0]
            pt[1] += origins[k][1]
            # print(">>",pt)
            image = cv2.rectangle(
                image,
                tuple(pt),
                (pt[0] + w, pt[1] + _h),
                MARKER_RECTANGLE_COLOR,
                DEFAULT_LINE_WIDTH,
            )
            # display:
            image_eroded_sub = cv2.rectangle(
                image_eroded_sub,
                tuple(pt),
                (pt[0] + w, pt[1] + _h),
                ERODE_RECT_COLOR if self.apply_erode_subtract else NORMAL_RECT_COLOR,
                4,
            )
            centres.append([pt[0] + w / 2, pt[1] + _h / 2])
            sum_t += max_t

        logger.info(quarter_match_log)
        logger.info(f"Optimal Scale: {best_scale}")
        self.last_marker_centres = centres
        # analysis data
        self.threshold_circles.append(sum_t / 4)

        image = ImageUtils.four_point_transform(image, np.array(centres))
        self.last_transform_size = [int(image.shape[1]), int(image.shape[0])]
        logger.info(
            f"[marker-detect] centers={centres} transform_size={self.last_transform_size}"
        )
        # appendSaveImg(1,image_eroded_sub)
        # appendSaveImg(1,image_norm)

        image_instance_ops.append_save_img(2, image_eroded_sub)
        # Debugging image -
        # res = cv2.matchTemplate(image_eroded_sub,optimal_marker,cv2.TM_CCOEFF_NORMED)
        # res[ : , midw:midw+2] = 255
        # res[ midh:midh+2, : ] = 255
        # show("Markers Matching",res)
        if config.outputs.show_image_level >= 2 and config.outputs.show_image_level < 4:
            image_eroded_sub = ImageUtils.resize_util_h(
                image_eroded_sub, image.shape[0]
            )
            image_eroded_sub[:, -DEFAULT_BORDER_REMOVE:] = DEFAULT_BLACK_COLOR
            h_stack = np.hstack((image_eroded_sub, image))
            InteractionUtils.show(
                f"Warped: {file_path}",
                ImageUtils.resize_util(
                    h_stack, int(config.dimensions.display_width * 1.6)
                ),
                0,
                0,
                [0, 0],
                config=config,
            )
        # iterations : Tuned to 2.
        # image_eroded_sub = image_norm - cv2.erode(image_norm, kernel=np.ones((5,5)),iterations=2)
        return image

    def load_marker(self, marker_ops, config):
        if not os.path.exists(self.marker_path):
            logger.error(
                "Marker not found at path provided in template:",
                self.marker_path,
            )
            exit(31)

        marker = cv2.imread(self.marker_path, cv2.IMREAD_GRAYSCALE)

        if "sheetToMarkerWidthRatio" in marker_ops:
            marker = ImageUtils.resize_util(
                marker,
                config.dimensions.processing_width
                / int(marker_ops["sheetToMarkerWidthRatio"]),
            )
        marker = cv2.GaussianBlur(
            marker,
            DEFAULT_GAUSSIAN_BLUR_PARAMS_MARKER["kernel_size"],
            DEFAULT_GAUSSIAN_BLUR_PARAMS_MARKER["sigma_x"],
        )
        marker = cv2.normalize(
            marker,
            None,
            alpha=DEFAULT_NORMALIZE_PARAMS["alpha"],
            beta=DEFAULT_NORMALIZE_PARAMS["beta"],
            norm_type=cv2.NORM_MINMAX,
        )

        if self.apply_erode_subtract:
            marker -= cv2.erode(
                marker,
                kernel=np.ones(EROSION_PARAMS["kernel_size"]),
                iterations=EROSION_PARAMS["iterations"],
            )

        return marker

    # Resizing the marker within scaleRange at rate of descent_per_step to
    # find the best match.
    def getBestMatch(self, image_eroded_sub):
        config = self.tuning_config
        descent_per_step = (
            self.marker_rescale_range[1] - self.marker_rescale_range[0]
        ) // self.marker_rescale_steps
        _h, _w = self.marker.shape[:2]
        res, best_scale = None, None
        all_max_t = 0

        for r0 in np.arange(
            self.marker_rescale_range[1],
            self.marker_rescale_range[0],
            -1 * descent_per_step,
        ):  # reverse order
            s = float(r0 * 1 / 100)
            if s == 0.0:
                continue
            rescaled_marker = ImageUtils.resize_util_h(
                self.marker, u_height=int(_h * s)
            )
            # res is the black image with white dots
            res = cv2.matchTemplate(
                image_eroded_sub, rescaled_marker, cv2.TM_CCOEFF_NORMED
            )

            max_t = res.max()
            if all_max_t < max_t:
                # print('Scale: '+str(s)+', Circle Match: '+str(round(max_t*100,2))+'%')
                best_scale, all_max_t = s, max_t

        if all_max_t < self.min_matching_threshold:
            logger.warning(
                "\tTemplate matching too low! Consider rechecking preProcessors applied before this."
            )
            if config.outputs.show_image_level >= 1:
                InteractionUtils.show("res", res, 1, 0, config=config)

        if best_scale is None:
            logger.warning(
                "No matchings for given scaleRange:", self.marker_rescale_range
            )
        return best_scale, all_max_t
