# Phase 3c: Live push and deploy parking Implementation Plan

> **For agentic workers:** lean plan (owner preference); code is written test-first in the branch.

**Goal:** the open chat updates the moment the server changes it (no 1.5 s re-reading); a deploy never kills a terminal
the owner is driving mid-turn (it waits, and after 10 minutes refuses, as `wait_quiet` already does); after a restart a
typed owner-driven turn says its terminal ended and how to start again (EC-6).

## Server

- **Chat events (`server/routes/workspace.ts`):** a module `EventEmitter`; `save(s, ...touched)` emits `chat:<id>` for
  each touched chat. `GET /api/v1/workspace/chats/:id/stream` (SSE, cookie auth like the other streams): first an
  `event: chat` snapshot, then one per change; `: ping` every 20 s; listener removed on close.
- **Owner-driven turns hold deploys (`server/services/terminals.ts`, `server/index.ts`):**
  `liveTerminal(chatId, seat) → boolean`; `busy.ownerTurns` = typed turns (`paste` + `sentAt`) whose seat terminal is
  open. `deploy.sh wait_quiet` sums every busy value, so a deploy waits for them and refuses after 10 minutes
  ("parked, not killed"). A typed turn whose terminal is gone does not hold deploys.
- **Restart (start-up, with the 3a / 3b handling):** a typed turn keeps `sentAt` (its answer file may still arrive) and
  gets the note "<Tool>'s terminal ended in a NexusHub restart. ⤓ Type it in starts it again." (in `error`, state stays
  `paste`); typing the turn again (`PUT sentAt`) clears the note.

## Web

- `Workspace.tsx`: an `EventSource` on the open chat replaces the 1.5 s chat poll. A 2 s poll remains only while it is
  needed: live Claude output (`cli.run`) while a Claude turn runs, and the machine line while a turn is queued.
- `ChatView.tsx`: a `paste` answer with a note shows it as a warning line; `typeTurn` clears it.

## Tests (`tests/live-push.test.ts`)

1. **Push:** open the stream → first event is the chat; change an answer (`PUT`) → an event with the change arrives.
2. **Deploy parking:** open a seat terminal, type a turn, `PUT sentAt` → health `busy.ownerTurns` = 1; close the
   terminal → 0.
3. **Restart note:** a `paste` + `sentAt` answer in the file before start → still `paste`, `sentAt` kept, note says the
   terminal ended; `PUT sentAt` again clears it.

## Done when

`scripts/check.sh` passes; SIT: a chat answer appears without the page re-reading (EventSource in the network panel);
PR; merge / deploy on the owner's word.
