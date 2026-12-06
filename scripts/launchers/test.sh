#!/bin/bash
# NexusHub-Claude TEST (SIT): start scripts/sit.sh on :2200 if it is not running, then open it in Chrome.
# First start builds the web app (~1 min). Log: ~/.nexushub-sit/launcher.log
H=http://127.0.0.1:2200/api/v1/system/health; LOG="$HOME/.nexushub-sit/launcher.log"
if ! curl -sf -m 2 "$H" >/dev/null; then
  mkdir -p "$HOME/.nexushub-sit"
  osascript -e 'display notification "Building and starting the test copy (about a minute)…" with title "NexusHub TEST"'
  cd "__REPO__" || exit 1
  nohup bash scripts/sit.sh >> "$LOG" 2>&1 < /dev/null &
  for _ in $(seq 1 240); do curl -sf -m 1 "$H" >/dev/null && break; sleep 1; done
  curl -sf -m 2 "$H" >/dev/null || { osascript -e 'display alert "NexusHub TEST did not start" message "Log: ~/.nexushub-sit/launcher.log"'; exit 1; }
fi
open -a "Google Chrome" http://127.0.0.1:2200/
