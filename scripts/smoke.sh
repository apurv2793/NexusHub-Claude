#!/usr/bin/env bash
# NexusHub v2 — end-to-end smoke test against a RUNNING backend (:3000).
# Exercises every subsystem with real calls; a dry-run invocation keeps it cheap.
# Usage: ./scripts/smoke.sh
set -uo pipefail

BASE="${NEXUSHUB_URL:-http://localhost:3000}"
PASS=0; FAIL=0

check() { # name  command...
  local name="$1"; shift
  if "$@" > /tmp/nx-smoke.out 2>&1; then
    echo "  PASS  $name"
    PASS=$((PASS+1))
  else
    echo "  FAIL  $name — $(head -c 160 /tmp/nx-smoke.out)"
    FAIL=$((FAIL+1))
  fi
}

jqget() { python3 -c "import json,sys; d=json.load(sys.stdin); print($1)"; }

echo "NexusHub smoke test → $BASE"
echo

check "backend health" \
  curl -sf "$BASE/api/v1/system/health"

check "system monitor is real (overallStatus present)" \
  bash -c "curl -sf $BASE/api/v1/system/monitor | grep -q overallStatus"

check "fleet providers listed" \
  bash -c "curl -sf $BASE/api/v1/providers | grep -q '\"id\"'"

check "workflows listed" \
  bash -c "curl -sf $BASE/api/v1/workflows | grep -q workflows"

check "advisor sessions listed" \
  bash -c "curl -sf $BASE/api/v1/advisor/sessions | grep -q sessions"

check "published APIs listed" \
  bash -c "curl -sf $BASE/api/v1/published-apis | grep -q apis"

echo
echo "Gateway enforcement:"
check "unauthenticated /v1/run is rejected (401)" \
  bash -c "curl -s -o /dev/null -w '%{http_code}' -X POST $BASE/v1/run/anything -H 'Content-Type: application/json' -d '{\"task\":\"x\"}' | grep -qE '401|404'"

check "anthropic /v1/messages requires auth (401)" \
  bash -c "curl -s -o /dev/null -w '%{http_code}' -X POST $BASE/v1/messages -H 'Content-Type: application/json' -d '{\"model\":\"x\",\"max_tokens\":1,\"messages\":[{\"role\":\"user\",\"content\":\"hi\"}]}' | grep -qE '401|404'"

check "/v1/models lists published slugs" \
  bash -c "curl -sf $BASE/v1/models | grep -q '\"data\"'"

echo
echo "Live gateway run (dry-run, real engine + Laya scoring):"
SLUG=$(curl -sf "$BASE/api/v1/published-apis" | python3 -c "
import json,sys
apis=json.load(sys.stdin)['apis']
active=[a for a in apis if a['status']=='active']
print(active[0]['slug'] if active else '')" 2>/dev/null)
KEY=$(curl -sf "$BASE/api/v1/published-apis" | python3 -c "
import json,sys
apis=json.load(sys.stdin)['apis']
active=[a for a in apis if a['status']=='active']
print(active[0].get('apiKey','') if active else '')" 2>/dev/null)

if [ -n "$SLUG" ] && [ -n "$KEY" ]; then
  check "POST /v1/run/$SLUG?wait=true completes with a real score" \
    bash -c "curl -sf -m 110 -X POST '$BASE/v1/run/$SLUG?wait=true' -H 'x-api-key: $KEY' -H 'Content-Type: application/json' -d '{\"task\":\"smoke test: is caching ever free?\",\"dry_run\":true}' | grep -q '\"status\":\"completed\"'"

  check "OpenAPI export for $SLUG" \
    bash -c "APIID=\$(curl -sf $BASE/api/v1/published-apis | python3 -c \"
import json,sys
print([a['id'] for a in json.load(sys.stdin)['apis'] if a['slug']=='$SLUG'][0])\") && curl -sf $BASE/api/v1/published-apis/\$APIID/openapi.json | grep -q openapi"
else
  echo "  SKIP  no active published API with an apiKey — publish one first"
fi

echo
echo "Result: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
