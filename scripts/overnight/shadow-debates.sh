#!/bin/bash
# Shadow week 2 (owner, 19 Oct): start ONE Converge debate from shadow-debates.json per run, so the trained referee
# and point-support candidates (trainer/shadow.json) answer on real review replies. Run by launchd at 10:30 and 13:00
# UAE until 24 Oct. Skips if a debate is already running, NexusHub is busy, or outside 08:00–14:30 UAE (clear of
# Manifold's night run 05:20–07:00 and the US-open freeze, then 17:25–17:45; now 09:10–09:45 New York). Log: data/shadow-debates.log
cd "$(dirname "$0")/../.." || exit 1
LOG=data/shadow-debates.log; NEXT=data/shadow-debates.next
log() { echo "$(TZ=Asia/Dubai date '+%F %H:%M:%S') $*" >> "$LOG"; }
[ "$(TZ=Asia/Dubai date +%F)" \> 2026-10-24 ] && { log "after 24 Oct: nothing to do"; exit 0; }
h=$(TZ=Asia/Dubai date +%H%M); [ "$h" -lt 0800 ] || [ "$h" -gt 1430 ] && { log "outside 08:00–14:30 ($h): skipped"; exit 0; }
busy=$(curl -s -m 5 localhost:3200/api/v1/system/health | python3 -c 'import json,sys;b=json.load(sys.stdin)["busy"];print(b["debates"])' 2>/dev/null)
[ "$busy" = 0 ] || { log "NexusHub busy or down (debates=$busy): skipped"; exit 0; }
i=$(cat "$NEXT" 2>/dev/null || echo 0)
q=$(python3 -c 'import json,sys;qs=json.load(open("scripts/overnight/shadow-debates.json"))["questions"];i=int(sys.argv[1]);print(qs[i] if i<len(qs) else "")' "$i")
[ -n "$q" ] || { log "all questions used"; exit 0; }
body=$(python3 -c 'import json,sys;print(json.dumps({"input":{"question":sys.argv[1]},"options":{"callerRef":"shadow-week-2"}}))' "$q")
url=$(curl -s -m 30 -X POST localhost:3200/v1/services/nexushub.decide -H "x-api-key: $(cat data/service-keys/think-tank.key)" \
  -H "Content-Type: application/json" -d "$body" | python3 -c 'import json,sys;print(json.load(sys.stdin).get("statusUrl",""))' 2>/dev/null)
[ -n "$url" ] || { log "debate $i: not accepted"; exit 1; }
echo $((i + 1)) > "$NEXT"
log "debate $i started ($url): ${q:0:80}"
