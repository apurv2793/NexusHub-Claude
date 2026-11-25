# NexusHub multi-model runs: consolidated design

**Date:** 26 Nov 2026 · **Status:** all ten pages signed off (24–26 Nov); **approved by the owner 26 Nov**, with one change: Kimi becomes owner-driven (D-7).
**Build:** frozen until the owner approves this document and the build plan that follows it.

**Sources (this document summarises them; they win on detail):**
- Decisions log: `design-review/DECISIONS.md` (every decision with its ID, date and sheet)
- Coverage tracker: `design-review/COVERAGE.md` (every page × aspect, AP-01…AP-60)
- Mockups: `design-review/mockups/` sheets 01–68 (sheet numbers below refer to these)
- Baseline: `2026-11-24-page-by-page-plan.md`, `2026-11-24-solution-plan-v3.md` (build steps 0–7 referenced as "plan step N"),
  `2026-11-24-orchestration-memory-prompts-tokens-plan.md`, `docs/REQUIREMENTS-TRACE-2026-11-23.md`, `docs/TERMS-NOTES.md`
- Model trial: `design-review/MODEL-TRIAL-inkling-vs-laguna.md`

## 1. Goal

Let the owner run one question through several AIs at once (cloud and local, including tools the owner drives by
hand), see every turn as it happens, judge and compare the results, learn from them, and reuse what works as recipes,
without breaking the owner's standing rules on privacy, terms, cost and machine safety.

## 2. Standing rules the design must keep (never changeable from the UI)

1. **Stays inside NexusHub:** Manifold work never leaves the owner's machines (locked); any other project may switch it on.
2. **Owner-driven tools:** Qwen Code (Alibaba Token Plan), Antigravity and Kimi Code (D-7) are typed for the owner; the
   owner presses Enter and Ctrl-C. NexusHub never starts them, never presses keys in them. Only Claude Code is run by NexusHub.
3. **Kimi** is off unless switched on for a chat. Gemini CLI is not used.
4. **Machines:** 24 GB memory floor; quiet hours 04:30–07:45 and 18:10–18:45 UAE; one chat turn at a time per
   machine; training only on 419c; YUGA models never touched or offered.
5. **Downloads** of models only with the owner's OK per model.
6. **Honesty:** nothing measured is invented; unmeasured shows "—"; estimates are labelled ("attributed by time").
7. **Answers are data:** model output is quoted, never followed as instructions.
8. **Deletes** go to Trash; nothing is hard-deleted by NexusHub. Keys are files only, stored hashed.
9. **Local-only helpers:** drafts, summaries, lesson drafts and the ⌘/ helper always use a local model, never cloud.

The UI shows these greyed (Settings › Guardrails, Your defaults › Rules); they change only in a Claude session.

## 3. Words used in this design

| Word | Meaning |
|---|---|
| Chat | One conversation in a project; owns its runs (D-1) |
| Run | One execution of a question through a line-up (single, debate, recipe); leaves a run folder |
| Seat | One AI with a role in a run (e.g. "Qwen · Against"); the same tool may sit twice (NC-2) |
| Turn | One seat answering once; a debate has rounds of turns |
| Paste tool | A seat the owner drives (Qwen, Antigravity, Kimi): NexusHub types, owner presses Enter |
| Round review | Pause after each round to edit answers and add a steer note (EC-3) |
| Recipe | A saved chain of stages (with optional branches and loops) that drives chats |
| Lesson | One short owner-approved line about a model or recipe (PJ-5) |
| NexusHub's share | Tokens NexusHub itself sent; never claimed as the whole plan usage |

## 4. Files and folders (no new database)

```
data/runs/<chat-id>/
  run.json                 manifest: seats, roles, levels, recipe + version, flags, lessons used
  brief.md
  q01/
    question.md
    seats/<tool>/rN-<role>.prompt.md   .answer.md   .meta.json   (tokens: measured / attributed / null)
    digest-rN.md           round summary (local model, labelled)
    verdict.md             judge output: winner, 0–100, 4×25 sheet, why, ★ rating
  kept.md
data/archive/<project>/<run-id>.<max-compression archive>  + summary line kept outside the archive (PJ-4, RC-3)
data/memory/models/<model>.md       one lesson per line: text · date · source run · fingerprint · in-prompts on/off
data/memory/templates/<recipe>.md   same for recipes
recipes/<recipe>/vN.json            stages, seats, prompts with blanks, context rule, branches, loop limits
defaults file (one)                 Your defaults (ST-4); read by every page
theme file (one)                    themes, module variants, layout presets, custom themes (VS-1, ST-3)
docs/TERMS-NOTES.md                 terms per tool, read by the Terms page (ST-1)
```

Every answer file uses one layout: **Answer · Key points · Confidence · Assumptions** (D-3). Qwen's own session log is
read only as a backup when no answer file appears.

## 5. Pages

### 5.1 New chat (page 1) · sheets 06, 11, 68
- Step 1 picks tools; step 2 is a **seat list** (model + role per seat, "＋ Add a seat", same tool twice allowed) (NC-2).
- Step 3: question + **Before you start** card above Start (NC-1, v3): privacy tier, Enters owed, tokens (NexusHub's
  share, estimate from past runs), notes on new models, and this chat's choices: View (Sentences / Track), Judging
  (Standard / Thorough), Round review (each round / automatic), paste-tool prompts (review first / automatic after a
  Ready check), lessons in prompts, local turns that may wait in a machine's line. Defaults from ST-4; changes here
  affect this chat only.
- In a stays-inside chat, cloud blocks stay visible, greyed, labelled, with one line above (NC-3).
- **Ask all** takes any number of AIs from 3 up (D-8, 26 Nov).
- Recipes through two doors: pick a published recipe in the launcher, or "▶ Run with checks" on the recipe (NC-4, RC-4).

### 5.2 Existing chat (page 2) · sheets 22–32
- **Views:** Sentences (one plain line per tile) and Track (run track across the top); switch in the card and header;
  last choice becomes the default (EC-1).
- **Your turn:** "⤓ Type it in" opens a **spotlight** (page dims, terminal centred, one line of instruction, Enters
  counted down; lifts when the answer file arrives or on Esc) (EC-2).
- **Round review card:** edit any answer (original kept), note for the next round (`{steer}`), Continue; automatic mode
  shows it without waiting (EC-3). Seats may change here between rounds: swap, add, drop; page-1 checks re-run; run marked
  "mixed line-up" and left out of model comparisons; recipe runs marked "changed from recipe" (EC-7).
- **Judging:** Standard or Thorough, chosen per chat; one 4×25 scoring sheet; feedback: card (Standard), card +
  scoreboard (Thorough), written report in the run folder always (EC-4). Owner gives a ★ rating.
- **Stop:** NexusHub stops waiting at once ("stopped by you", late answer ignored); for paste tools the spotlight asks
  the owner to press Ctrl-C; the stopped turn appears on the round review card with Redo / Skip this seat (EC-5).
- **After an unplanned restart:** one banner, one line per affected seat, nothing re-runs without a click (EC-6).

### 5.3 Projects (page 3) · sheets 33–38
- Stays-inside switch lives in the project's Space & rules; locked on for Manifold (PJ-1).
- **History:** list with filters (type, rating, thread, Show archived), newest first, flags and tokens on each line,
  Open files (PJ-2).
- **Compare:** tick two runs → side by side, better value shaded, "Only rows that differ"; works across products
  (PR-3 follow-on) and shows "lessons in prompt" for the with/without test (PJ-3).
- **Old runs:** after 180 days, ask with Confirm (at most weekly) to **archive with maximum compression** (not Trash);
  ★ runs and runs behind an approved lesson are skipped; archived runs stay in history and unpack on open; archives are
  never auto-deleted; real space saving measured at build (PJ-4).
- **Lessons (D-4 closed):** raw material (ratings, verdicts, stops, edits, experiment results) → local draft →
  owner Keep / Edit / Bin → stored with date, source and fingerprint → always on the launcher card; per-lesson
  "add to prompts" switch, default off; model version change → "check again", out of prompts until re-approved; each run
  records lessons used; "not helping?" flag after 5+ runs with no gain (PJ-5).

### 5.4 Recipes (page 4) · sheets 39–44
- **Stage prompt:** one box with clickable blank chips (`{question} {brief} {previous} {opponent} {summary} {steer}
  {lessons}`); write it or press "Draft it for me" (local); ✓ Check refuses unknown blanks; live "what the model sees"
  preview; the answer-layout block is added by NexusHub (RC-1).
- **Context rule** per stage (and per debate round): full / summary / none; summaries local and labelled (RC-2).
- **Track record:** stats card (runs, ★ avg, judge avg, tokens per measured run with "x of y measured", flags) with
  version chips; run list one click away; compare versions (RC-3).
- **Run:** "▶ Run with checks" (launcher pre-filled) and "⚡ Run now" (question only); Run now still runs the
  stays-inside check before anything starts (RC-4).
- **Canvas** stays as a second view of the same recipe file: block → same prompt editor; arrow → context rule + branch
  condition; ☁ marks; loops allowed with a max repeat count. "✦ Describe it" drafts locally in stays-inside projects (RC-5).

### 5.5 Products (page 5) · sheets 45–48
- Product badge "🔒 Stays inside NexusHub" + 🔒 on its projects (PR-1). Only Manifold locked (PR-2).
- **Greyspace** becomes paused, read-only (projects, runs and the stale Unity exam kept, exam marked "stale, not run",
  Resume available); **Ashbound** is a new product with the Ashbound engine code exam (PR-3).

### 5.6 Models (page 6) · sheets 49–52
- **Trial lane** on the Wall: candidate beside the model it would replace, exam scores side by side; Promote asks
  "for which job?"; jobs where it scores lower are blocked; Confirm required; exams queue only after the owner approves
  the download (MD-1). New job in the use-case map: **drafter / summariser** (local).
- **Thinking level:** each level is its own registry row (e.g. Inkling · high / · medium), scored separately; each job
  picks model + level; the level is sent with each call and recorded on the run (MD-2). This unblocks the planned
  Inkling "medium" exam run.
- Antigravity's Claude / GPT-OSS models listed under the Antigravity tile; seats read "Antigravity · <model>" (MD-3).

### 5.7 Machines (page 7) · sheets 53–55
- **One chat turn at a time per machine**; everything else lines up in a visible queue, first come first served,
  "Move to front" for the owner, never interrupting a running turn; the floor and quiet hours can still park the head of
  the line (MC-2).
- Parked line on the machine card (count, reason, "Which chat?"); quiet-hour parks also on the 24 h schedule; memory
  waits on the card only (MC-1). Chat tiles show "waiting: … then Nth in line". Finish times are not predicted ("—").

### 5.8 Home (page 8) · sheets 56–59
- **Usage:** bar per tool, today, NexusHub's share; solid = measured, striped = attributed by time, "—" = not
  measurable (HM-1).
- **Waiting paste turn:** its Living Core branch pulses + a Needs-you item with Open (jumps to the spotlight) (HM-2).
- **Needs you:** "⛔ Stopping a run" first (longest waiting first), "☕ When you have time" below; chips All / Chats /
  Projects / Models with counts and ⛔ marks; default All; parked turns not listed (HM-3).

### 5.9 Settings (page 9) · sheets 60–64
- **Terms:** one dated card per tool from `docs/TERMS-NOTES.md`; open items (Kimi) highlighted (ST-1).
- **Memory:** Drafts / Library (filters, switches, ⚑ flags) / Check again (ST-2).
- **Appearance:** theme cards (Holo, Daylight, Paper, Studio), module style, layout preset per page, "Customise…"
  editor starting from a made theme with live preview and a readability check; tool colours fixed (ST-3, VS-1).
- **Your defaults:** one page grouped Chats / Recipes / Projects / Lessons / Home / Rules; CHANGED marks; Reset per row
  and Reset all; defaults apply to new items only (ST-4).
- **Notifications:** "stopping a run" may alert outside the app (on); "when you have time" stays in the app (off); no
  alerts in quiet hours unless a run is stopped. **Trash, archives & backups** gains the archive list.

### 5.10 Frame & guides (page 10) · sheets 65–67, 08
- **Something needs you, from any page:** badge on the Home rail icon + "⛔ N waiting for you" counter top-right
  (shown only when N > 0); N = Home's "Stopping a run" count; 1 item → straight there, more → short list (FG-1).
- **Guides:** "? Guide (list)" and "✦ Show me" on every page; both use the same steps, which stay the journey tests
  (FG-2). The 122 existing steps are rewritten for the new flows.
- **Helper (B + D + F), no character:** ghost walkthrough for Show me (points, never clicks; rewind; "let me do it");
  Synapse threads that link related parts of a page with a one-line narration; ambient edge glow + one-line nudge only
  for stopping items, following the quiet-hours rule; ⌘/ ask anything, answered by a local model with its source.

## 6. Backend units (one job each)

| Unit | Job | Used by | Plan step |
|---|---|---|---|
| Run folders | `data/runs/`, `run.json`, seat folders, `meta.json`, migration | all | 2 |
| Turn runner | Turn states, rounds, review pauses, stops, restart recovery | p2, p4, p7 | 4 |
| Machine queue | One turn at a time per machine, order, Move to front, floor + quiet-hour parking | p7, p2, p8 | 4 |
| Paste-tool bridge | Write prompt files, type command, wait for answer file, never press keys (exists: terminals.ts) | p2 | 1 (built) |
| Answer pickup | Answer file in the one layout; Qwen log as backup; answers quoted as data | p2 | 1 (built) |
| Prompt templates | Fill blanks once, refuse unknown, size limits (`shared/prompts.ts`) | p4, p2 | 6a |
| Context + summariser | full / summary / none per stage and round; local summaries, labelled | p4, p2 | 5 |
| Judge | Standard / Thorough framework, 4×25 sheet, fixed output fields, malformed reply shown as text | p2 | 6a |
| Metering | Tokens: measured / attributed by time / null, per seat and per tool | p1, p2, p8 | 3 |
| Recipe interpreter | Stages, branches, loops with max, runs inside chats | p4 | 6b |
| Memory service | Drafts, approve, store, switches, fingerprints, check again, with/without stats | p3, p9 | 7 |
| Archive service | Weekly check, Confirm, pack / unpack, summary line outside | p3, p9 | new |
| Model registry | Rows per thinking level, trials, exam queue after download OK, promote gates, job map | p6 | new |
| Needs-you feed | Items with "stops a run" flag + area; badge, counter, Home, nudges | p8, p10 | new |
| Guides as data | Steps used by the list, the ghost walkthrough and the journey tests | p10 | new |
| Defaults + theme files | Read by every page; per-chat override | p9 | new |

## 7. Errors and edge cases

- **Restart mid-turn:** no turn runs twice; banner lists each seat; paste tools need "⤓ Type it in" again; cloud turns
  offer "↻ Redo" (uses quota).
- **Stop:** turn marked "stopped by you"; a late answer file is ignored.
- **No answer file:** Qwen log backup; otherwise the turn waits with Stop available; nothing is invented.
- **Judge reply malformed:** shown as text, flagged, never scored silently.
- **Memory short / quiet hours:** the head of the machine line parks with a reason; the chat tile says why.
- **Stays-inside clash:** refused before anything runs (launcher, Run now, seat swap on the review card).
- **Model version change:** its lessons leave prompts until re-approved.

## 8. Testing

- All tests offline (no real model, Laya or Kimi calls); real server on a temp database; `npm run lint`,
  `npm --prefix web run lint`, build (main only), `npm test` before every commit.
- Each page's "Tests" box in its full-view sheet is the starting list; key ones: never two turns at once on a machine;
  unknown blank blocks publish; unapproved lesson never in a prompt; stays-inside refused before start; archive pack →
  unpack identical; standing rules refused by the server; unmeasured shows "—", never 0.
- Journey tests come from the rewritten guide steps (FG-2).
- Owner test still to run: **step 1b** on the real Qwen and Antigravity (AP-24, AP-59).

## 9. Not in this design

- No vector database or embeddings for memory.
- No cloud model for drafts, summaries, lesson drafts or the helper.
- No automatic downloads, promotions, archiving or deletions without the owner's click.
- Kimi stays off by default (switched on per chat) and is never run headless (D-7).

## 10. Open items carried forward

1. Kimi's terms: answered by approach (D-7: owner-driven like Qwen); the Terms card is updated in build phase 0.
2. Owner: step 1b check on the real tools.
3. Build: measure the real archive space saving before quoting any number.
4. After the build: **experiment phase**: run every set template and new recipe; results feed lessons (PJ-5) and recipes.
5. After MD-2 is built: Inkling "medium" on all exams.
6. Separate: ashbound-exam branch PR when the owner wants it.

## 11. Suggested build order (follows the solution plan's steps; owner to confirm)

1. **Phase 0:** Kimi joins the owner-driven tools (D-7), then **step 1b (owner):** real Qwen, Antigravity and Kimi check.
2. **Step 2:** run folders, `run.json`, seat folders, `meta.json`, migration.
3. **Step 3:** metering (measured / attributed / "—").
4. **Step 4:** turn runner + machine queue (one turn per machine, line-up, parking, restart rules).
5. **Step 5:** context rule + local summaries, quota line.
6. **Step 6a:** prompt templates, review state + steer, structured judge (Standard / Thorough), run rating, history,
   compare; with it the page 1 v3 card, Existing chat views, spotlight, stop and restart banner (pages 1–3).
7. **Step 6b:** recipes drive chats (stages, branches, loops with max, canvas wiring, track record, two run buttons).
8. **Step 7:** memory service + Memory page.
9. **New units** (no plan step yet): archive service, model registry (levels, trial lane, job map, then the Inkling
   medium exam run), products split, Needs-you feed with Home / frame / notifications, defaults and theme files,
   guides rewrite + helper.

The solution plan's own rule stays: 6b and 7 are large and wait until 2–5 have proven themselves.

Each step ships behind CI on the 419c runner, through a branch and PR, merged and deployed only on the owner's word.
