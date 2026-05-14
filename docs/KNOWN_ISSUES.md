# Known Issues (Baseline)

Danh sách issue đã xác nhận trong mã nguồn hiện tại.  
Mục tiêu: làm reference trước refactor, không thay đổi behavior ở Phase A.

## 1. PATCH `/jobs/{job_id}/rows/{row_index}` có bug contract

- Vị trí: `backend/api.py` trong `update_scored_row`.
- Hiện trạng:
  - `load_answer_key()` trong `backend/grade.py` trả về 3 giá trị: `(answers, scoring, sections)`.
  - `update_scored_row` đang unpack 2 giá trị.
  - `grade_row()` yêu cầu 4 đối số gồm `sections`.
- Rủi ro: endpoint PATCH có thể lỗi runtime hoặc chấm lại không đúng sau sửa tay.

## 2. Duplicate `is_static_ocr_area`

- Vị trí: `backend/api.py`.
- Hiện trạng: hàm `is_static_ocr_area` được định nghĩa 2 lần.
- Rủi ro: khó bảo trì, dễ hiểu nhầm khi refactor OCR flow.

## 3. `frontend/src/App.js` monolith

- Hiện trạng: một file chứa gần như toàn bộ UI, state, API call, logic business.
- Rủi ro: thay đổi nhỏ có thể gây regress ở nhiều tab không liên quan.

## 4. `backend/api.py` god file

- Hiện trạng: file chứa route layer + orchestration + OCR + calibration + file IO + subprocess.
- Rủi ro: coupling cao, test khó, refactor rủi ro lớn.

## 5. Repo chứa nhiều backup/env/cache artifacts

- Ví dụ: `api.part*`, `api_new`, `App.part*`, `.venv*`, `node_modules`, `build`, `workdir`, `__pycache__`.
- Rủi ro: nhiễu review, commit nhầm, khó snapshot chính xác.

