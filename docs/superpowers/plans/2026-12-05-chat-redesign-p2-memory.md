# Chat redesign Phase 2 — Memory and knowledge

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** a NexusHub restart loses nothing: the dock's waiting line comes back, and each AI gets its memory of each chat back (memory note always; the tool's own resume where its card says so). Turns can also see a project's code (CodeGraph) and map (graphify). Memory notes are copied to Obsidian. A memory bench measures which memory method suits each AI.

**Architecture:** builds on Phase 1 (`shared/dock.ts`, `server/services/dock.ts`, `server/routes/dock.ts`, merged in PR 255). New pure helpers go in `shared/dock.ts`; the memory note and the knowledge excerpts get their own small services so `dock.ts` stays about desks and queues.

**Spec:** `2026-12-05-chat-redesign-design.md` §4.1. **Roadmap:** Phase 2.

**Test port:** 3968. Test desks use the locked-down shell from `tests/dock.test.ts` (moved into `tests/helpers.ts` as `deskShell(dir)` so every terminal test shares it).

---

## File structure

| File | Change |
|---|---|
| `shared/dock.ts` | Card fields `memory`, `sessionStart`, `resume`, `quit`; `checkCard` covers them; `fill(template, bin, line, session)`; `deskInput(note, extras, input)` builds `in.md`; default cards: Qwen/Claude `both` + session/resume/quit, Kimi/Antigravity `note`, no quit until checked |
| `server/services/dockState.ts` (new) | Load / save the dock's state file (`NEXUSHUB_DOCK_STATE`, default `data/dock-state.json`): per provider `current`, `queue`, `lastFiled`, `sessions{owner: {id, started}}`, `loaded` (the chat whose memory the running tool holds) |
| `server/services/memoryNote.ts` (new) | `noteOf(owner, provider)`, `addToNote(owner, provider, label, text)`, shortening past `NOTE_MAX` words (local drafter, else trim oldest), Obsidian copy (`NEXUSHUB_VAULT_DIR`; off when unset or missing) |
| `server/services/knowledge.ts` (new) | `codeFor(projectId, query)` (CodeGraph sync + explore), `mapFor(projectId, query)` (graphify explain), both via `execFile` (no shell), capped, key lines removed (`holdsKey`), plain errors; bins `NEXUSHUB_CODEGRAPH_BIN` / `NEXUSHUB_GRAPHIFY_BIN` |
| `server/services/dock.ts` | Uses dockState (save after every change, restore at start); pump builds `in.md` with the note and extras; start / resume / quit / wait-for-quit flow; per-chat session ids; turn options `memory` (bench override), `sees` |
| `server/routes/dock.ts` | `POST …/turns` accepts `sees: { project, code?, map? }` and `memory?` (note / resume / both, bench only); `GET /api/v1/dock` shows `loaded`, `phase` (typed / quitting / waiting-for-quit) |
| `scripts/paste-standin.sh` | `/exit` and `/quit` end the stand-in; `PASTE_STANDIN_FULL=1` answers with all of `in.md` (the bench can see what was recalled) |
| `scripts/memory-bench.ts` (new) | Drives the dock API: plant facts → detour chat → (restart) → ask; scores recall, words, Enters, time per AI per mode; writes `docs/memory-bench/<date>.md` |
| `tests/dock-memory.test.ts` (new, 3968) | Server tests below |
| `tests/dock-cards.test.ts` | New card fields, `fill`, `deskInput` |
| `tests/helpers.ts` | `deskShell(dir)` |

## Behaviour (what the tests pin)

1. **Saved waiting line.** Every enqueue, front, pump, file and session change writes the state file atomically. On start, slots load from it; a `current` turn is re-delivered on the first tick into a fresh desk terminal (its `in.md` rewritten from the saved input); if its answer file is already there and stable, it is filed instead. Terminal ids are never saved.
2. **Memory note.** After filing, the answer is appended to `runs/<owner>/memory/<provider>.md` as `## <label>` + text. `in.md` = note section (if the card's memory includes `note` and a note exists) + extras (code / map) + `# This turn` + input. Past `NOTE_MAX` (1,500 words) the older entries are replaced by a local-drafter summary (marked "shortened by <model>"); if the drafter fails, the oldest entries are dropped with a line saying so. The newest answer is never shortened.
3. **Sessions.** Per (provider, owner) a UUID. Tool not running: card with `resume` and a started session → `resume` line; else with `sessionStart` → `sessionStart` line (session marked started); else `start`. `loaded` = owner.
4. **Chat switch.** Tool running and `loaded === owner` → pointer. Tool running, other chat loaded: card with `quit` → type quit, phase `quitting`; tick waits until the tool has stopped, then types the start/resume line (phase `typed`). No `quit` → phase `waiting-for-quit` (status says "quit <tool> to switch chats"), then the same.
5. **Sees.** `sees.project` = a workspace project id with a folder. `code`: if `<folder>/.codegraph` exists, `codegraph sync -p <folder>` then `codegraph explore -p <folder> --max-files 6 <query>`; else "This project's code is not indexed (run codegraph init in it)." `map`: `graphify explain <query> --graph <folder>/graphify-out/graph.json` + the graph file's date; missing graph → plain message. Output capped at 24,000 characters each; lines where `holdsKey` is true replaced by `[line removed: looked like a key]`. Timeouts 20 s. Nothing in the folder is written except CodeGraph's own index.
6. **Obsidian.** After each note change, the note is copied to `<vault>/NexusHub-Chats/<owner>/<provider>-memory.md` (one-way).
7. **Bench.** `memory` on a turn overrides the card for that turn only (bench use). The bench script prints and saves a table: provider × mode → facts recalled (of 3), words in `in.md`, Enters, seconds.

## Tasks

- [ ] **1. Cards:** fields, checks, `fill`, `deskInput`, defaults — tests first (`dock-cards.test.ts`).
- [ ] **2. `deskShell` into helpers;** `dock.test.ts` uses it.
- [ ] **3. dockState + restore** — test: queue two turns, stop the server, start it again, the queue and current turn are back and re-typed; an answer written while stopped is filed.
- [ ] **4. Memory note** — test: two filed answers → second `in.md` holds the first; past the limit the stub drafter's summary replaces older entries; drafter down → trimmed with the notice; Obsidian copy written.
- [ ] **5. Sessions + chat switch** — test (stand-in Claude/Qwen bins that run `sleep`-style programs so `toolRunning` is true): first line has `--session-id <uuid>`; switch types `/exit`; after the stand-in exits, the next chat's line; back to chat A uses `--resume <A's uuid>`; card without quit waits.
- [ ] **6. Knowledge** — test with stand-in `codegraph` / `graphify` scripts (print fixed text including a fake key line): excerpt in `in.md`, key line removed, no index → plain message, no project → 400.
- [ ] **7. Stand-in + bench script**; bench run with stand-ins on SIT.
- [ ] **8. Mutation proofs:** state not saved → restore test fails; note not added to `in.md` → memory test fails; switch without quit → switch test fails; key filter off → knowledge test fails.
- [ ] **9. check.sh, SIT checklist (roadmap Phase 2), PR.** Merge on the owner's word.
- [ ] **10. Real-tool memory bench with the owner**, then set each card's standard from the results (small follow-up PR).
