# Phase 3a: Server turn runner Implementation Plan

> **For agentic workers:** lean plan (owner preference: speed, low tokens). Interfaces, behaviours and tests are
> exact; code is written test-first in the branch rather than duplicated here. Execute inline (TDD) or with
> superpowers:executing-plans.

**Goal:** chat turns run on the server, not in the browser tab: a closed tab or reload no longer stops a debate;
a restart marks in-flight turns as interrupted (nothing re-runs by itself); Stop works for Claude and local turns;
deploys wait for running turns. Phase 3 is split: **3a** (this), **3b** machine queue + floor / quiet-hour parking,
**3c** live push (SSE) + deploy parking of owner-driven turns.

**Architecture:** new `server/services/runner.ts` ports the browser loop (`Workspace.tsx` `run` / `askCli`) to the
server, reusing `promptFor` / `chained` from `shared/prompts.ts` (+ `ready` moved there). It changes chats only through
two small exports of `server/routes/workspace.ts` that read → change → save **synchronously in one tick**, so they
never lose a concurrent HTTP write (Node runs one tick at a time; the runner never holds a chat across an `await`).
Owner-driven turns: the web marks an answer `sentAt` when it types the turn; a 3 s server pick-up reads the seat
folder's answer file (same stability rule as before) and saves it, so pick-up survives a closed tab and a restart.

## Data (server `workspace.ts` and web `api/workspace.ts` types)

| Field | Where | Meaning |
|---|---|---|
| `state: 'running'` | Answer | a server-run turn in progress (added to `STATES`) |
| `runId?: string \| null` | Answer | the Claude CLI run, for live output and Stop |
| `sentAt?: string \| null` | Answer | owner-driven turn typed at this time; the server picks the answer up |
| `approved?: boolean` | Answer | "▶ Send" for this Claude turn (review-first chats) |
| `started?: boolean` | Chat | passed the Ready check (auto-send chats); was browser memory only |
| `running: string \| null` | listing summary | first running spot `"n:i"` (rail ▶) |

## Server

**`shared/prompts.ts`:** `export const ready = (chat, n, i) => !chained(chat.mode) || chat.entries[n].answers.slice(0, i).every((x) => x.state === 'done')`; web `shared.ts` re-exports it.

**`server/routes/workspace.ts` exports (for the runner):**
- `runnerChat(id) → { chat, project } | null` (fresh read)
- `patchAnswer(id, n, i, patch, when?) → Chat | null`: read; skip if `when(answer)` is false; assign; `updatedAt`; `save(s, c)`
- `sentAnswers() → Array<{ chatId, n, i }>`: answers with `state 'paste'` and `sentAt`

**Routes (all `route()` wrapped):**
- `POST /chats/:id/run {n}` → `kick(id, n)`; returns `{ chat }`
- `POST /chats/:id/start {n}` → `started = true`, save, `kick`
- `POST /chats/:id/entries/:n/answers/:a/send` → `approved = true`, save, `kick`
- `POST /chats/:id/entries/:n/answers/:a/stop` → running: `stopTurn`, `state 'error'`, `error 'stopped by you'`;
  typed owner-driven turn: `state 'error'`, `'stopped by you · a late answer is ignored'`, `sentAt null`; else 409
- `PUT …/answers/:a` also accepts `sentAt` (ISO string or null)
- Start-up (with the phase 1 migration): answers left `running` → `error` "Interrupted by a NexusHub restart. ↻ Redo runs
  it again (a cloud turn uses quota again)."; `runId null`. Then `startPickup()`.

**`server/services/runner.ts`:**
- `kick(chatId, n)`: one walk per chat; a kick during a walk is queued (latest n wins), like the browser's `again`.
- `walk`: for each answer of entry n, re-read the chat; skip `done` / `error` / `running`; stop when `!ready`;
  - cloud: save `promptFor(...)` as the prompt if none; **Claude** runs only if `approved` or (`autoSend` and `started`);
    owner-driven tools wait (their turn is typed by the owner); chained modes stop at a waiting cloud turn, others move on;
  - local: `localComplete(provider, model, '', prompt, { timeoutMs: 120_000, maxTokens: 800, meta, signal })` with the
    same checks as `/models/try` (provider exists, not cloud, `assertModelAllowed(model, 'local.chat')`); tokens measured;
  - an `error` stops a chained mode.
- Claude: refuses when the chat stays inside NexusHub or Claude isn't installed; model = the seat's model or Claude's
  first; `startRun(..., seat)`; `running` + `runId`; poll `getRun` every 500 ms; save answer + usage (measured) or error.
- All result saves are guarded `when: state === 'running'`, so a Stop (or anything else) that happened meanwhile wins.
- `stopTurn(chatId, n, i)`, `runningTurns()`, `startPickup(ms = 3000)` (unref'd interval).
- Pick-up: for each `sentAnswers()` item, `stableAnswer(<seat folder>/<label>-<tool>.answer.md)`; Qwen usage via
  `qwenUsageFor(folder, sentAt, now)` (attributed); save done guarded `when: state 'paste' && sentAt`; then `kick`.

**`server/services/terminals.ts`:** `stableAnswer(file, now)` extracted from `answerFile` (same rule, shared `seen` map).

**`server/index.ts`:** `busy.chatTurns = runningTurns()` (health) and in `busyNow`; `deploy.sh wait_quiet` sums every
`busy` value, so deploys wait for running turns with no script change.

## Web

- `Workspace.tsx`: the browser loop (`run`, `askCli`, `go`, `again`, `started`, `running`) is removed. `run(chatId, n)`
  → `ws.run`; `sendCli` → `ws.send`; `startAuto` → `ws.start`. The open chat is re-read every 2 s while it has a
  `running` answer or a typed (`sentAt`) one; live output: every 1 s `cli.run(runId)` for running Claude answers fills
  `live`. `busy` for the open chat comes from its running answer; the rail uses the listing's `running`.
- `ChatView.tsx`: the 3 s answer poll is removed (the server picks up); `typeTurn` saves `sentAt` after typing;
  ■ Stop calls `ws.stop(chat.id, n, i)`; a running local turn also shows ■ Stop; `words.running = 'answering'`.
- `api/workspace.ts`: `ws.run`, `ws.start`, `ws.send`, `ws.stop`; types above.

## Tests (`tests/runner.test.ts`, stand-ins only)

Local stand-in: an Ollama-shaped stub server the test starts (`/api/chat` → fixed reply with `eval_count`) registered
as the provider the workspace test helpers already use (`local:ollama-macbook/stub-model`), or the existing
`LOCAL_BRAIN_*` stub if the helpers provide one.
1. **Runs without a browser:** a Single local chat → `POST /run` → poll `GET /chats/:id` → `done`, tokens measured.
2. **Chained order:** a Debate (local For, local Against, 1 round) → both done in order; the second prompt quotes the first.
3. **Review first:** a Claude turn (fake CLI) waits as `paste` with a prompt until `POST …/send`, then `done` with usage.
   With `autoSend`, it waits until `POST /start`.
4. **Stop:** a slow local stub (2 s) → `POST …/stop` → `error 'stopped by you'`; the late reply does not overwrite it.
5. **Owner-driven pick-up:** a Qwen chat; write the answer file into `seats/s1` after `PUT sentAt` → `done` within ~5 s
   with no browser call; a stopped typed turn ignores a late file.
6. **Restart:** an answer saved as `running` in the workspace file before start → `error` "Interrupted by a NexusHub
   restart…"; nothing re-runs.
7. **Deploy wait:** `GET /api/v1/system/health` → `busy.chatTurns` is 1 while a slow turn runs, 0 after.
Existing workspace, CLI, run-folder and metering tests keep passing.

## Done when

`scripts/check.sh` passes; SIT with stand-ins: start a local Single and a Qwen (stand-in) chat, **close the tab**,
reopen: answers arrived; a restart mid-turn shows "Interrupted"; PR into main, merge/deploy only on the owner's word.
