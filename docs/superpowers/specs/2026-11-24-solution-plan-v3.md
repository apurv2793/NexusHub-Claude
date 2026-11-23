# NexusHub multi-model runs: end-to-end solution plan v3 (stages, modules, UI/UX)

**Status:** plan for the owner. Replaces the step order in `2026-11-24-orchestration-memory-prompts-tokens-plan.md` §8
and `2026-11-24-multi-model-runs-detailed-design.md` §8. Those two stay as background.
**Inputs:** owner decisions 24 Nov (**D-1: Workspace chats own runs**; **D-2: start steps 0 and 1**); Fable's second
review (24 Nov), which found the design right in direction but not buildable as written; steps 0 and 1 built as PR 183.
**Live:** main dadcf82. **Built, waiting for merge:** PR 183.

---

## 0. What changed since the detailed design

| Fable finding | Decision in this plan |
|---|---|
| Privacy tier undefined | Defined (§1) and built in PR 183: a chat whose project is in Manifold is local-only, no override |
| "Seat" defined two ways; two same-tool seats collide | A seat is a **slot in the chat** (`s1`, `s2`…), not a tool. Folders and terminals are per seat (step 2) |
| Pointer typed into a bare shell would run as a command | Built: `toolRunning()` check; when the tool isn't running, its **start command carries the prompt** (Fable's "missing avenue") |
| Capture ignored half-written / empty files | Built: an answer is taken only after it stops growing; empty files ignored; hint after 15 min |
| "Resume" undefined | Defined per executor (§1) |
| Digests through `brainComplete` would reach Kimi | Digests only through `localComplete` (local models), never `brainComplete` |
| Answers pasted into prompts can carry instructions | Built: other AIs' answers are quoted `<<< >>>` as data with a note; markers stripped |
| Antigravity protocol use "unclear" | **No**: Antigravity's terms bar third-party tools; it stays owner-driven |
| Recipes driving chats is L, not M | Split into its own late step (6b) |
| Seat folders in step 1 and run folders in step 2 build twice | Both move to step 2 |
| Metering should precede the runner | Metering is now step 3, runner step 4 |
| Old engine folding is too big | **Freeze** the old engine; borrow `layaYesNo`, `refereeCheck` and the anti-loop rules as functions |
| Real tools never tested with a pointer line | New step **1b**: you confirm on the real Qwen and Antigravity before anything is built on top |

---

## 1. Definitions (fixing what was vague)

| Term | Meaning |
|---|---|
| **Run** | One chat. Holds one or more **questions** |
| **Question** | One thing you asked. Has its own setup (run type, seats, models, template version), because "Change this run" exists |
| **Seat** | A slot in a question: `s1`, `s2`… Each seat has a tool (Claude, Kimi, Qwen, Antigravity, a local model) and a model. Two seats may use the same tool with different models |
| **Turn** | One seat answering once (a debate has seats × rounds turns, plus the judge) |
| **Turn states** | `waiting` (earlier turns not done) → `ready` (prompt built) → `needs_tool` (owner-driven tool not running) → `typed` (line typed, waiting for your Enter) → `running` → `review` (review mode: you check it before others see it) → `done` / `error` / `stopped` / `parked` (a guard said "not now") |
| **Privacy tier** | `local-only` when the chat's project is in a product on `LOCAL_ONLY_PRODUCTS` (today: Manifold). No override. Cloud seats, terminals and cloud digests are refused; moving a cloud chat in is refused (built) |
| **Guards** | Quiet hours and the 24 GB floor **park** a local turn until they clear (with the reason); privacy tier and Kimi-off **refuse** |
| **Resume** (after a NexusHub restart) | Claude / Kimi turn that was running: marked `error: interrupted, ↻ Redo` (never re-run by itself, so no quota is spent twice). Owner-driven turn: back to `needs_tool` (terminals die with the server); nothing is retyped until you click. Local turn: re-run (free) |
| **Score scale** | 0–100, sign-off at 70 (the old engine's scale); judges and reviewers give a number and the deciding points |
| **Rating unit** | ★ per answer (today) plus a new **run rating** (1–5 stars) when you close a question; memory and comparisons use the run rating |

---

## 2. The run, stage by stage

Each stage: where it stands after PR 183, the target, the module that owns it, the step, and how it's tested.

| # | Stage | After PR 183 | Target | Owner module | Step | Test |
|---|---|---|---|---|---|---|
| 1 | **Setup** | Launcher: seats, models from each tool, Kimi switch, review / auto, privacy refusal | Per-question setup stored; tier shown; same-tool seats; "You'll press Enter N times"; concurrency 1 local turn per machine | Launcher, `workspace.ts`, runner | 2, 4 | two Qwen seats with different models run in two terminals |
| 2 | **Prompt build** | `shared/prompts.ts`: brief never cut, answers as data | Templates with named blanks per run type / stage; blanks filled once; unknown blank refused; per-seat size limits (local 4,000; CLI 8,000; paste 9,000) | `shared/prompts.ts` | 6a | unknown blank → error; `{question}` in an answer not re-filled |
| 3 | **Delivery** | Claude / Kimi: `-p`; Qwen / Antigravity: start command with the prompt, or pointer | Same, with each seat in its own working folder holding only its prompt, the brief and the digest | `cliTools.ts`, `terminals.ts` | 2 | seat folder contains no other seat's files |
| 4 | **Capture** | Answer file taken once stable; auto pick-up; 15-min hint; paste fallback | + `meta.json` per answer; owner-pasted answers marked "pasted, tokens —" | runner | 2 | half-written, empty, wrong-name files |
| 5 | **Coordination** | Browser drives order; review-first or auto | Server runner; review state (edit before the next speaker sees it); steer note between rounds; park on guards | runner | 4, 6a | tab closed: run continues; restart: resume rules hold |
| 6 | **Judging** | Free-text judge prompt | Structured judge: score 0–100, verdict, deciding points; you as judge get a verdict form | `shared/prompts.ts`, ChatView | 6a | malformed judge reply shown as text, flagged |
| 7 | **Storage** | `workspace.json` + flat `data/cli-tasks/<chat>/` | `data/runs/<chat>/` with `run.json` (schema version, per-question setup), seat folders, meta; `workspace.json` becomes an index; migration script; backup excludes nothing, Manifold-tier runs stay on the Mac | `server/services/runs.ts` (new) | 2 | migration of an old chat; corrupted `run.json` refused with a clear message |
| 8 | **Memory** | ★ kept answers only | Lessons you approve; date, source run, fingerprint (local) or 60-day age limit (cloud); curves rebuilt from meta | `server/services/memory.ts` (new) | 7 | lesson unused until approved; cloud lesson expires by age |
| 9 | **Metering** | Local output tokens per answer | Claude via its streaming JSON output (keeps live text); Qwen "attributed by time" from its logs; Kimi / Antigravity "—"; NexusHub's share only, never "the window" | `cliTools.ts`, `qwenUsage.ts` | 3 | share of answers measured: Claude 100 %, local 100 %, Qwen ≥ 80 % attributed, others "—" |
| 10 | **Review** | Kept answers; project lists chats | Run rating; run history with files; compare two runs side by side | Projects, ChatView | 6a | e2e: rate a run, find it in history, open its files |

---

## 3. Modules: what each one gets

### 3.1 Server
| Module | Change | Step |
|---|---|---|
| `server/services/runs.ts` (new) | Run folders, `run.json` schema v1, per-question setup, migration from `workspace.json` + `data/cli-tasks`, the only writer | 2 |
| `server/services/runner.ts` (new) | Turn state machine (§1), executors (Claude / Kimi / local / owner-driven), guards (park / refuse), resume rules, pushes state to the screen over the existing event stream (`server/engine/sse.ts`) | 4 |
| `cliTools.ts` | Claude streaming JSON (usage + live text); per-seat working folder; check a minimal headless mode so each `claude -p` doesn't load your global setup | 2, 3 |
| `terminals.ts` | Per-seat terminals (`chat × seat`); built: `toolRunning`, `deliverTurn`, stable capture | 2 |
| `server/services/digests.ts` (new) | Round summaries via `localComplete` only; labelled "summary by <model>" | 5 |
| `server/services/memory.ts` (new) | Proposals, approval, expiry, curves rebuilt from meta | 7 |
| Old engine (`converge.ts`, `orchestrator.ts`, Laya referee) | **Frozen.** Borrow `refereeCheck`, `layaYesNo`, anti-loop rules as functions | 5 |
| Ops: `scripts/deploy.sh` | Drain: wait until no Claude / Kimi turn is running; owner-driven turns are parked, not killed | 4 |

### 3.2 Data
`data/runs/<chat>/run.json` (schema version), `brief.md`, `q01/seats/s1/…prompt.md / answer.md / meta.json`,
`q01/digest-r1.md`, `q01/verdict.md`, `kept.md`, `steer.md`; `data/memory/`. Retention: closed runs older than
180 days move to Trash only on your Confirm. SIT gets its own `data/runs` copy.

### 3.3 Tests
| New test | Step |
|---|---|
| Stand-in for paste tools: a fake `qwen` / `agy` that reads `-i "$(cat file)"` or the pointer line and writes the answer file after Enter, so SIT and e2e can run whole debates | 1b |
| Injected instruction in an answer doesn't reach the next prompt as an instruction (built) | 0 ✓ |
| Two same-tool seats; two chats competing for one machine (park) | 2, 4 |
| `run.json` corrupted; migration of old chats; restart mid-turn spends no extra quota | 2, 4 |
| Phone alert text carries no prompt or answer text | 4 |
| `scripts/stability.ts` ported to server-driven runs | 4 |

### 3.4 Ops
SIT copies `data/runs`; deploy parks owner-driven turns; alerts say "at the Mac" because terminals only work on this Mac.

---

## 4. Revised order (each step is usable on its own)

| Step | What | Size | Proves |
|---|---|---|---|
| **0 ✓** | Brief never cut · Manifold stays local · answers as data · terms notes (PR 183) | S | B-1, B-2 fixed (tests) |
| **1 ✓** | Start command carries the prompt · pointer line · tool-running check · stable auto pick-up · Your-turn strip · local tokens (PR 183) | S | B-4 from 6 actions to 1 Enter (on stand-ins) |
| **1b** | **You, on the real tools:** one Single chat with Qwen and one with Antigravity; count Enters and approvals; check each saves its answer file. Plus the paste-tool stand-in for SIT | S | The assumption the whole design rests on |
| **2** | Run folders, `run.json`, per-question setup, seat folders and per-seat terminals, `meta.json`, migration, desk folded in | M | T2.1, isolation, migration |
| **3** | Metering: Claude streaming JSON, Qwen attributed, minimal headless mode check | S | share of answers measured |
| **4** | Server runner: states, resume rules, park / refuse guards, live updates, deploy drain, phone alert (no Inbox dependency) | L | tab closed, restart, no double quota |
| **5** | Digests (local only), context rules, structured debater signal, early stop, quota line ("NexusHub's share") | M | input tokens per round down on fixed exam questions, scores not down |
| **6a** | Prompt templates and edit levels, review state, steer, structured judge, run rating, history and compare | M | share of edited turns per template |
| **6b** | Recipes drive chats (stages, decisions, loops, "you" stages) | L | a published recipe runs end to end |
| **7** | Memory with approval and expiry (after a few weeks of metering) | M | lessons approved vs proposed |
| later | ACP for Claude and Kimi (after the terms check); MCP "submit answer" if files prove unreliable | M | — |

---

## 5. UI / UX changes, page by page (Studio v2 rules: plain words, "? Guide" on every page, unmeasured "—", Confirm for anything that can't be undone or spends quota)

### New chat (launcher)
- **Tier line** under the blocks: "Stays on your machines" or "Cloud allowed"; cloud blocks greyed with the reason in local-only projects.
- **"You'll run"** gains: "You will press Enter N times" (owner-driven turns) and "Tokens: NexusHub's share only" or "—".
- **Same tool twice:** a "＋ another seat" on a picked cloud block (e.g. Claude opus and Claude sonnet).
- **Guide steps:** tier line; Enter count.

### Existing chat
- **Your-turn strip** (built): one item at a time with one plain sentence: "Qwen is ready. Click, then press Enter in its terminal."
- **"Start Qwen first"** state when the tool isn't running (built as the start command carrying the prompt).
- **Waiting state:** "Waiting for Qwen to save its answer" with "Paste it yourself" after 15 min (built).
- **Token chip:** "120 tokens out (measured)" or "tokens —" (local built); "via Antigravity" where true.
- **Digest:** "Summary by Laguna" label with "Show full answer".
- **Review state:** "✎ Edit before the next speaker sees it"; "Edited by you" badge with "Show original".
- **Steer box** between rounds.
- **Judge:** verdict form when you are the judge (winner, score, why).
- **Run rating** (1–5 ★) when you close a question.
- **Confirm** on Stop and Redo, because Redo spends quota.
- **📁 Run folder panel:** read-only list in plain names ("Round 1 · For · prompt"), not file paths.

### Projects
- History list: run type, date, run rating, tokens ("—" if not measured); open a run's files; compare two runs.

### Recipes
- Per-stage prompt box with the blanks as clickable chips; context rule per stage (full / summary / none).
- Check line: "Uses cloud AIs, so not for stays-local chats".

### Models
- New local models (e.g. Inkling 2 Mini) appear with their exam scores against the model they would replace.

### Settings
- Memory page: Approve, Expire (Confirm), source-run link.
- Terms page: one dated line per tool (from `docs/TERMS-NOTES.md`).

### Home
- Usage meter per tool: "NexusHub's share today", never "the window", "—" when unmeasured.

### Guides
- Workspace guide rewritten with the flow (tier, Your-turn strip, Enter count, resume after a restart); guide steps double as the journey tests.

---

## 6. Other avenues: updated decisions
| Avenue | Decision |
|---|---|
| A-1 Pointer paste + auto-capture | **Built (PR 183)** |
| New: start command carries the first prompt | **Built (PR 183)** |
| A-2 Read Qwen's answer from its session log | Your call (D-3); would remove the save approval |
| A-3 Local digests | Step 5, **`localComplete` only** |
| A-4 Claude usage | Step 3, streaming JSON (keeps live output) |
| A-5 Agent Client Protocol | Later, Claude and Kimi only; **never** Qwen or Antigravity |
| A-6 MCP submit tool | Only if file pick-up proves unreliable in 1b |
| A-7 Claude via Antigravity | Allowed only owner-driven, recorded "via Antigravity" on the answer (terms note added) |
| A-8 Reusing headless sessions | Test in step 3; adopt only if cheaper |
| A-9 Structured judges | Step 6a |
| A-10 Desk into run folders | Step 2 (size M: the desk has its own tests) |
| A-11 Old engine | Frozen; functions borrowed |
| A-12 Alerts when it's your turn | Step 4, through the existing phone alert, batched, no prompt text |
| A-14 Vector memory | Not built |
| A-15 Auto-Enter / timed paste / protocol drive for Qwen, Antigravity | Never |

---

## 7. Top risks
1. **Real tools don't follow the pointer line or ask approval each time.** Step 1b on the real tools before step 2.
2. **Local-only data reaching a cloud tool** (digests, backups, seat folders). Tier enforced in the runner; digests via `localComplete`; a test per path.
3. **Resume spends quota twice or types into the wrong place.** Resume rules in §1; nothing is retyped without your click.
4. **Terms drift** (typing into `agy`, Claude via Antigravity, headless Claude and Kimi). `docs/TERMS-NOTES.md`, one dated line per tool, shown in Settings.
5. **Scope.** 6b and 7 are large and wait until 2–5 have proven themselves.

---

## 8. Decisions still open
- **D-3** May NexusHub read Qwen's own session log to pick up its answer (removes the save approval)?
- **D-4** Approved lessons into prompts automatically, or shown only?
- **D-5** Kimi headless use: confirm it's fine under your Kimi plan (terms note marks it "owner to confirm").
- **D-6** Stop for an owner-driven tool: may NexusHub send Ctrl-C into its terminal, or is Stop yours only?
- **D-7** Merge PR 183 (steps 0 and 1)?
