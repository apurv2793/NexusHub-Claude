#!/usr/bin/env bash
# Deploy main to the running app on this Mac (owner 2026-10-12: merging must not leave the live app behind).
# Fetches main from the `claude` remote (never origin), installs only if the lockfiles changed, checks,
# builds, restarts the launchd server, then proves the live app runs main's commit.
#   bash scripts/deploy.sh            (refuses on uncommitted changes or a branch other than main)
#   bash scripts/deploy.sh --force    (skip the freeze-window and quiet checks)
# Owner gate (S-7, 23 Nov): in a terminal it asks you to type DEPLOY. Without a terminal (an AI session) it needs
#   NEXUSHUB_DEPLOY_OWNER_SAID="<the owner's words, quoted>" and logs them with the commit to data/deploy-approvals.log.
# ponytail: a session could still type a quote it made up; the log makes every deploy and its reason visible.
# A restart drops calls that arrive meanwhile (13 Oct: 15 Manifold calls failed during deploys), so by default it
# refuses inside Manifold's nightly window and waits until no service call or debate is running.
set -euo pipefail
# Wrapped in a function so bash reads the whole file before `git pull` can rewrite it mid-run.
main() {
cd "$(dirname "$0")/.."
export PATH="$HOME/.hermes/node/bin:$PATH"   # node 22; node 25 breaks the test runner

[ "$(git branch --show-current)" = main ] || { echo "not on main — switch first"; exit 1; }
[ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "uncommitted changes — commit or stash first"; exit 1; }

FORCE=${1:-}
if [ -t 0 ]; then
  read -r -p "Deploy main to the live app on :3200? Type DEPLOY: " ok; [ "$ok" = DEPLOY ] || { echo "not deployed"; exit 1; }
  said="typed DEPLOY in a terminal"
else
  said=${NEXUSHUB_DEPLOY_OWNER_SAID:-}
  [ -n "$said" ] || { echo "no owner approval — set NEXUSHUB_DEPLOY_OWNER_SAID to the owner's words (from chat), or run it in a terminal"; exit 1; }
fi
mkdir -p data; printf '%s\t%s\t%s\n' "$(date -u +%FT%TZ)" "$(git ls-remote claude main | cut -c1-7)" "$said" >> data/deploy-approvals.log
# Joint freeze windows (owner 2026-11-03, aligned with Manifold after drill 3): Manifold's nightly run 05:05–07:30 UAE,
# and the US market open 09:10–09:45 New York time (Paper Lab fills; 18:10–18:45 UAE in winter, follows US daylight saving).
hm=$(TZ=Asia/Dubai date +%H%M)
ny=$(TZ=America/New_York date +%H%M)
if [ "$FORCE" != --force ] && { { [ "$hm" -ge 0505 ] && [ "$hm" -lt 0730 ]; } || { [ "$ny" -ge 0910 ] && [ "$ny" -lt 0945 ]; }; }; then
  echo "inside a freeze window (05:05–07:30 UAE, or 09:10–09:45 New York = US open) — try later or use --force"; exit 1
fi
wait_quiet() { # up to 10 min for no running service call or debate; the install and restart both disturb them
  [ "$FORCE" = --force ] && return 0
  for _ in $(seq 1 120); do
    busy=$(curl -sf localhost:3200/api/v1/system/health | python3 -c "import json,sys; b=json.load(sys.stdin).get('busy') or {}; print(sum(b.values()))" 2>/dev/null || echo 0)
    [ "$busy" = 0 ] && return 0
    sleep 5
  done
  echo "still busy after 10 min ($busy running) — not deployed"; exit 1
}

before=$(git rev-parse HEAD)
git pull -q --ff-only claude main
after=$(git rev-parse HEAD)
wait_quiet
if git diff --quiet "$before" "$after" -- package-lock.json web/package-lock.json; then :; else
  npm ci --legacy-peer-deps && npm ci --legacy-peer-deps --prefix web
fi

bash scripts/check.sh || { echo "checks failed — not deployed"; exit 1; }

wait_quiet
# NH-4: drain — new service calls get 503 + Retry-After 15 s (Manifold's client retries), in-flight ones finish —
# then restart. The drain lapses by itself after 3 min if anything below fails.
if [ "$FORCE" != --force ]; then
  curl -sf -X POST localhost:3200/api/v1/system/drain -H "Content-Type: application/json" -d '{"seconds":180}' >/dev/null || echo "drain not available (old server) — restarting anyway"
  for _ in $(seq 1 60); do
    inflight=$(curl -sf localhost:3200/api/v1/system/health | python3 -c "import json,sys; print(json.load(sys.stdin)['busy']['serviceCalls'])" 2>/dev/null || echo 0)
    [ "$inflight" = 0 ] && break
    sleep 2
  done
fi
launchctl kickstart -k "gui/$(id -u)/com.nexushub.server"
want=$(git rev-parse --short HEAD)
for _ in $(seq 1 30); do
  got=$(curl -sf localhost:3200/api/v1/system/health | python3 -c "import json,sys; print(json.load(sys.stdin).get('commit'))" 2>/dev/null || true)
  [ "$got" = "$want" ] && { echo "deployed $want — live app matches main"; exit 0; }
  sleep 1
done
echo "live app reports '${got:-nothing}', expected $want"; exit 1
}
main "$@"
