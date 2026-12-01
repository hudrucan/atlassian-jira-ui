#!/usr/bin/env bash
# Run Taskara natively: a single uvicorn process serving the API and the built frontend.
#
#   scripts/start-local.sh            # http://localhost:5173
#   PORT=8080 scripts/start-local.sh
#
# Prerequisites (once):
#   cd backend && uv venv --python 3.13 .venv && uv pip install --python .venv/bin/python -r requirements.txt
#   cd frontend && npm ci && npm run build
#   backend/.env with JIRA_HOST / JIRA_EMAIL / JIRA_API_TOKEN
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND="$ROOT/backend"
PORT="${PORT:-5173}"
HOST="${HOST:-0.0.0.0}"

if [ ! -x "$BACKEND/.venv/bin/uvicorn" ]; then
  echo "backend/.venv missing — see prerequisites at the top of $0" >&2
  exit 1
fi
if [ ! -f "$ROOT/frontend/dist/index.html" ]; then
  echo "warning: frontend/dist not built — serving API only (run: cd frontend && npm run build)" >&2
fi

# TLS trust: use exactly what macOS trusts (system roots + System keychain, which holds any
# corporate TLS-inspection CA such as Cloudflare Gateway). launchd does not pass shell env,
# and Python's bundled certifi roots don't include those CAs. Regenerated on every start so
# CA rotations are picked up.
if [ -z "${SSL_CERT_FILE:-}" ] && command -v security >/dev/null 2>&1; then
  bundle="$BACKEND/.venv/ca-bundle.pem"
  security find-certificate -a -p \
    /System/Library/Keychains/SystemRootCertificates.keychain \
    /Library/Keychains/System.keychain > "$bundle.tmp"
  mv "$bundle.tmp" "$bundle"
  export SSL_CERT_FILE="$bundle"
fi

cd "$BACKEND"   # config reads .env from the working directory
# Open notification streams (SSE) never finish on their own: don't let them hold up a restart.
exec .venv/bin/uvicorn app.main:app --host "$HOST" --port "$PORT" --log-config log-config.json \
  --timeout-graceful-shutdown 3
