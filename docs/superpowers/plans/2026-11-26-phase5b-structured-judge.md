# Phase 5b: Structured judge and ★ run rating Implementation Plan

> **For agentic workers:** lean plan (owner preference); code is written test-first in the branch.

## Goal (EC-4, owner 24 Nov)
Every judged debate is evaluated at **Standard** or **Thorough** (chosen per chat, changeable between rounds; Light
dropped). One scoring sheet: four criteria × 25 = 100 (answers the question · evidence · reasoning · handles the other
side), sign-off line 70. Standard: a short score per side after each round from round 2 on, plus the end verdict.
Thorough: points per criterion after every round, plus the end verdict. Delivery: D1 scores on the round-review card and
a verdict card (both levels), D2 scoreboard panel (Thorough), D3 written report `qNN/verdict.md` in the run folder
(always). A judge reply that does not fit the sheet is shown as text and flagged, never scored by guessing. The owner
closes each question with a 1–5 ★ run rating.

**Out of scope (later):** early stop on a wide lead (Thorough), the owner as judge with a form, judging Ask-all
comparisons (they have no judge seat today), "what each model did well / badly" in the report.

## Data
- Chat `judging?: 'standard' | 'thorough'` (missing = standard); set at creation and by `PATCH /chats/:id {judging}`.
- Round scores are turns of the judge seat: answers with role `Score`, round r, placed after round r's speakers.
  Standard: rounds 2…R-1; Thorough: rounds 1…R-1 (the end verdict scores the last round). They run, queue, meter and
  land in the run folder like any turn (`seats/judge/qNN-rR-score-<tool>.*`).
- Entry `rating?: 1…5 | null` via `PUT /chats/:id/entries/:n/rating {rating}`; written to `run.json` (`ratings`).
- Scores are read from the text when shown (`shared/judging.ts readScores`), so the owner can override a score by
  editing the judge's answer (the original is kept, phase 5a).

## Shared
- `shared/judging.ts`: `CRITERIA`, `SIGN_OFF = 70`, `scoredRounds(level, rounds)`, `sheetFor(level, roles, verdict)`
  (the format the judge must answer in) and `readScores(text, roles, verdict) → { winner?, sides, why } | null`
  (each side's line: four numbers 0–25 → total is their sum; or one total 0–100; verdict needs `Winner: <side|Draw>`).
- `shared/prompts.ts`: Score and Judge prompts quote only the speakers (never other scores) and end with the sheet;
  debaters never see Score turns.

## Server
- `debateSpots` inserts Score spots; the round-review line-up rebuild keeps working through it.
- `PATCH judging` re-plans the Score turns not yet started (adds or removes them); started ones stay.
- Runner: Score turns need no review gate (they come before the round's review).
- `runs.ts`: `qNN/verdict.md` when the judge is done (winner, totals, sheet table, round by round, why, rating,
  judge model and tokens; malformed → "did not fit the scoring sheet" + the text); `ratings` in `run.json`.

## Web
- Header chip "Judging: Standard / Thorough" (debates with a judge).
- Score and Judge tiles show the parsed sheet (D1); malformed → "⚑ didn't fit the scoring sheet, shown as written".
- Round-review card shows that round's score line.
- Thorough: "▦ Scoreboard" fold-out under the question (rounds × sides, criterion points).
- ★ rating row under every finished question.

## Tests (`tests/judging.test.ts` + unit)
1. Parser: criteria line, total-only line, Winner/Draw, out-of-range and missing side → null.
2. Standard 3-round debate (review auto): one Score turn (round 2) before round 3; Thorough: rounds 1 and 2; Score
   prompts carry the sheet; debaters' prompts never quote a score.
3. `PATCH judging` mid-run adds the not-yet-reached Score turns and keeps started ones; bad value → 400.
4. verdict.md written with winner and totals; malformed judge text → flagged report.
5. Rating 1–5 stored and in run.json; 0 / 6 → 400.
