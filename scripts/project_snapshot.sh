#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SNAPSHOT_DIR="$ROOT_DIR/docs/snapshots"
mkdir -p "$SNAPSHOT_DIR"

TS="$(date +%Y%m%d_%H%M%S)"
OUT_FILE="$SNAPSHOT_DIR/project_snapshot_${TS}.md"

if [[ -x "$ROOT_DIR/backend/.venv311/bin/python" ]]; then
  PYTHON_BIN="$ROOT_DIR/backend/.venv311/bin/python"
elif [[ -x "$ROOT_DIR/backend/.venv/bin/python" ]]; then
  PYTHON_BIN="$ROOT_DIR/backend/.venv/bin/python"
else
  PYTHON_BIN="python3"
fi

{
  echo "# Project Snapshot"
  echo
  echo "- Generated at: $(date)"
  echo "- Root: $ROOT_DIR"
  echo
  echo "## Versions"
  echo
  echo '```text'
  echo "Python: $($PYTHON_BIN --version 2>&1)"
  if command -v node >/dev/null 2>&1; then
    echo "Node: $(node --version)"
  else
    echo "Node: <not found>"
  fi
  if command -v npm >/dev/null 2>&1; then
    echo "npm: $(npm --version)"
  else
    echo "npm: <not found>"
  fi
  echo '```'
  echo
  echo "## Important Tree"
  echo
  echo '```text'
  find "$ROOT_DIR" -maxdepth 3 \
    \( -path "$ROOT_DIR/.git" -o -path "$ROOT_DIR/.venv" -o -path "$ROOT_DIR/venv" -o -path "$ROOT_DIR/frontend/node_modules" -o -path "$ROOT_DIR/frontend/build" -o -path "$ROOT_DIR/backend/.venv" -o -path "$ROOT_DIR/backend/.venv310" -o -path "$ROOT_DIR/backend/.venv311" -o -path "$ROOT_DIR/backend/workdir" \) -prune -o -print | sed "s#^$ROOT_DIR#.#" | sort
  echo '```'
  echo
  echo "## FastAPI Routes"
  echo
  echo '```text'
  (
    cd "$ROOT_DIR/backend"
    "$PYTHON_BIN" - <<'PY'
from api import app
rows = []
for route in app.routes:
    methods = getattr(route, "methods", None)
    path = getattr(route, "path", None)
    if not methods or not path:
        continue
    method_str = ",".join(sorted(m for m in methods if m != "HEAD"))
    name = getattr(route, "name", "<unknown>")
    rows.append((path, method_str, name))
for path, methods, name in sorted(rows, key=lambda r: r[0]):
    print(f"{methods:18} {path:45} {name}")
PY
  )
  echo '```'
} >"$OUT_FILE"

echo "[project_snapshot] Created: $OUT_FILE"

