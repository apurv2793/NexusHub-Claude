#!/bin/bash
# NexusHub-Claude PROD: make sure the live app (launchd com.nexushub.server, :3200) is up, then open it in Chrome.
# Never restarts a running server; only starts it if it is down.
H=http://127.0.0.1:3200/api/v1/system/health; SVC="gui/$(id -u)/com.nexushub.server"
if ! curl -sf -m 2 "$H" >/dev/null; then
  launchctl print "$SVC" >/dev/null 2>&1 || launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/com.nexushub.server.plist"
  launchctl kickstart "$SVC"
  for _ in $(seq 1 60); do curl -sf -m 1 "$H" >/dev/null && break; sleep 1; done
  curl -sf -m 2 "$H" >/dev/null || { osascript -e 'display alert "NexusHub PROD did not start" message "Log: __REPO__/data/server.log"'; exit 1; }
fi
open -a "Google Chrome" http://127.0.0.1:3200/
