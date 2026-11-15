# NexusHub UI walk-through: 15 Nov 2026

Every Studio screen (`/studio/*`) and the old Control Room (`/`), checked in the browser at about 18:50 UAE while an exam was running on 419c. Problems are grouped under the owner's four complaints.

## 1. Hard to see what's happening

| # | Problem | Where |
|---|---|---|
| H1 | **No page shows what 419c is doing right now.** An exam was running, but Live said "Running now 0 calls · 0 debates". Exams, model swaps and booked jobs are invisible. | Live, Home |
| H2 | **The numbers disagree:** Home says "Models 3 of 4 online", Fleet "3 of 4 providers", Live "Machines 4 of 5 (down: Kimi CLI)". Kimi is switched off on purpose but counted as down. | Home, Fleet, Live |
| H3 | **There is no "needs you" list.** Pending approvals (deploys, downloads, slots, keys) live only in chat. | Home |
| H4 | **Failures aren't explained:** 11 of 24 debates are failed or stopped with no reason in the list, and Think Tank's 60% success rate is shown with no warning. | Debates, APIs |
| H5 | **Loaded models can be out of date:** Services lists gemma under Think Tank while gemma is unloaded. | Services |

## 2. Too technical

| # | Problem | Where |
|---|---|---|
| T1 | **Internal ids everywhere:** `seat.qwen-base`, `manifold.supervisor`, `nexushub.decide`, `fallback`, `Q4_K_M`. | Models, Services, Live |
| T2 | **Long jargon paragraphs,** e.g. the 419c card's note about YUGA windows, `maxLoadedModels` and the phase-2 scheduler. | Fleet |
| T3 | **The model table crams 6–8 exam scores into one cell;** you can't see which model is best for a job. | Models |
| T4 | **Confusing seat label:** "Kimi · gemma4:31b" (the Kimi seat now served by gemma). | Services |

## 3. Looks and feels dated

| # | Problem | Where |
|---|---|---|
| D1 | **Two different apps.** `/` opens the old dark Control Room (dense console, Kimi advisor, "Design workflow" by Kimi). The newer Studio is at `/studio`. | `/` |
| D2 | **Every page shows a black screen for about 2–3 s on load,** and the tab title says "Control Room" until the page appears (one large shared bundle of 500 kB+). | all |
| D3 | **US dates** (10/12/2026) instead of 12 Oct. | Debates |
| D4 | **Home is only an "Ask the panel" form;** there's no overview. | Home |

## 4. Can't do things from it

| # | Problem | Where |
|---|---|---|
| A1 | **No buttons** for running an exam, swapping, loading or unloading a model, booking a 419c slot, approving a deploy, or comparing two models' answers. | Models, Fleet |
| A2 | **No way to see or act on the Workbench** (prompts, projects, flows); it doesn't exist yet. | — |

## Proposed redesign (W7)

1. **One app.** Studio becomes the only UI at `/`, and the Control Room is retired. Pages load in under a second: split the bundle and show a light loading screen.
2. **A "Today" page as Home**, with three blocks:
   - **Machines:** what each one holds and is doing now (live calls, exams, booked jobs), in one consistent count.
   - **Needs you:** each pending decision with a one-click Approve or Decline button.
   - **Recent results:** exams, debates and flows, each with a one-line plain verdict.
3. **Plain words by default**, with technical ids shown only on hover or in a "details" drawer. Dates in UAE format.
4. **Models page as a scoreboard:** jobs down the side, models across the top, the best one per job highlighted, and buttons for "Run exam" and "Compare answers".
5. **A Workbench section** (Prompts, Projects, Flows), designed in the new style from the start.
