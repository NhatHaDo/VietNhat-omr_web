# Project Architecture

## 1. Tổng quan project

Project này là hệ thống web chấm phiếu trắc nghiệm OMR cho VJU. Người dùng upload ảnh hoặc PDF phiếu trả lời, nhập đáp án, chọn mẫu phiếu mặc định hoặc mẫu custom, sau đó hệ thống nhận diện vùng tô, chấm điểm và trả kết quả dưới dạng bảng, CSV, Excel và ảnh visual check.

Ngoài luồng chấm OMR chính, project hiện có thêm các chức năng:

- Form Builder để cấu hình vùng OMR/OCR/QR trên phiếu.
- OCR/QR extraction cho các vùng dữ liệu ngoài ô trắc nghiệm.
- Calibration/warp perspective theo 4 điểm anchor.
- Detection settings để chỉnh threshold và alignment.
- Kiểm tra và sửa kết quả sau khi chấm.

## 2. Tech stack

### Backend

- Python.
- FastAPI cho HTTP API.
- Uvicorn làm ASGI server.
- OpenCV và NumPy cho xử lý ảnh.
- PyMuPDF để chuyển PDF sang ảnh.
- PaddleOCR và EasyOCR cho OCR.
- openpyxl để xuất Excel.
- CSV/JSON làm định dạng trung gian.
- OMRChecker core nằm trong `backend/src`.

### Frontend

- React.
- Create React App / `react-scripts`.
- JavaScript.
- `fetch` để gọi backend API.
- Styling chủ yếu bằng inline styles trong `frontend/src/App.js`.

## 3. Cấu trúc backend

```text
backend/
├── api.py
├── grade.py
├── main.py
├── answer_key.json
├── requirements-paddle.txt
├── server.log
├── omr_core/
│   ├── config.json
│   ├── template.json
│   ├── ocr_areas.json
│   ├── omr_marker.jpg
│   └── custom_forms/
├── src/
│   ├── core.py
│   ├── entry.py
│   ├── template.py
│   ├── evaluation.py
│   ├── logger.py
│   ├── constants/
│   ├── defaults/
│   ├── processors/
│   ├── schemas/
│   ├── tests/
│   └── utils/
└── workdir/
```

Vai trò chính:

- `backend/api.py`: FastAPI app, routes, orchestration upload/chấm/OCR/custom form/calibration/download.
- `backend/main.py`: CLI entrypoint của OMRChecker.
- `backend/grade.py`: chấm điểm từ CSV OMRChecker bằng answer key.
- `backend/src/core.py`: xử lý ảnh và detect bubble.
- `backend/src/template.py`: parse template và tạo bubble grid.
- `backend/src/entry.py`: điều phối OMRChecker theo input directory.
- `backend/src/processors/`: các bộ tiền xử lý ảnh như crop marker, crop page, alignment.
- `backend/src/utils/bubble_validator.py`: kiểm tra mark không hợp lệ.
- `backend/omr_core/`: config/template/marker mặc định và custom forms.
- `backend/workdir/`: dữ liệu runtime theo từng job chấm.

## 4. Cấu trúc frontend

```text
frontend/
├── package.json
├── package-lock.json
├── public/
├── src/
│   ├── App.js
│   ├── App.css
│   ├── index.js
│   ├── index.css
│   └── ...
├── build/
└── node_modules/
```

Vai trò chính:

- `frontend/src/App.js`: file UI chính, chứa hầu hết state, component, API calls và inline styles.
- `frontend/src/index.js`: bootstraps React app.
- `frontend/public/`: static assets và HTML shell.
- `frontend/build/`: build output.
- `frontend/node_modules/`: dependencies local.

Các phần UI chính trong `App.js`:

- Upload tab.
- Answer key tab.
- Result tab.
- Error check/sửa kết quả.
- OCR/QR và Form Builder.
- Calibration wizard.
- Detection settings.

## 5. Luồng xử lý OMR

```mermaid
flowchart TD
    U[User] --> FE[Frontend React<br/>frontend/src/App.js]
    FE -->|images/PDF + answer_key + template_mode| API[FastAPI<br/>backend/api.py<br/>POST /grade]
    API --> JOB[Create job<br/>backend/workdir/job_id]
    API --> INPUT[Save uploads<br/>inputs/vju_omr]
    API --> TEMPLATE[Select/build template<br/>omr_core/template.json<br/>custom_forms/*.template.json]
    API --> MAIN[Run subprocess<br/>backend/main.py]
    MAIN --> ENTRY[backend/src/entry.py]
    ENTRY --> PARSE[Parse config/template<br/>backend/src/template.py]
    ENTRY --> CORE[Process image<br/>backend/src/core.py]
    CORE --> PRE[Preprocessors<br/>backend/src/processors/*]
    CORE --> DETECT[Bubble detection<br/>threshold + ROI mean]
    DETECT --> VALIDATE[Invalid mark validation<br/>bubble_validator.py]
    VALIDATE --> RESULTCSV[Results_*.csv<br/>outputs/Results]
    API --> GRADE[Run subprocess<br/>backend/grade.py]
    RESULTCSV --> GRADE
    GRADE --> SCORED[scored.csv + scored.xlsx]
    API --> OCR[Optional OCR/QR extraction]
    API --> RESPONSE[JSON response<br/>rows + answers + checked_image]
    RESPONSE --> FE
    FE --> UI[Display result + download links]
```

Chi tiết dữ liệu:

1. Frontend gửi `FormData` tới `/grade`.
2. Backend tạo `job_id` và lưu ảnh/PDF vào `backend/workdir/{job_id}/inputs/vju_omr`.
3. Nếu upload là PDF, backend convert từng trang sang JPG.
4. Backend chọn template mặc định hoặc rebuild custom template từ `*.areas.json`.
5. Backend copy `config.json`, `template.json`, `omr_marker.jpg` vào input job.
6. Nếu custom form có calibration, backend warp ảnh theo anchor points.
7. Backend gọi `backend/main.py` bằng subprocess.
8. OMRChecker đọc template, tạo grid bubble và detect câu trả lời.
9. Kết quả OMR được ghi vào `outputs/Results/Results_*.csv`.
10. Backend gọi `backend/grade.py` để tính điểm.
11. `grade.py` xuất `scored.csv` và `scored.xlsx`.
12. Backend đọc lại CSV, thêm OCR/QR nếu có, encode ảnh checked OMR base64.
13. Frontend nhận JSON và hiển thị bảng kết quả.

## 6. API endpoints hiện có

Các endpoint trong `backend/api.py`:

### Chấm bài và tải kết quả

- `POST /grade`: upload ảnh/PDF, đáp án, template mode; chạy OMR và chấm điểm.
- `GET /download/{job_id}`: tải file Excel.
- `GET /download/{job_id}/csv`: tải file CSV.
- `GET /jobs/{job_id}/images`: liệt kê ảnh visual check.
- `GET /jobs/{job_id}/images/{image_name}`: tải/xem ảnh visual check.
- `DELETE /jobs/{job_id}/rows/{row_index}`: xoá một dòng kết quả.
- `PATCH /jobs/{job_id}/rows/{row_index}`: sửa kết quả một dòng và tính lại điểm.

### Health/config

- `GET /health`: kiểm tra backend đang chạy.
- `GET /config`: đọc detection config.
- `PUT /config`: cập nhật threshold/alignment/save detection config.

### OCR/QR và areas

- `GET /ocr-areas`: đọc danh sách vùng OCR/QR/OMR mặc định.
- `PUT /ocr-areas`: lưu danh sách vùng OCR/QR/OMR.
- `GET /ocr-status`: kiểm tra PaddleOCR/EasyOCR có sẵn không.
- `POST /ocr-test`: test OCR một vùng.
- `POST /ocr-extract`: OCR/QR nhiều ảnh theo danh sách areas.
- `POST /pdf-preview`: render trang đầu PDF thành ảnh base64.

### Custom forms

- `PUT /template-from-areas`: tạo/lưu template custom từ areas.
- `GET /custom-forms`: liệt kê custom forms.
- `GET /custom-forms/{form_id}`: đọc custom form.
- `GET /debug/template/{form_id}`: build thử template từ areas để debug.

### Calibration

- `POST /calibrate/anchor`: warp ảnh theo 4 điểm anchor.
- `POST /calibrate/preview-grid`: preview grid bubble trên ảnh.
- `POST /calibrate/test-detect`: test detect trên ảnh đã calibration.
- `PUT /calibrate/save`: lưu calibration cho custom form.

## 7. Các module chính

### `backend/api.py`

Đây là module điều phối chính của backend. Nó vừa chứa FastAPI routes, vừa chứa logic xử lý file, OCR, template generation, calibration và orchestration cho OMRChecker/grade script.

### `backend/main.py`

CLI wrapper của OMRChecker. File này parse arguments rồi gọi `src.entry.entry_point`.

### `backend/grade.py`

Script scoring. Đọc CSV output của OMRChecker, đọc `answer_key.json`, tính điểm theo section/scoring và xuất CSV/XLSX.

### `backend/src/entry.py`

Điều phối OMRChecker ở mức directory: load config/template, duyệt ảnh, gọi core detection, ghi CSV output và ảnh visual check.

### `backend/src/template.py`

Đọc template JSON, merge default field type, parse field labels, tạo `FieldBlock` và `Bubble`, validate trùng field/overflow.

### `backend/src/core.py`

Lõi detect bubble. Resize/preprocess ảnh, tính threshold, đọc mean intensity từng bubble ROI, xác định bubble được tô, vẽ ảnh checked OMR.

### `backend/src/utils/bubble_validator.py`

Phát hiện các mẫu tô không hợp lệ như tick, gạch, X, tô lệch. Được `core.py` gọi trước khi chấp nhận một bubble.

### `frontend/src/App.js`

Monolithic React app. Chứa state, component, API calls, form builder, calibration, upload, answer key, result table, error review và detection settings.

## 8. Các vấn đề cấu trúc hiện tại

### Backend

- `backend/api.py` đang chứa quá nhiều trách nhiệm.
- `backend/api.py` trộn route layer, service layer, infrastructure, OCR, calibration, template builder và orchestration.
- `backend/grade.py` vừa chứa scoring domain logic vừa là CLI script.
- `backend/src/template.py` có debug log hard-code vào `.cursor/debug-fec88f.log`.
- OMRChecker core và web app backend đang cùng nằm trong `backend/`, chưa có boundary rõ.
- Runtime data nằm trong `backend/workdir/`.
- Config/template/custom forms nằm trong `backend/omr_core/`, trộn source và data.
- Có nhiều file tạm/backup:
  - `backend/api_new`
  - `backend/api.part1`
  - `backend/api.part2`
  - `backend/api.final2`
  - `backend/api.py.update`
  - `backend/temp_part1.txt`

### Frontend

- `frontend/src/App.js` quá lớn và chứa gần toàn bộ app.
- API calls nằm rải rác trực tiếp trong component.
- Component, state management, business logic và inline styles bị trộn.
- Form Builder, Calibration, Result, Error Review nên được tách feature.
- Có file tạm/backup:
  - `frontend/src/App.part1`
  - `frontend/src/App.part2`
  - `frontend/src/App.part1.txt`
  - `frontend/src/App.part2.txt`

### Repository hygiene

Các thư mục/file không nên commit:

- `.venv/`
- `venv/`
- `backend/.venv/`
- `backend/.venv310/`
- `backend/.venv311/`
- `frontend/node_modules/`
- `frontend/build/`
- `backend/workdir/`
- `__pycache__/`
- `.DS_Store`
- `.cursor/`
- `.windsurf/`
- `*.log`

## 9. Đề xuất refactor theo từng phase

### Phase 1: Cleanup an toàn

- Cập nhật `.gitignore`.
- Chưa xoá ngay file backup; tạo checklist và diff từng file.
- Xác định file nào là source thật:
  - `backend/api.py`
  - `frontend/src/App.js`
- Kiểm tra các file `api.part*`, `api_new`, `App.part*` có code chưa merge không.
- Di chuyển tài liệu sửa lỗi có giá trị vào `docs/`.

### Phase 2: Tách backend routes

Đề xuất cấu trúc:

```text
backend/app/
├── main.py
├── api/
│   ├── routes_grade.py
│   ├── routes_jobs.py
│   ├── routes_config.py
│   ├── routes_forms.py
│   ├── routes_ocr.py
│   └── routes_calibration.py
└── config.py
```

Mục tiêu:

- `main.py` chỉ tạo FastAPI app và include routers.
- Mỗi route file chỉ nhận request/response, không chứa xử lý nặng.

### Phase 3: Tách backend services

Đề xuất:

```text
backend/app/services/
├── grading_service.py
├── omr_service.py
├── template_service.py
├── ocr_service.py
├── calibration_service.py
├── export_service.py
└── job_service.py
```

Mapping trách nhiệm:

- Upload/PDF/job folder -> `job_service.py`.
- Run OMRChecker -> `omr_service.py`.
- Scoring -> `grading_service.py`.
- Template from areas -> `template_service.py`.
- OCR/QR -> `ocr_service.py`.
- Warp/calibration -> `calibration_service.py`.
- CSV/XLSX writing/download helpers -> `export_service.py`.

### Phase 4: Tách domain logic

Đề xuất:

```text
backend/app/domain/
├── scoring.py
├── templates.py
├── answers.py
└── jobs.py
```

Mục tiêu:

- Logic scoring không phụ thuộc CLI hoặc FastAPI.
- Template geometry/cap gap logic có test riêng.
- Answer key normalization có test riêng.

### Phase 5: Tách OMRChecker core khỏi web app

Đề xuất:

```text
backend/omr_checker/
├── cli.py
└── src/
```

Mục tiêu:

- Web backend gọi OMR core qua service rõ ràng.
- OMRChecker core không biết FastAPI.
- Dễ test và dễ thay thế subprocess bằng direct function call sau này.

### Phase 6: Tách frontend theo feature

Đề xuất:

```text
frontend/src/
├── api/
│   ├── client.js
│   ├── gradeApi.js
│   ├── formsApi.js
│   ├── ocrApi.js
│   └── configApi.js
├── features/
│   ├── upload/
│   ├── answer-key/
│   ├── results/
│   ├── error-review/
│   ├── form-builder/
│   ├── calibration/
│   └── detection-settings/
├── components/
├── utils/
├── App.js
└── index.js
```

Mục tiêu:

- `App.js` chỉ điều phối layout/tab state.
- API calls tách khỏi UI components.
- Form Builder và Calibration tách thành feature riêng.
- Result/Error Review có component riêng.

### Phase 7: Test và regression guard

- Thêm tests cho:
  - Template generation từ areas.
  - Overflow validation.
  - Scoring normalization.
  - Invalid bubble validator.
  - `/grade` integration với sample nhỏ.
- Sau mỗi phase refactor, chạy lại luồng upload -> OMR -> grade -> download.

