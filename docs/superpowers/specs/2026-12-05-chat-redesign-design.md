# Chat redesign: one dock, desks, and recipes made of blocks

Date: 2026-12-05 · Status: design approved part by part, awaiting owner review of this write-up
Mockup: `docs/superpowers/specs/mockups/2026-12-05-chat-redesign.html` (open in a browser; screens via `#start`, `#run`, `#standoff`, `#treaty`, `#sign`, `#recipes`, `#verdict`, `#live`, `#build`). Each pink "Deciding" row in the mockup shows the options considered; the chosen option is listed below.

## 1. Why

Today an AI's terminal can appear in four places (tile pointer, Run console strip, 📁 pane list, pop-up), starting a chat takes three screens, run types and recipes are two separate systems, and a deploy restart loses every terminal session. The owner wants the templates and the terminals to feel like one thing: simple to start, simple to follow, with the same terminal session per provider usable wherever and whenever it is needed.

## 2. Three core ideas

1. **One dock, one terminal per AI.** Qwen Code, Antigravity, Kimi and Claude each have exactly one live terminal, shared by every chat, recipe and scout. The dock is the only place terminals appear.
2. **Memory per chat.** Before an AI works on a chat, its terminal is switched to that chat's own saved conversation, so a chat never inherits another chat's memory.
3. **Everything is a recipe made of blocks.** Single, Duel, Debate, Standoff, Ask all and the owner's custom recipes are all chains of the same blocks. One page layout runs any recipe; a new recipe needs no new screens.

## 3. Blocks and recipes

### 3.1 Blocks

| Block | Does |
|---|---|
| Ask | One AI answers |
| Ask many | Several AIs answer the same task |
| Round | Each AI sees the others' last answers and replies |
| Check | Yes → go on; no → go back to a named step. Decided by the owner, one AI, or all AIs (each ends its answer with READY / NOT YET) |
| Pause | Waits for an owner note or file |
| Tally | Automatic, no AI turn: counts structured lines in answers (used by Standoff) |
| Verdict | Owner, one judge AI, or an AI vote picks / scores; lessons drafted by a local AI |

Every block has **Who** (AIs or the owner), **Sees** (question · last step · all answers · a file; "hand-off" = last step, "merge" = all answers) and **Task** (plain words). Optional extras under "More ▾": word limit, *ask me before start* (adds a field to the start screen), repeat / loop limit, required answer ending.

### 3.2 Built-in recipes

- **Single** = Ask.
- **Duel** = Ask many (2) → Verdict.
- **Debate** = Ask many (openings) → Round (rebuttals) → Verdict. Sides shown as columns.
- **Ask all** = Ask many (everyone, cloud + local).
- **Standoff → Treaty** (new):
  1. **Positions** (Ask many): each AI states its own stance.
  2. **Standoff** (Round): each sees all others' last answers, attacks and defends.
  3. **Ceasefire?** (Check, all AIs): every answer ends with `READY` or `NOT YET` + one line why, plus `I accept: <AI> – <point>` lines. Stops when all are READY; otherwise back to 2. Safety cap 5 rounds; owner can press *Draft treaty now*.
  4. **Tally** (auto): count each AI's points accepted by the *others*.
  5. **Drafts**: every AI with ≥3 accepted points drafts a treaty, never fewer than 2 (top 2) and never more than 3. Each draft must keep every accepted point or drop it with a one-line reason; NexusHub shows "n of m points kept". Threshold, min and max live in ⚙.
  6. **Vote**: all AIs vote for one draft, never their own. Most votes wins; tie → owner picks.
  7. **Amend**: each other AI proposes one amendment to the winner; the drafter accepts or rejects each with a reason.
  8. **Sign** (= final yes/no): yes · yes with one objection · no. Objections → one fix pass by the drafter, then straight to the owner. Two or more "no" → back to the Standoff (cap still applies).
  9. **Owner accepts** (or edits) → `final.md`, objections attached.

Recipes can be chained: after a run, *⛓ Run a recipe* starts another recipe that sees this chat's results (e.g. Debate → Standoff to turn an argument into one agreed plan).

## 4. Files and boundaries (the desk model)

```
desks/<ai>/              one desk per provider; the terminal's working folder
  in.md                  written by NexusHub before each turn
  <ai>.answer.md         the only file the AI may write
chats/<chat>/
  brief.md               question + recipe fields + list of brought-in items
  inputs/                attached / brought-in files (read-only copies)
  steps/NN-<step>/<ai>.md + summary.md
  treaty/                tally.json, drafts/, votes.json, amendments.md, signatures.json, fix-pass.md
  verdict.md · lessons.md · final.md
```

Turn flow, identical for every recipe:
1. NexusHub writes `desk/in.md` with exactly what the block's **Sees** allows (e.g. a rebuttal gets the other side's openings only).
2. It types one short line into that AI's terminal: `[Recipe · step] Read desk/in.md. Write desk/<ai>.answer.md.` The owner presses Enter.
3. When the answer file appears, NexusHub files it into `chats/<chat>/steps/…`, clears the desk, and a local AI writes the 2-line summary and the step digest.

Rules:
- AIs never read each other's files; all cross-AI exchange goes through NexusHub-written `in.md`.
- Turns **queue per AI** (one desk, one turn at a time). A busy AI finishes its current turn first.
- **Memory switch**: see §4.1 (memory note always; the tool's own resume where its card says so; quit then start/resume when an AI moves to another chat).
- NexusHub never presses Enter, never starts Qwen / Antigravity / Kimi by itself, never runs `agy`. Kimi is off unless turned on for the chat. Claude answers only on the owner's Enter; Claude's and Kimi's answers stay out of training data.

### 4.1 Memory and knowledge (owner, 5 Dec, replaces the session keeper)

Terminals do **not** need to survive a NexusHub restart. What must survive is the work and each AI's memory of each chat.

1. **Saved waiting line.** The dock's queue, the turn in progress, each provider's last filed answer and each chat's session ids are saved to a file after every change. After a restart NexusHub reopens the desks and re-types the waiting turn; an answer saved while it was down is still filed.
2. **Memory note (every AI, the safety net).** `chats/<chat>/memory/<ai>.md`: that AI's earlier answers in this chat, newest last. When it grows past the limit, a local AI shortens the older part. It goes at the top of `in.md` under "Your memory of this chat". It is NexusHub's own file, so it survives anything and works for any tool.
3. **The tool's own resume, where it works.** Each provider card says how it remembers: `note`, `resume` or `both`.
   - Claude Code and Qwen Code: NexusHub gives each chat its own id at the first start (`--session-id <id>`) and reopens it later (`--resume <id>`).
   - Kimi: memory note only (owner, 5 Dec: NexusHub never reads Kimi's own files).
   - Antigravity: memory note until the owner has checked its resume flag (NexusHub and Claude never run `agy`).
   - **Moving an AI to another chat:** NexusHub types the card's quit command (e.g. `/exit`), the owner presses Enter, then the start or resume line for the new chat, Enter again. A card with no quit command waits until the owner quits the tool by hand. A running tool never carries one chat's memory into another.
4. **Memory test, then a standard per AI.** A short scripted chat plants facts in turn 1, takes a detour to another chat and a NexusHub restart, then asks for the facts in turn 3. Each AI runs it three ways (resume only, note only, both), scored on facts recalled, words sent, Enters needed and time. The winner becomes that card's standard. Real tools: the owner presses the Enters; Kimi is switched on for the test chat; Antigravity's run is the owner's.
5. **Knowledge sources for a turn (Sees).** Besides question / last step / all answers / a file:
   - **code** — CodeGraph: the relevant code and how it connects, for a project whose folder is indexed (`codegraph explore`). The index is synced first.
   - **project map** — graphify: a plain explanation of a part of the project and its links (`graphify explain`), with the date the map was built.
   Lines that look like keys are removed before anything reaches `in.md`. Both are read-only.
6. **Obsidian copy.** Memory notes and final answers are copied, read-only, into the owner's vault (`NexusHub-Chats/<chat>/`) so they can be browsed and searched. The AIs never read the vault.

## 5. Screens

### 5.1 Start (one screen, not three)

1. **Recipe cards:** built-in row (Single, Duel, Debate, Standoff, Ask all) + "Yours" row with *All N ▾* and *+ New recipe*.
2. **Question box** + "bring in" chips (files, earlier chat, project files, link) + the recipe's own fields (e.g. Debate: what each side argues; pre-filled from the question).
3. **Who line:** one line of chips with status dots (green free · amber busy in another chat, waits in line · grey off). Tap a chip → swap, model, move side, remove. *+ add*.
4. **Settings:** one quiet line of chips for the key settings (pause between steps, memory, earlier answers, round cap); changed ones turn amber; *⚙ all* opens the rest. "Auto-send" and "View" are removed.
5. **Buttons:** 👁 Preview turns (pop-over, editable) · ☆ Save as my recipe · **Start ▸**.

The dock folds to a one-line bar on this screen and on the builder.

### 5.2 Running

6. **Top:** two slim rows. Row 1: title + recipe chip. Row 2: ⚙ Settings · 📖 Read all · 📁 Files · ⋯ (rename, move, save as recipe, duplicate, stop, Trash).
7. **Steps list (left):** one row per step; loops fold into one group box ("↻ Standoff → Ceasefire · round 2 of max 5") so the list stays short.
8. **Answers:** a one-line digest on top (where it stands · agree · split) → summary cards (main point / vs others, by a local AI) → click a card to expand to full text. 📖 Read all opens the board view (AIs × steps). Layout follows the block: Ask = one big card; Ask many = grid; sides = columns; Check = READY badges; hand-off shows a "handed in from step N" strip.
9. **Between steps:** when pausing, the bottom box becomes "Note for the next step…" with ⇄ Swap and Continue ▸; when not pausing, a short countdown with ✋ Hold.
10. **Verdict:** quick line (who won · ★ rating) on top, full sheet (side-by-side, scores, local-AI lessons) open below and foldable; if an AI judges, its reasoning card sits on top with its pick pre-selected for the owner to confirm or overrule.
11. **Follow-up box:** *To: ▾* (everyone · one side · one AI · a local AI) + *⛓ Run a recipe ▸*.

### 5.3 Dock

12. **Layout:** Auto — all panes side by side when 2+ AIs wait for the owner in this chat, one pane otherwise; ▦ / ▭ switch by hand. *Next Enter ↵ (1 of n)* moves the cursor to the next waiting terminal (the owner still presses Enter). **Modular:** each AI is a *provider card* in Settings → Dock (name, colour, start command, memory-switch command, desk write-limit setup, done signal = answer file). 1–4 → columns; 5–6 → 3×2; more → tabs, waiting ones first. Recipes, the who line and the dock all read this one list.
13. **Pane:** header (name · status · ⋯ = open full size, show desk, copy last answer, restart keeping memory, remove) · memory & queue line ("🧠 memory: <chat>" · "⏳ next: <chat>") · on a waiting pane an amber "typed for: <chat> · <step> · reads …" strip (chat name jumps there) · terminal · on finish a green "✓ answer filed → <chat> · <step> · desk cleared" footer; the pane then dims until its next turn.
14. **Size:** drag handle to resize (remembered) · opens by itself when this chat needs an Enter and folds when nothing waits (📌 pins open) · ⧉ pop out to its own window.
15. **Busy AI:** the turn waits in line; the card shows where it stands and offers *Keep waiting* · *⇡ Do this first* (front of the line; running turn still finishes) · *⇄ Swap in a free AI* · *Use a local AI*. No second terminal per provider.

### 5.4 Recipe builder

16. **Adding steps:** start from Blank / a built-in / one of yours / "describe in words", then ⊕ between steps opens the block list with one-line meanings; drag ⋮⋮ to reorder.
17. **Block card:** one plain sentence with clickable parts ("**Qwen**, seeing **the question + your files**, will **write the fix**") + *More ▾* extras.
18. **Describe in words:** a short back-and-forth with a local "recipe helper" that updates the blocks live, plus a "what changed" box (✓ Keep / ↶ Undo) and a plain-words read-back written from the blocks.
19. **Save:** ⟲ test run with local AIs first (checks hand-offs and loops, no Enters), then save as a new version; old versions kept, chats remember the version they ran.

## 6. What goes away

Spotlight pop-up, Run console strip, the 📁 pane's terminal list, terminal pointers in tiles, the right-hand run strip / cards, the Track view, the 3-step new-chat wizard, the separate run-type system (folded into recipes), header chips for auto-send and view, Claude's in-tile prompt + paste box (Claude moves to the dock; paste-by-hand stays under ⋯ as a fallback).

## 7. Open items to settle before or during the build

1. ~~Session keeper~~ — decided 5 Dec: no keeper; memory and the saved waiting line survive restarts instead (§4.1).
2. **Antigravity:** whether its writes can be limited to the desk, and whether its resume flag works per chat. The owner runs the checks (NexusHub and Claude never run `agy`). Until known: instruction-only limit, memory note. **Kimi:** memory note only (owner, 5 Dec).
3. **Claude:** desk write limit via a settings file in its desk folder; resume via its own resume command. To verify on SIT.
4. Reads outside the desk are not technically blocked for any tool; AIs only *receive* what NexusHub puts in `in.md`. Accepted as the boundary.

## 8. Build order (each a separate PR, SIT-checked)

1. **Desk + chat folder + provider cards** (server): desks, `in.md` writer, answer-file watcher and filing, per-AI turn queue, provider list. Tests offline with stand-in tools (`scripts/paste-standin.sh`).
2. **Memory and knowledge** (§4.1): saved waiting line, memory note, resume per card, chat switch, memory test per AI, Sees code / project map, Obsidian copy.
3. **Blocks engine:** recipes as block chains (Ask, Ask many, Round, Check, Pause, Tally, Verdict) with Who / Sees / Task; built-in recipes re-expressed as chains; existing run types and saved templates migrated.
4. **Dock UI:** panes, Auto layout, Next Enter, size / fold / pop-out, busy handling.
5. **Running page:** top rows, steps list with folded loops, digest + summary cards + board, between-steps box, verdict, follow-up with chaining.
6. **Start screen:** recipe rows, question box + chips + recipe fields, who line, settings chips, preview / save / start.
7. **Standoff → Treaty** recipe (needs Tally, all-AI Check, drafts / vote / amend / sign).
8. **Recipe builder:** start-from, ⊕ steps, sentence cards, recipe helper + read-back, test run, versions.
9. Remove the old pieces listed in §6.

Each step: worktree → build → tests → mutation proof → SIT → `scripts/check.sh` → PR; merge and deploy only on the owner's word.
