#!/usr/bin/env bash
# Deploy main to the running app on this Mac (owner 2026-10-12: merging must not leave the live app behind).
# Fetches main from the `claude` remote (never origin), installs only if the lockfiles changed, checks,
# builds, restarts the launchd server, then proves the live app runs main's commit.
#   bash scripts/deploy.sh            (refuses on uncommitted changes or a branch other than main)
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.hermes/node/bin:$PATH"   # node 22; node 25 breaks the test runner

[ "$(git branch --show-current)" = main ] || { echo "not on main — switch first"; exit 1; }
[ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "uncommitted changes — commit or stash first"; exit 1; }

before=$(git rev-parse HEAD)
git pull -q --ff-only claude main
after=$(git rev-parse HEAD)
if git diff --quiet "$before" "$after" -- package-lock.json web/package-lock.json; then :; else
  npm ci --legacy-peer-deps && npm ci --legacy-peer-deps --prefix web
fi

npm run -s lint
npm test 2>&1 | grep -E "^# (pass|fail)" | tee /dev/stderr | grep -q "^# fail 0" || { echo "tests failed — not deployed"; exit 1; }
npm run -s build >/dev/null

launchctl kickstart -k "gui/$(id -u)/com.nexushub.server"
want=$(git rev-parse --short HEAD)
for _ in $(seq 1 30); do
  got=$(curl -sf localhost:3200/api/v1/system/health | python3 -c "import json,sys; print(json.load(sys.stdin).get('commit'))" 2>/dev/null || true)
  [ "$got" = "$want" ] && { echo "deployed $want — live app matches main"; exit 0; }
  sleep 1
done
echo "live app reports '${got:-nothing}', expected $want"; exit 1
