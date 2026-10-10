#!/bin/bash
# Short Kolibri window (owner, 2026-10-09): label the real replies the prefix bug skipped (gold rows excluded).
cd "$(dirname "$0")/../.." || exit 1
TOKEN=$(grep -E "^NEXUSHUB_ADMIN_TOKEN=" .env | cut -d= -f2-); U=$(id -u)
log() { echo "$(TZ=Asia/Dubai date '+%F %H:%M:%S') $*"; }
resume() {
  ssh -o BatchMode=yes -o ConnectTimeout=20 419c 'docker rm -f nexushub-kolibri >/dev/null 2>&1; for m in ornith-1.5:35b qwen3.8:27b gemma4:31b; do curl -s -m 300 localhost:11434/api/generate -d "{\"model\":\"$m\",\"prompt\":\"\",\"stream\":false}" >/dev/null; done'
  curl -s -X PUT localhost:3200/api/v1/providers/ollama-419c -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{"enabled":true}' -o /dev/null
  launchctl bootstrap gui/$U ~/Library/LaunchAgents/com.manifold.server.v1.3.plist 2>/dev/null; sleep 20
  log "v1.3 resumed, health $(curl -s -o /dev/null -w '%{http_code}' localhost:3004/api/health)"; log "real33 window done"
}
trap resume EXIT
launchctl bootout gui/$U/com.manifold.server.v1.3 && log "v1.3 paused"
B="--model kolibri-1 --url http://100.96.87.0:8100 --card cards/nexushub.referee.endorse.json --workers 2 --with-definition --examples data/endorse/gold-owner.jsonl --data data/endorse/real-batch --splits train"
QUIET_MIN=0 V13_GUARD=0 RUN_EXAM=0 TEACHER_CMD=".venv/bin/python teacher_pass.py $B && .venv/bin/python teacher_pass.py $B --think --recheck data/endorse/real-batch/teacher-kolibri-1.def.gold.jsonl" bash scripts/kolibri-window.sh --wait-hours 1
