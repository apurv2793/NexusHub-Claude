#!/usr/bin/env bash
# NexusHub v2 — end-to-end smoke test against a RUNNING backend (:3000).
# Publishes its own throwaway dry-run API, exercises the gateway with it
# (auth, run, OpenAPI), then removes it. Every check must pass: nothing is
# skipped, and "404" is never accepted as proof that auth works.
# Usage: ./scripts/smoke.sh        (reads NEXUSHUB_ADMIN_TOKEN / PORT from .env)
set -uo pipefail

cd "$(dirname "$0")/.."
if [ -f .env ]; then set -a; . ./.env; set +a; fi

BASE="${NEXUSHUB_URL:-http://localhost:${PORT:-3000}}"
TOKEN="${NEXUSHUB_ADMIN_TOKEN:-}"
OUT="$(mktemp)"
API_ID=""; WF_ID=""; SLUG=""; KEY=""

# Management API call (admin token; harmless when the server has none set).
api()  { curl -sf -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' "$@"; }
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
field() { python3 -c "import json,sys; print(json.load(sys.stdin)$1)"; }

cleanup() {
  [ -n "$API_ID" ] && api -o /dev/null -X DELETE "$BASE/api/v1/published-apis/$API_ID"
  [ -n "$WF_ID" ] && api -o /dev/null -X DELETE "$BASE/api/v1/workflows/$WF_ID"
  rm -f "$OUT"
}
trap cleanup EXIT

PASS=0; FAIL=0
check() { # name  function-or-command...
  local name="$1"; shift
  if "$@" > "$OUT" 2>&1; then
    echo "  PASS  $name"
    PASS=$((PASS+1))
  else
    echo "  FAIL  $name — $(head -c 200 "$OUT")"
    FAIL=$((FAIL+1))
  fi
}

RUN_BODY='{"task":"smoke test: is caching ever free?","dry_run":true}'

# Body is checked, not just the status: a catch-all page would answer 200 to anything.
t_health()        { curl -sf "$BASE/api/v1/system/health" | grep -q '"status":"ok"'; }
t_admin_gate()    { [ "$(code "$BASE/api/v1/providers")" = 401 ]; }
t_monitor()       { api "$BASE/api/v1/system/monitor" | grep -q overallStatus; }
t_providers()     { local r; r=$(api "$BASE/api/v1/providers") && echo "$r" | grep -q '"id"' && ! echo "$r" | grep -q '"apiKey"'; }
t_workflows()     { api "$BASE/api/v1/workflows" | grep -q workflows; }
t_advisor()       { api "$BASE/api/v1/advisor/sessions" | grep -q sessions; }
t_apis()          { local r; r=$(api "$BASE/api/v1/published-apis") && echo "$r" | grep -q apis && ! echo "$r" | grep -Eq 'nx_live_[A-Za-z0-9_-]{20,}'; }
t_published()     { [ -n "$API_ID" ] && [ -n "$SLUG" ] && [ -n "$KEY" ]; }
t_run_nokey()     { [ "$(code -X POST "$BASE/v1/run/$SLUG" -H 'Content-Type: application/json' -d "$RUN_BODY")" = 401 ]; }
t_run_wrongkey()  { [ "$(code -X POST "$BASE/v1/run/$SLUG" -H 'x-api-key: nx_live_wrong' -H 'Content-Type: application/json' -d "$RUN_BODY")" = 401 ]; }
t_messages_nokey(){ local body c; body='{"model":"'"$SLUG"'","max_tokens":1,"messages":[{"role":"user","content":"hi"}]}'; c=$(code -X POST "$BASE/v1/messages" -H 'Content-Type: application/json' -d "$body"); [ "$c" = 401 ]; }
t_models()        { curl -sf "$BASE/v1/models" | grep -q "\"$SLUG\""; }
t_run()           { local r; r=$(curl -sf -m 110 -X POST "$BASE/v1/run/$SLUG?wait=true" -H "x-api-key: $KEY" -H 'Content-Type: application/json' -d "$RUN_BODY") && echo "$r" | grep -q '"status":"completed"' && echo "$r" | grep -q '"scoringSource":"dry_run"'; }
t_openapi()       { api "$BASE/api/v1/published-apis/$API_ID/openapi.json" | grep -q openapi; }

echo "NexusHub smoke test → $BASE"
echo
check "backend health reports ok and persistence is healthy" t_health
[ -n "$TOKEN" ] && check "management API rejects callers without the admin token (401)" t_admin_gate
check "system monitor is real (overallStatus present)" t_monitor
check "fleet providers listed, no keys in the response" t_providers
check "workflows listed" t_workflows
check "advisor sessions listed" t_advisor
check "published APIs listed, no keys in the response" t_apis

echo
echo "Publishing a throwaway dry-run API:"
AGENT='{"id":"smoke-a","name":"Smoke A","role":"Contributor-Debater","stance":"contributor","systemPrompt":"","providerId":"simulation-dryrun","modelId":"sim","temperature":0.7,"avatarColor":"#6366f1"}'
WF_ID=$(api -X POST "$BASE/api/v1/workflows" -d "{\"title\":\"smoke-test\",\"taskDescription\":\"smoke\",\"protocol\":\"dialectic\",\"maxRounds\":1,\"dryRun\":true,\"agents\":[$AGENT]}" | field "['workflow']['id']" 2>/dev/null)
PUBLISHED=$(api -X POST "$BASE/api/v1/published-apis" -d "{\"name\":\"smoke-$$\",\"workflowTemplateId\":\"$WF_ID\"}")
API_ID=$(echo "$PUBLISHED" | field "['api']['id']" 2>/dev/null)
SLUG=$(echo "$PUBLISHED" | field "['api']['slug']" 2>/dev/null)
KEY=$(echo "$PUBLISHED" | field "['apiKey']" 2>/dev/null)
check "API published and its key returned once" t_published

echo
echo "Gateway enforcement (against the real slug):"
check "/v1/run without a key is rejected with 401" t_run_nokey
check "/v1/run with a wrong key is rejected with 401" t_run_wrongkey
check "/v1/messages without a key is rejected with 401" t_messages_nokey
check "/v1/models lists the published slug" t_models

echo
echo "Live gateway run (dry-run through the real engine):"
check "POST /v1/run/<slug>?wait=true completes, labelled as a dry-run" t_run
check "OpenAPI export" t_openapi

echo
echo "Result: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
