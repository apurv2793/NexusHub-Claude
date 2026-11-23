# Multi-model runs: orchestration, run folders and memory, prompts, token value — plan for review

**Status:** proposal for the owner to decide on (nothing here is built yet, apart from what §1 lists as "today").
**Written:** 24 Nov 2026 by Claude, with an independent review by Fable (Claude Fable 5.2) that read the code without
seeing Claude's draft. Where the two agree, it says so; where Fable found something Claude missed, it is marked **[F]**.
**Owner's asks (23 Nov):**
1. Backend orchestration for in-window CLIs and paste windows, because running multi-model chats by hand is tedious.
2. A folder layout per type of chat (template and custom) so multi-model coordination is easier, everything is gathered
   for review and history, plus a built-in memory of how models and templates perform over time.
3. Prompt generation, delivery, and editing of prompts and responses during chats and template runs.
4. Getting the most value from every token across cloud subscriptions and local models.

---

## 0. The short version

- **The real problem is that you are the scheduler.** For every Qwen or Antigravity turn you do six things: open the
  terminal, type the start command, paste, press Enter, approve the file save, click "Get answer". For everything else
  the run stops whenever you close the tab. Asks 1–4 all flow from fixing that properly.
- **There is a hard floor.** Qwen's Token Plan and Antigravity's terms mean *you* must press Enter for each of their
  turns. "Less effort" can get each such turn down to **one Enter** (plus any approval the tool itself asks for), not zero.
  Everything else (Claude, Kimi, local models) can run with zero clicks.
- **Nothing can be optimised before it is measured.** Today no answer records how many tokens it used. Measuring comes
  before trimming.
- **Recommended order (each step usable on its own):** ① paste turns down to one Enter → ② one folder per run with a
  manifest → ③ the run moves to the server (survives a closed tab) → ④ token metering → ⑤ smarter context (local digests)
  → ⑥ prompts as editable templates per recipe stage → ⑦ memory with your approval. Two safety fixes come first (§1.2).
- **One decision is needed before step ③:** which engine owns runs from now on, the new Workspace chats or the older
  debate engine (converge, Laya referee). Building ③ without deciding creates a third system.

---

## 1. Where things stand today (checked in the code)

### 1.1 What exists
| Piece | Where | Notes |
|---|---|---|
| Chats (single, duel, debate 2–4, ask all, recipe) | `server/routes/workspace.ts` (one JSON file `data/workspace.json`) | The **browser** runs each turn (`run()` in `web/src/studio2/pages/Workspace.tsx`) |
| Claude Code, Kimi Code answer by themselves | `server/services/cliTools.ts`, `server/routes/cli.ts` | One-prompt mode in `data/cli-tasks/<chat>/`; review-first or auto after Ready check |
| Qwen Code, Antigravity (Gemini) are typed into, you press Enter | `server/services/terminals.ts`, `scripts/pty-bridge.py`, `ws/Term.tsx` | Antigravity seat is PR 182 (waiting for your merge word) |
| Prompt builder | `promptFor` in `web/src/studio2/pages/ws/shared.ts` | One hard-coded function; answers cut to 500/700/1,500 characters |
| Token Plan desk | `server/services/desk.ts` (`data/token-plan/<task>/TASK.md`, `RESULT.md`) | A second hand-off folder convention **[F]** |
| Recipe studio (stage graphs, versions, ★ ratings) | `server/routes/recipes.ts`, `shared/recipes.ts` | **Does not drive chats:** the chat "Recipe" run type is a fixed Draft → Review → Check → Polish chain **[F]** |
| Older debate engine | `server/engine/converge.ts`, `server/services/layaReferee.ts`, workflows | Has anti-loop rules and fixed POSITION/VOTE blocks; shares no storage with chats **[F]** |
| Usage readers | `server/cloudSpend.ts`, `server/services/qwenUsage.ts`; `/api/v1/models/try` returns output tokens | Nothing reaches the chat; the `Answer` record has no token field **[F]** |
| Local "brain" and assist services | `server/services/brain.ts` (`brainComplete`), `claude.assist` service | Usable as a free summariser |
| MCP bridge (Claude Code can call NexusHub) | `scripts/mcp/nexushub-mcp.ts` | Usable for a "submit answer" tool later |

### 1.2 Problems found while reviewing (fix before building on top)
| # | Problem | Why it matters | Fix | Size |
|---|---|---|---|---|
| R-1 **[F]** ✔ | `promptFor` ends with `.slice(-4000)`: a long prompt loses its **start**, which is where the project brief and rules are | Models silently lose your rules on long threads | Cut the oldest context first; keep the brief whole | S |
| R-2 **[F]** ✔ | No local-only check for Manifold chats: moving a chat into a product only needs a tick; a cloud seat can still run there | Breaks "Manifold data never leaves your machines" | Privacy tier on the chat; refuse cloud seats and terminals when it is local-only; test | S |
| R-3 **[F]** | All seats work in one folder, so in Duel / Ask all one CLI can read another's answer file | Answers stop being independent; quota spent reading files | One subfolder per seat | S |
| R-4 **[F]** | The paste flattens the prompt to one line and tacks the "save your answer" sentence on the end | Formatting lost; long prompts hard to read in the terminal | "Pointer paste" (§2.1) | S |
| R-5 **[F]** | Every answer save rewrites all chats in one JSON file | Once a server runner and the browser both write, updates get lost | Files per run become the record (§3) | M |
| R-6 | Claude and Kimi one-prompt automation on a subscription: no written check of their terms in the repo **[F]** | Same kind of risk as Antigravity, just unrecorded | Record a terms check in `docs/` before step ③ | S |

---

## 2. Ask 1: orchestration (the foundation)

### 2.1 What to build
1. **Pointer paste (step ①, S).** Write the whole prompt to a file in the run folder and type one short line into the
   terminal: *"Read q01/r1-against.prompt.md and follow it. Save your answer to q01/r1-against.answer.md."* Formatting
   is kept, the line is the same for every tool, and you still press Enter. Both models agree this is the right floor.
2. **Auto-capture (step ①).** Watch the run folder; when an answer file appears, take it and move on. Removes the
   "Get answer" click. Reuses `answerFile` and the desk's RESULT.md pick-up.
3. **Start command once per chat (step ①).** When a chat with Qwen or Antigravity opens, the terminal opens with the
   start command already typed; one Enter starts the tool for the whole chat.
4. **"Your turn" strip (step ①).** Everything that does not need you runs first, in parallel where the run type allows
   (ask all, duel). Paste turns queue in a strip at the top: one click focuses the right terminal with the line typed.
5. **Server-side runner (step ③, L).** The turn loop moves from the browser to the server: a small state machine per run
   (ready → running → waiting for you → captured → done / error), saved to disk so a closed tab or a restart resumes it.
   Quiet hours and the 24 GB floor are checked by the runner, not the screen. Reuses `startRun`, the loop in
   `Workspace.tsx`, and pause / respond ideas from `server/engine/orchestrator.ts`.

### 2.2 What not to build
- Anything that presses Enter for Qwen or Antigravity, times pastes, or drives them through a protocol: that makes NexusHub
  the "application backend" their terms forbid.
- A general workflow engine beyond the five run types and recipes. A queue system or a second server.

### 2.3 Criticism
- **The effort floor is real.** A 4-speaker, 3-round debate with Qwen and Antigravity needs **6 Enters** minimum (plus any
  "may I write this file?" approvals the tools ask). If that is still too much, the honest answer is to use Claude, Kimi
  and local models for long debates and keep Qwen / Antigravity for single opinions.
- **Two engines.** The older debate engine already does rounds, judging and anti-loop rules. Decide which one owns runs
  before step ③ (owner decision D-1).

---

## 3. Ask 2: one folder per run, and memory

### 3.1 Folder layout (step ②, M)
Same shape for every chat; a template only decides which files appear.
```
data/runs/<chat-id>/
  run.json                 manifest: run type, seats + models, template id + version, privacy tier, status
  brief.md                 project goal and rules (written once, never cut)
  q01/
    question.md
    seats/claude/r1-for.prompt.md   r1-for.answer.md   r1-for.meta.json
    seats/qwen/r1-against.prompt.md ...                 (one subfolder per seat: R-3)
    digest-r1.md           short summary of the round, marked "summary" (step ⑤)
    verdict.md             judge's decision
  kept.md                  your ★ answers
data/memory/
  models/<model>.md        templates/<recipe-id>.md
```
- **`meta.json` per answer:** model and version, time taken, tokens in/out (measured or "—"), whether you edited the
  prompt, whether the answer was pasted or fixed (and the original kept beside it).
- **`workspace.json` becomes an index**; the files are the record. The desk's TASK/RESULT folders fold into this layout.
- **History:** a project's history is its list of run folders; anything can be opened, searched (plain text) and reused.
- **Coordination:** each round's `digest-rN.md` is what the next speakers read (§5), with the full answers one click away.

### 3.2 Memory (step ⑦, M)
- **Lessons are short lines you approve,** e.g. *"Kimi k3 ignores word limits in debates (run 2026-11-24/chat-…, k3
  fingerprint …)."* A local model may *propose* lessons after a rated run; nothing is saved without your tick.
- **Every lesson carries:** date, the run it came from, and the model's fingerprint (the recipes' `fp` idea). When the
  model version changes, the lesson expires and is shown for re-check.
- **Used how:** lessons for the models and template in a run are listed in the launcher ("you'll run" line) and, if you
  choose, added to the prompt.
- **Learning curves:** per model and per template, from `meta.json` files: answers, ★ ratings, time, tokens, failures,
  how often you had to fix an answer. These are counts, not estimates.

### 3.3 What not to build
Vector search, embeddings, a database, or automatic memory injection. Plain files and search are enough at this scale.

### 3.4 Criticism
- **Memory turns into folklore.** Without a source, a date and a fingerprint, lessons go stale within weeks. Hence the rule
  above. (Both models agree.)
- **A shared run folder is a place cloud tools read.** That's why the privacy tier lives in `run.json` and the runner
  refuses cloud seats in a local-only run (R-2).
- **Agentic CLIs explore their folder.** Separate seat folders keep answers independent and stop wasted reading (R-3).

---

## 4. Ask 3: prompts

### 4.1 What to build (step ⑥, M; R-1 and R-4 in step ①)
- **Prompt templates as files** per run type and per recipe stage, with named blanks: question, brief, the previous
  stage's answer, the opponent's last point, lessons. `promptFor` moves to `shared/` so the server runner and the
  screen use one copy.
- **Three edit levels:** this turn only (exists: ✎ Edit / ↺ Reset), this chat, the template (saved as a new version;
  old runs keep theirs; recipes already version).
- **Editing answers before they are passed on:** "✎ Fix capture" exists; add "edit before the next speaker sees it" as
  an explicit step in review mode, keep the original beside it, and mark it in `meta.json` so measurements and memory
  never treat your edit as the model's work.
- **Steer mid-run:** a one-line note you add between rounds ("focus on cost") goes into every next prompt.
- **Recipes drive chats:** a published recipe's stages (gets, hands on, loops, decisions) drive the chat instead of the
  fixed Draft → Review → Check → Polish chain.
- **Structured endings for judges and reviewers only:** fixed fields (verdict, score, the points that decided it), as the
  older engine's POSITION/VOTE blocks do. Debaters stay free text.

### 4.2 What not to build
A prompt editor IDE, A/B tests of prompts, automatic prompt rewriting.

### 4.3 Criticism
- **Every edit adds work.** "Review each prompt" is right for important runs, tiring for routine ones. Templates that get
  edited often should be fixed at the template level; the share of edited turns is the measure (§7).

---

## 5. Ask 4: value from every token

### 5.1 What "value" means here (criticism first)
- **Claude, Kimi, Antigravity and the Token Plan are flat-rate.** Money per token is the wrong measure. What runs out is
  **quota windows** (for example a 5-hour window, a weekly limit, 25,000 Token Plan credits a month), and **context
  quality** (a model drowning in pasted text answers worse).
- **Local models cost time and memory, not money:** 419c has quiet hours and a 24 GB floor; the Mac shares memory with
  LM Studio and the desktop.
- **So the goal is:** the most useful answers per quota window, with the right model doing the right job.

### 5.2 Measure first (step ④, S)
| Source | How | Today |
|---|---|---|
| Claude Code | ask for its JSON output, which reports usage | not asked for |
| Kimi Code | reports no usage | stays "—" |
| Qwen Code | `qwenUsage.ts` already reads per-session usage | not linked to the turn |
| Antigravity | not read by NexusHub (owner-driven) | "—" unless its own logs show it |
| Local models | `/models/try` returns output tokens; add input tokens | not stored |
Per answer in `meta.json`; per model and window on Home's usage meter. Unmeasured shows "—" (honesty rule).

### 5.3 Then optimise, in this order (step ⑤, M)
1. **Point, don't paste:** models read files in the run folder instead of re-sending text (pointer paste, §2.1).
2. **Local digest per round:** a free local model writes a short, labelled summary that later speakers read. Full answers
   stay one click away.
3. **Don't re-send what a session already holds:** a Qwen / Antigravity terminal keeps the whole chat, so later prompts
   send only what is new.
4. **Right model per role:** a lighter tier for debaters and the strongest for the judge; local models for drafting and
   summarising.
5. **Stop early:** end a debate when positions stop moving (the older engine's anti-loop rules).
6. **Quota-aware routing:** if Claude's window is nearly used up, the launcher says so and suggests another seat.

### 5.4 Criticism
- **Trimming is how debates get shallow.** Today's hidden 500-character cut already does this. Every reduction must be
  checked against your ★ ratings on the same recipe before it becomes the default.
- **Never show estimates as measurements:** no money figures for flat-rate plans, no guessed token counts.

---

## 6. Other avenues considered

| Avenue | Feasible? | Terms risk | Verdict |
|---|---|---|---|
| Pointer paste + auto-capture | Yes, small | None new | **Do first** |
| Read Qwen's answer from its own session log (no "save file" step) **[F]** | Yes: `qwenUsage.ts` already reads those logs but deliberately never reads message text | Low (local file) | Removes the save approval; **needs your OK to relax that rule** (D-3) |
| Local model as chair / summariser | Yes, services exist | None | Do (step ⑤) |
| Claude's JSON usage output | Yes | None | Do (step ④) |
| Agent Client Protocol (`kimi acp`, `agy acp`: a standard way for an app to drive a coding tool) | Medium | Fine for Claude / Kimi after a terms check; a breach for Qwen; Antigravity unclear | Later, Claude and Kimi only |
| MCP "submit answer" tool so CLIs hand back a fixed shape | Medium | None | Only if file pick-up proves unreliable |
| Antigravity also offers Claude and GPT-OSS models | Yes (seen in `agy models`) | Same as Antigravity | A second route to Claude when Claude's own window is used up, still you-press-Enter |
| Reusing headless sessions across turns (Claude / Kimi) | Test | None | Long sessions re-read their history; may cost more than it saves |
| Structured outputs for judges | Yes | None | Do (step ⑥) |
| Merge the Token Plan desk into run folders | Yes | None | Do in step ② |

---

## 7. Effect on the design and your journeys

| Page | Change |
|---|---|
| **New chat** | "You'll run" line shows: Enters you will owe, expected time from past runs of the same shape, quota left per tool, lessons for these models. Privacy tier shown; cloud seats greyed in local-only chats |
| **Existing chat** | Becomes a viewer of a run the server drives: "your turn" strip, token chip per answer ("—" if unmeasured), digest / full toggle per round, "edited by you" badges, a steer box between rounds. The right-hand 📁 panel (today "not built") becomes the run-folder browser |
| **Recipes** | Each stage gets a prompt template and a context rule (full / digest / none); published recipes drive chats; Check gains "privacy tier respected" |
| **Projects** | `brief.md` replaces the brief text; history = list of run folders |
| **Home** | Usage meter per tool and quota window, fed per answer |
| **Settings** | Memory page: approve, edit, expire lessons; terms notes per tool |
| **Spec updates** | Gemini → Antigravity (owner-driven); "one session per paste-only AI per chat" becomes per tool; which engine owns runs |

**Journey: a 4-speaker debate after steps ①–③.** Pick models → Start → Claude and Kimi answer by themselves → the "your
turn" strip lights for Qwen → one click focuses its terminal with the line typed → you press Enter → the answer is picked
up automatically → Antigravity same → round 2 → judge. You can close the tab and come back.

---

## 8. Order to ship, size, and how we know each step worked

| Step | What | Size | Done when (measured) |
|---|---|---|---|
| 0 | R-1 prompt cut, R-2 privacy tier, R-6 terms note | S | Brief survives a long thread (test); a Manifold-tier chat refuses a cloud seat (test) |
| ① | Pointer paste, auto-capture, start command once, "your turn" strip, seat subfolders (R-3, R-4) | S | Owner actions per paste turn = 1 Enter (+ the tool's own approvals); capture failures counted |
| ② | Run folders + `run.json` + `meta.json`; desk folded in; `workspace.json` as index | M | Every answer has its files and meta; history lists runs |
| ③ | Server-side runner (after D-1) | L | A debate finishes with the tab closed; a restart resumes it |
| ④ | Token metering | S | Share of answers with measured tokens; the rest "—" |
| ⑤ | Local digests, context rules, early stop, quota-aware routing | M | Input tokens per round down, ★ ratings on the same recipe not down |
| ⑥ | Prompt templates per stage, three edit levels, recipes drive chats, structured judge output | M | Share of turns where you edit the prompt falls |
| ⑦ | Memory with approval and expiry | M | Lessons proposed vs approved; lessons expired on model change |
| later | ACP for Claude / Kimi; MCP submit tool | M | Only after a terms check |

## 9. Decisions for you
- **D-1** Which engine owns runs from now on: Workspace chats (recommended: it is what you use) or the older debate engine
  (its anti-loop rules and referee get folded in either way).
- **D-2** Start with steps 0 and ① now? Both are small and safe.
- **D-3** May NexusHub read Qwen Code's own session log to pick up its answer (removes the "save file" approval)? Today's
  rule says it never reads Qwen's message text.
- **D-4** Should approved lessons be added to prompts automatically, or only shown to you in the launcher?
- **D-5** Merge PR 182 (Gemini through Antigravity, you press Enter)?
