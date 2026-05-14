# Cleanup Checklist (Phase A Baseline)

Mục tiêu: ghi nhận các file/thư mục nghi là backup, cache, runtime artifact để kiểm tra trước khi dọn dẹp ở phase sau.  
Quy tắc: chưa xoá, chưa move ở Phase A.

## 1. Backup/tạm cần diff trước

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

## 2. Runtime/build/cache artifacts

- `backend/workdir/`
- `backend/server.log`
- `frontend/build/`
- `frontend/node_modules/`
- `.venv/`
- `venv/`
- `backend/.venv/`
- `backend/.venv310/`
- `backend/.venv311/`
- `__pycache__/`
- `.cursor/`
- `.windsurf/`
- `.DS_Store`

## 3. Quy trình trước khi xoá ở phase sau

1. Diff file backup với source chính (`backend/api.py`, `frontend/src/App.js`).
2. Xác nhận không còn code độc nhất chưa merge.
3. Nếu là tài liệu hữu ích, chuyển nội dung vào `docs/`.
4. Chỉ cleanup khi có xác nhận rõ ràng trong phase refactor tương ứng.

