#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR/frontend"

echo "[smoke_frontend] Root: $ROOT_DIR/frontend"
echo "[smoke_frontend] Build check..."

npm run build

echo "[smoke_frontend] Build OK"

