# NexusHub roadmap: November 2026

Plan written 15 Nov 2026 for the owner's review. Nothing in it is built yet.

## Where NexusHub is heading

Today NexusHub **serves** models to products (Manifold, Greyspace, CineForge, SIDESHOW) and **tests** them on exams. Next it also **does work itself** on your local models, in three ways:

1. **Prompts:** saved, versioned instructions you can run on any model and compare.
2. **Projects:** a folder plus a goal. A local-model agent reads, plans and proposes changes, a little like Claude Code but running on your own machines.
3. **Flows:** saved recipes ("draft → check → fix up to 3× → report") that run on a schedule, a button or a product call.

Claude Code can use all of this. When it has heavy work, it hands it to NexusHub, so your local models do the lifting and Claude checks the result.

## The bottleneck to design around

419c holds **3 models at once** (Ollama limit) in 121 GB. It is shared by live product calls, exams, training and now Workbench and Claude Code work.
- **Everything goes through one queue with priorities:** live product calls first, then Claude Code hand-offs, then Workbench and flows, then exams and training.
- **Models are never swapped unannounced:** a swap is a booked slot, announced to the products, with an automatic swap-back. This is what went wrong on 15 Nov.
- **After 419c's Sunday 07:02 reboot,** the usual 3 models reload by themselves (today they don't).

## Workstreams

| # | Workstream | What you get | Size |
|---|---|---|---|
| W0 | **Qwen vs Qwen test** (running) | Verdict on `qwen3.8-heretic:27b`, with and without its prompt modes | finishing tonight |
| W1 | **Claude Code ⇄ NexusHub bridge** | A connector (MCP server) that gives Claude Code tools: ask a local model, see what's loaded, run a prompt/flow/project task. A `claude.assist` service with its own key and log. A short rule telling Claude when to hand work off. | small (2–3 PRs) |
| W2 | **Workbench: Prompts** | Prompt library: write, version, run on 1–4 models side by side, score, promote a prompt to a service | medium |
| W3 | **Workbench: Projects** | Project = folder + goal + chat. The local agent can read and search files, plan, and propose edits as diffs. You (or Claude) approve. Checks run in a sandbox. No network, and nothing outside its folder. | large (staged) |
| W4 | **Workbench: Flows** | Saved recipes on the existing debate engine; triggers: schedule, button, API. First flows: nightly log triage, Greyspace draft → compile → review | medium |
| W5 | **419c scheduler** | The priority queue, booked swap slots, auto reload after reboot, a "who's using 419c" view | medium |
| W6 | **Alibaba Cloud narrow trial** | A cloud provider limited to Think Tank, planning and exams; never Manifold data. Free quota first, then a daily spend cap. Also fixes NH-19 (one model in every seat when 419c is down). | small, once you share the key |
| W7 | **UI/UX redesign** | A walk-through of every screen, then a plain-language **Today** page (what's running, what needs you, with buttons), then every screen restyled. The Workbench screens are designed in the new style from day one. | large (staged) |
| W8 | **Product requests** | CineForge: end keyframe, quality check, two-stage video, character sheets. Greyspace per-folder rules. SIDESHOW keys (SS-01). | medium each |
| W9 | **Backlog and reviews** | Study 2 code claims (read-only check), NH-20 (Qwen effort level), T-FLAKY, Ettin referee promotion, the Kimi and other study items | ongoing |

## What Manifold needs (Manifold session, 15 Nov; the owner decides)

- **Moves to NexusHub:**
  - the nightly factory's idea asks, as a flow returning checked JSON recipes;
  - the weekly autopilot idea batch (the first flow candidate);
  - the G-generator GPU runs, as booked scheduler jobs;
  - validator and supervisor stay NexusHub services.
- **Stays in Manifold:** backtests, the luck gate, the trials ledger, the autopilot runner and judge, Paper Lab, and the whole trading path (orders, risk gate, kill switch, price heartbeat), plus the dual-mind lease and fencing. None of these ever goes through a shared queue.
- **Requirements on NexusHub:**
  1. a **status call** (resident models, gemma state, the lead marker), replacing chat messages;
  2. a **reserved factory block** 05:30–07:00 UAE (ornith, gemma and qwen resident), or an explicit "unavailable", with no silent fallback;
  3. the **exact model and version** on every answer;
  4. the scheduler **counts Manifold's 419c CPU and memory jobs** (07:15 merge, about 6.6 GB);
  5. a **hard local-only rule, plus a test, for every `manifold.*` use case** before the Alibaba trial.

## Order

**Phase 1: this week**
- W0 finish and give my recommendation.
- W1 bridge, so Claude Code starts using local models at once.
- W7 walk-through (screenshots and a problems list, read-only).
- W5 first part: auto reload after reboot, plus booked swaps.
- W9 study-2 check.

**Phase 2: next week**
- W7 Today page.
- W2 Prompts.
- W6 Alibaba, once the key and region are in.
- W8 CineForge end keyframe.

**Phase 3: after that**
- W3 Projects, step by step:
  - first, read-only: it plans and explains;
  - then it proposes diffs;
  - then it runs checks in the sandbox.
- W4 Flows.
- The rest of the W7 restyle.
- The other W8 items.

Each step is its own PR with green CI. I check in with you after each phase. Nothing on 419c changes without a booked slot.

## Decisions I need from you

1. **W1:** OK to add the NexusHub connector to Claude Code's settings on this Mac?
2. **W3:** may Projects ever *apply* changes by themselves, or always wait for an approval? (Recommended: always wait, at least to start.)
3. **W3:** which folders may a Project use? (Recommended: one folder per project that you pick. Never the product repos' live copies without your yes.)
4. **W6:** your Alibaba region, and the key placed in a file (I'll send the one-line command).
5. **Priority:** is the order above right, or should something move up (for example the UI before the Workbench)?

## Safety rules that carry over

- **Paid and cloud use:** none beyond the W6 scope. Manifold data never leaves your machines.
- **Keys:** only in files, never in chat.
- **Downloads:** your yes per model.
- **Deletes:** permanent deletes go to the Trash.
- **419c and YUGA:** no installs on 419c by me. YUGA is never touched. EdgeXpert India is not involved.
- **Projects** cannot reach the internet and cannot touch anything outside their folder.
