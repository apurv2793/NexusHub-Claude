#!/usr/bin/env bash
# NexusHub v2 — one-command boot.
# Starts the backend (engine + gateway + advisor, :3000) and the Control Room
# webapp (:7100, proxying to the backend). Ctrl-C stops both.
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$(pwd)"

if [ ! -d node_modules ]; then
  echo "Installing backend dependencies…"
  npm install --no-audit --no-fund --legacy-peer-deps
fi
if [ ! -d web/node_modules ]; then
  echo "Installing web dependencies…"
  (cd web && npm install --no-audit --no-fund --legacy-peer-deps)
fi

if [ ! -f .env ]; then
  echo "WARNING: .env missing — KIMI_API_KEY is required for the advisor brain."
  echo "         Copy .env.example to .env and fill it in."
fi

echo "Starting NexusHub backend on :3000 …"
npx tsx server/index.ts &
BACKEND_PID=$!

echo "Starting Control Room UI on :7100 …"
(cd web && npm run dev) &
WEB_PID=$!

trap 'kill $BACKEND_PID $WEB_PID 2>/dev/null || true' EXIT INT TERM

echo ""
echo "  NexusHub Control Room: http://localhost:7100/"
echo "  Backend API:           http://localhost:3000/api/v1/system/health"
echo "  Press Ctrl-C to stop."
echo ""

wait
