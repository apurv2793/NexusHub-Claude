#!/bin/bash
# Regular exam rotation (owner request via the Manifold session, 2026-10-09): every use-case exam on every
# serving model, one lane per machine (419c runs one call at a time, live calls first). Results land on the
# exam board (Studio → Models); every answer is kept with the run, so the rounds also feed later training.
#   scripts/exam-rotation.sh            # queue everything now
cd "$(dirname "$0")/.." || exit 1
TOKEN=$(grep -E "^NEXUSHUB_ADMIN_TOKEN=" .env | cut -d= -f2-)
EXAMS="manifold.strategy_generation manifold.supervisor manifold.supervisor_check manifold.heartbeat_assess manifold.validator greyspace.unity_code nexushub.referee.endorse"
TARGETS='"provider":"lmstudio-macbook","model":"poolside/laguna-s-2.1"
"provider":"ollama-419c","model":"qwen3.8:27b"
"provider":"ollama-419c","model":"gemma4:31b"
"provider":"ollama-419c","model":"ornith-1.5:35b"'
for uc in $EXAMS; do
  while IFS= read -r t; do
    curl -s -X POST "localhost:3200/api/v1/exams/$uc/runs" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
      -d "{\"target\":{\"kind\":\"model\",$t}}" | head -c 100; echo
  done <<< "$TARGETS"
done
echo "$(TZ=Asia/Dubai date '+%F %H:%M') rotation queued"
