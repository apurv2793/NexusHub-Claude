#!/usr/bin/env bash
# Run a training job on EdgeXpert-419c (owner rule: all model training happens on 419c).
#   ./train_on_419c.sh <use_case> <curated-data-dir> [extra laya_heads.py train args]
# Guards: refuses data without an approved quality report. (The old 02:00–05:00 UAE YUGA window was relaxed by the
# owner on 2026-10-08; heavy jobs will book time through the phase-2 scheduler instead.)
set -euo pipefail
USE_CASE="$1"; DATA="$2"; shift 2
HOST="${TRAIN_HOST:-419c}"
REMOTE="nexushub-trainer"
IMAGE="nexushub-trainer:26.09"

status=$(python3 -c "import json,sys; print(json.load(open('$DATA/quality-report.json')).get('status'))" 2>/dev/null || echo missing)
if [ "$status" != "approved" ]; then
  # TRIAL=1: a dry experiment on data awaiting the owner's spot-check; the head can't be promoted until approval.
  if [ "${TRIAL:-0}" = 1 ] && [ "$status" = "pending-owner-spot-check" ]; then set -- "$@" --allow-unapproved; echo "TRIAL run on unapproved data (not promotable)"
  else echo "Refusing: $DATA/quality-report.json status is '$status', not 'approved'." >&2; exit 1; fi
fi

HERE="$(cd "$(dirname "$0")" && pwd)"
echo "→ syncing trainer + curated data to $HOST:~/$REMOTE"
ssh -o BatchMode=yes "$HOST" "mkdir -p ~/$REMOTE/{runs,cache,data/$USE_CASE}"
rsync -az "$HERE/laya_heads.py" "$HERE/Dockerfile.419c" "$HOST:~/$REMOTE/"
rsync -az --delete "$DATA/" "$HOST:~/$REMOTE/data/$USE_CASE/"

echo "→ building trainer image (cached after the first time)"
ssh -o BatchMode=yes "$HOST" "cd ~/$REMOTE && docker build -q -t $IMAGE -f Dockerfile.419c . >/dev/null"

echo "→ training on the GB10"
ssh -o BatchMode=yes "$HOST" "cd ~/$REMOTE && docker run --rm --gpus all --ipc=host \
  -v \$HOME/$REMOTE:/work -v \$HOME/$REMOTE/cache:/root/.cache/huggingface \
  -e HF_HUB_DISABLE_TELEMETRY=1 $IMAGE \
  python laya_heads.py train --use-case $USE_CASE --data data/$USE_CASE $*"

# The container writes as root; hand the files back to the ssh user so rsync can read them.
ssh -o BatchMode=yes "$HOST" "docker run --rm -v \$HOME/$REMOTE/runs:/r $IMAGE chown -R \$(id -u):\$(id -g) /r"

echo "→ fetching the trained head back"
mkdir -p "$HERE/runs/$USE_CASE"
rsync -az "$HOST:~/$REMOTE/runs/$USE_CASE/" "$HERE/runs/$USE_CASE/"
ls -1t "$HERE/runs/$USE_CASE" | head -1 | sed "s|^|latest: runs/$USE_CASE/|"
