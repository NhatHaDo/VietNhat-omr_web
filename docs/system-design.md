# VJU-OMR-WEB - Tài liệu thiết kế hệ thống

Ngày cập nhật: 2026-05-15

## 1. Tổng quan hệ thống

VJU-OMR-WEB là hệ thống web chấm phiếu trắc nghiệm OMR cho giáo viên. Hệ thống cho phép:

- Đăng ký, đăng nhập giáo viên và quản lý kỳ thi.
- Upload ảnh hoặc PDF phiếu trả lời.
- Nhập hoặc import đáp án, cấu hình thang điểm.
- Detect bubble OMR bằng engine OpenCV tùy biến.
- Chấm điểm tự động, xuất CSV/XLSX, xem ảnh overlay/debug.
- Tạo và quản lý template phiếu mới bằng Form Builder.
- Đọc OCR/QR ở các vùng tùy chọn.
- Chấm thử nghiệm bằng Gemini Vision qua module AI Grading riêng.

Mục tiêu kỹ thuật hiện tại là giữ pipeline OMR cổ điển ổn định, đồng thời mở rộng để hỗ trợ nhiều form khác nhau: phiếu VJU mặc định, phiếu truyền thống A/B/C/D, vùng đúng/sai, vùng số báo danh/mã đề, QR/OCR, và custom template do người dùng kéo thả.

## 2. Kiến trúc hệ thống

```mermaid
flowchart LR
  User[Giáo viên] --> FE[React Frontend<br/>frontend/src/App.js]
  FE --> API[FastAPI Backend<br/>backend/api.py]
  API --> Auth[(JSON DB<br/>users/refresh/exams)]
  API --> Workdir[(backend/workdir/<job_id>)]
  API --> OMR[OMRChecker Core<br/>backend/main.py + backend/src]
  API --> Grade[grade.py]
  API --> OCR[PaddleOCR/EasyOCR/OpenCV QR]
  API --> Forms[(omr_core/custom_forms)]
  API --> AI[ai_grading router]
  AI --> Gemini[Gemini API]

  OMR --> Results[Results_*.csv + CheckedOMRs]
  Grade --> Scored[scored.csv/scored.xlsx]
  Scored --> API
  API --> FE
```

### Tech stack

- Frontend: React 19, Create React App, `fetch`, inline style objects trong `App.js`.
- Backend API: FastAPI, Uvicorn, Python.
- Image/OMR: OpenCV, NumPy, pandas, matplotlib.
- OCR/QR: PaddleOCR, EasyOCR, OpenCV `QRCodeDetector`, optional `pyzbar`.
- PDF: PyMuPDF (`fitz`) để preview/convert PDF; ReportLab để generate PDF mẫu phiếu kỳ thi.
- AI: Gemini REST API qua `urllib.request`.
- Storage: JSON files và runtime files trên local filesystem, không có database server.

### Quan hệ component

- `frontend/src/App.js` là shell chính: auth, tabs, upload, answer key, result, error correction, OCR/Form Builder, forms management, detection settings.
- `backend/api.py` là API facade lớn: auth/exam CRUD, grade, OCR, template builder, calibration, config, download/debug.
- `backend/main.py` chạy OMR core theo CLI, gọi `src.entry.entry_point`.
- `backend/src/template.py` parse template JSON thành `Template`, `FieldBlock`, `Bubble`.
- `backend/src/core.py` detect bubble và tạo overlay.
- `backend/grade.py` đọc CSV OMR, chấm theo answer key, ghi `scored.csv/xlsx`.
- `backend/ai_grading/*` là module độc lập cho Gemini Vision.

## 3. Backend Architecture

### 3.1 API endpoints

#### Auth

| Method | Path | Function | Input | Output | Mô tả |
|---|---|---|---|---|---|
| POST | `/auth/register` | `auth_register` | JSON `{email,password,name}` | `{access_token,refresh_token,user}` | Tạo user, hash password bằng PBKDF2. |
| POST | `/auth/login` | `auth_login` | JSON `{email,password}` | tokens + user | Đăng nhập. |
| POST | `/auth/refresh` | `auth_refresh` | JSON `{refresh_token}` | token mới | Rotate refresh token. |
| GET | `/auth/me` | `auth_me` | Bearer token | `{user}` | Lấy user hiện tại. |
| POST | `/auth/logout` | `auth_logout` | JSON `{refresh_token}` | `{status:"ok"}` | Xóa refresh token. |

Auth dùng các helper: `validate_email`, `hash_password`, `verify_password`, `create_access_token`, `decode_access_token`, `issue_tokens`, `get_current_user`. Dữ liệu lưu ở `backend/data/users.json` và `backend/data/refresh_tokens.json`.

#### Exam management

| Method | Path | Function | Input | Output | Mô tả |
|---|---|---|---|---|---|
| GET | `/exams` | `list_exams` | Bearer token | `{exams}` | Danh sách kỳ thi của user. |
| GET | `/exam-history` | `exams_history` | Bearer token | `{history}` | Lịch sử kỳ thi theo `updated_at`. |
| POST | `/exams` | `create_exam` | JSON exam fields | `{exam}` | Tạo kỳ thi. |
| GET | `/exams/{exam_id}` | `get_exam` | token | `{exam}` | Chi tiết kỳ thi. |
| PUT | `/exams/{exam_id}` | `update_exam` | JSON partial | `{exam}` | Sửa kỳ thi. |
| DELETE | `/exams/{exam_id}` | `delete_exam` | token | `{status:"ok"}` | Xóa kỳ thi và PDF nếu có. |
| GET | `/exams/{exam_id}/sheet.pdf` | `download_exam_sheet` | token | PDF | Sinh/tải PDF mẫu bằng `generate_exam_sheet_pdf`. |

Exam data lưu ở `backend/data/exams.json`; PDF lưu ở `backend/data/exam_pdfs`.

#### OMR grading/job/result

| Method | Path | Function | Input | Output | Mô tả |
|---|---|---|---|---|---|
| POST | `/grade` | `grade_papers` | multipart `images[]`, `answer_key`, `template_mode`, `custom_form_id` | `{job_id,count,rows,answers}` | Pipeline upload -> OMRChecker -> grade.py -> JSON. |
| GET | `/download/{job_id}` | `download_excel` | job_id | XLSX | Tải `scored.xlsx`. |
| GET | `/download/{job_id}/csv` | `download_csv` | job_id | CSV | Tải `scored.csv`. |
| GET | `/jobs/{job_id}/images` | `list_job_images` | job_id | `{images}` | Liệt kê ảnh CheckedOMR. |
| GET | `/jobs/{job_id}/images/{image_name}` | `get_job_image` | job_id, image_name | image | Tải ảnh overlay detect. |
| DELETE | `/jobs/{job_id}/rows/{row_index}` | `delete_scored_row` | row index | `{status,deleted,count}` | Xóa dòng khỏi scored CSV/XLSX. |
| PATCH | `/jobs/{job_id}/rows/{row_index}` | `update_scored_row` | JSON `{corrections}` | `{status,row,count}` | Sửa đáp án một dòng và ghi lại CSV/XLSX. |

Lưu ý: `update_scored_row` hiện có rủi ro kỹ thuật vì `load_answer_key()` trả về 3 giá trị `(answers, scoring, sections)` nhưng code đang unpack 2 giá trị. Test baseline đánh dấu expected failure cho endpoint này.

#### Detection config

| Method | Path | Function | Input | Output | Mô tả |
|---|---|---|---|---|---|
| GET | `/config` | `get_detection_config` | none | threshold config | Đọc `omr_core/config.json`. |
| PUT | `/config` | `update_detection_config` | JSON flat config | `{status,message}` | Cập nhật threshold/alignment/output flags. |
| GET | `/health` | `health` | none | `{status:"ok"}` | Health check. |

#### OCR/Form Builder/Template

| Method | Path | Function | Input | Output | Mô tả |
|---|---|---|---|---|---|
| GET | `/ocr-areas` | `get_ocr_areas` | none | `{areas}` | Đọc `omr_core/ocr_areas.json`. |
| PUT | `/ocr-areas` | `update_ocr_areas` | JSON `{areas}` | `{status,areas}` | Lưu vùng OCR/QR/OMR. |
| GET | `/ocr-status` | `get_ocr_status` | none | engine status | Kiểm tra PaddleOCR/EasyOCR. |
| POST | `/ocr-test` | `test_ocr_area` | multipart `image`, `area`, `page_width`, `page_height`, `fast` | OCR/QR result + crop | Test một vùng. |
| POST | `/ocr-extract` | `extract_uploaded_ocr` | multipart `images[]`, `areas`, page size | `{count,rows}` | OCR/QR hàng loạt. |
| POST | `/pdf-preview` | `pdf_preview` | PDF file | `{image,mime}` | Render trang đầu PDF thành base64 PNG. |
| POST | `/template-preview-grid` | `template_preview_grid` | JSON `{area,pageDimensions}` | bubble grid | Preview bubble geometry. |
| POST | `/api/template-preview-grid` | same | same | same | Alias. |
| PUT | `/template-from-areas` | `update_template_from_areas` | JSON areas/form metadata | template/config/areas | Build custom template từ vùng kéo thả. |
| GET | `/custom-forms` | `list_custom_forms` | none | `{forms}` | Liệt kê custom forms. |
| GET | `/custom-forms/{form_id}` | `get_custom_form` | form_id | form data | Lấy template/areas/meta/config/calibration. |
| PUT | `/custom-forms/{form_id}` | `rename_custom_form` | JSON `{name}` | `{status,id,name,meta}` | Đổi tên form. |
| DELETE | `/custom-forms/{form_id}` | `delete_custom_form` | form_id | `{status,deleted}` | Xóa file form liên quan. |
| POST | `/custom-forms/{form_id}/duplicate` | `duplicate_custom_form` | form_id | copied form | Nhân bản custom form. |
| GET | `/debug/template/{form_id}` | `debug_custom_template` | form_id | generated template | Debug template từ areas. |

#### Calibration/marker

| Method | Path | Function | Input | Output | Mô tả |
|---|---|---|---|---|---|
| POST | `/calibrate/anchor` | `calibrate_anchor` | base64 image + 4 points | warped image + homography | Manual perspective correction. |
| POST | `/warp-preview` | `warp_preview` | same | same | Alias gọi `calibrate_anchor`. |
| GET | `/marker-image` | `marker_image` | none | image | Tải `omr_marker.jpg`. |
| POST | `/marker-normalize-preview` | `marker_normalize_preview` | base64 image | normalized image / fail info | Detect marker bằng `CropOnMarkers`. |
| POST | `/calibrate/preview-grid` | `calibrate_preview_grid` | image + area + homography | grid overlay image | Preview OMR grid sau transform. |
| POST | `/calibrate/test-detect` | `calibrate_test_detect` | test image + anchors + areas | overlay + detected | Test detect bubble đơn giản. |
| PUT | `/calibrate/save` | `calibrate_save` | form_id + anchor_points + areas | calibration metadata | Lưu `{form_id}.calibration.json`. |

#### AI grading

Router `backend/ai_grading/ai_routes.py` được include trong `api.py` qua `app.include_router(ai_grading_router)`.

| Method | Path | Function | Input | Output | Mô tả |
|---|---|---|---|---|---|
| POST | `/ai-grading/grade` | `ai_grade` | multipart `image` JPG/PNG/WebP | `AIGradeResponse` | Chấm thử nghiệm bằng Gemini Vision. |
| GET | `/ai-grading/debug/{job_id}/upload` | `ai_debug_upload` | job_id | uploaded image | Debug ảnh gốc. |
| GET | `/ai-grading/debug/{job_id}/input` | `ai_debug_input` | job_id | resized image | Ảnh gửi Gemini. |
| GET | `/ai-grading/debug/{job_id}/parsed` | `ai_debug_parsed` | job_id | JSON | Parsed result. |
| GET | `/ai-grading/debug/{job_id}/raw` | `ai_debug_raw` | job_id | text/plain | Raw Gemini response. |

### 3.2 Core modules

#### `backend/api.py`

Là facade/API gateway. Nhóm chức năng chính:

- Auth/session: JSON DB + token HMAC.
- Exam CRUD/PDF.
- OMR grading orchestration: `grade_papers`.
- Template/Form Builder: `build_template_from_omr_areas`, `extract_answer_fields_from_template`.
- Calibration: `build_anchor_warp_geometry`, `warp_image_with_anchor`, transform area/template bằng homography.
- OCR/QR: `run_best_ocr`, `run_fast_ocr`, `decode_qr`, `extract_ocr_and_qr`.
- Config/download/job row operations.

#### `backend/main.py`

CLI wrapper của OMRChecker. Hàm chính:

- `parse_args()`: nhận `--inputDir`, `--outputDir`, `--autoAlign`, `--setLayout`.
- `entry_point_for_args(args)`: gọi `src.entry.entry_point()` cho từng input root.

#### `backend/src/entry.py`

Điều phối core OMR:

- `entry_point(input_dir,args)` -> `process_dir`.
- `process_dir(...)`: load `config.json`, `template.json`, scan ảnh, tạo output dirs.
- `process_files(...)`: đọc từng ảnh, gọi preprocessors, gọi `Template.image_instance_ops.read_omr_response`, ghi `Results_*.csv`.
- `setup_outputs_for_template` tạo các file `Results`, `Manual/MultiMarkedFiles.csv`, `Manual/ErrorFiles.csv`.

#### `backend/src/template.py`

Domain model template:

- `Template`: load JSON, merge defaults, validate, setup preprocessors, parse field blocks/custom labels/output columns.
- `FieldBlock`: parse `fieldLabels`, tính dimensions, sinh grid bubble.
- `Bubble`: point box với `x`, `y`, `field_label`, `field_type`, `field_value`.

Các field type lấy từ `src.constants.common.FIELD_TYPES`: `QTYPE_INT`, `QTYPE_INT_FROM_1`, `QTYPE_MCQ4`, `QTYPE_MCQ5`, `QTYPE_MCQ4_RTL`, `QTYPE_MCQ5_RTL`, `QTYPE_TRUE_FALSE`, `QTYPE_YES_NO`.

#### `backend/src/core.py`

`ImageInstanceOps` xử lý ảnh theo template:

- `apply_preprocessors`: resize về processing/template size rồi chạy preprocessors.
- `read_omr_response`: detect bubble, threshold, validate invalid marks, vẽ overlay.
- `draw_template_layout`: vẽ layout bubble/template.
- `get_global_threshold`, `get_local_threshold`: chọn ngưỡng intensity.

VJU patch đáng chú ý: `src.utils.bubble_validator.is_bubble_valid(roi)` loại các mẫu tô không hợp lệ như tick/X/tô nửa ô. Invalid bubble được vẽ màu cam và ghi vào response dạng chuỗi ghép nếu chỉ có invalid.

#### `backend/grade.py`

Chấm điểm trên CSV output:

- `norm_key`: bỏ leading zero ở suffix (`toan01` -> `toan1`).
- `load_answer_key`: đọc JSON `{scoring,answers,answerSections}`.
- `grade_row`: so sánh `student == correct`, cộng điểm theo `correct/wrong/unanswered`, sinh `{section}_score` và `TOTAL`.
- `main`: đọc `Results_*.csv`, normalize cột, ghi `scored.csv` và `scored.xlsx`.

#### `backend/ai_grading`

- `ai_routes.py`: FastAPI router.
- `ai_detector.py`: tạo job debug, resize ảnh, gọi Gemini, retry parse.
- `gemini_client.py`: đọc `GEMINI_API_KEY`, `GEMINI_MODEL`, gọi Gemini REST endpoint `generateContent`.
- `ai_parser.py`: bóc JSON từ response, normalize keys.
- `schemas.py`: Pydantic models `AIGradeResult`, `AIGradeResponse`.
- `prompts.py`: `AI_GRADING_PROMPT`, `JSON_REPAIR_PROMPT`.

### 3.3 Data flow backend `/grade`

1. Frontend gửi multipart:
   - `images[]`
   - `answer_key` JSON string
   - `template_mode`: `vju` hoặc `custom`
   - `custom_form_id`
2. `grade_papers` tạo `job_id`, folder:
   - `backend/workdir/<job_id>/inputs/vju_omr`
   - `backend/workdir/<job_id>/outputs`
3. `save_upload_as_images` lưu ảnh, convert PDF sang JPG bằng PyMuPDF.
4. Chọn template/config:
   - Default: `backend/omr_core/template.json`, `config.json`.
   - Custom: `backend/omr_core/custom_forms/{form_id}.*`.
5. Nếu custom có calibration:
   - đọc `{form_id}.calibration.json`
   - `warp_image_with_anchor`
   - scale/transform template và areas.
6. Copy `template.json`, `config.json`, `omr_marker.jpg` vào input dir.
7. Ghi `answer_key.json`.
8. `patch_config_no_display` tắt show image.
9. Chạy subprocess:
   ```bash
   python backend/main.py --inputDir <input_dir> --outputDir <output_dir>
   ```
10. Tìm `Results_*.csv`.
11. Chạy subprocess:
   ```bash
   python backend/grade.py --results <csv> --key <answer_key.json> --out <scored.csv>
   ```
12. Đọc `scored.csv`, thêm:
   - OCR/QR nếu custom có `areas`
   - `checked_image` base64 từ `output_path`
13. Ghi lại `scored.csv/scored.xlsx` bằng `write_scored_files`.
14. Trả JSON `{job_id,count,rows,answers}`.

### 3.4 External integrations

- Gemini API: `GeminiClient.generate_json_from_image`; dùng `GEMINI_API_KEY`, `GEMINI_MODEL`.
- PaddleOCR/EasyOCR: lazy init qua `get_paddle_ocr`, `get_easy_ocr`; chạy trong `run_best_ocr`, `run_fast_ocr`.
- OpenCV QR: `decode_qr` dùng `cv2.QRCodeDetector`. Phiên bản hiện tại thử nhiều variants qua `qr_decode_variants`: crop gốc, upscale, padding, Otsu threshold.
- Optional pyzbar: fallback nếu OpenCV không đọc được QR.
- PyMuPDF: convert PDF page đầu/ảnh upload PDF.
- ReportLab: generate exam sheet PDF.

## 4. Frontend Architecture

### Entry point

- `frontend/src/index.js`: render `<App />` vào root.
- `frontend/src/App.js`: toàn bộ main UI và state chính.
- `frontend/src/ai_grading/*.jsx`: module AI grading tách riêng.

### Component structure trong `App.js`

- `AuthPage`: login/register.
- `ExamManagementTab`: CRUD kỳ thi, tải PDF mẫu.
- `Header`: navigation tabs.
- `PageHero`: tiêu đề theo tab.
- `DetailModal`: modal chi tiết từng câu, overlay image.
- `ErrorCheckTab`: xem/sửa phiếu có empty/invalid/wrong.
- `CalibrationWizard`: chọn 4 anchor, warp preview, test detect, save calibration.
- `OcrTab`: Form Builder/OCR Area Builder.
- `FormTemplatePreview`: preview template/areas.
- `FormsManagementTab`: quản lý custom forms.
- `DetectionSettingsTab`: UI chỉnh threshold/config.
- `App`: shell chính, state global và routing theo `tab`.

### State management

Không dùng Redux/Zustand. State dùng React hooks:

- Auth: `auth` lưu từ `localStorage("vju_auth")`.
- Upload/grading: `images`, `answers`, `scoring`, `loading`, `result`, `error`.
- UI: `tab`, `detailRow`, `visualImages`.
- Template: `templateMode`, `customForms`, `customFormId`, `customTemplate`, `customTemplateAreas`, `customAnswerFields`.
- Builder: trong `OcrTab` có `areas`, `sampleUrl`, `calibratedSampleUrl`, `normalizationMode`, `useCropOnMarkers`, `pageSize`, `testResult`, `formName`, v.v.

### API calls chính

- Auth: `/auth/login`, `/auth/register`, `/auth/logout`.
- Exams: `/exams`, `/exams/{id}`, `/exams/{id}/sheet.pdf`.
- Custom forms: `/custom-forms`, `/custom-forms/{id}`, `/template-from-areas`.
- OCR: `/ocr-areas`, `/ocr-status`, `/ocr-test`, `/ocr-extract`, `/pdf-preview`.
- Calibration: `/marker-normalize-preview`, `/warp-preview`, `/calibrate/preview-grid`, `/calibrate/test-detect`, `/calibrate/save`.
- Grade: `/grade`, `/download/{job_id}`, `/download/{job_id}/csv`, `/jobs/{job_id}/images`, `/jobs/{job_id}/rows/{row_index}`.
- AI: `AIGradingPage` hard-code `API_BASE = "http://localhost:8000"` và gọi `/ai-grading/grade`.

### Frontend grading submit

`App.submit()`:

1. Validate `images` và answer key.
2. Build `answersToSend` từ `activeQuestions`.
3. Gửi `FormData`:
   - `images`
   - `answer_key = JSON.stringify({scoring, answers: answersToSend, answerSections})`
   - `template_mode`
   - `custom_form_id`
4. Nhận JSON, lưu `result` kèm metadata frontend: `templateMode`, `customFormId`, `templateLabel`, `answerSections`, `scoring`.

## 5. Xử lý ảnh & OMR Pipeline

### 5.1 Chuẩn bị ảnh

- Ảnh upload/PDF -> `save_upload_as_images`.
- PDF được render thành JPG bằng PyMuPDF trong `/grade`, còn `/pdf-preview` trả base64 preview trang đầu.
- OMR core đọc ảnh bằng `cv2.imread(..., cv2.IMREAD_GRAYSCALE)`.

### 5.2 Template và coordinate space

Default template `backend/omr_core/template.json`:

- `pageDimensions`: `[1000, 1414]`.
- `bubbleDimensions`: `[19,19]`.
- `fieldBlocks`: `CCCD`, `SoBaoDanh`, `MaDe`, `CaThi`, `MaCTDT`, `Tu_Chon`, `BatBuoc_Toan`, `BatBuoc_PTBV`, `TuChon_VatLy`, `TuChon_HoaHoc`, `TuChon_SinhHoc_*`, `TuChon_CNNN`.

Custom form lưu ở `backend/omr_core/custom_forms`:

- `{form_id}.template.json`
- `{form_id}.areas.json`
- `{form_id}.config.json`
- `{form_id}.meta.json`
- `{form_id}.calibration.json` nếu có.

`build_template_from_omr_areas` chuyển area type `omr` thành `fieldBlocks`.

### 5.3 Preprocessors

`Template.setup_pre_processors` load class qua `PROCESSOR_MANAGER`:

- `CropOnMarkers`: detect 4 marker bằng contour, perspective transform.
- `CropPage`: detect viền trang bằng contour, warp.
- `FeatureBasedAlignment`: ORB feature matching + homography/affine.
- `Levels`, `MedianBlur`, `GaussianBlur`: filter ảnh.

### 5.4 Bubble detection

Trong `ImageInstanceOps.read_omr_response`:

1. Resize ảnh về `template.page_dimensions`.
2. Normalize ảnh.
3. Nếu `auto_align` bật, dùng morphology vertical để tìm shift theo field block.
4. Với từng bubble ROI:
   - Lấy mean intensity.
   - Tính `global_std_thresh` và `global_thr`.
   - Tính `per_q_strip_threshold`.
   - Bubble được coi là marked nếu `per_q_strip_threshold > mean_intensity`.
5. Nếu marked:
   - Validate ROI bằng `is_bubble_valid`.
   - Nếu invalid: vẽ cam, ghi debug, không thêm vào valid detected.
   - Nếu valid: thêm vào `detected_bubbles`, vẽ rectangle và text `field_value`.
6. Nếu nhiều bubble cùng `field_label`, response ghép chuỗi: ví dụ `AB`.
7. Nếu không có bubble: dùng `emptyValue`.
8. Ghi overlay vào `CheckedOMRs`.

### 5.5 QR/OCR

- QR: `decode_qr` dùng OpenCV QR detector và optional pyzbar. Hiện có `qr_decode_variants` để đọc crop nhỏ/sát mép bằng upscale/padding/Otsu.
- OCR text: `run_best_ocr` chọn text tốt nhất giữa EasyOCR và PaddleOCR theo `ocr_text_quality`.
- Crop OCR: `extract_area_value` cho test một vùng, `extract_ocr_and_qr` cho extraction trong grading hoặc `/ocr-extract`.

### 5.6 Grading

`grade.py` không trực tiếp biết shape/geometry. Nó chỉ đọc CSV:

```json
{
  "scoring": {"correct": 1.0, "wrong": -0.25, "unanswered": 0.0},
  "answers": {"toan01": "A"},
  "answerSections": {"Toan (Bat buoc)": ["toan01"]}
}
```

Luồng:

- `load_answer_key` normalize key bằng `norm_key`.
- `grade_row` lấy `student` từ row, so sánh string với `correct`.
- Section score ghi vào `{section}_score`.
- Tổng ghi vào `TOTAL`.

## 6. AI Grading Module

AI Grading là kênh thử nghiệm tách riêng với OMRChecker, không dùng template/bubble engine.

### Flow

```mermaid
sequenceDiagram
  participant FE as AIGradingPage
  participant API as /ai-grading/grade
  participant DET as grade_image_with_ai
  participant G as Gemini API

  FE->>API: upload image
  API->>DET: save temp file
  DET->>DET: create debug job, resize image
  DET->>G: prompt + inline image base64
  G-->>DET: JSON text
  DET->>DET: parse_ai_grade_json
  alt parse fail
    DET->>G: JSON_REPAIR_PROMPT + previous response
    G-->>DET: repaired JSON
  end
  DET-->>API: AIGradeResponse
  API-->>FE: result + debug links
```

### Prompt

`AI_GRADING_PROMPT` yêu cầu Gemini trả JSON duy nhất với keys:

- `student_id`
- `exam_code`
- `answers`
- `true_false`
- `confidence`
- `warnings`

Rules ép answer MCQ là `A/B/C/D/E/""`, đúng/sai là `"Đúng"` hoặc `"Sai"`, multiple bubble thì để rỗng và thêm warning tiếng Việt.

### Parsing/schema

`parse_ai_grade_json`:

- Gỡ code fence nếu Gemini trả markdown.
- Tìm JSON object trong text.
- Normalize alias `sbd`, `SBD`, `ma_de`, `MaDe`.
- Clamp `confidence` về `[0,1]`.

`AIGradeResponse` gồm thêm:

- `job_id`
- `raw`
- `debug`: links tới upload/input/parsed/raw.

## 7. Cấu trúc dữ liệu

### User

Lưu trong `backend/data/users.json`:

```json
{
  "<user_id>": {
    "id": "...",
    "email": "teacher@example.com",
    "name": "Teacher",
    "password_hash": "pbkdf2_sha256$...",
    "created_at": "...",
    "updated_at": "..."
  }
}
```

### Exam

```json
{
  "id": "...",
  "owner_id": "...",
  "name": "...",
  "subject": "...",
  "grade_level": "...",
  "question_count": 50,
  "max_score": 10,
  "description": "",
  "created_at": "...",
  "updated_at": "...",
  "graded_count": 0
}
```

### Answer key

```json
{
  "scoring": {
    "correct": 1.0,
    "wrong": -0.25,
    "unanswered": 0.0
  },
  "answers": {
    "toan01": "A",
    "ptbv01": "B"
  },
  "answerSections": {
    "Toan (Bat buoc)": ["toan01", "toan02"],
    "PTBV (Bat buoc)": ["ptbv01"]
  }
}
```

### Template JSON

```json
{
  "pageDimensions": [1000, 1414],
  "bubbleDimensions": [19, 19],
  "preProcessors": [],
  "fieldBlocks": {
    "BatBuoc_Toan": {
      "fieldType": "QTYPE_MCQ4",
      "fieldLabels": ["toan01..15"],
      "bubbleDimensions": [32, 26],
      "bubblesGap": 40,
      "labelsGap": 29,
      "origin": [120, 824]
    }
  }
}
```

### Area JSON

Area có thể là `ocr`, `qr`, `open_question`, `omr`.

```json
{
  "key": "omr_1",
  "label": "OMR-1",
  "type": "omr",
  "box": [1797, 348, 2097, 1049],
  "blockName": "SoBaoDanh",
  "semanticType": "SBD",
  "fieldType": "QTYPE_INT",
  "fieldLabels": "sbd1..6",
  "bubbleDimensions": [37, 52],
  "bubblesGap": 72,
  "labelsGap": 52,
  "origin": [1797, 348],
  "includeInAnswerKey": false
}
```

### `/grade` response

```json
{
  "job_id": "abcd1234",
  "count": 1,
  "rows": [
    {
      "file_id": "paper.jpg",
      "output_path": ".../CheckedOMRs/paper.jpg",
      "toan1": "A",
      "Toan (Bat buoc)_score": "10.0",
      "TOTAL": "20.0",
      "checked_image": "<base64>"
    }
  ],
  "answers": {
    "toan1": "A"
  }
}
```

### AI result

```json
{
  "job_id": "abcd1234",
  "student_id": "123456",
  "exam_code": "101",
  "answers": {"1": "A"},
  "true_false": {"1": "Đúng"},
  "confidence": 0.85,
  "warnings": [],
  "raw": {},
  "debug": {
    "input": "/ai-grading/debug/abcd1234/input",
    "raw": "/ai-grading/debug/abcd1234/raw"
  }
}
```

## 8. Luồng hoạt động chính

### 8.1 Đăng nhập và quản lý kỳ thi

```mermaid
sequenceDiagram
  participant U as User
  participant FE as AuthPage/ExamManagementTab
  participant API as FastAPI
  participant DB as backend/data/*.json

  U->>FE: nhập email/password
  FE->>API: POST /auth/login
  API->>DB: đọc users.json, ghi refresh_tokens.json
  API-->>FE: access_token, refresh_token, user
  FE->>FE: lưu localStorage vju_auth
  FE->>API: GET /exams Bearer token
  API->>DB: đọc exams.json
  API-->>FE: exams
```

### 8.2 Chấm OMR default/custom

```mermaid
sequenceDiagram
  participant FE as App.submit
  participant API as /grade
  participant Core as main.py/src.entry
  participant Grade as grade.py
  participant FS as workdir

  FE->>API: multipart images + answer_key + template_mode
  API->>FS: create workdir/job inputs/outputs
  API->>API: save_upload_as_images, choose template/config
  opt custom calibration
    API->>API: warp_image_with_anchor, transform template/areas
  end
  API->>Core: subprocess python main.py
  Core->>Core: Template + preprocessors + read_omr_response
  Core->>FS: Results_*.csv + CheckedOMRs
  API->>Grade: subprocess python grade.py
  Grade->>FS: scored.csv + scored.xlsx
  API->>API: add checked_image, OCR/QR if custom areas
  API-->>FE: job_id, rows, answers
  FE->>FE: result table + DetailModal
```

### 8.3 Form Builder custom template

```mermaid
sequenceDiagram
  participant FE as OcrTab
  participant API as FastAPI
  participant FS as omr_core/custom_forms

  FE->>API: POST /pdf-preview or load image
  FE->>API: POST /marker-normalize-preview or /warp-preview
  API-->>FE: normalized/warped image
  FE->>FE: user draws OCR/QR/OMR areas
  FE->>API: PUT /ocr-areas
  API-->>FE: cleaned areas
  FE->>API: POST /template-preview-grid
  API-->>FE: bubble coordinates
  FE->>API: PUT /template-from-areas
  API->>FS: write template/config/areas/meta
  API-->>FE: custom form + answerFields
```

### 8.4 OCR/QR test

```mermaid
sequenceDiagram
  participant FE as OcrTab.testSelectedArea
  participant API as /ocr-test
  participant OCR as OCR/QR engine

  FE->>API: image blob + area JSON + page size
  API->>API: read_template_image, crop area
  alt type=qr
    API->>OCR: decode_qr variants
  else type=ocr/open_question
    API->>OCR: run_fast_ocr or run_best_ocr
  end
  API-->>FE: text/provider/crop debug
```

### 8.5 AI grading

Xem phần 6; AI flow tách khỏi OMR core.

## 9. Cấu hình & Môi trường

### Biến môi trường

Không commit secret. `.env` và `backend/.env` hiện chứa cấu trúc:

```env
GEMINI_API_KEY=<secret>
GEMINI_MODEL=gemini-2.5-flash
```

Backend cũng đọc:

- `AUTH_SECRET` hoặc `SECRET_KEY`: ký access token. Nếu không có dùng `"dev-change-me"`.
- `ACCESS_TOKEN_TTL_SECONDS`: mặc định `900`.
- `REFRESH_TOKEN_TTL_SECONDS`: mặc định 30 ngày.
- `PADDLE_PDX_CACHE_HOME`, `HF_HOME`, `MODELSCOPE_CACHE`: được set default dưới `backend/workdir`.

Frontend:

- `REACT_APP_API_BASE`: override API base, mặc định `http://localhost:8000` trong `App.js`.
- Riêng `AIGradingPage.jsx` đang hard-code `API_BASE = "http://localhost:8000"`.

### Dependencies

`backend/requirements-paddle.txt`:

- `fastapi`, `uvicorn`, `python-multipart`
- `paddleocr`, `paddlepaddle`, `easyocr`
- `opencv-python`, `numpy`, `pandas`, `Pillow`
- `openpyxl`, `PyMuPDF`, `reportlab`
- `rapidfuzz`, `deepmerge`, `dotmap`, `jsonschema`, `matplotlib`, `rich`, `screeninfo`, `freezegun`

`frontend/package.json`:

- `react`, `react-dom`, `react-scripts`
- Testing libs, `web-vitals`.

### Runtime directories

- `backend/workdir`: job inputs/outputs, debug crop, cache.
- `backend/data`: user/session/exam JSON và generated PDFs.
- `backend/omr_core/custom_forms`: persisted templates.
- `backend/ai_grading/debug`: debug AI job files.
- `backend/ai_grading/temp`: upload temp files.

### Chạy local

Backend thường chạy:

```bash
cd backend
../backend/.venv311/bin/uvicorn api:app --reload --port 8000
```

Frontend:

```bash
cd frontend
npm install
npm start
```

## 10. Điểm mạnh, hạn chế & đề xuất cải tiến

### Điểm mạnh

- Pipeline OMR cổ điển rõ ràng: upload -> OMR CSV -> grade CSV -> JSON.
- Có custom form builder tương đối đầy đủ: OCR/QR/OMR areas, preview grid, calibration, marker normalization.
- Hỗ trợ debug tốt: CheckedOMRs, template overlay, debug AI raw/parsed/input.
- Có fallback OCR: EasyOCR/PaddleOCR và QR OpenCV/pyzbar.
- Auth/exam CRUD đủ cho Module 1 quản lý tài khoản và kỳ thi.
- AI grading tách biệt, không làm rủi ro pipeline OMR chính.

### Hạn chế hiện tại

- `backend/api.py` quá lớn, gom nhiều boundary: auth, exam, OMR, OCR, template, calibration, config.
- Answer model còn stringly-typed; detect value, grading value và display label chưa tách rõ.
- Frontend vẫn có heuristic `student.length > 1 => invalid` trong `classify` và `analyzeErrors`.
- `grade.py` so sánh string trực tiếp, chưa normalize theo question type như TRUE/FALSE.
- Unicode TRUE/FALSE (`Đúng`, `Sai`) vẫn đi qua overlay bằng `cv2.putText`, có nguy cơ hiển thị lỗi font.
- `update_scored_row` có bug contract với `load_answer_key`.
- `AIGradingPage` hard-code API base, không dùng `REACT_APP_API_BASE`.
- Dữ liệu lưu file JSON, phù hợp dev/prototype nhưng khó audit/concurrency khi nhiều user.
- Một số debug/temp file và custom form mẫu đang nằm trong repo tracked/untracked, cần cleanup strategy.
- Access token tự implement HMAC đơn giản; production nên dùng thư viện JWT chuẩn và secret mạnh.

### Đề xuất cải tiến

1. Tách backend theo module:
   - `routers/auth.py`, `routers/exams.py`, `routers/grading.py`, `routers/forms.py`, `routers/ocr.py`, `routers/calibration.py`.
   - `services/omr_service.py`, `services/template_service.py`, `services/ocr_service.py`.
2. Thêm canonical answer model:
   - `QuestionType`, `DetectionStatus`, `GradeStatus`.
   - `raw_value` chỉ dùng `A/B/C/D/E`, `T/F`, `Y/N`, digit hoặc `null`.
   - Invalid/blank/multiple là status riêng, không encode vào string.
3. Thêm response schema v2 cho `/grade`:
   - Giữ `rows` legacy.
   - Add `sheets[].sections[].questions[]` typed result.
4. Sửa `update_scored_row`:
   - Unpack `answers, scoring, sections = load_answer_key(...)`.
   - Gọi `grade_row(row, answers, scoring, sections)`.
5. Tách frontend rendering:
   - `api/client.js`.
   - `components/ResultTable`, `DetailModal`, `FormBuilder`.
   - Dùng backend status, không tự đoán invalid.
6. Chuẩn hóa template option labels:
   - `value`: canonical.
   - `display.vi`, `display.en`.
   - `overlay`: ASCII-safe.
7. Đổi persistence:
   - SQLite/PostgreSQL cho users/exams/jobs.
   - Object storage hoặc structured filesystem cho uploads/debug.
8. Thêm tests:
   - Unit test answer normalization.
   - Integration test `/grade` với fixture image/PDF.
   - Test Form Builder -> template -> grade.
   - Test OCR/QR crop nhỏ.
9. Bảo mật:
   - Rotate Gemini API key đã lộ.
   - Không log secret.
   - Validate upload size/type.
   - Rate limit AI endpoint.
10. Observability:
   - Structured logging thay vì `print`.
   - Per-job debug JSON chứa template/config/checkpoints.
   - Error codes rõ cho marker fail, no CSV row, OCR fail, grading fail.

