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
| SV-1 | 419c Ollama 0.32.13 · Ornith (and any model under load) | server bug | Overnight 2026-10-08/09: 18 llama-server crashes ("CUDA error: an illegal memory access", core dump), vs 4 in the 3 days before; every one an Ornith turn in a Think Tank debate while v1.3 was also calling. Prompts were small (1.5k tokens, 32k window) | (e) server: rehearse the planned Ollama upgrade (0.35.x, OLLAMA-419C-UPGRADE-PLAN.md) and re-run the debate batch; meanwhile batch work is not run alongside live traffic | open: owner decision on the upgrade |
| OP-1 | NexusHub operations · overnight batch vs Manifold v1.3 | operations | The round-1 debate batch (22:00–01:15) made 73 of 351 v1.3 calls fail (500 after v1.3's 30 s timeout), against 24 in the 6 h before. Batch work starved a live product | Rule now: heavy batches on 419c only in a booked window (v1.3 paused, or its calls via NexusHub's queue in phase 2). Phase-2 scheduler enforces live-first automatically | open: rule in force, scheduler pending |
| SG-1 | All models · `manifold.validator` | judgement | Balanced accuracy 0.50–0.63. Most models never return `PASS` correctly and challenge almost everything | (d) a trained validator head (Ettin/ModernBERT) on labels checked by Kolibri | open |
| SG-2 | All but Kolibri · `nexushub.referee.endorse` | judgement | "Hidden blocker" rows caught 30–60% (Gemma 30%, Ornith 40%, Qwen 60%); Kolibri catches them | (d) Kolibri teacher pass v2 → retrain the Laya head | open |
| GM-1 | Gemma 4 · `greyspace.unity_code` | server (timeout) | 1 of 3 briefs unanswered within 5 min; ~6 tokens/s | Code briefs now get 10 min (2026-10-08); re-exam in the bake-off | fix in, re-exam pending |
| GS-1 | All models · `greyspace.unity_code` | exam design | Static-only scoring overrated code that doesn't compile (Laguna DamageCalc: no `using UnityEngine`) | **Compile gate live** (Unity's bundled C# compiler, real project, read-only); exam v2 briefs (about 10) requested from the Greyspace session; Play-mode checks after the official Unity CLI (Greyspace Workstream A, owner at the Mac) | open: compile gate done, briefs + Play mode pending |

## Closed

| ID | Model · use case | Cause | What fixed it | Closed by |
|---|---|---|---|---|
| LG-5 | Laguna · `manifold.supervisor_check` | judgement | Rationalised an over-cap APPROVE in the paper trial. Fixed by: forced `checks[]` + NexusHub refusing an inconsistent APPROVE; Manifold computing the order facts and giving an exact rule list (31fe5e1, 72f7da5); a reasoning-only reply is a failure | U2 exam 2026-10-08: Laguna, Ornith, Qwen3.8, Gemma 4 all 12/12, 0 wrong approvals |
| LG-6 | Laguna · `manifold.supervisor_check` | template copying | Re-used figures from an earlier check. Fixed by "judge only the call shown last, with its own figures" (Manifold) | U2 case 11 (revision) passed by all four |
| LG-3 | Laguna · `manifold.supervisor` (tool calls) | exam design | A read-only first call (`inspect_market_state` before `dispatch_paper_order`) is a valid step in Manifold's 4-turn tool loop (agenticOS.ts:565-646, Manifold session). The exam now accepts read-only first steps; a wrong action tool still fails | Re-exam 2026-10-08: tool calls 10/10 |
| LG-2 | Laguna · `manifold.supervisor` (audit) | template copying | Manifold's audit prompt uses placeholders instead of the example 98/95 (manifold-claude f9ee523, owner decision A3); the exam now flags any leftover placeholder | Re-exam 2026-10-08: audits 4/4, supervisor 96% |
| LG-1 | Laguna · `manifold.supervisor` (tool calls) | scorer bug | Reader took JSON inside an argument (`"name":"GLD"`) as the tool name. Fixed in NexusHub (`parseToolCall` order) and Manifold (manifold-claude fe8f146) | Re-exam 2026-10-08: tool calls 10/10 |
| LG-0 | Laguna · `manifold.supervisor` | format | Native `<arg_key>` tool-call form not read by Manifold | manifold-claude fe8403e; supervisor 48% → 74% |
| QW-1 | Qwen3.8 · tool calls | server bug | Ollama 0.32.13's Qwen tool-call reader returns HTTP 500 `EOF`. NexusHub calls Qwen in raw mode | Re-exam 2026-10-08: 23/23 answered, 96%. Re-check after any Ollama upgrade |

## Note on U2

All four checkers score 12/12 because Manifold now hands the checker the computed order facts, so the job is rule-applying, not arithmetic. That is the intended design: the risk gate stays the final authority. Harder cases (ambiguous missions, non-order tools) are the next U2 round.

## Current standing (supervisor, primary vs backup)

| Role | Model | Score | Gate |
|---|---|---|---|
| Primary | Qwen3.8 | 96% (latest run: 23/23 answered) | — |
| Backup | Laguna | 96% (4 s), held over two runs after the LG-1/LG-2/LG-3 fixes | Within 10 points ✓; LG-4 open |
