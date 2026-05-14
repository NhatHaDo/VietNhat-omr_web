# AI Refactor Rules

Tài liệu này là bộ quy tắc bắt buộc khi dùng AI/Codex để refactor project VJU OMR Web. Mục tiêu là cải thiện cấu trúc mà không phá behavior hiện tại.

## 1. Không được phá behavior hiện tại

- Refactor phải giữ nguyên luồng hoạt động hiện tại trừ khi người dùng yêu cầu đổi behavior rõ ràng.
- Không đổi kết quả chấm OMR, cách tính điểm, cách detect bubble, cách xử lý invalid mark nếu chưa có yêu cầu riêng.
- Không đổi luồng upload ảnh/PDF, tạo job, xuất CSV/XLSX, trả ảnh visual check.
- Không đổi các đường dẫn runtime quan trọng nếu chưa có migration rõ ràng:
  - `backend/workdir/{job_id}/`
  - `backend/omr_core/`
  - `backend/omr_core/custom_forms/`
- Trước khi sửa phần rủi ro cao, phải xác định test hoặc smoke command tương ứng.

## 2. Không đổi API response nếu chưa được yêu cầu

- Không đổi endpoint path, HTTP method, field name, kiểu dữ liệu response.
- Không đổi response của các endpoint chính:
  - `POST /grade`
  - `GET /download/{job_id}`
  - `GET /download/{job_id}/csv`
  - `GET /jobs/{job_id}/images`
  - `GET /jobs/{job_id}/images/{image_name}`
  - `DELETE /jobs/{job_id}/rows/{row_index}`
  - `PATCH /jobs/{job_id}/rows/{row_index}`
  - `GET/PUT /config`
  - `GET/PUT /ocr-areas`
  - `GET /custom-forms`
  - `GET /custom-forms/{form_id}`
  - `PUT /template-from-areas`
  - `POST /ocr-test`
  - `POST /ocr-extract`
  - `POST /pdf-preview`
  - `POST/PUT /calibrate/*`
- Nếu bắt buộc đổi API, phải:
  - Ghi rõ lý do.
  - Cập nhật frontend tương ứng.
  - Cập nhật docs.
  - Có test hoặc manual verification.

## 3. Không đổi format dữ liệu quan trọng

Không đổi format các file sau nếu chưa được yêu cầu:

- `template.json`
- `answer_key.json`
- `scored.csv`
- `scored.xlsx`
- `Results_*.csv`
- `ocr_areas.json`
- `custom_forms/*.areas.json`
- `custom_forms/*.template.json`
- `custom_forms/*.meta.json`
- `custom_forms/*.calibration.json`
- `omr_core/config.json`

Các contract cần giữ:

- Field labels như `q01`, `q1`, `toan01`, `toan1` phải tiếp tục được normalize đúng.
- `answerSections` trong `answer_key.json` phải tiếp tục được `grade.py` hiểu.
- `scored.csv` phải giữ các cột mà frontend đang đọc:
  - `file_id`
  - `output_path`
  - các cột câu trả lời
  - các cột `_score`
  - `TOTAL`
  - OCR/QR fields nếu có.
- `template.json` phải tiếp tục tương thích với `backend/src/template.py`.

## 4. Không xoá file backup nếu chưa diff

Không xoá ngay các file nghi là backup/tạm. Phải diff hoặc kiểm tra nội dung trước:

- `backend/api_new`
- `backend/api.part1`
- `backend/api.part2`
- `backend/api.final2`
- `backend/api.py.update`
- `backend/temp_part1.txt`
- `frontend/src/App.part1`
- `frontend/src/App.part2`
- `frontend/src/App.part1.txt`
- `frontend/src/App.part2.txt`
- `FIX_SUMMARY.txt`
- `OCR_FIX_SUMMARY.md`

Quy trình xử lý file backup:

1. So sánh với source thật bằng `diff` hoặc `git diff --no-index`.
2. Xác định có code độc nhất chưa merge không.
3. Nếu có giá trị tài liệu, chuyển sang `docs/`.
4. Nếu là rác chắc chắn, đưa vào checklist cleanup.
5. Chỉ xoá khi người dùng đồng ý hoặc task yêu cầu cleanup rõ ràng.

## 5. Mỗi phase phải có test command

Mỗi phase refactor phải ghi rõ command test trước khi làm và chạy sau khi làm.

Backend basic checks:

```bash
cd backend
.venv311/bin/python -m py_compile api.py grade.py main.py
```

Backend route smoke:

```bash
curl -s http://127.0.0.1:8000/health
curl -s http://127.0.0.1:8000/config
curl -s http://127.0.0.1:8000/custom-forms
curl -s http://127.0.0.1:8000/debug/template/mau_phieu_moi
```

Frontend build:

```bash
cd frontend
npm run build
```

Full manual smoke sau refactor lớn:

- Upload JPG.
- Upload PDF.
- Chấm mẫu VJU.
- Chấm mẫu custom.
- Mở ảnh detect.
- Tải CSV.
- Tải Excel.
- Mở Form Builder.
- Lưu custom template.
- Test OCR area.
- Test Detection settings.

## 6. Mỗi lần refactor chỉ sửa phạm vi nhỏ

- Một lần refactor chỉ nên tách một nhóm trách nhiệm.
- Không vừa đổi cấu trúc, vừa đổi behavior, vừa cleanup file rác trong cùng một commit.
- Không tách backend và frontend cùng một phase nếu không bắt buộc.
- Không đổi route path và service logic cùng lúc.
- Không đổi format dữ liệu và UI cùng lúc.

Phạm vi nhỏ được chấp nhận:

- Tách một helper thuần sang service mới.
- Tách một frontend component độc lập.
- Tách một API client wrapper.
- Thêm một test nhỏ.
- Cập nhật `.gitignore`.
- Thêm docs.

Phạm vi quá lớn, không nên làm một lần:

- Tách toàn bộ `backend/api.py`.
- Tách toàn bộ `frontend/src/App.js`.
- Di chuyển `backend/src` sang namespace mới và đổi subprocess cùng lúc.
- Chuẩn hóa format template và đổi frontend Form Builder cùng lúc.

## 7. Quy ước đặt tên backend

Định hướng cấu trúc backend sau refactor:

```text
backend/
├── app/
│   ├── main.py
│   ├── api/
│   ├── services/
│   ├── domain/
│   ├── infrastructure/
│   └── config.py
├── omr_checker/
├── data/
├── runtime/
└── tests/
```

Quy ước:

- Route modules đặt dạng `routes_<domain>.py`.
  - `routes_grade.py`
  - `routes_jobs.py`
  - `routes_config.py`
  - `routes_forms.py`
  - `routes_ocr.py`
  - `routes_calibration.py`
- Service modules đặt dạng `<domain>_service.py`.
  - `grading_service.py`
  - `omr_service.py`
  - `template_service.py`
  - `ocr_service.py`
  - `calibration_service.py`
  - `export_service.py`
  - `job_service.py`
- Domain modules dùng danh từ số nhiều hoặc tên nghiệp vụ rõ ràng.
  - `scoring.py`
  - `templates.py`
  - `answers.py`
  - `jobs.py`
- Infrastructure modules chứa chi tiết kỹ thuật.
  - `filesystem.py`
  - `subprocess_runner.py`
  - `pdf.py`
- Không để route file import ngược từ service gây circular dependency.
- Không để OMR core phụ thuộc FastAPI.

## 8. Quy ước đặt tên frontend

Định hướng cấu trúc frontend sau refactor:

```text
frontend/src/
├── api/
├── components/
├── constants/
├── features/
├── utils/
├── App.js
└── index.js
```

Quy ước:

- API client:
  - `client.js`
  - `gradeApi.js`
  - `jobsApi.js`
  - `formsApi.js`
  - `ocrApi.js`
  - `configApi.js`
  - `calibrationApi.js`
- Feature folder dùng kebab-case:
  - `upload/`
  - `answer-key/`
  - `results/`
  - `error-review/`
  - `form-builder/`
  - `calibration/`
  - `detection-settings/`
- React component dùng PascalCase:
  - `UploadTab.js`
  - `AnswerKeyTab.js`
  - `ResultTab.js`
  - `ErrorCheckTab.js`
  - `CalibrationWizard.js`
  - `DetectionSettingsTab.js`
- Utility function dùng camelCase:
  - `normKey`
  - `expandFieldLabel`
  - `analyzeErrors`
- Constants dùng tên rõ nghĩa:
  - `sections.js`
  - `answerOptions.js`
- `App.js` sau refactor chỉ nên giữ layout, tab state và orchestration cấp cao.

## 9. Checklist trước khi commit

Trước mỗi commit refactor:

- [ ] Đã xác nhận phạm vi sửa nhỏ.
- [ ] Không đổi API response ngoài ý muốn.
- [ ] Không đổi format `template.json`, `answer_key.json`, `scored.csv`.
- [ ] Không xoá file backup nếu chưa diff.
- [ ] Không commit env/cache/build/runtime artifacts.
- [ ] Đã chạy `py_compile` nếu sửa backend Python.
- [ ] Đã chạy `npm run build` nếu sửa frontend.
- [ ] Đã smoke test endpoint liên quan.
- [ ] Đã kiểm tra `git diff` để không lẫn thay đổi ngoài phạm vi.
- [ ] Nếu thêm file mới, tên và vị trí đúng quy ước.
- [ ] Nếu đổi docs, docs phản ánh đúng code thật.

Các command nên chạy:

```bash
git status --short
git diff --stat
```

Nếu sửa backend:

```bash
cd backend
.venv311/bin/python -m py_compile api.py grade.py main.py
```

Nếu sửa frontend:

```bash
cd frontend
npm run build
```

## 10. Rollback plan

Rollback phải đơn giản vì mỗi phase sửa ít file.

### Rollback một file

```bash
git restore path/to/file
```

### Rollback một nhóm file chưa commit

```bash
git restore path/to/file1 path/to/file2
```

### Xoá file mới tạo trong phase thất bại

```bash
rm path/to/new_file
```

Chỉ dùng `rm` khi chắc chắn file đó do phase hiện tại tạo ra.

### Rollback sau commit

```bash
git revert <commit_sha>
```

Không dùng:

```bash
git reset --hard
```

trừ khi người dùng yêu cầu rõ ràng.

### Rollback refactor backend

Nếu tách service thất bại:

1. Restore `backend/api.py`.
2. Xoá service files mới tạo.
3. Chạy lại `py_compile`.
4. Smoke test `/health`.

### Rollback refactor frontend

Nếu tách component thất bại:

1. Restore `frontend/src/App.js`.
2. Xoá component/API files mới tạo.
3. Chạy `npm run build`.

### Rollback cleanup

Nếu file backup bị move/xoá nhầm:

1. Khôi phục từ Git nếu file tracked.
2. Nếu file untracked, khôi phục từ folder review/trash nếu đã move.
3. Không tiếp tục cleanup cho tới khi diff lại danh sách file.

