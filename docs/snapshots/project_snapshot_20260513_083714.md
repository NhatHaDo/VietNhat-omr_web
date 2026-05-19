# Project Snapshot

- Generated at: Wed May 13 08:37:14 +07 2026
- Root: /Users/choconhatha/Downloads/vju-omr-web

## Versions

```text
Python: Python 3.11.15
Node: v26.0.0
npm: 11.12.1
```

## Important Tree

```text
.
./.DS_Store
./.cursor
./.cursor/debug-fec88f.log
./.gitignore
./.windsurf
./.windsurf/workflows
./.windsurf/workflows/s.md
./FIX_SUMMARY.txt
./OCR_FIX_SUMMARY.md
./backend
./backend/__pycache__
./backend/__pycache__/api.cpython-310.pyc
./backend/__pycache__/api.cpython-311.pyc
./backend/__pycache__/api.cpython-314.pyc
./backend/__pycache__/grade.cpython-310.pyc
./backend/__pycache__/grade.cpython-311.pyc
./backend/__pycache__/grade.cpython-314.pyc
./backend/__pycache__/main.cpython-314.pyc
./backend/answer_key.json
./backend/api.final2
./backend/api.part1
./backend/api.part2
./backend/api.py
./backend/api.py.update
./backend/api_new
./backend/grade.py
./backend/main.py
./backend/omr_core
./backend/omr_core/config.json
./backend/omr_core/custom_forms
./backend/omr_core/ocr_areas.json
./backend/omr_core/omr_marker.jpg
./backend/omr_core/template.json
./backend/requirements-paddle.txt
./backend/server.log
./backend/src
./backend/src/__init__.py
./backend/src/__pycache__
./backend/src/constants
./backend/src/core.py
./backend/src/defaults
./backend/src/entry.py
./backend/src/evaluation.py
./backend/src/logger.py
./backend/src/processors
./backend/src/schemas
./backend/src/template.py
./backend/src/tests
./backend/src/utils
./backend/temp_part1.txt
./docs
./docs/AI_REFACTOR_RULES.md
./docs/CLEANUP_CHECKLIST.md
./docs/KNOWN_ISSUES.md
./docs/PROJECT_ARCHITECTURE.md
./docs/snapshots
./docs/snapshots/project_snapshot_20260513_083714.md
./frontend
./frontend/.gitignore
./frontend/README.md
./frontend/package-lock.json
./frontend/package.json
./frontend/public
./frontend/public/favicon.ico
./frontend/public/index.html
./frontend/public/logo192.png
./frontend/public/logo512.jpg
./frontend/public/logo512.png
./frontend/public/manifest.json
./frontend/public/robots.txt
./frontend/src
./frontend/src/App.css
./frontend/src/App.js
./frontend/src/App.part1
./frontend/src/App.part1.txt
./frontend/src/App.part2
./frontend/src/App.part2.txt
./frontend/src/App.test.js
./frontend/src/index.css
./frontend/src/index.js
./frontend/src/logo.svg
./frontend/src/reportWebVitals.js
./frontend/src/setupTests.js
./scripts
./scripts/project_snapshot.sh
./scripts/smoke_backend.sh
./scripts/smoke_frontend.sh
```

## FastAPI Routes

```text
POST               /calibrate/anchor                             calibrate_anchor
POST               /calibrate/preview-grid                       calibrate_preview_grid
PUT                /calibrate/save                               calibrate_save
POST               /calibrate/test-detect                        calibrate_test_detect
PUT                /config                                       update_detection_config
GET                /config                                       get_detection_config
GET                /custom-forms                                 list_custom_forms
GET                /custom-forms/{form_id}                       get_custom_form
GET                /debug/template/{form_id}                     debug_custom_template
GET                /docs                                         swagger_ui_html
GET                /docs/oauth2-redirect                         swagger_ui_redirect
GET                /download/{job_id}                            download_excel
GET                /download/{job_id}/csv                        download_csv
POST               /grade                                        grade_papers
GET                /health                                       health
GET                /jobs/{job_id}/images                         list_job_images
GET                /jobs/{job_id}/images/{image_name}            get_job_image
DELETE             /jobs/{job_id}/rows/{row_index}               delete_scored_row
PATCH              /jobs/{job_id}/rows/{row_index}               update_scored_row
GET                /ocr-areas                                    get_ocr_areas
PUT                /ocr-areas                                    update_ocr_areas
POST               /ocr-extract                                  extract_uploaded_ocr
GET                /ocr-status                                   get_ocr_status
POST               /ocr-test                                     test_ocr_area
GET                /openapi.json                                 openapi
POST               /pdf-preview                                  pdf_preview
GET                /redoc                                        redoc_html
PUT                /template-from-areas                          update_template_from_areas
```
