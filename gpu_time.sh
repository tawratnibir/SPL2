#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$ROOT_DIR/backend/.env"

if [ -x "$ROOT_DIR/backend/.venv/bin/python" ]; then
  PYTHON="$ROOT_DIR/backend/.venv/bin/python"
elif command -v python3 >/dev/null 2>&1; then
  PYTHON="python3"
else
  echo "Error: Python interpreter not found." >&2
  exit 1
fi

exec "$PYTHON" - "$ENV_FILE" <<'PY'
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

env_path = Path(sys.argv[1])
token = os.getenv("HF_TOKEN")

if env_path.is_file():
    try:
        from dotenv import dotenv_values
        values = dotenv_values(env_path)
        token = values.get("HF_TOKEN") or token
    except ImportError:
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            if key.strip() == "HF_TOKEN":
                token = val.strip().strip('"').strip("'")
                break

url = "https://huggingface.co/api/spaces/zero-gpu/quota"
if not token:
    print(
        "Missing HF_TOKEN in backend/.env.\n"
        "Add a read-only Hugging Face token to backend/.env:\n"
        "  HF_TOKEN=hf_...\n"
        "Or check in your logged-in browser at: " + url,
        file=sys.stderr,
    )
    sys.exit(1)

headers = {
    "Accept": "application/json",
    "Authorization": f"Bearer {token}",
}

req = urllib.request.Request(url, headers=headers)
try:
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = json.loads(resp.read().decode("utf-8"))
except urllib.error.HTTPError as exc:
    body = exc.read().decode("utf-8", errors="replace")
    print(f"HTTP {exc.code}: {body}", file=sys.stderr)
    if exc.code == 403:
        print(
            "Hint: If using a fine-grained HF_TOKEN, enable 'Read billing usage and payment method status' "
            "at https://huggingface.co/settings/tokens (or use a classic Read token).",
            file=sys.stderr,
        )
    sys.exit(1)
except urllib.error.URLError as exc:
    print(f"Request failed: {exc.reason}", file=sys.stderr)
    sys.exit(1)

print(json.dumps(data, indent=2))
PY
