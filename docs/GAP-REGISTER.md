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
| OP-1 | NexusHub operations · overnight batch vs Manifold v1.3 | operations | The round-1 debate batch (22:00–01:15) made 73 of 351 v1.3 calls fail (500 after v1.3's 30 s timeout), against 24 in the 6 h before. Batch work starved a live product | Rule now: heavy batches on 419c only in a booked window (v1.3 paused, or its calls via NexusHub's queue in phase 2). Phase-2 scheduler enforces live-first automatically | **scheduled** (owner, 17 Oct): week of 2 Nov — one shared 419c booking schedule (Manifold night run, training, Kolibri, exams) that jobs check before starting; after the 22 Oct Ornith decision, before the late-Nov standby (S1). Interim: freeze windows C3/C4, quiet-wait deploys, Kolibri guard |
| SG-1 | All models · `manifold.validator` | judgement (exam only) | Balanced accuracy 0.54–0.77; every miss is over-caution (challenges/blocks what should pass). But no live Manifold decision uses a model here: 31 cases test `groqClient.auditProposal` (never triggered, 0 C-suite sessions) and 9 test a PASS/BLOCK arbitration Manifold decides in code (Manifold session, 13 Oct) | First agree with Manifold what a validator model would check live, re-cut the exam, test a computed-facts line; train only then | **scheduled** (owner, 17 Oct): week of 26 Oct — planning talk with Manifold on what a live validator model would check; then owner decides train (Sat 31 Oct or 7 Nov) or close |
| SG-2 | All but Kolibri · `nexushub.referee.endorse` | judgement | "Hidden blocker" rows caught 30–60% (Gemma 30%, Ornith 40%, Qwen 60%); Kolibri catches them | (d) Kolibri teacher pass v2 → retrain the Laya head | open |
| ST-1 | All models · `manifold.strategy_generation` | exam design | The exam forces Manifold's original StrategySchema answer (`config/schemas/manifold.strategy_generation.json`, also the registry `outputSchema` fallback), but Manifold's live calls send its newer recipe format (`app/shared/contracts/recipeSchema.ts`: econFilter, regimeSwitch, econRank, and from 16 Oct carryRank — manifold-claude 6956fde). Live calls are unaffected (the caller's schema wins); exam scores say less about live work | Re-cut the exam and the stored schema to the recipe format (prompt + schema from Manifold's current code, read-only); rescore the seats | **exam rebuilt** 19 Oct (#90: 12 real factory prompts, recipe schema forced, checks R1–R4); seats' rescore pending (needs a 419c slot) |
| TR-1 | Trained referee heads · `nexushub.referee.endorse`, `nexushub.referee.point_support` | scorer design | 17 Oct candidates: the validation sets are too easy (Ettin perfect on val for any line 0.06–0.95 / 0.07–0.93; SG-2 val only 31 rows), so `score_candidates.tune` picks the lowest tied line (leans to "yes"). Neutral (mid-range) line flips the verdicts: SG-2 Ettin 41/44 → 39/44, L2 Ettin 45/47 → 47/47 | (a) tie rule = middle of the tied range; (b) validation sets built from more real cases; then judge the shadow week's raw p on real debates before any promotion | (a) **done** 19 Oct (#89, middle of the tied range); (b) + judging the shadow raw p: week of 26 Oct, before the go-live decision |

## Closed

| ID | Model · use case | Cause | What fixed it | Closed by |
|---|---|---|---|---|
| GS-1 | All models · `greyspace.unity_code` | exam design | Compile gate + behaviour gate (drafts played, 0–4) + **tests briefs** (the model's own EditMode tests run in the gate Editor against the real game code; Greyspace B1 011f32b; reference SkillTreeTests 6/6 → 4) | NexusHub #81 + Greyspace B1, 2026-10-15 |
| LG-4 | Laguna · `manifold.supervisor` (heartbeat) | format | Re-check 2026-10-13: 208 of 208 Laguna heartbeat answers since 10 Oct have every field (`abstain_reason`, numeric `confidence`, …); the two exam misses have not recurred in live traffic; forcing the shape (schema per call) stays available if it recurs | Re-check 2026-10-13 (live calls) |
| SV-1 | 419c Ollama · Ornith (qwen35moe) | server bug | Known Ollama GB10 fault (ollama#17596/#17434) in the flash-attention path on ~1–2k-token prompts, worst right after a load. Fixed by `OLLAMA_FLASH_ATTENTION=0` on 419c (owner, 2026-10-12); 7/7 probes incl. 4 cold loads in the faulty band pass; Greyspace debate that crashed twice finished | Owner + NexusHub 2026-10-12 |
| GM-1 | Gemma 4 · `greyspace.unity_code` | server (timeout) | 10-min code-brief limit (2026-10-08); re-exam 2026-10-09 04:12 answered and played 6 briefs, behaviour 4.0 | Exam 2026-10-09 |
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
