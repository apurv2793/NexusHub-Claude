#!/bin/bash
# Kolibri-1 evaluation window on 419c, opened only in a QUIET period (owner, 2026-10-07; guard updated 2026-10-14):
#   - nothing running on NexusHub (/system/health busy = 0) and no Manifold call in the last QUIET_MIN minutes
#     (Manifold reaches 419c only through NexusHub now, so NexusHub's timing log sees every call),
#   - no NexusHub exams running on 419c,
#   - never overlapping a joint freeze (owner C4 2026-10-15, times updated 2026-11-03): Manifold's nightly run
#     05:05–07:30 UAE and the US open 09:10–09:45 New York time — so it doesn't open within its 2.5 h cap before either,
#   - inside WIN_FROM–WIN_TO (any time by default; the old 02:00–05:00 YUGA rule was relaxed on 2026-10-08).
# While the window is open NexusHub's 419c connection is switched off, so live callers fall back (e.g. Laguna on the Mac).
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
V13_GUARD=${V13_GUARD:-0}   # legacy: watch 419c's Ollama log for direct v1.3 calls (Manifold no longer calls 419c directly)
WAIT_HOURS=${2:-12}
RUN_EXAM=${RUN_EXAM:-1}                          # 0 skips the strategy exam (already on the board)
TEACHER_SPLITS=${TEACHER_SPLITS:-train,val}      # curated files the teacher re-reads
TEACHER_WORKERS=${TEACHER_WORKERS:-1}            # vLLM serves 2 at once (--max-num-seqs 2)
V13_IP=100.70.151.79
TOKEN=$(grep -E "^NEXUSHUB_ADMIN_TOKEN=" .env | cut -d= -f2-)
KPROV=$(curl -s localhost:3200/api/v1/providers | python3 -c 'import json,sys; d=json.load(sys.stdin); d=d.get("providers",d); print(next(p["id"] for p in d if "Kolibri" in p["name"]))') || { echo "no Kolibri provider in NexusHub"; exit 1; }
api() { curl -s -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" "$@"; }
log() { echo "$(TZ=Asia/Dubai date '+%F %H:%M:%S') $*"; }

restore() {
  log "restore: stopping Kolibri, giving 419c back to NexusHub"
  ssh -o BatchMode=yes 419c 'rm -f /var/tmp/nexushub-gpu-window' || true
  ssh -o BatchMode=yes 419c 'docker rm -f nexushub-kolibri >/dev/null 2>&1; true'
  api -X PUT "localhost:3200/api/v1/providers/$KPROV" -d '{"enabled":false}' -o /dev/null
  api -X PUT localhost:3200/api/v1/providers/ollama-419c -d '{"enabled":true}' -o /dev/null
  api -X POST localhost:3200/api/v1/providers/ollama-419c/test -o /dev/null
}

quiet() {
  local hm busy last
  hm=$(TZ=Asia/Dubai date +%H%M); [ "$hm" -ge "$WIN_FROM" ] && [ "$hm" -lt "$WIN_TO" ] || return 1
  m=$(( 10#${hm:0:2} * 60 + 10#${hm:2:2} ))
  ny=$(TZ=America/New_York date +%H%M); n=$(( 10#${ny:0:2} * 60 + 10#${ny:2:2} ))
  # 2.5 h cap before each freeze: 02:35–07:30 UAE (nightly run) and 06:40–09:45 New York (US open)
  { [ $m -ge 155 ] && [ $m -lt 450 ]; } && return 1
  { [ $n -ge 400 ] && [ $n -lt 585 ]; } && return 1
  busy=$(api localhost:3200/api/v1/exams | python3 -c 'import json,sys;print(sum(1 for r in json.load(sys.stdin)["running"] if "419c" in r["label"]))')
  [ "$busy" = "0" ] || return 1
  busy=$(api localhost:3200/api/v1/system/health | python3 -c 'import json,sys;b=json.load(sys.stdin).get("busy") or {};print(sum(b.values()))')
  [ "$busy" = "0" ] || return 1
  # No long Manifold job (strategy, learning) through NexusHub in the last QUIET_MIN minutes. The 15-minute
  # heartbeat checks are short and fall back to Laguna during the window (agreed with Manifold, 13 Oct).
  last=$(python3 -c "import json,sys,time,datetime as d
cut=time.time()-$QUIET_MIN*60
n=0
for l in open('data/service-timings.jsonl'):
    e=json.loads(l)
    if e.get('service') in ('manifold.strategy_generation','manifold.learning') and d.datetime.fromisoformat(e['at'].replace('Z','+00:00')).timestamp()>cut: n+=1
print(n)" 2>/dev/null || echo 0)
  [ "$last" = "0" ]
}

deadline=$(( $(date +%s) + WAIT_HOURS * 3600 ))
until quiet; do
  [ "$(date +%s)" -gt "$deadline" ] && { log "no quiet period within ${WAIT_HOURS} h — nothing started"; exit 0; }
  sleep 120
done
log "quiet period found: opening the Kolibri window"
trap restore EXIT
# The 419c CI runner waits while this marker exists (stale after 6 h); restore() removes it.
ssh -o BatchMode=yes 419c "echo 'Kolibri window from $(date -Iseconds), cap 2.5 h' > /var/tmp/nexushub-gpu-window && chmod 644 /var/tmp/nexushub-gpu-window" || true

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
