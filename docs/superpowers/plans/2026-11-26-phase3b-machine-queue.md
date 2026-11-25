# Phase 3b: Machine queue and parking Implementation Plan

> **For agentic workers:** lean plan (owner preference). Interfaces, behaviours and tests are exact; code is written
> test-first in the branch.

**Goal (MC-2, MC-1, owner 25 Nov):** one chat turn at a time per machine; every other local turn lines up in a visible
queue, first come first served, with "Move to front" for the owner (never interrupting a running turn). The head of a
line waits ("parks") when the machine is in quiet hours or a reserved window, is not answering, or a model load would
take it under the 24 GB memory floor (fail closed when memory can't be measured). The chat shows why a turn waits; the
Machines card shows the line.

## Server

**`server/routes/machines.ts` (exports, no behaviour change to booking / load):**
- `quietUntil(providerId, now = Date.now()) → number | null`: end of the quiet interval `now` is in. Quiet table =
  `QUIET` merged with `NEXUSHUB_QUIET` (JSON, tests only).
- `turnFits(provider, model) → Promise<string | null>`: null = may run. Model already loaded on its provider (`loadedOn`)
  → null. Otherwise: host memory known, every provider on the same `host.machine` measurable, model size known
  (Ollama `/api/tags`), and `memoryGb − loaded − size ≥ FLOOR_GB`; else a plain reason ("waiting for memory: …" /
  "memory can't be checked: …").

**`server/services/machineQueue.ts` (new):**
- Lane key = registry `host.machine` (Mac's Ollama and LM Studio share one lane) or the provider id.
- `enqueue(job) → Promise<void>` (resolves when the job has run or was cancelled); job = `{ id, chatId, n, i, label, provider, model, run }`.
- `pump(lane)`: if a job runs → return; head = first waiting; gate in order: quiet hours → reserved window
  (`activeWindow`) → provider not `online` → `turnFits`; a reason parks the lane (stored with `until` when known) and
  re-pumps in 30 s (or at `until`); else run the head, then pump again.
- `lineup() → Array<{ lane, machine, running: Info | null, waiting: Info[], parked: { reason, until } | null }>`
  (Info = `{ id, chatId, n, i, label }`).
- `moveToFront(id) → boolean` (a waiting job goes first; a running one is never interrupted); `cancel(chatId, n, i) → boolean`.
- `queuedTurns()` (not counted as running: a turn parked for quiet hours must not hold a deploy for 10 minutes).

**`server/services/runner.ts`:** a local turn marks the answer `queuedAt` (state stays `pending`), then
`await enqueue(...)`; the job's `run` is the existing local call (state `running` only once it actually starts). Stop on
a queued turn cancels it (`state error`, "stopped by you").

**`server/routes/workspace.ts`:** `queuedAt?: string | null` on answers; start-up turns a left-over `queuedAt` pending
answer into the interrupted error ("was waiting in the machine's line; ↻ Redo queues it again"); Stop handles queued.

**Routes:** `GET /api/v1/system/lineup` → `{ lanes }`; `POST /api/v1/system/lineup/:id/front` (owner) → `{ lanes }`.

## Web

- **Chat tile** (local turn, `pending` + `queuedAt`): "⏸ Waiting: <parked reason>, then Nth in line" or "In line ·
  N ahead"; ■ Stop. The open chat re-reads while any answer is queued; it reads `GET /system/lineup` with it.
- **Machines card:** a line under each machine card: "▶ Running: <chat · turn>" / "⏸ Next turn parked: <reason>" and
  "In line: N" with the line-up list (chat · turn, "Which chat?" link, "Move to front").
- Deferred (noted): marking parked turns on the 24 h schedule (MC-1 C part) comes with the Machines page work.

## Tests (`tests/machine-queue.test.ts`, stub machines only)

`openAiStub` gains `ps?: Array<{ name: string; size_vram?: number }>` (what `/api/ps` reports as loaded); the 3a runner
tests use it so their stub model counts as loaded.
1. **One at a time:** two chats on the same machine (slow stub) → one `running`, the other `pending` + `queuedAt`; the
   lineup shows 1 running, 1 waiting; both end `done`; the stub never answers two at once (it counts overlap).
2. **Move to front:** three queued → move the third to the front → it answers second (stub records order).
3. **Quiet hours park:** `NEXUSHUB_QUIET` covers now for the stub machine → lineup `parked.reason` mentions quiet hours,
   the turn stays `pending`; health `busy.chatTurns` stays 0.
4. **Memory floor, fail closed:** stub reports nothing loaded and no model size → parked "memory can't be checked".
5. **Stop a queued turn** → `error 'stopped by you'`, removed from the line.
6. **Restart** with a `queuedAt` pending answer in the file → interrupted error, nothing runs.

## Done when

`scripts/check.sh` passes; SIT (stand-in machines are not available in SIT, so the SIT check is the Machines page
showing an empty line-up and the chat tile text through the automated tests); PR; merge / deploy on the owner's word.
