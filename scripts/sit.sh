#!/usr/bin/env bash
# SIT: the owner's test copy of NexusHub (19 Nov 2026). Runs a branch from its own worktree on :3400 with its
# own data folder, so building or testing here never changes the live app on :3200 or its data.
#   bash scripts/sit.sh [branch] [--fresh]   (default branch: the one checked out here; --fresh re-copies live data)
# Fleet-changing actions are dry runs (NEXUSHUB_SIT=true). Phone alerts and provider keys are not copied.
set -euo pipefail
export PATH="$HOME/.hermes/node/bin:$PATH"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
WT="${SIT_WORKTREE:-$HOME/NexusHub-SIT}"
DATA="${SIT_DATA:-$HOME/.nexushub-sit}"
BRANCH="${1:-$(git -C "$REPO" branch --show-current)}"
[ "${1:-}" = --fresh ] && BRANCH="$(git -C "$REPO" branch --show-current)"
FRESH=false; for a in "$@"; do [ "$a" = --fresh ] && FRESH=true; done

if [ ! -d "$WT" ]; then git -C "$REPO" worktree add --detach "$WT" "$BRANCH"; fi
git -C "$WT" checkout -q --detach "$BRANCH"
# Share installed packages with the main checkout (same lockfiles); the build output stays inside the worktree.
[ -e "$WT/node_modules" ] || ln -s "$REPO/node_modules" "$WT/node_modules"
[ -e "$WT/web/node_modules" ] || ln -s "$REPO/web/node_modules" "$WT/web/node_modules"

mkdir -p "$DATA"
if $FRESH || [ ! -f "$DATA/nexushub.db" ]; then
  sqlite3 "$REPO/data/nexushub.db" ".backup '$DATA/nexushub.db'"
  [ -f "$REPO/data/deployment-overrides.json" ] && cp "$REPO/data/deployment-overrides.json" "$DATA/" || true
  echo "SIT data copied from live at $(date '+%d %b %H:%M')" > "$DATA/COPIED_AT"
fi

npm --prefix "$WT/web" run build >/dev/null
cd "$WT"
exec env PORT=3400 HOST=127.0.0.1 NEXUSHUB_SIT=true NEXUSHUB_LOCAL_ONLY=true NEXUSHUB_ADMIN_TOKEN= \
  NEXUSHUB_DB="$DATA/nexushub.db" \
  NEXUSHUB_ALERTS_FILE=/nonexistent/alerts.json NEXUSHUB_ALERT_STATE_FILE="$DATA/alert-state.json" \
  NEXUSHUB_BACKUP_LOG="$DATA/backup.log" NEXUSHUB_DEPLOYMENT_OVERRIDES="$DATA/deployment-overrides.json" NEXUSHUB_MODEL_STATUS="$DATA/model-status.json" \
  NEXUSHUB_PROVIDER_KEYS_DIR="$DATA/keys" NEXUSHUB_CLOUD_USAGE="$DATA/cloud-usage.json" NEXUSHUB_MEMORY_DIR="$DATA/memory" \
  NEXUSHUB_DESK_DIR="$DATA/desk" NEXUSHUB_POC_FILE="$DATA/poc-tests.json" NEXUSHUB_BOOKINGS_FILE="$DATA/bookings.json" NEXUSHUB_SETTINGS_FILE="$DATA/studio-prefs.json" NEXUSHUB_PRODUCT_LAYOUTS_FILE="$DATA/product-layouts.json" NEXUSHUB_PRODUCT_SETTINGS_FILE="$DATA/product-setup.json" NEXUSHUB_PRODUCT_HISTORY_FILE="$DATA/product-history.jsonl" NEXUSHUB_STAGE_RUNS_FILE="$DATA/recipe-stage-runs.jsonl" NEXUSHUB_GALLERY_RATINGS_FILE="$DATA/gallery-ratings.jsonl" NEXUSHUB_PRODUCT_WORK_FILE="$DATA/product-work.json" NEXUSHUB_PRODUCTS_FILE="$DATA/products.json" NEXUSHUB_RATED_EXAMPLES_FILE="$DATA/rated-examples.json" NEXUSHUB_PRODUCT_REQUESTS_FILE="$DATA/product-requests.json" NEXUSHUB_PROJECT_FILES_FILE="$DATA/project-files.json" NEXUSHUB_PLANNER_FILE="$DATA/planner.json" NEXUSHUB_WORKSPACE_FILE="$DATA/workspace.json" \
  NEXUSHUB_TOOLBELT_FILE="$DATA/toolbelt.json" NEXUSHUB_ADDON_KEYS_DIR="$DATA/addon-keys" \
  npx tsx server/index.ts
