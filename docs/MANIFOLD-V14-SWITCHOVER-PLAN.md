# Plan — switching Manifold from v1.3 to v1.4 (draft for the owner)

**Status:** draft, 2026-10-08. Nothing is scheduled; nothing has changed. The owner chose to plan this switchover first and do the 419c "keep models loaded" restart as one step inside it (see `MODEL-PORTFOLIO.md` §4b).

## 1. Where things stand (checked 2026-10-08)

**Owner, 2026-10-08:** v1.4 = **the Manifold Claude edition** (`manifold-claude`), worked on by the *Manifold-core codebase review* session. The Kimi Core repo (manifold-kimi-core-v1.4) is separate and out of scope. **Paper money only** until it makes money consistently on paper.

| | v1.3 (live) | v1.4 = Claude edition |
|---|---|---|
| Runs as | Mac login service `com.manifold.server.v1.3`, port 3004, `AUTONOMOUS_MODE=true` | Mac login service `com.claude-edition.manifold.server` (`~/work/manifold-claude`, data in `~/manifold-claude-data`); already running |
| Models | 419c directly (`/api/generate`): Ornith + `qwen3.8:27b`, about one call a minute; Groq (capped) | **Through NexusHub only** (`manifold.strategy_generation` service; no direct 419c endpoint configured) |
| Code owner | — | Manifold-core codebase review session |
| Release blockers | — | The 12 P0 items from the Kimi Core review (A1–A4, A7, B1–B3, C1, C2, D1, F1) were sent to the code owner to check against manifold-claude and close |

**Fleet fit:** the Claude edition already goes through NexusHub, so it needs no 419c access of its own. Once v1.3 stops, its direct 419c calls stop too, and every model call is queued by NexusHub.

## 2. Gates before the switch (all must be green)

| Gate | Done when | Who |
|---|---|---|
| G1 Release blockers closed | Each of the 12 P0 items marked "doesn't apply" (with file:line) or fixed with its "Done when" test; CI green | Manifold-core session |
| G2 Side-by-side run | v1.4 runs next to v1.3 for **at least 3 days** on paper, same feeds; its decisions are compared with v1.3's | Manifold-core session + NexusHub (comparison report) |
| G3 Data | Migration rehearsed on a **copy** of v1.3's DuckDB; row counts and P&L reconcile; v1.3's storage stays untouched as the fallback | Manifold-core session |
| G4 Models | v1.4's model calls pass the NexusHub exams on the residents (strategy, supervisor); Qwen tool calls use `/api/generate` (no `/api/chat` crash) | NexusHub |
| G5 Rollback rehearsed | v1.3 back in service in under 5 minutes from a stopped state | Manifold-core session |
| G6 Sign-off | Owner says go, with a chosen time (not 02:00–05:00 bookings; not Sunday 07:00 when 419c reboots) | Owner |

## 3. Switchover day (≈ 45 min pause)

| Time | Step | Who |
|---|---|---|
| T−24 h | Freeze v1.3 changes. Copy v1.3's storage folder (backup). Tell all sessions the time | Owner / Manifold-core session |
| T0 | Confirm there are no open orders or in-flight actions in v1.3 (it runs autonomously). Stop v1.3 (`launchctl bootout … com.manifold.server.v1.3`) | Manifold-core session |
| T0+2 | **419c:** add `OLLAMA_KEEP_ALIVE=-1`, restart Ollama, check that Ornith, Qwen3.8 and Gemma 4 load and stay loaded, and that memory headroom is ≥ 15 GB | NexusHub |
| T0+10 | Quick exam (strategy + supervisor) on the residents | NexusHub |
| T0+15 | Start v1.4 as its own login service on port 3004 (callers unchanged). Check health, a 401 on an unauthenticated POST, one model call | Manifold-core session |
| T0+30 | Go / no-go. Then 24 h of close watching (errors, model latency, decisions vs the side-by-side baseline) | Owner + sessions |
| Rollback | Stop v1.4, start v1.3's service again, restore the storage copy if v1.4 wrote to it. The 419c change can stay; it helps v1.3 too | Manifold-core session |

## 4. After the switch (phase 2, NexusHub)

- v1.4 calls models **through NexusHub services** instead of 419c directly. NexusHub then queues it, sees it, and books windows around it. Refusals come back as HTTP 503 with a reason (contract agreed with Manifold).
- The 02:00–05:00 window returns as **booked windows** in NexusHub's scheduler.

## 5. Paper first, then real money (owner rule)

Real money is a **separate, later switch**, not part of this switchover. Suggested bar, for the owner to confirm:
- At least **8 weeks** of paper trading after the switch, net of modelled fees and slippage.
- Positive in at least 6 of those 8 weeks.
- Maximum drawdown inside the risk envelope.
- No fills on non-real prices (B3).
- Every order has its lot and ledger entries (C1).

Then start small, with a capped amount, and widen in steps.

## 6. Decisions for the owner

1. **Target date:** set once the Manifold-core session reports how many of the 12 blockers apply.
2. **The real-money bar** in §5: confirm or change the numbers.
3. **Meanwhile:** the 419c reloading continues until the switch, and costs 10–40 s per reload. Doing the 3-minute restart earlier on its own is still an option.
