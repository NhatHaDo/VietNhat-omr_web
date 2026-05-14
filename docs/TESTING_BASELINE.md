# Testing Baseline

Tài liệu này ghi nhận bộ test nhỏ được thêm trước khi refactor backend.

## Test files

- `backend/tests/test_baseline.py`

## Tests added

- `GradeBaselineTests`
  - `norm_key` normalize suffix number and lowercase behavior.
  - `load_answer_key` reads scoring, normalizes answer keys, and preserves `answerSections`.
  - `grade_row` scores correct, wrong, and unanswered values.
- `ApiHelperBaselineTests`
  - `expand_field_label` supports ascending ranges, descending ranges, plain labels, and empty labels.
  - `safe_form_id` strips unsafe characters and falls back to `default`.
- `BubbleValidatorBaselineTests`
  - Empty ROI is invalid.
  - Blank ROI classifies as `empty`.
  - Fully dark ROI classifies as `valid`.
- `PatchEndpointKnownIssueTests`
  - `PATCH /jobs/{job_id}/rows/{row_index}` expected behavior is documented as an expected failure.

## Expected failure / known issue

- `PatchEndpointKnownIssueTests.test_update_scored_row_should_recalculate_row_after_correction`
  - Marked with `unittest.expectedFailure`.
  - Current issue: `backend/api.py` calls `load_answer_key` as if it returns 2 values, but `backend/grade.py` returns 3 values: `(answers, scoring, sections)`.
  - Current issue: `grade_row` requires `sections`, but `update_scored_row` calls it without `sections`.
  - When the PATCH endpoint is fixed, this test should become an unexpected success or be updated to a normal passing test.

## Discovery notes

- `backend/src/tests` contains legacy pytest-style tests that require pytest fixtures such as `mocker`.
- `backend/src/tests/__init__.py` now defines `load_tests` so `python -m unittest discover` skips those legacy tests and runs the baseline unittest suite.
- The pytest-style tests can be handled separately in a later phase if the project adopts pytest as the canonical test runner.

## Commands

Run compile check:

```bash
cd backend
.venv311/bin/python -m py_compile api.py grade.py main.py
```

Run unittest discovery:

```bash
cd backend
.venv311/bin/python -m unittest discover
```

Run only the baseline tests:

```bash
cd backend
.venv311/bin/python -m unittest tests.test_baseline
```
