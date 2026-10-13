#!/bin/bash
# Saturday 17 Oct 2026 training day: SG-2 referee + L2 point support (docs/TRAINING-SATURDAY-2026-10-17.md).
# The owner starts it with one click at ~09:00 (it changes things on 419c: Kolibri container, training containers).
#
#   bash scripts/overnight/saturday-training.sh          the real run
#   bash scripts/overnight/saturday-training.sh --dry    checks only: data approved, tools present, 419c and Kolibri
#                                                         connection reachable; changes nothing anywhere
# Steps: 0 preflight → 1 Kolibri window (SG-2 new rows, strict reading; 2.5 h cap, restores 419c on exit)
#        → 2 merge (curated-v5) → 3 train on 419c (5 candidates) → 4 score on this Mac → 5 report.
# Nothing is promoted: candidates that meet their target are only proposed for a week in shadow.
cd "$(dirname "$0")/../.." || exit 1
DRY=0; [ "${1:-}" = --dry ] && DRY=1
LOG=trainer/data/saturday-$(date +%F).log
log() { echo "$(TZ=Asia/Dubai date '+%F %H:%M:%S') $*" | tee -a "$LOG"; }
/usr/bin/caffeinate -i -s -w $$ &   # keep the Mac awake for as long as this runs (a closed lid still sleeps)

SG2_NEW=trainer/data/endorse/new-v5
SG2_BASE=trainer/data/endorse/curated-v4
SG2_OUT=trainer/data/endorse/curated-v5
L2=trainer/data/point_support/curated
status() { python3 -c "import json;print(json.load(open('$1/quality-report.json')).get('status'))" 2>/dev/null || echo missing; }

# 0. Preflight -----------------------------------------------------------------------------------------------
fail=0
for d in "$SG2_BASE" "$SG2_NEW" "$L2"; do
  s=$(status "$d"); [ "$s" = approved ] && log "data ok: $d" || { log "NOT READY: $d is '$s' (owner spot-check needed)"; fail=1; }
done
for f in trainer/teacher_pass.py trainer/consensus.py trainer/score_candidates.py trainer/train_on_419c.sh scripts/kolibri-window.sh; do
  [ -f "$f" ] || { log "missing $f"; fail=1; }
done
curl -sf -m 5 localhost:3200/api/v1/system/health >/dev/null && log "NexusHub up" || { log "NexusHub not answering"; fail=1; }
curl -sf -m 8 http://100.96.87.0:11434/api/version >/dev/null && log "419c reachable" || { log "419c not reachable"; fail=1; }
curl -s localhost:3200/api/v1/providers | python3 -c 'import json,sys; d=json.load(sys.stdin); d=d.get("providers",d); assert any("Kolibri" in p["name"] for p in d)' 2>/dev/null \
  && log "Kolibri connection present" || { log "no Kolibri connection in NexusHub"; fail=1; }
if [ "$DRY" = 1 ]; then
  ssh -o BatchMode=yes -o ConnectTimeout=20 419c 'docker image inspect nexushub-kolibri:26.09 nexushub-trainer:26.09 >/dev/null && ls ~/nexushub-trainer/models/kolibri-1 >/dev/null && echo images+weights-ok' 2>&1 | tail -1 | tee -a "$LOG"
  log "dry run done (fail=$fail) — nothing was changed"; exit $fail
fi
[ "$fail" = 0 ] || { log "stopping before anything changes"; exit 1; }

# 1. Kolibri window: strict (thinking + the owner's definition) re-read of the new SG-2 rows --------------------
log "step 1: Kolibri window"
RUN_EXAM=0 WAIT_HOURS=3 TEACHER_SPLITS=train,val TEACHER_WORKERS=2 \
TEACHER_CMD=".venv/bin/python teacher_pass.py --card cards/nexushub.referee.endorse.json --data data/endorse/new-v5 --model kolibri-1 --url http://100.96.87.0:8100 --splits train,val --think --with-definition --workers 2" \
  bash scripts/kolibri-window.sh >> "$LOG" 2>&1
log "Kolibri window closed (419c handed back)"

# 2. Merge: v4 + new rows where Kolibri agrees ----------------------------------------------------------------
TEACH=$SG2_NEW/teacher-kolibri-1.think.def.jsonl
if [ -s "$TEACH" ]; then
  (cd trainer && .venv/bin/python consensus.py --base data/endorse/curated-v4 --new data/endorse/new-v5 \
     --teacher data/endorse/new-v5/teacher-kolibri-1.think.def.jsonl --out data/endorse/curated-v5) >> "$LOG" 2>&1 \
     && log "curated-v5 built" || { log "merge failed — training SG-2 on curated-v4 only"; SG2_OUT=$SG2_BASE; }
else
  log "no Kolibri answers — training SG-2 on curated-v4 (+ nothing new)"; SG2_OUT=$SG2_BASE
fi

# 3. Train on 419c --------------------------------------------------------------------------------------------
train() { # name, env, use case, data, args…
  local name=$1 envs=$2 uc=$3 data=$4; shift 4
  log "step 3: training $name"
  if (cd trainer && env $envs bash train_on_419c.sh "$uc" "../$data" "$@") >> "$LOG" 2>&1; then
    local dir; dir=$(ls -1td trainer/runs/"$uc"*/* | head -1)
    echo "$name|$dir|$data" >> "$LOG.runs"; log "trained $name → $dir"
  else log "training $name FAILED (see log)"; fi
}
: > "$LOG.runs"
train sg2-ettin400m "TRAINER=ettin" nexushub.referee.endorse "$SG2_OUT" --balance
train sg2-ettin1b   "TRAINER=ettin" nexushub.referee.endorse "$SG2_OUT" --balance --model jhu-clsp/ettin-encoder-1b
train sg2-laya-u4   "TRAINER=laya"  nexushub.referee.endorse "$SG2_OUT" --balance --unfreeze-top 4 --epochs 20
train l2-laya       "TRAINER=laya"  nexushub.referee.point_support "$L2" --balance --epochs 20
train l2-ettin400m  "TRAINER=ettin" nexushub.referee.point_support "$L2" --balance

# 4. Score each candidate on this Mac (line tuned on val, exam on held-out) -----------------------------------
log "step 4: scoring"
while IFS='|' read -r name dir data; do
  kind=laya; case $name in *ettin*) kind=ettin;; esac
  (cd trainer && .venv/bin/python score_candidates.py --run "${dir#trainer/}" --kind $kind --val "../$data/val.jsonl" --exam "../$data/heldout.jsonl") \
    2>/dev/null | tail -1 | sed "s/^/$name /" >> "$LOG.scores"
done < "$LOG.runs"

# 5. Report ---------------------------------------------------------------------------------------------------
python3 - "$LOG.scores" <<'EOF' | tee -a "$LOG"
import json, sys
print("\nSaturday results (targets: SG-2 exam >= 40/44 with <= 1 wrong yes, hidden objections >= 70%; L2 exam >= 85%, wrong yes <= 5%)")
for line in open(sys.argv[1]):
    name, js = line.split(" ", 1); r = json.loads(js)
    def frac(s): a, b = s.split("/"); return int(a) / max(1, int(b))
    if name.startswith("sg2"):
        ok = int(r["exam"].split("/")[0]) >= 40 and int(r["wrong_yes"].split("/")[0]) <= 1 and frac(r["hidden_objections_caught"]) >= 0.7
    else:
        ok = frac(r["exam"]) >= 0.85 and frac(r["wrong_yes"]) <= 0.05
    print(f"{name:14} exam {r['exam']:>6}  wrong yes {r['wrong_yes']:>6}  wrong no {r['wrong_no']:>6}  hidden caught {r['hidden_objections_caught']:>6}  line {r['line']}  -> {'MEETS TARGET (propose shadow)' if ok else 'below target'}")
EOF
log "done — full log: $LOG"
