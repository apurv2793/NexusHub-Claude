# Phase 5c: Chat views, Type-it-in spotlight, Stop for paste tools, restart banner Implementation Plan

> **For agentic workers:** lean plan (owner preference); code is written test-first in the branch.

## Goal (owner decisions 24 Nov)
- **EC-1 Y:** two views of a chat. A "Sentences": every tile says its state in one plain sentence ("Qwen · Against ·
  typed: press Enter in its terminal"). B "Track + sentences": the same, plus a strip of cells across the top
  (round × seat; green done · amber needs you · grey waiting · pink stopped/error); a click jumps to the tile. Switch in
  the chat header; the last choice is the default for chats that have none (the Before-you-start card gets it in 5d,
  the Your-defaults file in 5f).
- **EC-2 B:** ⤓ Type it in opens a spotlight: the page dims, the seat's terminal comes to the centre with one
  sentence and "Enter k of N" for the question; Esc, Close or the answer arriving lifts it.
- **EC-5 B:** ■ Stop on a typed Qwen / Antigravity / Kimi turn: NexusHub stops waiting at once (turn "stopped by you",
  a late answer is ignored; server side exists since 3a) and the spotlight asks the owner to press Ctrl-C in the tool.
  NexusHub never presses a key there. The round-review card lists stopped turns with ↻ Redo / Skip this seat.
- **EC-6 A:** after an unplanned restart, one banner on the chat: "NexusHub restarted at 03:12", one line per affected
  seat with its action (↻ Redo uses quota / ⤓ Type it in); nothing re-runs without a click; the line goes when the
  owner acts. The turn's `meta.json` records `restartAt`.

## Server
- Answer `restartAt?: string` set by the start-up handling of interrupted / typed turns (3a/3b/3c), cleared when the
  answer changes state or is typed again; written to `meta.json`.
- Answer `skipped?: boolean` (PUT `{skipped: true}` on a stopped / failed turn): the chain treats it as finished
  (`ready()`), prompts never quote it; any new state clears it.
- Chat `view?: 'sentences' | 'track'`; `PATCH /chats/:id {view}`.

## Web (`ChatView.tsx`)
- `turnState(n, i) → { tone, text }` feeds the tile sentence and the track cells.
- Header chip "View: Track + sentences / Sentences" (saves to the chat and remembers the last choice locally).
- Spotlight overlay (one at a time) renders the seat's terminal (the stream replays its buffer).
- ■ Stop on typed turns; ↻ Redo on a stopped cloud turn puts it back to "your turn" (not "pending").
- Restart banner above the view.

## Tests (`tests/chat-views.test.ts`)
1. A skipped stopped turn lets a recipe / debate chain go on; the next prompt does not quote it; Redo clears `skipped`.
2. `PATCH view` accepts the two values, refuses others, keeps the title.
3. Restart: a running turn and a typed turn in the file before start get `restartAt`; typing again clears it;
   `meta.json` has it.
