#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR/frontend"

if [ ! -d node_modules ]; then
  if [ -f package-lock.json ]; then
    npm ci
  else
    npm install
  fi
fi

HOST="${HOST:-0.0.0.0}"
PORT="${PORT:-5173}"
MODE="${MODE:-dev}"

ARGS=()
for arg in "$@"; do
  case "$arg" in
    --prod|--no-reload) MODE="prod" ;;
    --dev) MODE="dev" ;;
    *) ARGS+=("$arg") ;;
  esac
done

if [ "$MODE" = "prod" ]; then
  npm run build
  exec npm run preview -- --host "$HOST" --port "$PORT" "${ARGS[@]}"
fi

exec npm run dev -- --host "$HOST" --port "$PORT" "${ARGS[@]}"
