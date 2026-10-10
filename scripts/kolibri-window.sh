#!/bin/bash
# Kolibri-1 evaluation window on 419c, opened only in a QUIET period (owner, 2026-10-07):
#   - live Manifold v1.3 (Mac → 419c Ollama) idle for QUIET_MIN minutes,
#   - no NexusHub exams running on 419c,
#   - inside WIN_FROM–WIN_TO (any time by default; the old 02:00–05:00 YUGA rule was relaxed on 2026-10-08).
# During the window: NexusHub's 419c provider is paused, Ollama models unloaded, Kolibri served
# by vLLM (:8100) under a guard that stops it on low memory, after a 2.5 h cap, or on the
# FIRST new v1.3 call. Then: Kolibri's strategy exam (format forced) + a teacher pass over the
# referee training data. Everything is restored afterwards, also on abort.
#
#   scripts/kolibri-window.sh [--wait-hours 12]
set -u
cd "$(dirname "$0")/.." || exit 1
QUIET_MIN=${QUIET_MIN:-20}
WIN_FROM=${WIN_FROM:-0000}   # may open from (UAE HHMM)
WIN_TO=${WIN_TO:-2400}       # must open before (UAE HHMM)
V13_GUARD=${V13_GUARD:-1}   # 0 when v1.3 is paused by the owner for the window
WAIT_HOURS=${2:-12}
RUN_EXAM=${RUN_EXAM:-1}                          # 0 skips the strategy exam (already on the board)
TEACHER_SPLITS=${TEACHER_SPLITS:-train,val}      # curated files the teacher re-reads
TEACHER_WORKERS=${TEACHER_WORKERS:-1}            # vLLM serves 2 at once (--max-num-seqs 2)
V13_IP=100.70.151.79
TOKEN=$(grep -E "^NEXUSHUB_ADMIN_TOKEN=" .env | cut -d= -f2-)
KPROV=prov-78476783-62b1-4210-8c61-b4c5a6c65abd
api() { curl -s -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" "$@"; }
log() { echo "$(TZ=Asia/Dubai date '+%F %H:%M:%S') $*"; }

restore() {
  log "restore: stopping Kolibri, giving 419c back to NexusHub"
  ssh -o BatchMode=yes 419c 'docker rm -f nexushub-kolibri >/dev/null 2>&1; true'
  api -X PUT "localhost:3200/api/v1/providers/$KPROV" -d '{"enabled":false}' -o /dev/null
  api -X PUT localhost:3200/api/v1/providers/ollama-419c -d '{"enabled":true}' -o /dev/null
  api -X POST localhost:3200/api/v1/providers/ollama-419c/test -o /dev/null
}

quiet() {
  local hm busy last
  hm=$(TZ=Asia/Dubai date +%H%M); [ "$hm" -ge "$WIN_FROM" ] && [ "$hm" -lt "$WIN_TO" ] || return 1
  busy=$(api localhost:3200/api/v1/exams | python3 -c 'import json,sys;print(sum(1 for r in json.load(sys.stdin)["running"] if "419c" in r["label"]))')
  [ "$busy" = "0" ] || return 1
  last=$(ssh -o BatchMode=yes 419c "journalctl -u ollama --since '-${QUIET_MIN} min' --no-pager 2>/dev/null | grep -E 'POST +\"/api/(chat|generate)\"' | grep -c '$V13_IP'")
  [ "$last" = "0" ]
}

deadline=$(( $(date +%s) + WAIT_HOURS * 3600 ))
until quiet; do
  [ "$(date +%s)" -gt "$deadline" ] && { log "no quiet period within ${WAIT_HOURS} h — nothing started"; exit 0; }
  sleep 120
done
log "quiet period found: opening the Kolibri window"
trap restore EXIT

api -X PUT localhost:3200/api/v1/providers/ollama-419c -d '{"enabled":false}' -o /dev/null
start_epoch=$(date +%s)
ssh -o BatchMode=yes 419c "
  for m in \$(curl -s localhost:11434/api/ps | python3 -c 'import json,sys;print(\" \".join(x[\"name\"] for x in json.load(sys.stdin)[\"models\"]))'); do
    curl -s localhost:11434/api/generate -d \"{\\\"model\\\":\\\"\$m\\\",\\\"keep_alive\\\":0}\" >/dev/null; done
  sleep 3; sync; echo 1 | sudo -n tee /proc/sys/vm/drop_caches >/dev/null
  docker rm -f nexushub-kolibri >/dev/null 2>&1
  docker run -d --name nexushub-kolibri --gpus all --ipc=host --ulimit memlock=-1 --ulimit stack=67108864 -p 0.0.0.0:8100:8000 \
    -v \$HOME/nexushub-trainer/models/kolibri-1:/models/kolibri-1:ro -e HF_HUB_OFFLINE=1 -e VLLM_NO_USAGE_STATS=1 nexushub-kolibri:26.09 \
    vllm serve /models/kolibri-1 --served-model-name kolibri-1 --max-model-len 8192 --gpu-memory-utilization 0.80 \
    --max-num-seqs 2 --max-num-batched-tokens 4096 --enforce-eager >/dev/null
  # Guard: memory, a 2.5 h cap, and the first new v1.3 call stop Kolibri at once.
  nohup bash -c '
    while docker ps --format \"{{.Names}}\" | grep -qx nexushub-kolibri; do
      a=\$(( \$(awk \"/MemAvailable/{print \\\$2}\" /proc/meminfo) / 1048576 ))
      e=\$(( \$(date +%s) - $start_epoch ))
      v=0; [ $V13_GUARD = 1 ] && v=\$(journalctl -u ollama --since @$start_epoch --no-pager 2>/dev/null | grep -E \"POST +\\\"/api/(chat|generate)\\\"\" | grep -c $V13_IP)
      if [ \$a -lt 10 ] || [ \$e -gt 9000 ] || [ \$v -gt 0 ]; then
        echo \"\$(date -Is) STOP mem=\${a}GB elapsed=\${e}s v13_calls=\$v\"; docker stop nexushub-kolibri; exit 0; fi
      sleep 5
    done' > \$HOME/nexushub-trainer/kolibri/guard.log 2>&1 &
"
for i in $(seq 1 90); do
  ssh -o BatchMode=yes 419c 'curl -s -m3 localhost:8100/v1/models' | grep -q kolibri-1 && break
  ssh -o BatchMode=yes 419c 'docker ps --format "{{.Names}}"' | grep -qx nexushub-kolibri || { log "Kolibri stopped while loading (see 419c ~/nexushub-trainer/kolibri/guard.log)"; exit 1; }
  sleep 10
done
log "Kolibri ready"
api -X PUT "localhost:3200/api/v1/providers/$KPROV" -d '{"enabled":true}' -o /dev/null
api -X POST "localhost:3200/api/v1/providers/$KPROV/test" -o /dev/null
[ "$RUN_EXAM" = 1 ] && api -X POST localhost:3200/api/v1/exams/manifold.strategy_generation/runs -d "{\"target\":{\"kind\":\"model\",\"provider\":\"$KPROV\",\"model\":\"kolibri-1\"}}" -o /dev/null
# TEACHER_CMD: the exact teacher steps (run in trainer/), e.g. several passes in a row; default = one pass over the curated set.
TEACHER_CMD=${TEACHER_CMD:-".venv/bin/python teacher_pass.py --card cards/nexushub.referee.endorse.json --data data/endorse/curated --model kolibri-1 --url http://100.96.87.0:8100 --splits $TEACHER_SPLITS --workers $TEACHER_WORKERS"}
(cd trainer && bash -c "$TEACHER_CMD" > data/teacher-kolibri-run.log 2>&1) &
teacher=$!
while kill -0 $teacher 2>/dev/null || [ "$(api localhost:3200/api/v1/exams | python3 -c 'import json,sys;print(sum(1 for r in json.load(sys.stdin)["running"] if "kolibri" in r["label"]))')" != "0" ]; do
  ssh -o BatchMode=yes 419c 'docker ps --format "{{.Names}}"' | grep -qx nexushub-kolibri || { log "guard stopped Kolibri mid-window"; kill $teacher 2>/dev/null; exit 1; }
  sleep 30
done
log "window done: exam + teacher pass finished"
