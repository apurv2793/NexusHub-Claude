# Plan — switching Manifold from v1.3 to v1.4 (draft for the owner)

**Status:** draft, 2026-10-08. Nothing is scheduled; nothing has changed. The owner chose to plan this switchover first and do the 419c "keep models loaded" restart as one step inside it (see `MODEL-PORTFOLIO.md` §4b).

## 1. Where things stand (checked 2026-10-08)

| | v1.3 (live) | v1.4 (next) |
|---|---|---|
| Runs as | Mac login service `com.manifold.server.v1.3`, port 3004, `AUTONOMOUS_MODE=true` | Not running anywhere we know of |
| Code | `~/manifold_core_v1.3/app/dist/server.cjs` | github.com/apurv2793/manifold-kimi-core-v1.4 (last push 2026-10-04) |
| Data | Own DuckDB: `~/manifold_core_v1.3/storage/platform_state.duckdb` | Same schema family; migration not yet tested |
| Models | 419c directly (`/api/generate`): Ornith + `qwen3.8:27b`, about one call a minute; Groq (capped) | Same two 419c models, same endpoint (hardcoded default `100.96.87.0:11434`); LM Studio Laguna; Groq; Gemini cloud |
| Audit | — | Master action list: **100 items: 12 P0 (block release), 43 P1, 37 P2, 8 P3**. Static review only, never run. Remediation PRs open: #1 (full remediation), #3 (isolation tier), #4 (security tier) |
| Owner of the switchover | — | **Nobody yet.** The Kimi Core session did a read-only review only |

**Fleet fit:** v1.4 needs only 419c residents (Ornith, Qwen3.8), so the decided fleet serves it unchanged. It sends no keep-alive, so the 419c server setting covers it.

## 2. Gates before the switch (all must be green)

| Gate | Done when | Who |
|---|---|---|
| G1 Release blockers closed | All 12 P0 items merged with their "Done when" tests (deny-by-default auth, read-only SQL tool, no default secret, host check, …); CI green | v1.4 session (to be named) |
| G2 Side-by-side run | v1.4 runs next to v1.3 on another port for **at least 3 days**, paper/read-only, same feeds; its decisions are compared with v1.3's | v1.4 session + NexusHub (comparison report) |
| G3 Data | Migration rehearsed on a **copy** of v1.3's DuckDB; row counts and P&L reconcile; v1.3's storage stays untouched as the fallback | v1.4 session |
| G4 Models | v1.4's model calls pass the NexusHub exams on the residents (strategy, supervisor); Qwen tool calls use `/api/generate` (no `/api/chat` crash) | NexusHub |
| G5 Rollback rehearsed | v1.3 back in service in under 5 minutes from a stopped state | v1.4 session |
| G6 Sign-off | Owner says go, with a chosen time (not 02:00–05:00 bookings; not Sunday 07:00 when 419c reboots) | Owner |

## 3. Switchover day (≈ 45 min pause)

| Time | Step | Who |
|---|---|---|
| T−24 h | Freeze v1.3 changes. Copy v1.3's storage folder (backup). Tell all sessions the time | Owner / v1.4 session |
| T0 | Confirm there are no open orders or in-flight actions in v1.3 (it runs autonomously). Stop v1.3 (`launchctl bootout … com.manifold.server.v1.3`) | v1.4 session |
| T0+2 | **419c:** add `OLLAMA_KEEP_ALIVE=-1`, restart Ollama, check that Ornith, Qwen3.8 and Gemma 4 load and stay loaded, and that memory headroom is ≥ 15 GB | NexusHub |
| T0+10 | Quick exam (strategy + supervisor) on the residents | NexusHub |
| T0+15 | Start v1.4 as its own login service on port 3004 (callers unchanged). Check health, a 401 on an unauthenticated POST, one model call | v1.4 session |
| T0+30 | Go / no-go. Then 24 h of close watching (errors, model latency, decisions vs the side-by-side baseline) | Owner + sessions |
| Rollback | Stop v1.4, start v1.3's service again, restore the storage copy if v1.4 wrote to it. The 419c change can stay; it helps v1.3 too | v1.4 session |

## 4. After the switch (phase 2, NexusHub)

- v1.4 calls models **through NexusHub services** instead of 419c directly. NexusHub then queues it, sees it, and books windows around it. Refusals come back as HTTP 503 with a reason (contract agreed with Manifold).
- The 02:00–05:00 window returns as **booked windows** in NexusHub's scheduler.

## 5. Decisions for the owner

1. **Who does the v1.4 work?** Either a new "Manifold v1.4 switchover" session, or the Kimi Core review session moves from reviewing to fixing.
2. **Real money or paper?** Does v1.3 trade with real money? If so, G2 and the T0 open-order check get stricter, e.g. a flat book before the switch.
3. **Target date.** It depends on G1 (12 release blockers); there is no estimate until someone owns them.
4. **Meanwhile:** the 419c reloading continues until the switch, and costs 10–40 s per reload. Doing the 3-minute restart earlier on its own is still an option.
