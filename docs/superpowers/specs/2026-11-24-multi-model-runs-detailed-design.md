# Multi-model runs: detailed design per facet, solution mapping and test plan

**Companion to** `2026-11-24-orchestration-memory-prompts-tokens-plan.md` (the overview, with Fable's independent review).
This document goes one level deeper: for each facet, how it works **today** (measured), how the **solution** should
handle it (server, data, screens, journeys), the **tests** for the existing build and for the new design, and the
**other avenues** reviewed in the same detail. Nothing here is built yet unless marked "today".
**Written:** 24 Nov 2026. Live = main dadcf82 (PRs 178–182).

---

## 0. Baseline measured on the existing build (24 Nov, 00:00–00:20 UAE)

| # | What was checked | How | Result today |
|---|---|---|---|
| B-1 | Long thread keeps the project goal and rules in the prompt | Ran the screen's own `promptFor` on a 3-question debate with a project brief | **Fails.** Prompt = 4,000 characters; goal kept: no; rules kept: no (the cut removes the start) |
| B-2 | A chat under Manifold refuses cloud AIs | SIT: made a chat, moved it into Manifold (ticked rules), asked Claude (stand-in) to answer | **Fails.** The cloud run was accepted |
| B-3 | Seats in one chat work in separate folders | Listed `data/cli-tasks/<chat>/` after a 4-speaker debate | **Fails.** All seats' prompt and answer files share one folder |
| B-4 | Owner actions per paste turn (Qwen / Antigravity) | Counted in the browser walk-through | **6:** open terminal, type start command, ⤓ Paste, Enter, approve file save, ⇣ Get answer |
| B-5 | A run continues with the tab closed | Code: the turn loop is `run()` in `Workspace.tsx` (browser) | **No:** the run stops when the tab closes |
| B-6 | Tokens recorded per answer | Code: the chat `Answer` record has no token field | **0 %** of answers |
| B-7 | Every button and guide step | `e2e-clicks`, `e2e-journeys` on the 23 Nov build | 516 clicks, 0 dead, 0 errors; 110 of 122 steps pass (rest declared or data-dependent) |
| B-8 | Run types × AIs stability | `scripts/stability.ts` | 56 / 56 answers (stand-in CLIs + Laguna) |

B-1 to B-6 become the "before" numbers; every step in §8 must move one of them.

---

## 1. Facet 1: orchestration of CLI and paste windows

### 1.1 Today
- Claude and Kimi: NexusHub runs them one prompt at a time (`server/services/cliTools.ts`); live output, Stop, Redo;
  review-first or auto after a Ready check.
- Qwen and Antigravity: a live terminal per tool in the tile (`server/services/terminals.ts`); NexusHub types, you press
  Enter; you approve the save; you click "Get answer" (B-4: 6 actions).
- The browser drives the turn order (B-5). Runs and terminals live in server memory and are lost on restart.

### 1.2 Target behaviour
- **Zero actions** for Claude, Kimi and local models once a run starts (or one ▶ Send per turn in review mode).
- **One Enter** per Qwen / Antigravity turn, plus any approval the tool itself asks for.
- The run continues with the tab closed, and resumes after a restart.

### 1.3 Solution components
| Component | Where | What it does |
|---|---|---|
| Run state machine | new `server/services/runner.ts` | Per run: seats × rounds; each turn `ready → running → waiting_for_you → captured → done / error / stopped`. Saved to `run.json` after every change. Resumes on start-up |
| Turn executors | `cliTools.ts` (Claude, Kimi), `/models/try` logic (local), `terminals.ts` (paste tools) | One interface: `start(turn) → handle`, `poll(handle)`, `stop(handle)` |
| Pointer paste | `terminals.ts` | Writes the prompt to `seats/<tool>/<turn>.prompt.md`; types one line: "Read <file> and follow it. Save your answer to <file>." No line breaks lost (fixes R-4) |
| Answer watcher | `terminals.ts` | Watches the seat folder; the answer file appearing completes the turn (removes "Get answer") |
| Start once | ChatView | When a chat with paste tools opens, each terminal opens with `qwen -m …` / `agy --model …` typed; one Enter per chat |
| "Your turn" strip | ChatView top | Lists turns waiting for you; one click focuses that terminal with the line already typed |
| Guards in the runner | runner | Quiet hours, 24 GB floor, privacy tier (R-2), Kimi switch, never YUGA |

### 1.4 Journey after the change (4-speaker debate, Claude / Qwen / Antigravity / Kimi)
1. New chat → pick 4 → Start. Terminals for Qwen and Antigravity open with their start command typed → **2 Enters** (once per chat).
2. Claude answers by itself. The strip shows "Qwen · round 1 · your turn" → click → **Enter** → Qwen asks to save → approve → captured automatically.
3. Antigravity the same; Kimi answers by itself; round 2 starts.
4. Total for 3 rounds: **2 + 6 Enters** (+ the tools' save approvals). Today: 2 + 6 × 6 = 38 actions.

### 1.5 Tests
| Test | Existing build (today) | New design (acceptance) |
|---|---|---|
| T1.1 owner actions per paste turn | 6 (B-4) | ≤ 1 Enter + tool approvals (browser walk-through, counted) |
| T1.2 run continues with tab closed | fails (B-5) | e2e: start debate, close tab, reopen after 2 min: rounds advanced |
| T1.3 restart resumes | fails (runs in memory) | test: kill server mid-run; on start the run resumes from `run.json` |
| T1.4 NexusHub never presses Enter / never starts qwen or agy | passes (`tests/cli.test.ts`, `tests/token-plan-desk.test.ts`) | same tests + pointer paste test: typed line contains no line end |
| T1.5 answer picked up without a click | fails (needs ⇣ Get) | test: writing the answer file completes the turn within 2 s |
| T1.6 guards in runner | partial (screen + routes) | tests: quiet hours, floor, privacy tier, Kimi switch refused in the runner |

### 1.6 Risks and limits
- Two writers on `workspace.json` during migration (R-5): the runner writes run folders; `workspace.json` only indexes.
- File-watching on macOS can miss events: watcher plus a 5 s re-check.
- The effort floor stays: Qwen and Antigravity need you for every turn by their terms.

---

## 2. Facet 2: run folders, coordination, history and memory

### 2.1 Today
`data/workspace.json` (all chats in one file), `data/cli-tasks/<chat>/` (flat prompt/answer files, B-3),
`data/token-plan/<task>/` (desk). No memory beyond ★ kept answers and recipe ratings.

### 2.2 Layout (one shape for every chat; a template decides which files appear)
```
data/runs/<chat-id>/
  run.json          run type · seats (tool, model, version) · template id + version · privacy tier · status · turn states
  brief.md          project goal + rules (always sent whole: fixes B-1)
  q01/
    question.md
    seats/<seat>/r1-for.prompt.md · r1-for.answer.md · r1-for.meta.json   (one folder per seat: fixes B-3)
    digest-r1.md    round summary, labelled "summary by <local model>"
    verdict.md      judge's decision (structured fields + text)
  kept.md           ★ answers with links
  steer.md          your between-round notes
data/memory/
  models/<model>.md       one line per lesson: date · source run · model fingerprint · text · approved by owner
  templates/<recipe>.md
  curves/<model>.json     counts per month: answers, ★, fixes, failures, median time, tokens (measured only)
```
- **Template runs** add the recipe's stage folders (`stages/s1-draft/…`) instead of rounds; custom chats use rounds.
- **Coordination:** speakers read `digest-rN.md` (and can open full answers); judges read all answers in full.
- **History:** a project page lists its run folders; search is plain text over `data/runs`.
- **Desk:** the Token Plan desk's TASK/RESULT folders become `seats/qwen/` turns of a "single" run.

### 2.3 Memory rules
1. A local model proposes lessons after a run you rated; nothing is saved without your tick.
2. Every lesson carries its date, source run and model fingerprint; it expires when the model version changes.
3. Lessons are shown in the launcher; whether they go into prompts automatically is your decision (D-4).
4. Learning curves are counts from `meta.json` files, never estimates; unmeasured is "—".

### 2.4 Tests
| Test | Existing build | New design |
|---|---|---|
| T2.1 every answer has prompt, answer and meta files | partial: prompt + answer only, shared folder | test: a debate leaves one folder per seat, each turn with three files |
| T2.2 privacy tier enforced | fails (B-2) | test: a Manifold-tier run refuses Claude, Kimi, Qwen, Antigravity seats and terminals |
| T2.3 history | no | e2e: project page lists runs; opening one shows its files |
| T2.4 lesson approval and expiry | n/a | test: proposed lesson not used until approved; fingerprint change marks it expired |
| T2.5 curves are counts only | n/a | test: a model with no token data shows "—" |

### 2.5 Risks
Folder growth (prune with Trash rule, never hard delete); a lesson that is wrong but approved (show its source run so you
can check it); cloud tools reading a run folder (privacy tier, seat isolation).

---

## 3. Facet 3: prompt generation, delivery and editing

### 3.1 Today
One function (`promptFor`) builds every prompt; edit per turn (✎ Edit / ↺ Reset); "Fix capture" for answers; B-1 cut.

### 3.2 Design
| Piece | Detail |
|---|---|
| Prompt templates | Files per run type and per recipe stage with named blanks: `{question}`, `{brief}`, `{previous}`, `{opponent_last}`, `{digest}`, `{lessons}`, `{steer}`, `{word_limit}`. `promptFor` moves to `shared/` and fills them (one copy for server and screen) |
| Budget order | Brief and question are never cut; then the newest context; the oldest context goes first (fixes B-1) |
| Edit levels | Turn (exists) · chat (applies to the rest of this chat) · template (saved as a new version; old runs keep theirs) |
| Delivery channels | Claude / Kimi: argument to the CLI · paste tools: pointer line + prompt file · local: API message. Same prompt text for all |
| Per-tool adapters | Small fixes per tool: Kimi's bullet stripped (today), Qwen / Antigravity save-to-file instruction, word limits phrased the same way |
| Edit answers before they pass on | In review mode, after each answer: "✎ Edit before the next speaker sees it". Original kept in `meta.json` |
| Steer between rounds | One line you add ("focus on cost") goes into `{steer}` for every next prompt |
| Structured judge / reviewer output | Fixed fields: verdict, score 1–5, deciding points; free text for debaters |
| Recipes drive chats | A published recipe's stages run as the chat, using their prompt templates and context rules |

### 3.3 Tests
| Test | Existing build | New design |
|---|---|---|
| T3.1 brief survives long threads | fails (B-1) | test: same input as B-1 keeps goal and rules |
| T3.2 edit levels | turn level passes (SIT: edited prompt reached the CLI) | tests for chat and template levels; old run keeps old template version |
| T3.3 edited answer marked | no | test: `meta.json` has `editedByOwner: true` and the original |
| T3.4 pointer paste identical for every tool | n/a | test: typed line format the same for qwen and agy |
| T3.5 judge output parses | n/a | test: malformed judge reply → shown as text, flagged "not structured" |
| T3.6 share of turns you edit | not measured | measured per template; should fall as templates improve |

---

## 4. Facet 4: value from every token

### 4.1 What we optimise
Flat-rate plans run out of **quota windows**, not money; local models cost **time and memory** (quiet hours, 24 GB floor).
Goal: the most useful answers per window, with the right model doing the right job. Honesty rule: unmeasured = "—".

### 4.2 Metering (first)
| Source | Method | Notes |
|---|---|---|
| Claude Code | JSON output mode (reports input / output / cache tokens) | Needs Claude signed in again |
| Kimi Code | none reported | stays "—" |
| Qwen Code | `qwenUsage.ts` reads its session logs (counts only) | link per turn by time window |
| Antigravity | not read (owner-driven) | "—" unless you allow reading its own logs |
| Local | `/models/try` returns output tokens; add prompt tokens from Ollama / LM Studio responses | measured |

### 4.3 Optimisations (each switched on only after it is measured against ★ ratings)
1. Pointer paste and file references instead of re-sending text.
2. Local digest per round (a free local model) read by later speakers.
3. Paste tools keep their own session: send only what is new each round.
4. Model per role: lighter tier for debaters, strongest for the judge; local models draft and summarise.
5. Early stop when positions stop moving (rules from `server/engine/converge.ts`).
6. Quota-aware launcher: shows each tool's window use and suggests another seat when one is nearly used.

### 4.4 Tests
| Test | Existing build | New design |
|---|---|---|
| T4.1 share of answers with measured tokens | 0 % (B-6) | ≥ all Claude, Qwen and local answers; the rest "—" |
| T4.2 input tokens per round | not measured | before / after digests on the same recipe; ★ ratings must not fall |
| T4.3 no invented numbers | passes today (nothing shown) | test: a tool without usage shows "—", never 0 |
| T4.4 early stop | n/a | test: converged positions end the debate before the last round, with the reason shown |

---

## 5. Other avenues, reviewed in detail

| Avenue | How it would work in our solution | Effort | Terms / rules | Test before adopting | Recommendation |
|---|---|---|---|---|---|
| A-1 Pointer paste + auto-capture | §1.3 | S | none new | T1.1, T1.5 | **Adopt now** |
| A-2 Read Qwen's answer from its session log | `qwenUsage.ts` already parses the log; add the message text of the matching turn | S | local file; breaks today's "never read message text" rule | answer equals what the terminal showed | **Your call (D-3)** |
| A-3 Local model as chair / summariser | runner calls `brainComplete` (`server/services/brain.ts`) on the Mac or 419c for digests and lesson proposals | M | free; quiet hours apply on 419c | digest keeps the key points (spot-checked by you), ★ ratings steady | **Adopt (step ⑤)** |
| A-4 Claude JSON usage | `claude -p --output-format json` in `cliTools.ts` | S | none | T4.1 | **Adopt (step ④)** |
| A-5 Agent Client Protocol (`kimi acp`, `agy acp`) | NexusHub talks to the tool like an editor does: streaming, tool approvals, sessions | M–L | fine for Claude / Kimi after a terms note; a breach for Qwen; unclear for Antigravity | streaming works; no hidden tool use | **Later, Claude and Kimi only** |
| A-6 MCP "submit answer" tool | CLIs call NexusHub's MCP bridge (`scripts/mcp/nexushub-mcp.ts`) to hand back a fixed-shape answer | M | none | answers arrive structured | **Only if file pick-up proves unreliable** |
| A-7 Antigravity's Claude / GPT-OSS models | the Antigravity seat's model menu already lists them | none | same as Antigravity (you press Enter) | — | **Available now:** a second route to Claude when Claude's own window is used up |
| A-8 Reusing headless sessions (Claude `--continue`, Kimi `-S`) | keep one session per seat per chat | S | none | tokens per round with and without | **Test; adopt only if cheaper** (long sessions re-read history) |
| A-9 Structured outputs (judge / reviewer) | §3.2 | S | none | T3.5 | **Adopt (step ⑥)** |
| A-10 Fold the desk into run folders | §2.2 | S | none | desk tests still pass | **Adopt (step ②)** |
| A-11 Old debate engine (converge, Laya referee) | fold its anti-loop rules, referee and fixed blocks into the runner; retire its storage | M | none | its tests move to the runner | **Recommended answer to D-1** |
| A-12 Phone / Inbox alert when it is your turn | runner posts "your turn" to Inbox (spec piece 2) and, if you are away, the phone alert path | S | none | alert fires once per waiting turn | **Adopt with step ③** |
| A-13 Exams for new models before they join chats | new local model (e.g. Inkling 2 Mini) takes the same exams as the model it would replace; result shown on Models | exists | none | exam scores with source | **Already how we judge models** (see §7) |
| A-14 Vector search / embeddings for memory | — | M | — | — | **Do not build** (plain files suffice at this scale) |
| A-15 Auto-Enter, timed pastes, protocol drive for Qwen / Antigravity | — | — | breach | — | **Never** |

---

## 6. Effect on screens and journeys (existing → new)

| Screen | Existing build | New design |
|---|---|---|
| New chat | model menus, Kimi switch, review / auto, "You'll run" | + privacy tier, Enters you will owe, expected time from past runs, quota per tool, lessons |
| Existing chat | tiles, live output, Qwen / Antigravity terminals, Ready check | viewer of a server run; "your turn" strip; digest / full toggle; token chip; edited badges; steer box; 📁 run-folder panel |
| Recipes | stage graphs, versions, ★ | stage prompt templates + context rule; published recipes drive chats; check "privacy tier respected" |
| Projects | brief text | `brief.md`, run history list |
| Home | usage meter (partial) | per tool and quota window, per answer |
| Settings | guardrails, guides | memory page (approve / expire), terms notes per tool |
| Inbox (piece 2) | not built | "your turn" items |

---

## 7. Model trial: Inkling 2 Mini vs Laguna on the Mac (in progress)
- Source: **thinkingmachines/Inkling-2-Mini** (official, Apache 2.0, 20.2 GB, Thinking Machines' own compressed format).
- Runtime: Apple MLX (`mlx-vlm` 0.8.0, which supports Inkling 2), in a separate Python setup (`~/.nexushub-bench/mlx`)
  that does not touch LM Studio or Laguna. Ollama on the Mac (0.40.16) is too old for it; `mlx-lm` support is only in
  unmerged pull requests.
- Memory: Laguna 71 GB + Inkling ≈ 20 GB ≈ 91 GB of 128 GB, keeping the 24 GB floor.
- Method: the same NexusHub exams Laguna already holds scores on (Manifold supervisor, checker, heartbeat, Greyspace
  Unity code, referee), run on the SIT copy, plus speed (first-word time, words per second) and memory. Results are added
  here when measured.

---

## 8. Order, with the baseline each step must move

| Step | Moves | Size |
|---|---|---|
| 0: brief never cut, privacy tier, terms note | B-1, B-2 | S |
| ①: pointer paste, auto-capture, start once, "your turn" strip, seat folders | B-3, B-4 | S |
| ②: run folders, manifest, meta, desk folded in | T2.1, T2.3 | M |
| ③: server runner (after D-1), Inbox "your turn" | B-5, T1.3 | L |
| ④: metering | B-6 | S |
| ⑤: digests, context rules, early stop, quota-aware launcher | T4.2 | M |
| ⑥: prompt templates, edit levels, recipes drive chats, structured judges | T3.2–T3.6 | M |
| ⑦: memory with approval and expiry | T2.4 | M |

## 9. Decisions for you
D-1 which engine owns runs (recommended: Workspace chats, folding in the old engine's rules) · D-2 start steps 0 and ①
now · D-3 read Qwen's session log for answers · D-4 lessons into prompts automatically or shown only.
