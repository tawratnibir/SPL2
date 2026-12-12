#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR/backend"

if [ -x ".venv/bin/uvicorn" ]; then
  UVICORN=".venv/bin/uvicorn"
elif command -v uvicorn >/dev/null 2>&1; then
  UVICORN="uvicorn"
else
  echo "Error: uvicorn not found. Set up backend/.venv or install uvicorn." >&2
  exit 1
fi

HOST="${HOST:-0.0.0.0}"
PORT="${PORT:-8000}"
MODE="${MODE:-dev}"

USE_RELOAD=false
if [ "$MODE" = "dev" ]; then
  USE_RELOAD=true
fi

ARGS=()
for arg in "$@"; do
  case "$arg" in
    --no-reload) USE_RELOAD=false ;;
    --reload) USE_RELOAD=true ;;
    --workers|--workers=*) USE_RELOAD=false; ARGS+=("$arg") ;;
    *) ARGS+=("$arg") ;;
  esac
done

if [ "$USE_RELOAD" = true ]; then
  exec "$UVICORN" app.main:app --host "$HOST" --port "$PORT" --reload --reload-dir app "${ARGS[@]}"
fi

exec "$UVICORN" app.main:app --host "$HOST" --port "$PORT" "${ARGS[@]}"
