#!/bin/bash
# Kolibri re-label window (owner, 2026-10-09): stricter definition + owner gold examples, after the exam queue empties.
cd "$(dirname "$0")/../.." || exit 1
TOKEN=$(grep -E "^NEXUSHUB_ADMIN_TOKEN=" .env | cut -d= -f2-); U=$(id -u)
log() { echo "$(TZ=Asia/Dubai date '+%F %H:%M:%S') $*"; }
until [ "$(curl -s localhost:3200/api/v1/exams -H "Authorization: Bearer $TOKEN" | python3 -c 'import json,sys;print(len(json.load(sys.stdin)["running"]))' 2>/dev/null || echo 1)" = "0" ]; do sleep 60; done
log "exam queue empty — opening the re-label window"
resume() {
  ssh -o BatchMode=yes -o ConnectTimeout=20 419c 'docker rm -f nexushub-kolibri >/dev/null 2>&1; for m in ornith-1.5:35b qwen3.8:27b gemma4:31b; do curl -s -m 300 localhost:11434/api/generate -d "{\"model\":\"$m\",\"prompt\":\"\",\"stream\":false}" >/dev/null; done; curl -s localhost:11434/api/ps | python3 -c "import json,sys;print([m[\"name\"] for m in json.load(sys.stdin)[\"models\"]])"'
  curl -s -X PUT localhost:3200/api/v1/providers/ollama-419c -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{"enabled":true}' -o /dev/null
  launchctl bootstrap gui/$U ~/Library/LaunchAgents/com.manifold.server.v1.3.plist 2>/dev/null; sleep 20
  log "v1.3 resumed, health $(curl -s -o /dev/null -w '%{http_code}' localhost:3004/api/health)"
  log "relabel window done"
}
trap resume EXIT
launchctl bootout gui/$U/com.manifold.server.v1.3 && log "v1.3 paused"
B="--model kolibri-1 --url http://100.96.87.0:8100 --card cards/nexushub.referee.endorse.json --workers 2 --with-definition --examples data/endorse/gold-owner.jsonl"
CMD=".venv/bin/python teacher_pass.py $B --data data/endorse/curated --splits train,val,disputed"
CMD="$CMD && .venv/bin/python teacher_pass.py $B --data data/endorse/real-batch --splits train"
CMD="$CMD && .venv/bin/python teacher_pass.py $B --think --data data/endorse/curated --splits train,val,disputed --recheck data/endorse/curated/teacher-kolibri-1.def.gold.jsonl"
CMD="$CMD && .venv/bin/python teacher_pass.py $B --think --data data/endorse/real-batch --splits train --recheck data/endorse/real-batch/teacher-kolibri-1.def.gold.jsonl"
QUIET_MIN=0 V13_GUARD=0 RUN_EXAM=0 TEACHER_CMD="$CMD" bash scripts/kolibri-window.sh --wait-hours 1
