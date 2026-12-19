#!/bin/bash
# The four checks every change must pass (CLAUDE.md): type check, screen lint, build, tests (offline).
# Run by .githooks/pre-push before every push, and by scripts/deploy.sh before any restart.
cd "$(dirname "$0")/.." || exit 1
export PATH="$HOME/.hermes/node/bin:$PATH"
# One run at a time: two runs share the test servers' fixed ports (3982-3999) and fail each other (20 Oct: a deploy's
# tests collided with a manual check). mkdir is atomic; a lock older than 15 min is left over from a killed run.
LOCK=/tmp/nexushub-check.lock
for i in $(seq 1 90); do
  mkdir "$LOCK" 2>/dev/null && break
  [ -n "$(find "$LOCK" -maxdepth 0 -mmin +15 2>/dev/null)" ] && { rmdir "$LOCK"; continue; }
  [ "$i" = 1 ] && echo "another check is running — waiting for it"
  sleep 10
done
trap 'rmdir "$LOCK" 2>/dev/null' EXIT
set -e
npm run -s lint
npm --prefix web run -s lint
# The live app serves web/dist straight from disk, so only main builds there (deploy.sh runs this on main). Any other
# branch builds into a throwaway folder (19 Nov: a branch build briefly replaced the live Studio).
if [ "$(git branch --show-current)" = main ]; then
  npm run -s build >/dev/null
else
  OUT=$(mktemp -d) && npm --prefix web run -s build -- --outDir "$OUT" --emptyOutDir >/dev/null && rm -rf "$OUT"
fi
python3 scripts/419c/render/test_agent.py
# The full test output is kept (5 Dec: a failure seen only during a push left no trace to read).
LOG="${TMPDIR:-/tmp}/nexushub-last-tests.log"
npm test > "$LOG" 2>&1 || true
# Node 26 prints the summary as "ℹ pass N" / "ℹ fail N" (older: "# pass N"); failures as "✖" (older: "not ok").
grep -E "^(#|ℹ) (pass|fail) " "$LOG" | tee /dev/stderr | grep -qE "^(#|ℹ) fail 0$" || { grep -E "^(not ok|✖)" "$LOG" >&2; echo "tests failed (full output: $LOG)"; exit 1; }
echo "checks passed"
