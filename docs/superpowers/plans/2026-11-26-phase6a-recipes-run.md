# Phase 6 split and 6a: Recipes run inside chats Implementation Plan

> **For agentic workers:** lean plan (owner preference); code is written test-first in the branch.

## Phase 6 split (one PR each, each live on its own)
- **6a** recipes run inside chats end to end: interpreter (stages, yes/no decisions, score conditions on arrows, loops
  with max), "▶ Run with checks" / "⚡ Run now" (RC-4), Recipe run type lists published recipes (NC-4), arrow panel:
  condition + what the next stage sees (RC-2 / RC-5 arrow part), draft test runs — this plan
- **6b** stage prompt editor: blank chips, "Draft it for me" (local), ✓ Check refuses unknown blanks, live preview;
  canvas block opens the same editor (RC-1, RC-5)
- **6c** track record: stats card, version chips, run list, compare versions (RC-3)

## 6a design
- A recipe chat (`mode: 'recipe'`, `recipe: { id, title, label, body }`) keeps a snapshot of the published version
  (or the draft, for a test run), so later edits never change a running chat. `run.json` records recipe + version.
- Seats: one per runnable stage (AI, merge, decision, You; notes skipped; tool stages refused for now). A decision
  stage without an AI, and a You stage, are the owner's turns (slot kind `you`: NexusHub shows the prompt, you write
  the answer). Seats come from the launcher (▶ Run with checks, changeable) or from the recipe (⚡ Run now: Kimi off →
  refused; a stage model no machine serves → refused; stays-inside check before anything starts).
- A question starts with the first stage only. When a turn finishes, the next ones are worked out from the answers so
  far (`shared/recipeRun.ts nextSpots`): a decision follows its yes / no arrow (first word of the answer); an arrow
  with a condition (`score ≥ N` / `score < N`) needs a "Score: N" line in the answer; a loop (send back) is taken
  while it is under its max rounds (and its condition holds; a loop with no condition repeats up to its max, and
  ✓ Check warns about that); other arrows are followed in order. No score / no yes-no → the run waits with a note;
  ✎ Fix capture on that answer moves it on. At most 40 turns per question.
- Prompts: the stage's prompt template (6b edits it; until then a default from name, role, "gets", "hands on") with
  blanks {question} {brief} {previous} {opponent} {summary} {steer} {lessons}; {previous} follows the arrow's "sees"
  (full / summary / none; default the chat's setting); a stage whose arrows test a score is asked to end with
  "Score: N"; a decision is asked for yes / no first. {steer} and {lessons} are empty until their phases.

## Tests (`tests/recipe-run.test.ts`)
1. Unit: linear; score loop (70 → back to Draft → 85 → Decide); loop stops at max; decision yes / no; missing score
   waits.
2. API: a draft recipe (Draft local stub → Review local stub → Decide You) test-run in a chat with seats given: loop
   once, then Decide waits for you; the Review prompt asks for a score; run folder has the recipe.
3. Run now from the recipe: a Claude + You recipe gets its seats from the recipe; a Kimi stage is refused; an
   unpublished recipe is refused without `draft`.
