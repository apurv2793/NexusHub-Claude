# Phase 6b: Stage prompt editor Implementation Plan

> **For agentic workers:** lean plan (owner preference); code is written test-first in the branch.

## Goal (RC-1, RC-5; spec 5.4, sheets 39–44)
- One prompt box per stage (AI, merge, decision, You; not notes or tool steps) in the stage editor. The Stages card
  and the Canvas side panel use the same editor, so a canvas block opens it too.
- Clickable blank chips `{question} {brief} {previous} {opponent} {summary} {steer} {lessons}` insert at the cursor;
  each chip says what NexusHub puts there. Empty prompt = NexusHub's default (shown as the placeholder; "✎ Start from
  the default" copies it in; "Use the default" empties it).
- "✦ Draft it for me": the local brain model drafts the prompt from the stage (name, role, gets, hands on, rule) and
  the blank list; it waits its turn in the machine's line, is refused in quiet hours, never saves; ↶ undoes it.
- ✓ Check: an unknown blank is ✗ (blocks Publish) with fix ▸ to the prompt; `{steer}` / `{lessons}` ⚠ "stay empty
  for now".
- Live "What the model sees": the prompt filled the way a run fills it (sample question from the Test run box, or ‹…›
  stand-ins), then the answer-layout lines NexusHub adds (decision yes/no rule, "Score: N"), marked as added.

## Shared (`shared/recipes.ts`)
`BLANKS` (name → meaning), `unknownBlanks`, `hasPrompt`, `defaultPrompt`, `fillPrompt` (fills only blanks the prompt
uses), `answerLayout`. `shared/prompts.ts` recipe turns use them, so the preview and a run build prompts one way.

## Server
`POST /api/v1/recipes/draft-prompt {recipe, stage}` → `{prompt, by, unknown}`; non-thinking mode, thinking text and
code fences stripped, capped at 4000.

## Tests (`tests/recipe-prompts.test.ts`)
Unknown blanks (incl. `{constructor}`) ✗ in Check (shared and server); fill calls only used blanks; layout lines;
draft endpoint (fences, unknown named, bad stage 400, thinking stripped, cut-off thinking 502, nothing saved); a run
sends the stage's own prompt filled plus "Score: N".
