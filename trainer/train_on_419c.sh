#!/usr/bin/env bash
# Run a training job on EdgeXpert-419c (owner rule: all model training happens on 419c).
#   ./train_on_419c.sh <use_case> <curated-data-dir> [extra laya_heads.py train args]
# Guards: refuses data without an approved quality report. (The old 02:00–05:00 UAE YUGA window was relaxed by the
# owner on 2026-10-08; heavy jobs will book time through the phase-2 scheduler instead.)
set -euo pipefail
USE_CASE="$1"; DATA="$2"; shift 2
HOST="${TRAIN_HOST:-419c}"
REMOTE="nexushub-trainer"
# Shared read-only with Manifold's generator research (owner 25 Oct, option A): it `docker run`s this tag. Before
# retiring or replacing the tag, or changing Dockerfile.419c in a way that removes packages, tell the Manifold session.
IMAGE="nexushub-trainer:26.09"

status=$(python3 -c "import json,sys; print(json.load(open('$DATA/quality-report.json')).get('status'))" 2>/dev/null || echo missing)
if [ "$status" != "approved" ]; then
  # TRIAL=1: a dry experiment on data awaiting the owner's spot-check; the head can't be promoted until approval.
  if [ "${TRIAL:-0}" = 1 ] && [ "$status" = "pending-owner-spot-check" ]; then set -- "$@" --allow-unapproved; echo "TRIAL run on unapproved data (not promotable)"
  else echo "Refusing: $DATA/quality-report.json status is '$status', not 'approved'." >&2; exit 1; fi
fi

HERE="$(cd "$(dirname "$0")" && pwd)"
echo "→ syncing trainer + curated data to $HOST:~/$REMOTE"
# The 419c CI runner waits while this marker exists (stale after 6 h); removed when this script ends, however it ends.
ssh -o BatchMode=yes "$HOST" "echo 'training $USE_CASE from $(date -Iseconds)' > /var/tmp/nexushub-gpu-window && chmod 644 /var/tmp/nexushub-gpu-window" || true
trap 'ssh -o BatchMode=yes "$HOST" "rm -f /var/tmp/nexushub-gpu-window" || true' EXIT
ssh -o BatchMode=yes "$HOST" "mkdir -p ~/$REMOTE/{runs,cache,data/$USE_CASE}"
rsync -az "$HERE/laya_heads.py" "$HERE/ettin_head.py" "$HERE/Dockerfile.419c" "$HOST:~/$REMOTE/"
rsync -az --delete "$DATA/" "$HOST:~/$REMOTE/data/$USE_CASE/"

echo "→ building trainer image (cached after the first time)"
ssh -o BatchMode=yes "$HOST" "cd ~/$REMOTE && docker build -q -t $IMAGE -f Dockerfile.419c . >/dev/null"

# TRAINER=ettin: fine-tune a whole Ettin encoder instead of a Laya head (training round 1, L1).
if [ "${TRAINER:-laya}" = ettin ]; then TRAIN_CMD="python ettin_head.py --use-case $USE_CASE --data data/$USE_CASE --heldout data/$USE_CASE/heldout.jsonl"
else TRAIN_CMD="python laya_heads.py train --use-case $USE_CASE --data data/$USE_CASE"; fi
echo "→ training on the GB10"
ssh -o BatchMode=yes "$HOST" "cd ~/$REMOTE && docker run --rm --gpus all --ipc=host \
  -v \$HOME/$REMOTE:/work -v \$HOME/$REMOTE/cache:/root/.cache/huggingface \
  -e HF_HUB_DISABLE_TELEMETRY=1 $IMAGE \
  $TRAIN_CMD $*"

# The container writes as root; hand the files back to the ssh user so rsync can read them.
ssh -o BatchMode=yes "$HOST" "docker run --rm -v \$HOME/$REMOTE/runs:/r $IMAGE chown -R \$(id -u):\$(id -g) /r"

echo "→ fetching the trained head back"
mkdir -p "$HERE/runs"
rsync -az "$HOST:~/$REMOTE/runs/" "$HERE/runs/"
ls -1td "$HERE"/runs/"$USE_CASE"*/* | head -1 | sed "s|^$HERE/|latest: |"
