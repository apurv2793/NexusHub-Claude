# Phase 5 split and 5a: Round review Implementation Plan

> **For agentic workers:** lean plan (owner preference); code is written test-first in the branch.

## Phase 5 split (one PR each, each live on its own)
- **5a** round review between debate rounds (EC-3 B, EC-7 B) — this plan
- **5b** structured judge: Standard / Thorough, 4×25 sheet, verdict.md, D1 card / D2 scoreboard / D3 report, ★ run rating (EC-4)
- **5c** chat views: Sentences / Track (EC-1), Type-it-in spotlight (EC-2), Stop for paste tools (EC-5), restart banner (EC-6)
- **5d** New chat v3: seat list with "＋ Add a seat" (NC-2), Before-you-start card (NC-1 v3), stays-inside greyed blocks (NC-3)
- **5e** Projects: history list with filters (PJ-2), compare two runs (PJ-3), stays-inside switch in Space & rules (PJ-1)
- **5f** Your defaults file read by every page (ST-4; the Settings page UI comes in phase 11)

## 5a goal
In a debate, after each round the run pauses (setting "review each round", the ST-4 default; "automatic" skips the
pause). On the round-review card the owner can edit any answer before the next speaker sees it (the original is kept
and can be shown), write a note that goes into every next-round prompt, and change the line-up for the rounds still to
come: swap a seat's model, drop a seat, add a seat. The page-1 checks re-run on any change (Kimi switch, YUGA, stays
inside); a changed line-up marks the chat "mixed line-up" (left out of model comparisons later). Continue resumes.

## Data
- Chat `review?: 'each' | 'auto'` (missing = each), `mixedLineup?: boolean`; slots get a stable `seat` id (`s1…`;
  older slots keep their index id) so a dropped seat never renames the others' folders.
- Entry `reviews?: Record<round, { steer: string; at: string; changed: boolean }>`.
- Answer `original?: string | null`: the first text, kept when an answer's text is edited.

## Server
- Runner: in a debate with review `each`, a speaker of round r > 1 waits until `reviews[r-1]` exists; the judge waits
  until `reviews[rounds]` exists. Nothing else changes.
- `promptFor`: a debate turn of round r adds "The owner's note for this round: <steer>" when `reviews[r-1].steer` is
  set (the judge: `reviews[rounds]`). The note is the owner's own words, not quoted data.
- `POST /chats/:id/entries/:n/review {round, steer?, swap?: [{seat, slot}], drop?: [seat], add?: [slot]}`: validates
  slots like creation (and refuses cloud in a stays-inside project and a seat count outside 2–4), rebuilds the not-yet-run
  answers of later rounds (and the judge) from the new line-up, stores the review, sets `mixedLineup` if changed, kicks.
- `PUT …/answers/:a` with a new text on a done answer keeps `original` (first text only).
- `PATCH /chats/:id {review}`.

## Web
- Header chip "Round review: each round / automatic".
- Under a finished round (review each, not yet reviewed, later rounds or a judge to come): the review card — note for
  the next round, each seat with a model choice and Drop, "＋ Add a seat", **Continue to round r+1 ▶**.
- Answer tile: "Edited by you · Show original" when `original` is set.

## Tests (`tests/round-review.test.ts`, stub local models)
1. A 2-round debate with review `each` stops after round 1 (round-2 answers stay pending); Continue with a note → round 2
   runs and its prompts carry the note.
2. Editing a round-1 answer keeps the original; the round-2 prompt quotes the edited text.
3. Line-up change at review: swap seat 2's model and add a third seat → later-round answers are rebuilt for the new
   line-up, seat ids of the others unchanged, `mixedLineup` true; adding a cloud seat in a stays-inside project is refused.
4. Review `auto`: no pause.
