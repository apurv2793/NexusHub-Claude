# Plan — Manifold v1.3 and the Claude edition side by side

**Status:** 2026-10-08. **There is no switchover.** The owner decided that v1.3 and the Claude edition (v1.4) both run permanently, side by side (relayed by the Manifold-core session). This file replaces the earlier switchover draft.

## 1. The two Manifolds

| | v1.3 | Claude edition (v1.4) |
|---|---|---|
| Runs as | `com.manifold.server.v1.3`, port 3004, `~/manifold_core_v1.3` | `com.claude-edition.manifold.server`, port 3310, `~/work/manifold-claude`, data in `~/manifold-claude-data` |
| Code owner | Owner's install (no session changes it) | Manifold-core codebase review session |
| Models | **419c directly** (`/api/generate`): Ornith + `qwen3.8:27b`, about one call a minute; Groq (capped) | **Through NexusHub only** (`manifold.strategy_generation`; no 419c endpoint configured) |
| Money | Paper | Paper; real money only after consistent paper profit (§3) |
| Autonomous heartbeat council | On (`AUTONOMOUS_MODE=true`) | Off |

## 2. Release blockers (the 12 P0 items) — manifold-claude, 2026-10-08

Status as reported by the Manifold-core session. A3 and B3 were fixed in manifold-claude e54e594, which is deployed; the full test kit passes (2006/2010, 0 regressions).

| Item | Status | Evidence (from the Manifold session) |
|---|---|---|
| A1 deny-by-default auth | already fixed | `app.use('/api', operatorAuth)`; kit T01-002, T13-089; endpoint script expects 401/403 |
| A2 LLM raw-SQL tool | does not apply | No SQL tool; `executeRawSql` is used only by the health ping |
| A3 tool-argument validation + logging | **fixed** e54e594 | `app/core/ai/toolGuard.ts` in all three engines; refused calls get `UNAVAILABLE`; every call is audit-logged with its caller; `scripts/test_tool_guard.ts` in CI |
| A4 default operator secret | already fixed | No default; leaked keys and keys under 32 characters refused at boot (`config.ts`) |
| A7 host check | already fixed | Exact allow-list from `MANIFOLD_ALLOWED_HOSTS` |
| B1 constant/random analytics | already fixed | macro-pulse returns 410; HRP retired; no `Math.random`; unmeasured values are null/UNAVAILABLE |
| B2 synthetic OHLCV | already fixed | No random bar generator; kit T99-016 |
| B3 fills on non-real prices | **fixed** e54e594 | Fills only from the order-book simulator on a live book; stale quote (> 2 s) refused; `priceAtCheck` stored server-side on every order |
| C1 order saved before checks | does not apply | OMS order: kill switch → risk gate → config hash → write-ahead log → broker; unbooked fills halt the sleeve |
| C2 pre-trade risk gate | already fixed | One order path for HTTP, AI and strategies; kit T07-119, T08-004 |
| D1 swallowed DuckDB errors | already fixed | `db.ts:583` throws `STORE_READ_FAILED` |
| F1 clean boot | covered | Sandbox boot T99-107; corrupt database fails closed T15-115; boots without Gemini/Ollama |

NexusHub has not re-verified these independently. The evidence is the Manifold session's kit and file references.

## 3. Paper first, then real money (owner rule)

Real money is a separate, later decision. Suggested bar, for the owner to confirm:
- At least **8 weeks** of paper trading, net of modelled fees and slippage.
- Positive in at least 6 of those 8 weeks.
- Maximum drawdown inside the risk envelope.
- No fills on non-real prices (B3).
- Every order has its lot and ledger entries.

Then start small, with a capped amount, and widen in steps.

## 4. What side-by-side means for 419c

- **v1.3 stays a direct 419c caller for good.** NexusHub cannot queue it, so it shares the residents (Ornith, Qwen3.8) on its own schedule. This fits the decided fleet: same model names, one Qwen copy.
- **Heavy windows** (Kolibri, training that unloads models) still need v1.3 paused or its calls tolerated. That stays an owner-approved step per window until v1.3 calls go through NexusHub (phase 2 item, owner-approved 2026-10-08; it needs a change to v1.3's install).
- **The "keep models loaded" restart** (`OLLAMA_KEEP_ALIVE=-1` on 419c) no longer has a switchover to ride on. It needs its own short v1.3 pause (about 3 minutes):
  1. Pause v1.3.
  2. Restart Ollama.
  3. Check that the residents load and stay loaded, with memory headroom of at least 15 GB.
  4. Resume v1.3.
  5. Check that v1.3's next calls return 200.

## 5. Decisions for the owner

1. **When to do the 3-minute keep-loaded restart** (§4). Until then, 419c keeps reloading models, at 10–40 s each.
2. **The real-money bar** in §3: confirm or change the numbers.
3. **v1.3 through NexusHub** (phase 2): whether and when to change v1.3's install so NexusHub can queue its calls.
