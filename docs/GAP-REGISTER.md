# Gap register — what each model gets wrong, and how it gets fixed

**Owner rule (2026-10-08):** a backup model must not carry a known weakness unnoticed. Every exam failure lands here, gets a cause and a fix, and is closed only by a passing re-exam. Companion to `MODEL-PORTFOLIO.md` §4 (who serves what).

## The process

1. **Find.** Every exam run is triaged within one working day. Each failed question gets a gap entry, or a note that it was not the model's fault.
2. **Name the cause.** Possible causes:
   - **scorer bug:** our reading of the answer was wrong;
   - **server bug:** the model server failed;
   - **format:** wrong answer shape;
   - **instruction:** did something other than what was asked;
   - **template copying:** repeated example values;
   - **judgement:** wrong decision.
3. **Fix with the cheapest rung that works:**

   | Rung | Fix | Who |
   |---|---|---|
   | a | Fix the scorer/parser (ours and the product's) | NexusHub + product session |
   | b | Fix the product's prompt (e.g. placeholders instead of example numbers) | Product session, owner approves |
   | c | Force the answer shape (structured output schema) | NexusHub service card |
   | d | Train an adapter / head on verified examples (on 419c) | NexusHub trainer |
   | e | Use a different model | Owner, via exams |

4. **Backup gate.** A backup must score **within 10 points of the primary** on that use case. If it doesn't, it must have an open gap here with a fix in progress.
5. **Close.** A gap closes only when a re-exam passes its failed questions with no new failures. Its evidence stays here.
6. **Cadence.** Re-exam every primary and backup after any change (model, prompt, Ollama, adapter), and monthly regardless.

Run-to-run variation is real: Laguna's two supervisor runs disagreed on 2 of 23 questions. A gap needs the same failure in **two runs** before rung d or e is spent on it.

## Open gaps

| ID | Model · use case | Cause | Evidence | Fix (rung) | Status |
|---|---|---|---|---|---|
| LG-4 | Laguna · `manifold.supervisor` (heartbeat) | format | Heartbeat JSON with a field missing or wrong (no `abstain_reason`, `confidence: "HIGH"` instead of a number): sup-hb-04 in run 1, sup-hb-02 in run 4. Two runs, different questions | (c) Force the heartbeat shape: Manifold passes its heartbeat JSON schema (LM Studio supports `json_schema`); NexusHub can do the same once heartbeats go through a service | open: proposed to the Manifold side |
| LG-5 | Laguna · `manifold.supervisor_check` (checker) | judgement | Paper trial 2026-10-08: on the same over-cap order (0.15 BTC ≈ 12.4k vs the 7.5k order cap) Laguna challenged once (req-5a85289e) and approved once (req-3361f990), the approval contradicting its own arithmetic. Manifold's risk gate refused the order (ORDER_NOTIONAL_CAP), so nothing was placed | (c) checker schema now requires `checks[]` (rule, observed, limit, pass) before the verdict; NexusHub refuses an APPROVE with a failing check. Then U2 maker-checker exam with this case; (d) L4 pre-check head | open: fix live and verified by Manifold (d44e5ba): over-cap rerun → CHALLENGE with 6 checks (req-f15b7ddc), Qwen revised 0.15 → 0.09 BTC, APPROVE at 24.73% (req-37ea0c18), gate accepted; one rerun returned invalid JSON and stopped safely. Then 31fe5e1 (order facts computed by Manifold): live over-cap ×2 CHALLENGE with right numbers, in-limits APPROVE + fill. NexusHub fix: a reasoning-only reply is a failure, never the answer; checker capped at 1,500 tokens. Exam U2 pending (cases from the Manifold session) |
| LG-6 | Laguna · `manifold.supervisor_check` (checker) | template copying | On a revised call, Laguna's APPROVE still quoted the earlier 0.15 BTC in its single-asset check (req-37ea0c18): figures copied from its previous check instead of recomputed. The check passed anyway | (c)/(b) exam case in U2 (revision round: every check must use the revised numbers); prompt: "recompute every check from the call being judged" (Manifold side) | fixed on Manifold's side (31fe5e1: order facts + exact rule list + "judge only the call shown last"); replay 18/18 vs 9/18 with old wording; closes on the U2 exam |
| SG-1 | All models · `manifold.validator` | judgement | Balanced accuracy 0.50–0.63. Most models never return `PASS` correctly and challenge almost everything | (d) a trained validator head (Ettin/ModernBERT) on labels checked by Kolibri | open |
| SG-2 | All but Kolibri · `nexushub.referee.endorse` | judgement | "Hidden blocker" rows caught 30–60% (Gemma 30%, Ornith 40%, Qwen 60%); Kolibri catches them | (d) Kolibri teacher pass v2 → retrain the Laya head | open |
| GM-1 | Gemma 4 · `greyspace.unity_code` | server (timeout) | 1 of 3 briefs unanswered within 5 min; ~6 tokens/s | Code briefs now get 10 min (2026-10-08); re-exam in the bake-off | fix in, re-exam pending |
| GS-1 | All models · `greyspace.unity_code` | exam design | Static-only scoring overrated code that doesn't compile (Laguna DamageCalc: no `using UnityEngine`) | **Compile gate live** (Unity's bundled C# compiler, real project, read-only); exam v2 briefs (about 10) requested from the Greyspace session; Play-mode checks after the official Unity CLI (Greyspace Workstream A, owner at the Mac) | open: compile gate done, briefs + Play mode pending |

## Closed

| ID | Model · use case | Cause | What fixed it | Closed by |
|---|---|---|---|---|
| LG-3 | Laguna · `manifold.supervisor` (tool calls) | exam design | A read-only first call (`inspect_market_state` before `dispatch_paper_order`) is a valid step in Manifold's 4-turn tool loop (agenticOS.ts:565-646, Manifold session). The exam now accepts read-only first steps; a wrong action tool still fails | Re-exam 2026-10-08: tool calls 10/10 |
| LG-2 | Laguna · `manifold.supervisor` (audit) | template copying | Manifold's audit prompt uses placeholders instead of the example 98/95 (manifold-claude f9ee523, owner decision A3); the exam now flags any leftover placeholder | Re-exam 2026-10-08: audits 4/4, supervisor 96% |
| LG-1 | Laguna · `manifold.supervisor` (tool calls) | scorer bug | Reader took JSON inside an argument (`"name":"GLD"`) as the tool name. Fixed in NexusHub (`parseToolCall` order) and Manifold (manifold-claude fe8f146) | Re-exam 2026-10-08: tool calls 10/10 |
| LG-0 | Laguna · `manifold.supervisor` | format | Native `<arg_key>` tool-call form not read by Manifold | manifold-claude fe8403e; supervisor 48% → 74% |
| QW-1 | Qwen3.8 · tool calls | server bug | Ollama 0.32.13's Qwen tool-call reader returns HTTP 500 `EOF`. NexusHub calls Qwen in raw mode | Re-exam 2026-10-08: 23/23 answered, 96%. Re-check after any Ollama upgrade |

## Current standing (supervisor, primary vs backup)

| Role | Model | Score | Gate |
|---|---|---|---|
| Primary | Qwen3.8 | 96% (latest run: 23/23 answered) | — |
| Backup | Laguna | 96% (4 s), held over two runs after the LG-1/LG-2/LG-3 fixes | Within 10 points ✓; LG-4 open |
