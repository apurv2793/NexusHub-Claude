#!/bin/bash
# After a Kolibri window: give 419c back, reload residents, resume v1.3, re-run the 419c exams (one lane, live first).
cd "$(dirname "$0")/../.." || exit 1
TOKEN=$(grep -E "^NEXUSHUB_ADMIN_TOKEN=" .env | cut -d= -f2-); U=$(id -u)
KPROV=prov-78476783-62b1-4210-8c61-b4c5a6c65abd
api() { curl -s -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" "$@"; }
log() { echo "$(TZ=Asia/Dubai date '+%F %H:%M:%S') $*"; }
while pgrep -f "teacher_pass.py" >/dev/null; do sleep 30; done
log "teacher passes finished"
ssh -o BatchMode=yes -o ConnectTimeout=20 419c 'docker rm -f nexushub-kolibri >/dev/null 2>&1; pkill -f "nexushub-kolibri" 2>/dev/null; true'
api -X PUT "localhost:3200/api/v1/providers/$KPROV" -d '{"enabled":false}' -o /dev/null
api -X PUT localhost:3200/api/v1/providers/ollama-419c -d '{"enabled":true}' -o /dev/null
log "Kolibri stopped; 419c back to NexusHub"
ssh -o BatchMode=yes -o ConnectTimeout=20 419c 'for m in ornith-1.5:35b qwen3.8:27b gemma4:31b; do curl -s -m 300 localhost:11434/api/generate -d "{\"model\":\"$m\",\"prompt\":\"\",\"stream\":false}" >/dev/null; done; ollama --version; curl -s localhost:11434/api/ps | python3 -c "import json,sys;[print(m[\"name\"],round(m[\"size\"]/1e9,1),\"GB\") for m in json.load(sys.stdin)[\"models\"]]"; free -g | sed -n 2p'
api -X POST localhost:3200/api/v1/providers/ollama-419c/test -o /dev/null
launchctl bootstrap gui/$U ~/Library/LaunchAgents/com.manifold.server.v1.3.plist 2>/dev/null; sleep 20
log "v1.3 resumed, health $(curl -s -o /dev/null -w '%{http_code}' localhost:3004/api/health)"
for uc in manifold.supervisor_check manifold.strategy_generation manifold.supervisor manifold.validator greyspace.unity_code nexushub.referee.endorse; do
  for m in qwen3.8:27b gemma4:31b ornith-1.5:35b; do
    api -X POST "localhost:3200/api/v1/exams/$uc/runs" -d "{\"target\":{\"kind\":\"model\",\"provider\":\"ollama-419c\",\"model\":\"$m\"}}" | head -c 90; echo
  done
done
log "exams queued on Ollama 0.35.1 (one lane on 419c)"
