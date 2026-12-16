# Changes

What changed in each version, newest first. Settings › About › Changes shows this file. Only what the git history
shows is written here.

## Walkthrough fixes: Chats guide — 16 Dec 2026
- The Chats page's **? Guide** is called Chats (it said Workspace) and its first step points at the Chats icon (it named a ✦ icon that isn't there). The Recipes guide is called Recipes, like its rail button (it said Recipe studio). A test now keeps every guide named like its page in the side rail.
- The New chat screen (where Chats opens) has its own **? Guide** and **✦ Show me** buttons by the title; it had none, so the Chats guide could not be opened there.

## Walkthrough fixes: Chats — 7 Dec 2026
- The chat list on the left shows as soon as your chats are read, instead of saying "no standalone chats yet" (and "0 served" under each product) for a few seconds while the machines were checked. Until then it says "loading your chats…" and "…".
- The browser tab names the page you are on (e.g. "Chats · NexusHub"; it said "NexusHub · Today" everywhere), and the rail calls the chats page **Chats** (it said Workspace).

## Desktop launchers — 7 Dec 2026
- Two Desktop icons, made by `bash scripts/launchers/install.sh`: **NexusHub-Claude PROD** (live app, :3200) and **NexusHub-Claude TEST** (test copy, :2200). Each starts its server only if it is down (PROD never restarts a running server) and opens it in a Google Chrome tab.

## Chat redesign — 5 Dec 2026 (on main, version number not raised yet)
- Inkling 2 Mini on the MacBook, planned so it doesn't overload it (owner, 6 Dec): product calls go before chat turns on the same machine (a chat turn waits and starts as soon as the call ends); chats run Inkling at 'medium' thinking and unload it as soon as its turn ends (registry chatThink / chatUnload). Inkling is now Greyspace's game-code maker (Laguna, then Ornith, backup; the checker is always another model). Promote and Undo now accept a model named with ":latest" (they refused Inkling).
- Inkling 2 Mini is a final (live) model, no longer on trial. 419c's models take part however slow the link is: a local turn that times out or can't reach its machine is tried again in the machine's line until it answers (the owner's Stop, Drop or Swap ends it), and an away machine's models can still be picked (their turns wait). A failed local turn is no longer filed as "(empty answer)".
- Models on a slow machine stay pickable: the model list waits up to 6 s for a machine and, when it still does not answer (or the watchdog last saw it offline), keeps its last report, so 419c's models no longer vanish from the AI pickers. The health check waits up to 20 s before calling a machine offline (419c's link swings between 0.5 and 10 s), and the model list falls back to what the health check last saw. Models on trial (e.g. Inkling 2 Mini) can take part in chats, marked "on trial"; a model whose machine is away for a moment shows greyed with the reason in + add.
- ⛓ Next recipe on a finished chat: pick any recipe, change its AIs and steps for this run, add a note, then **Continue here** (the steps run on in the same chat and AI windows, which remember everything) or **New chat** (a separate chat that reads this one). Draft treaty now follows the Standoff that is running.
- One dock: one live terminal per AI (Qwen, Antigravity, Kimi, Claude, plus any you add in Settings › Dock); NexusHub writes each AI's `in.md`, types one line, you press Enter; answers are filed into the chat's folder (PR 255).
- Memory and knowledge: the dock's waiting line survives restarts; a memory note per chat per AI; code (CodeGraph) and a project map (graphify) can be brought into a chat (PRs 256, 263).
- Recipes are chains of blocks (Ask, Ask many, Round, Check, Pause, Tally, Verdict); Single, Duel, Debate, Ask all and the new Standoff → Treaty are built in; old templates converted (PRs 257, 258).
- New screens: one start screen, a running page for every recipe, the dock; a recipe builder with a local-AI helper, test run and versions (PRs 259, 260).
- Removed: spotlight, Run console strip, terminals in tiles, Track view, the 3-step wizard; older chats stay readable (PR 261).
- ✕ Drop (chat ⋯ menu): an AI can leave a running chat, e.g. when it hits its usage limit; the run goes on with the rest (at least two). The "I accept" line now lists only the AIs still in the chat.
- Two sample runs on SIT with stand-in tools: a full Standoff → Treaty watched screen by screen, and every recipe at once plus chaining.
- Design: `docs/superpowers/specs/2026-12-05-chat-redesign-design.md`; roadmap and phase plans in `docs/superpowers/plans/`.
- Simpler dock: each chat has its own window per AI, open until the chat is closed (⋯ Close chat, or Trash). The first turn types the start line, later turns only the pointer. No line between chats, no quitting to switch chats, no memory modes, no memory bench. One desk folder per AI, so each tool asks to trust it once; each chat has its own `in.<chat>.md` and answer file there. After a NexusHub restart a window reopens and resumes the tool's own session for that chat (Qwen, Claude) or gets the memory note (Antigravity, Kimi).

## 3.0.0 — 28 Nov 2026
- The multi-model runs build, phases 0–12.
- First: each chat gets its own run folder; token use is measured (Claude) or attributed (Qwen) and says which; turns run on the server; one chat turn at a time per machine, in a first-come line; the open chat updates live; earlier work goes into a turn in full, as summaries, or not at all.
- Phase 5: a review between debate rounds; a structured judge and a run rating; chat views; new chat with a seat list and a Before-you-start card; project run history with compare; Your defaults read by every page.
- Phase 6: recipes run inside chats, with a stage prompt editor and a track record.
- Phase 7: lessons from your runs (Memory page) and archiving of old runs (packed small, opened back on click).
- Phase 8: thinking levels per model; a trial lane with promote per job behind a score check; Antigravity's models under their own tile.
- Phase 9: products split: Ashbound new, Greyspace paused (read-only), Manifold locked.
- Phase 10: the Needs-you feed on Home and every page, and phone alerts for stopped runs.
- Phase 11: Settings pages: Terms cards, themes with Customise and a readability check, Your defaults.
- Phase 12: guides rewritten (155 steps) and the helper: Show me, Threads, nudge, ⌘/ ask.
- Full journey test data for the SIT copy; health reports the version.

## 2.0.0 — 28 Sep 2026
- The first version in this history: the server split into modules, saved in a SQLite database, set up from environment settings.
- The version number stayed 2.0.0 for all the work up to 3.0.0.
