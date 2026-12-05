# Chat redesign — build roadmap

> **For agentic workers:** this file is the map. Each phase gets its own detailed plan (`2026-12-05-chat-redesign-pN-*.md`), written when the phase starts so its code matches what the earlier phases really built. Use superpowers:subagent-driven-development or superpowers:executing-plans on the phase plan, not on this file.

**Goal:** build the whole approved design (`docs/superpowers/specs/2026-12-05-chat-redesign-design.md`, mockup `docs/superpowers/specs/mockups/2026-12-05-chat-redesign.html`) completely, check every button and process, and prove Standoff → Treaty runs smoothly with a sample execution before the owner's real review exercise.

**Owner rule for this build (5 Dec):** not the shortest path. Nothing from the spec is left out; every button, feature and process is checked in the browser on SIT before a phase is called done.

**Every phase ends with the same gate:**
1. Unit + server tests (offline, stand-in tools, `tests/helpers.ts` test server).
2. Mutation proof: break the key rule on purpose, see the named test fail, restore.
3. SIT (`~/NexusHub-SIT`, port 3400, `nexushub-sit-run-console` launch entry with `scripts/paste-standin.sh` for Qwen / Antigravity / Kimi and a Claude stand-in): click through **the phase's checklist below, every item**, screenshot proof.
4. `bash scripts/check.sh` green.
5. PR (background script) → CI green → merge + deploy only on the owner's word for that PR.

Test ports: Phase 1 took **3967**. Still free (checked 5 Dec): 3902, 3926–3940, 3968, 3969, 3971, 3974, 3975. Check with `grep -rhoE "testServer\([0-9]+\)" tests` before taking one. Nothing else may listen on a test port (5 Dec: the mockup server on 3970 broke `recipes.test.ts`; it now uses 4970).

**Test terminals never see the real tools (5 Dec):** NexusHub's terminals start a login shell, which puts the real qwen / agy / kimi / claude back on PATH. Every test that types into a terminal uses the locked-down shell from `tests/dock.test.ts` (no profile, safe PATH), so a stray Enter runs nothing.

---

## Phase 1 — Desks, provider cards, per-AI queue (server)

Detailed plan: `2026-12-05-chat-redesign-p1-desks-dock.md`.

Builds: provider cards (default Qwen, Antigravity, Kimi, Claude Code; add/remove/validate), one desk folder and one terminal per provider (shared by all chats), `desk/in.md` writer, typed one-line turn (start command when the tool is not running, pointer when it is, Kimi launch-then-pointer), answer-file pick-up, filing into the run folder (`steps/<label>/<provider>.md`), per-provider queue with "do this first", dock status API.

Checklist (server, via tests and curl on SIT):
- [x] `GET /api/v1/dock` lists 4 default cards with colours and the grid rule.
- [x] Adding a 5th card works; a bad card (bad id, missing `{line}`, shell metacharacters) is refused with a plain message.
- [x] A turn writes `in.md`, types exactly one line, and never presses Enter (screen proof).
- [x] Qwen and Claude desks get their write-limit settings file; Antigravity starts with accept-edits; Kimi gets its start command first, the pointer only once it runs.
- [x] Answer file → filed into the run folder, desk cleared, `lastFiled` shown, next queued turn delivered.
- [x] Two turns for one AI queue; "do this first" reorders; a running turn is never interrupted.
- [x] Kimi turns refused unless the caller passes the chat's Kimi switch.

## Phase 2 — Memory and knowledge (owner, 5 Dec: no session keeper)

Detailed plan: `2026-12-05-chat-redesign-p2-memory.md`. Spec §4.1.

Builds: saved waiting line (restored after a restart); memory note per chat per AI, shortened by a local AI, at the top of `in.md`; provider cards gain `memory` (note / resume / both), `sessionStart`, `resume`, `quit`; chat switch = quit → start/resume (or wait for the owner to quit); Sees code (CodeGraph) and project map (graphify) for a project's folder, keys removed; Obsidian copy of notes; memory test bench (stand-ins first, then the real tools with the owner) that sets each card's standard.

Checklist:
- [x] Restart the SIT server mid-turn and with turns waiting: queue restored, the waiting turn re-typed in a fresh desk, the answer filed; an answer saved while it was down is filed.
- [x] Memory note grows with each filed answer, is in the next `in.md`, and is shortened by the local AI past the limit (and by plain trimming when the local AI is out).
- [x] Claude / Qwen: first turn in a chat starts with `--session-id`, a later one after a restart uses `--resume` with the same id; two chats get two ids.
- [x] Chat switch: quit typed; once the tool has stopped, the new chat's line typed; a card with no quit waits for the owner; back to the first chat resumes it.
- [x] Sees code and project map: the excerpt is in `in.md`; a key line is removed; a project with no folder / no index gives a plain message; nothing in the project folder changes.
- [x] Obsidian copy appears in the vault folder, read-only mirror.
- [x] Memory bench with stand-ins on SIT (note mode recalls, resume-only with the stand-in does not: the bench can tell them apart).
- [ ] **Memory bench with the real tools (owner at the keyboard):** Qwen, Claude, Kimi (switched on); Antigravity run by the owner. Results table saved; each card's standard set from it.

## Phase 3 — Blocks engine + recipes as block chains

Builds: blocks Ask, Ask many, Round, Check (owner / one AI / all AIs READY), Pause, Tally, Verdict (owner / judge / AI vote); Who / Sees / Task; extras (word limit, ask-me-before-start fields, repeat/loop limit, required answer ending); the engine that turns a step into dock turns and advances on filed answers; built-in Single, Duel, Debate, Ask all as chains; existing saved recipes and run types migrated (old chats keep opening read-only).

Checklist:
- [x] Each block type runs on its own with stand-ins (one test per block).
- [x] "Sees" rules: question only / last step / all answers / a file — each AI's `in.md` holds exactly that and nothing more.
- [x] Loop + cap; Check by owner, by AI, by all AIs.
- [x] Single, Duel, Debate, Ask all run end to end with stand-ins.
- [ ] Every existing saved recipe opens and runs after migration; old chats still open.

## Phase 4 — Dock UI

Builds: dock panes (header, ⋯ menu: full size / desk folder / copy last answer / restart keeping memory / remove; memory & queue line; amber "typed for" strip with jump; green "answer filed" footer; dimming), Auto layout (all panes when 2+ wait, one otherwise; ▦ / ▭), Next Enter ↵ (1 of n), drag-to-resize (remembered), auto open / fold with 📌 pin, ⧉ pop out to own window, 2 / 4 / 6 / >6 layouts, Settings → Dock provider cards (＋ add AI, edit, remove), busy card actions (keep waiting · ⇡ do this first · ⇄ swap in · local AI).

Checklist: every control above clicked on SIT, at 1440×900 and a narrow window; folded bar counts; pop-out window keeps working; 2, 4, 6, 7 providers.

## Phase 5 — Running page

Builds: two slim top rows (title + recipe chip; ⚙ 📖 📁 ⋯ with rename / move / save as recipe / duplicate / stop / Trash), steps list with folded loops, digest line + local-AI summary cards + click to expand, board view under 📖 Read all, layouts per block (big card, grid, side columns, READY badges, hand-off strip), between-steps note box (⇄ Swap, Continue) and countdown with ✋ Hold, Verdict (quick line + full sheet open, foldable; AI judge card), follow-up box (To: ▾, ⛓ Run a recipe).

Checklist: each button on each block layout; note reaches the next step's `in.md`; swap changes the next turn's provider; countdown + hold; verdict saves `verdict.md` / `final.md`; follow-up to each target; chaining starts a new run that sees this run's results.

## Phase 6 — Start screen

Builds: built-in row + Yours row with All N ▾ and + New recipe; question box + bring-in chips (files, earlier chat, project files, link) + recipe's own fields; who line with status dots and tap menu; settings chips (amber when changed, ⚙ all); 👁 Preview turns (pop-over, editable), ☆ Save as my recipe, Start ▸; dock folded on this screen.

Checklist: every chip and menu; preview edits reach the first `in.md`; saved recipe appears under Yours; Kimi chip off until switched on for the chat.

## Phase 7 — Standoff → Treaty

Builds the built-in recipe exactly as spec §3.2: positions; standoff rounds with READY / NOT YET + "I accept" lines; ceasefire when all ready (cap 5, Draft treaty now); Tally; adaptive drafts (≥3 points, min 2, max 3, keep-or-drop check "n of m kept"); vote (not own, tie → owner); one amendment each, drafter accepts / rejects with reasons; sign (yes / yes with objection / no); objections → one fix pass; 2+ no → back to standoff; owner accepts or edits → `final.md`; `treaty/` files.

Checklist:
- [x] Every branch with stand-ins whose answers are scripted per test: all ready at round 1; not ready → round 2; cap reached; Draft treaty now; only 1 qualifies (top 2 draft); 4 qualify (max 3); tie vote → owner picks; amendment rejected with reason; one objection → fix pass; two "no" → back to standoff; owner edits before accepting.
- [x] **Sample execution 1 (stand-ins, SIT):** a full Standoff on a small question, watched in the browser end to end, every screen and button used; timing and Enter count recorded.

## Phase 8 — Recipe builder

Builds: start from Blank / built-in / yours / describe in words; ⊕ between steps with block list; ⋮⋮ reorder; sentence cards with clickable parts + More ▾; recipe helper chat (local model) updating blocks live, "what changed" (Keep / Undo), plain-words read-back; ⟲ test run with local AIs; save as new version, version history, chats remember their version, roll back.

Checklist: build Code review from words; edit each clickable part; test run passes and a broken recipe (loop with no exit) is caught; versions and roll back.

## Phase 9 — Remove the old pieces + final end-to-end

Removes: spotlight pop-up, Run console strip, 📁 pane terminal list, tile terminal pointers, right-hand run strip / cards, Track view, 3-step wizard, run-type system (now recipes), auto-send / view chips, Claude's in-tile prompt + paste box (paste-by-hand stays under ⋯). Guide texts and Home items updated.

Checklist:
- [x] Nothing in the UI still points at a removed piece (grep + click-through).
- [x] **Sample execution 2 (full, SIT):** Single, Duel, Debate, Ask all, Code review (custom) and Standoff → Treaty each run end to end with stand-ins; chaining Debate → Standoff works.
- [ ] Deploy; then the owner's real exercise: refresh main / SIT / repos, snapshot NexusHub's code, specs and to-dos into the run's inputs, and run Standoff → Treaty with the real Qwen, Antigravity, Kimi (switched on for that chat) and Claude.

---

## Status (5 Dec, end of build)

Built and checked on SIT, one PR per stage, stacked: #255 (phase 1, merged) ← #256 phase 2 ← #257 phase 3 ← #258 phase 7 engine ← #259 phases 4–6 ← #260 phase 8 ← #261 phase 9. Each is waiting for the owner's word to merge and deploy, in that order.

- **Sample execution 1** (#259): full Standoff → Treaty in the browser with stand-ins — 13 steps, 22 turns, 22 Enters; not ready → round 2 → all READY → 3 drafters (9 of 9 kept) → vote 2–1 → 1 amendment accepted / 1 rejected → one objection → fix pass → accepted with an owner edit; then a follow-up and a chained Debate.
- **Sample execution 2** (#261): Single, Duel, Debate, Ask all (Kimi on), Code review (built in the builder) and Standoff → Treaty at once on the same four AIs — all done in 47 s; Debate → Standoff chain done in 41 s.
- Bugs found on SIT and fixed are listed in each PR.

**Before the owner's real exercise**
1. Owner's word to merge #256 → #261 in order, then deploy (outside the freeze windows).
2. Memory bench with the real tools, owner at the keyboard (`scripts/memory-bench.ts`), then set each card's memory standard.
3. Refresh NexusHub's graphify map (built 23 Nov) so "Sees: project map" is current; CodeGraph syncs itself.
4. Refresh main / SIT / repos; start Standoff → Treaty with the real Qwen, Antigravity, Kimi (switched on) and Claude, NexusHub project folder in Sees code / map.

**Open owner decision**: the weekly scouting chat and planning chats are older-style chats; after #261 their cloud seats are answered by pasting under ⋯. Moving them onto the dock is a follow-up.
