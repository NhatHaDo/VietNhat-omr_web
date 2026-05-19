import csv
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import cv2
import numpy as np

import api
from grade import grade_row, load_answer_key, norm_key

_BUBBLE_VALIDATOR_PATH = Path(__file__).resolve().parents[1] / "src" / "utils" / "bubble_validator.py"
_BUBBLE_VALIDATOR_SPEC = importlib.util.spec_from_file_location(
    "baseline_bubble_validator", _BUBBLE_VALIDATOR_PATH
)
bubble_validator = importlib.util.module_from_spec(_BUBBLE_VALIDATOR_SPEC)
_BUBBLE_VALIDATOR_SPEC.loader.exec_module(bubble_validator)


class GradeBaselineTests(unittest.TestCase):
    def test_norm_key_removes_leading_zeroes_at_suffix(self):
        self.assertEqual(norm_key("toan01"), "toan1")
        self.assertEqual(norm_key("PTBV002"), "ptbv2")
        self.assertEqual(norm_key("q10"), "q10")

    def test_load_answer_key_normalizes_answers_and_keeps_sections(self):
        payload = {
            "scoring": {"correct": 2.0, "wrong": -0.5, "unanswered": 0.0},
            "answers": {"Q01": "a", "toan02": "B"},
            "answerSections": {"Custom": ["q01", "toan02"]},
        }
        with tempfile.TemporaryDirectory() as tmp:
            key_path = Path(tmp) / "answer_key.json"
            key_path.write_text(json.dumps(payload), encoding="utf-8")

            answers, scoring, sections = load_answer_key(str(key_path))

        self.assertEqual(answers, {"q1": "A", "toan2": "B"})
        self.assertEqual(scoring["correct"], 2.0)
        self.assertEqual(sections, {"Custom": ["q01", "toan02"]})

    def test_grade_row_scores_correct_wrong_and_unanswered(self):
        row = {"q1": "A", "q2": "C", "q3": ""}
        answers = {"q1": "A", "q2": "B", "q3": "D"}
        scoring = {"correct": 1.0, "wrong": -0.25, "unanswered": 0.0}
        sections = {"Section": ["q01", "q02", "q03"]}

        result = grade_row(row, answers, scoring, sections)

        self.assertEqual(result["Section_score"], 0.75)
        self.assertEqual(result["TOTAL"], 0.75)


class ApiHelperBaselineTests(unittest.TestCase):
    def test_expand_field_label_supports_ranges_and_plain_labels(self):
        self.assertEqual(api.expand_field_label("q01..03"), ["q01", "q02", "q03"])
        self.assertEqual(api.expand_field_label("q03..01"), ["q03", "q02", "q01"])
        self.assertEqual(api.expand_field_label("student_id"), ["student_id"])
        self.assertEqual(api.expand_field_label(""), [])

    def test_safe_form_id_strips_unsafe_characters(self):
        self.assertEqual(api.safe_form_id("Mau phieu moi!"), "Mau_phieu_moi")
        self.assertEqual(api.safe_form_id("../bad path"), "bad_path")
        self.assertEqual(api.safe_form_id(""), "default")


class BubbleValidatorBaselineTests(unittest.TestCase):
    def test_empty_roi_is_invalid(self):
        valid, reason = bubble_validator.is_bubble_valid(np.array([], dtype=np.uint8))
        self.assertFalse(valid)
        self.assertEqual(reason, "empty_roi")

    def test_blank_roi_classifies_empty(self):
        roi = np.full((24, 24), 255, dtype=np.uint8)
        roi[0, 0] = 254
        self.assertEqual(bubble_validator.classify_bubble_roi(roi), "empty")

    def test_dark_roi_classifies_valid(self):
        roi = np.zeros((24, 24), dtype=np.uint8)
        self.assertEqual(bubble_validator.classify_bubble_roi(roi), "valid")

    def test_moderately_corner_imbalanced_filled_bubble_is_valid(self):
        roi = np.full((26, 32), 255, dtype=np.uint8)
        cv2.circle(roi, (12, 10), 9, 0, -1)

        binary = bubble_validator._get_binary(roi)
        self.assertAlmostEqual(bubble_validator._fill_ratio(binary), 0.304, places=2)
        self.assertGreater(bubble_validator._quadrant_ratio(binary), 6.0)

        valid, reason = bubble_validator.is_bubble_valid(roi)
        self.assertTrue(valid, reason)

    def test_center_dot_remains_invalid(self):
        roi = np.full((19, 19), 255, dtype=np.uint8)
        roi[5:14, 5:14] = 0

        valid, reason = bubble_validator.is_bubble_valid(roi)

        self.assertFalse(valid)
        self.assertEqual(reason, "center_dot")

    def test_half_fill_remains_invalid(self):
        roi = np.full((19, 19), 255, dtype=np.uint8)
        roi[:, :9] = 0

        valid, reason = bubble_validator.is_bubble_valid(roi)

        self.assertFalse(valid)
        self.assertEqual(reason, "half_fill")

    def test_diagonal_stroke_remains_invalid(self):
        roi = np.full((26, 32), 255, dtype=np.uint8)
        cv2.line(roi, (2, 23), (29, 2), 0, 3)

        valid, reason = bubble_validator.is_bubble_valid(roi)

        self.assertFalse(valid)
        self.assertIn(reason, {"stroke_mark", "corner_concentrated(ratio=8.1)"})

    def test_obvious_corner_only_mark_remains_invalid(self):
        roi = np.full((26, 32), 255, dtype=np.uint8)
        roi[0:10, 0:10] = 0

        valid, reason = bubble_validator.is_bubble_valid(roi)

        self.assertFalse(valid)
        self.assertTrue(reason.startswith("corner_concentrated"), reason)


class PatchEndpointKnownIssueTests(unittest.TestCase):
    @unittest.expectedFailure
    def test_update_scored_row_should_recalculate_row_after_correction(self):
        with tempfile.TemporaryDirectory() as tmp:
            work_dir = Path(tmp)
            job_dir = work_dir / "job123"
            job_dir.mkdir()

            csv_path = job_dir / "scored.csv"
            with open(csv_path, "w", newline="", encoding="utf-8") as f:
                writer = csv.DictWriter(f, fieldnames=["file_id", "output_path", "q1", "TOTAL"])
                writer.writeheader()
                writer.writerow({"file_id": "paper.jpg", "output_path": "", "q1": "A", "TOTAL": "0"})

            key_path = job_dir / "answer_key.json"
            key_path.write_text(
                json.dumps(
                    {
                        "answers": {"q1": "B"},
                        "scoring": {"correct": 1.0, "wrong": 0.0, "unanswered": 0.0},
                        "answerSections": {"Section": ["q1"]},
                    }
                ),
                encoding="utf-8",
            )

            with patch.object(api, "WORK_DIR", work_dir):
                response = api.update_scored_row("job123", 0, {"corrections": {"q1": "B"}})

        self.assertEqual(response["status"], "ok")
        self.assertEqual(response["row"]["TOTAL"], 1.0)


if __name__ == "__main__":
    unittest.main()
