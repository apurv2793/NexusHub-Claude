#!/bin/bash
# Training round 1, night of 2026-10-08 (owner-approved): real data for the Laya referee.
#   20:00  re-run the 40-case validator exam on Qwen3.8, Gemma 4, Ornith, Laguna
#   22:00  Think Tank batch: one debate at a time from think-tank-questions.json; no new debate after 06:30
#   then   export the real review replies → trainer/data/endorse/real-batch/ (held-out rows excluded)
#   then   Kolibri window (v1.3 paused, guard on): labels endorse rows (reasoning + definition) and point rows
#   finally reload 419c's residents and resume v1.3, whatever happened.
# Log: data/round1-night.log
cd "$(dirname "$0")/../.." || exit 1
export PATH="$HOME/.hermes/node/bin:$PATH"
TOKEN=$(grep -E "^NEXUSHUB_ADMIN_TOKEN=" .env | cut -d= -f2-)
KEY=$(cat data/service-keys/think-tank.key)
U=$(id -u)
log() { echo "$(TZ=Asia/Dubai date '+%F %H:%M:%S') $*"; }
api() { curl -s -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" "$@"; }
hm() { TZ=Asia/Dubai date +%H%M; }
running_exams() { api localhost:3200/api/v1/exams | python3 -c 'import json,sys;print(len(json.load(sys.stdin)["running"]))' 2>/dev/null || echo 1; }

# 1. validator exams at 20:00
until [ "$(hm)" -ge 2000 ] || [ "$(hm)" -lt 0600 ]; do sleep 60; done
for t in '"provider":"ollama-419c","model":"qwen3.8:27b"' '"provider":"ollama-419c","model":"gemma4:31b"' '"provider":"ollama-419c","model":"ornith-1.5:35b"' '"provider":"lmstudio-macbook","model":"poolside/laguna-s-2.1"'; do
  api -X POST localhost:3200/api/v1/exams/manifold.validator/runs -d "{\"target\":{\"kind\":\"model\",$t}}" | head -c 120; echo
done
log "validator exams queued"

# 2. debates from 22:00, after the exams
until [ "$(running_exams)" = 0 ] && { [ "$(hm)" -ge 2200 ] || [ "$(hm)" -lt 0600 ]; }; do sleep 60; done
log "validator exams done; starting the Think Tank batch"
n=0
python3 -c 'import json;[print(q) for q in json.load(open("scripts/overnight/think-tank-questions.json"))["questions"]]' | while IFS= read -r q; do
  h=$(hm); if [ "$h" -ge 0630 ] && [ "$h" -lt 2000 ]; then log "06:30 reached: no more debates"; break; fi
  n=$((n + 1))
  body=$(python3 -c 'import json,sys;print(json.dumps({"input":{"question":sys.argv[1]},"options":{"callerRef":"round1-night"}}))' "$q")
  url=$(curl -s -X POST localhost:3200/v1/services/nexushub.decide -H "x-api-key: $KEY" -H "Content-Type: application/json" -d "$body" | python3 -c 'import json,sys;print(json.load(sys.stdin).get("statusUrl",""))')
  [ -z "$url" ] && { log "debate $n: not accepted"; continue; }
  for i in $(seq 1 40); do
    st=$(curl -s "localhost:3200$url" -H "x-api-key: $KEY" | python3 -c 'import json,sys;print(json.load(sys.stdin).get("status",""))')
    case "$st" in queued|running|"") sleep 60 ;; *) break ;; esac
  done
  log "debate $n: $st — ${q:0:70}"
done

# 3. export real replies (held-out rows excluded) for the teacher
mkdir -p trainer/data/endorse/real-batch
NEXUSHUB_ADMIN_TOKEN=$TOKEN npx tsx scripts/laya-export.ts trainer/data/endorse/real-batch/all.jsonl
python3 - <<'EOF'
import json
held={json.loads(l)["state"] for l in open("trainer/data/endorse/curated/heldout.jsonl")}
rows=[json.loads(l) for l in open("trainer/data/endorse/real-batch/all.jsonl") if l.strip()]
out={"train":[],"points":[]}
for r in rows:
    if r["state"] in held: continue
    out["train" if "endorses" in r["questions"] else "points"].append(r)
for k,v in out.items():
    with open(f"trainer/data/endorse/real-batch/{k}.jsonl","w") as f:
        for r in v: f.write(json.dumps(r)+"\n")
json.dump({"status":"pending-owner-spot-check","basis":"real Think Tank review replies, round-1 night batch; labels pending Kolibri","rows":{k:len(v) for k,v in out.items()},"excluded_heldout":len(rows)-sum(map(len,out.values()))},
          open("trainer/data/endorse/real-batch/quality-report.json","w"),indent=2)
print("export:",{k:len(v) for k,v in out.items()})
EOF
log "export done"

# 4. Kolibri window (v1.3 paused for it), then 5. always restore
resume() {
  log "reloading 419c residents"
  ssh -o BatchMode=yes 419c 'for m in ornith-1.5:35b qwen3.8:27b gemma4:31b; do curl -s -m 300 localhost:11434/api/generate -d "{\"model\":\"$m\",\"prompt\":\"\",\"stream\":false}" >/dev/null; done'
  launchctl bootstrap gui/$U ~/Library/LaunchAgents/com.manifold.server.v1.3.plist 2>/dev/null; sleep 20
  log "v1.3 resumed, health $(curl -s -o /dev/null -w '%{http_code}' localhost:3004/api/health)"
  log "night done"
}
trap resume EXIT
launchctl bootout gui/$U/com.manifold.server.v1.3 && log "v1.3 paused for the Kolibri window"
T="--model kolibri-1 --url http://100.96.87.0:8100 --data data/endorse/real-batch --card cards/nexushub.referee.endorse.json --workers 2 --think"
QUIET_MIN=1 V13_GUARD=0 RUN_EXAM=0 \
TEACHER_CMD=".venv/bin/python teacher_pass.py $T --with-definition --splits train && .venv/bin/python teacher_pass.py $T --splits points" \
  bash scripts/kolibri-window.sh --wait-hours 1
