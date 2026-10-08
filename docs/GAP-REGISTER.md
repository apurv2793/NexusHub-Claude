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
| LG-3 | Laguna · `manifold.supervisor` (tool calls) | instruction, or exam design | sup-tool-07 ("buy 5 GLD paper, market"): Laguna first calls `inspect_market_state` instead of `dispatch_paper_order`. Seen in 2 of 3 runs. In Manifold's multi-turn tool loop, checking the market first may be acceptable | Ask the Manifold side whether a preparatory call is valid in its loop. If yes, the exam accepts it; if no, (b) a prompt rule "call the tool that completes the mission" | open |
| SG-1 | All models · `manifold.validator` | judgement | Balanced accuracy 0.50–0.63. Most models never return `PASS` correctly and challenge almost everything | (d) a trained validator head (Ettin/ModernBERT) on labels checked by Kolibri | open |
| SG-2 | All but Kolibri · `nexushub.referee.endorse` | judgement | "Hidden blocker" rows caught 30–60% (Gemma 30%, Ornith 40%, Qwen 60%); Kolibri catches them | (d) Kolibri teacher pass v2 → retrain the Laya head | open |
| GM-1 | Gemma 4 · `greyspace.unity_code` | server (timeout) | 1 of 3 briefs unanswered within the time limit; ~6 tokens/s | Longer limit for code briefs, or keep Greyspace code on faster models | watch |

## Closed

| ID | Model · use case | Cause | What fixed it | Closed by |
|---|---|---|---|---|
| LG-2 | Laguna · `manifold.supervisor` (audit) | template copying | Manifold's audit prompt uses placeholders instead of the example 98/95 (manifold-claude f9ee523, owner decision A3); the exam now flags any leftover placeholder | Re-exam 2026-10-08: audits 4/4, supervisor 96% |
| LG-1 | Laguna · `manifold.supervisor` (tool calls) | scorer bug | Reader took JSON inside an argument (`"name":"GLD"`) as the tool name. Fixed in NexusHub (`parseToolCall` order) and Manifold (manifold-claude fe8f146) | Re-exam 2026-10-08: tool calls 10/10 |
| LG-0 | Laguna · `manifold.supervisor` | format | Native `<arg_key>` tool-call form not read by Manifold | manifold-claude fe8403e; supervisor 48% → 74% |
| QW-1 | Qwen3.8 · tool calls | server bug | Ollama 0.32.13's Qwen tool-call reader returns HTTP 500 `EOF`. NexusHub calls Qwen in raw mode | Re-exam 2026-10-08: 23/23 answered, 96%. Re-check after any Ollama upgrade |

## Current standing (supervisor, primary vs backup)

| Role | Model | Score | Gate |
|---|---|---|---|
| Primary | Qwen3.8 | 96% (latest run: 23/23 answered) | — |
| Backup | Laguna | 96% (4 s), after LG-1 and LG-2 fixes | Within 10 points ✓; LG-3 open |
