# NexusHub multi-model runs: build plan overview

> **For agentic workers:** this file is the map. Each phase gets its own detailed plan
> (`docs/superpowers/plans/2026-11-26-phase<N>-<name>.md`), written when the phase before it has merged, so it is
> written against the code as it then is. Execute a detailed plan with superpowers:subagent-driven-development
> (lean mode, owner preference) or superpowers:executing-plans.

**Goal:** build the owner-approved design `docs/superpowers/specs/2026-11-26-multi-model-runs-design.md` (approved
26 Nov 2026, with D-7: Kimi becomes owner-driven like Qwen).

**Why phases:** the design spans about fifteen independent units (section 6 of the design). One plan for all of them
would be thousands of lines written against code that the early phases change. Each phase below ends with working,
tested software that is merged and deployed on its own.

**Rules for every phase** (from `NexusHub/CLAUDE.md` and the owner's standing rules):
- Work on a branch from `main`; open a PR into `main` on the `claude` remote (`gh -R apurv2793/NexusHub-Claude`).
- Before every commit: `npm run lint`, `npm --prefix web run lint`, `npm test` (the build runs in a throwaway folder
  through `scripts/check.sh`, the pre-push hook; needs `export PATH=~/.hermes/node/bin:$PATH`).
- CI only on the 419c runner; zero GitHub-hosted minutes.
- Tests offline: stand-ins only (`scripts/paste-standin.sh`, fake CLIs); no real model, Laya or Kimi calls.
- A bug fix lands with a test that fails without it. Unmeasured values are `null` / "—".
- Merge and deploy only on the owner's word; deploy freeze windows 05:05–07:30 UAE and 09:10–09:45 New York.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Phases

| Phase | What it delivers | Design refs | Solution-plan step | Size | Gate before the next phase |
|---|---|---|---|---|---|
| **0** | Kimi joins the owner-driven tools (typed, owner presses Enter; first turn = start Kimi + pointer); headless `kimi -p` refused; Terms note updated; Ask all any number from 3 (D-8). **PR 185** | D-7, D-8, §2 rule 2 | (1, extended) | S | merged + deployed; owner runs step 1b |
| **1b** | **Owner test on the real tools:** Qwen, Antigravity, Kimi (see "Step 1b" below) | AP-24, AP-59 | 1b | owner | results recorded; if a tool fails to save its answer file, phase 2 starts with the fix |
| **1** | (plan: `2026-11-26-phase1-run-folders.md`; **PR 186, live 26 Nov**) Run folders: `data/runs/<chat>/`, `run.json`, seat folders, `meta.json`, one answer layout, migration of `data/cli-tasks` | §4, D-3 | 2 | M | old chats still open; new runs write folders |
| **2** | (plan: `2026-11-26-phase2-metering.md`; **PR 187, live 26 Nov**) Metering: measured / attributed by time / `null` per seat and tool | HM-1, NC-1 | 3 | S | token chip + Home bars read real numbers |
| **3** | (split: 3a `2026-11-26-phase3a-server-runner.md` **PR 188, live 26 Nov**; 3b `2026-11-26-phase3b-machine-queue.md` **PR 189, live 26 Nov**; 3c `2026-11-26-phase3c-live-push.md` **PR 190, live 26 Nov**; 3b machine queue + parking, 3c live push + deploy parking) Turn runner + machine queue: turn states, rounds, review pause, stop, restart recovery, one turn per machine with line-up, parking | EC-3/5/6, MC-1/2 | 4 | L | a debate survives a server restart; never 2 turns on one machine |
| **4** | (plan: `2026-11-26-phase4-context-summaries.md`) Context rule + local summaries + quota line | RC-2, D-5 | 5 | M | rounds carry full / summary / none as set |
| **5** | Prompt templates, review state + steer, structured judge (Standard / Thorough), run rating, history, compare; page 1 v3 card, Existing chat views, spotlight, stop, restart banner, Your defaults file | NC-1..4, EC-1..7, PJ-1..3, ST-4 | 6a | L | pages 1–3 match sheets 68, 32, 38 |
| **6** | Recipes drive chats: stages, branches, loops with max, canvas wiring, track record, two run buttons | RC-1..5 | 6b | L | a published recipe runs end to end |
| **7** | Memory service + Memory page; archive service | PJ-4, PJ-5, ST-2 | 7 + new | M | unapproved lesson never in a prompt; archive pack → unpack identical |
| **8** | Model registry: rows per thinking level, trial lane, job map, promote gates; then the Inkling "medium" exam run | MD-1..3 | new | M | Inkling medium results recorded with sources |
| **9** | Products split (Greyspace paused, Ashbound new) | PR-1..3 | new | S | Greyspace history intact |
| **10** | Needs-you feed, Home (usage, Needs you), frame badge + counter, notifications | HM-1..3, FG-1, page 9 | new | M | badge = counter = Home count |
| **11** | Settings pages: Terms cards, Appearance (themes + Customise…), Your defaults UI | ST-1, ST-3, ST-4, VS-1 | new | M | theme switch keeps tool colours |
| **12** | Guides rewrite (122 steps) + helper: Show me (ghost), Synapse threads, ambient nudges, ⌘/ ask (local) | FG-2, helper B+D+F | new | L | every guide passes as a journey test |

The solution plan's own rule stays: phases 6 and 7 are large and wait until phases 1–4 have proven themselves in use.
After phase 12: the **experiment phase** (owner, 24 Nov): run every set template and new recipe; results feed lessons
and recipes.

## Step 1b (owner test, after phase 0 is deployed)

Done on the live app (http://localhost:3200 on the Mac), with the real tools, one at a time. For each tool, write down
four things: **Enters pressed, approval prompts answered, did it save the answer file, did NexusHub pick it up by
itself.**

1. **Qwen:** New chat → Single → pick **Qwen · Alibaba** with a model → ask a short question ("Name three risks of
   weekly releases, one line each.") → Start → in the chat, **Your turn → ⤓ Type it in** → the Qwen terminal shows the
   typed command → press **Enter** in that terminal → if Qwen asks permission to write the answer file, allow it (note
   whether you had to) → wait for the tile to show the answer.
2. **Second turn (pointer):** ask a follow-up in the same chat → ⤓ Type it in → a one-line "Read … save to …" is typed
   into the running Qwen → **Enter** → wait for the answer.
3. **Antigravity:** same two turns with **Gemini · Antigravity**.
4. **Kimi:** new chat with **Kimi switched on** → same two turns. First turn: ⤓ Type it in types `kimi -m …` →
   **Enter** starts Kimi → ⤓ Type it in again types the pointer → **Enter**. Second turn: one Enter.
5. If an answer never appears after a few minutes: look in the chat's task folder for a file ending `.answer.md`;
   note what the tool did instead.

Expected: Qwen and Antigravity 1 Enter per turn, Kimi 2 on the first turn then 1; approvals noted; every answer picked
up. The results decide whether phase 1 needs a fallback (Qwen's session log, or a "Paste it yourself" path).
