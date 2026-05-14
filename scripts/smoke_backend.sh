#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

echo "[smoke_backend] Root: $ROOT_DIR"
echo "[smoke_backend] Python compile check..."

if [[ -x "backend/.venv311/bin/python" ]]; then
  PYTHON_BIN="$ROOT_DIR/backend/.venv311/bin/python"
elif [[ -x "backend/.venv/bin/python" ]]; then
  PYTHON_BIN="$ROOT_DIR/backend/.venv/bin/python"
else
  PYTHON_BIN="python3"
fi

echo "[smoke_backend] Using python: $PYTHON_BIN"

(
  cd backend
  "$PYTHON_BIN" -m py_compile api.py grade.py main.py
)

echo "[smoke_backend] py_compile OK"
echo "[smoke_backend] Smoke endpoints (requires backend running at 127.0.0.1:8000)"

curl -sS -f "http://127.0.0.1:8000/health" >/dev/null
curl -sS -f "http://127.0.0.1:8000/config" >/dev/null
curl -sS -f "http://127.0.0.1:8000/custom-forms" >/dev/null
curl -sS -f "http://127.0.0.1:8000/debug/template/mau_phieu_moi" >/dev/null

echo "[smoke_backend] Endpoint smoke OK"
