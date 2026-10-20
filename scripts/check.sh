#!/bin/bash
# The four checks every change must pass (CLAUDE.md): type check, screen lint, build, tests (offline).
# Run by .githooks/pre-push before every push, and by scripts/deploy.sh before any restart.
cd "$(dirname "$0")/.." || exit 1
export PATH="$HOME/.hermes/node/bin:$PATH"
set -e
npm run -s lint
npm --prefix web run -s lint
npm run -s build >/dev/null
npm test 2>&1 | grep -E "^# (pass|fail)" | tee /dev/stderr | grep -q "^# fail 0" || { echo "tests failed"; exit 1; }
echo "checks passed"
