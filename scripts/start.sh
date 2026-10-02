#!/usr/bin/env bash
# NexusHub v2 — one-command boot.
# Starts the backend (engine + gateway + advisor) and the Control Room webapp
# (:7100, proxying to the backend). Ctrl-C stops both; if either dies, both stop.
set -euo pipefail

cd "$(dirname "$0")/.."

if [ -f .env ]; then set -a; . ./.env; set +a; else
  echo "NOTE: no .env — using defaults (copy .env.example to .env to customise)."
fi
export PORT="${PORT:-3000}"
WEB_PORT=7100

# Fail early and clearly instead of leaving a half-started stack behind.
for p in "$PORT" "$WEB_PORT"; do
  if lsof -nP -iTCP:"$p" -sTCP:LISTEN >/dev/null 2>&1; then
    echo "ERROR: port $p is already in use. Stop whatever is using it (lsof -i :$p) and retry."
    exit 1
  fi
done

if [ ! -d node_modules ]; then
  echo "Installing backend dependencies…"
  npm install --no-audit --no-fund --legacy-peer-deps
fi
if [ ! -d web/node_modules ]; then
  echo "Installing web dependencies…"
  (cd web && npm install --no-audit --no-fund --legacy-peer-deps)
fi

if ! curl -sf -m 2 "${LAYA_BASE_URL:-http://127.0.0.1:8010}/health" >/dev/null 2>&1; then
  echo "NOTE: Laya referee not reachable at ${LAYA_BASE_URL:-http://127.0.0.1:8010} — consensus scoring will"
  echo "      fall back to the Kimi judge (labelled as such). Start Laya separately for calibrated scores."
fi

# Trap first, then launch: Ctrl-C (or one process dying) takes down the whole
# process group, so no orphaned node process is left holding a port.
trap 'trap - EXIT INT TERM; kill 0 2>/dev/null || true' EXIT INT TERM

echo "Starting NexusHub backend on :$PORT …"
npx tsx server/index.ts &
BACKEND_PID=$!

echo "Starting Control Room UI on :$WEB_PORT …"
(cd web && npm run dev) &
WEB_PID=$!

echo ""
echo "  NexusHub Control Room: http://localhost:$WEB_PORT/"
echo "  Backend health:        http://localhost:$PORT/api/v1/system/health"
echo "  Press Ctrl-C to stop."
echo ""

# Exit as soon as EITHER process stops (bash 3.2 on macOS has no `wait -n`).
while kill -0 "$BACKEND_PID" 2>/dev/null && kill -0 "$WEB_PID" 2>/dev/null; do sleep 1; done
echo "A NexusHub process exited — shutting the other one down."
