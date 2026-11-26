# Phase 6c: Recipe track record Implementation Plan

> **For agentic workers:** lean plan (owner preference); code is written test-first in the branch.

## Goal (RC-3; spec 5.4)
- "📈 Track record" view on a saved recipe (also ⋯ → Track record): runs are the chats that ran the recipe, each with
  the version it started with (a draft test run is marked 🧪).
- Version chips (All versions, v1, v1.2 draft · test, v2 …) pick what the stats card shows: runs, your ★ average
  (of rated runs), AI score average (last "Score: N" in the question, or the judge's), tokens per run (only runs where
  every turn was measured, "x of y runs measured"), time per run, flags counted (stopped turn, skipped seat, restart,
  mixed line-up).
- "▸ Runs (N)" one click away: date, version, question, ★, score, tokens, flags; a click opens the chat.
- "⇄ Compare versions": pick two chips → side by side, the better number shaded only when both have one.
- Old engine runs stay under ⋯ → Older runs.

## Shared / server
`shared/trackRecord.ts`: `trackRuns(chats, recipeId)` (on top of `runRows`), `versionsOf`, `versionStats`,
`compareVersions` and text helpers. `GET /api/v1/workspace/recipes/:id/track` → `{ runs }`.

## Also in this PR
`stripThinking` drops a `<think>` block cut off by the word limit (everywhere local replies are read); run summaries
ask for non-thinking (the leak seen in 6b SIT).

## Tests (`tests/recipe-track.test.ts`, `validation-fixes`, `context`)
Versions and test marks, last score; stats (★ avg, score avg, tokens only fully measured, flags); compare shading;
API lists one recipe's runs only; cut-off thinking stripped.
