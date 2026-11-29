# Product extras and the execution planner (design)

Owner-approved in brainstorming, 29 Nov 2026 (redesign area 2). The product page drawings are in the real pages on
SIT (local branch `area2-proto`, example rows only, never merged); screenshots are in `mockups/product-extras/`.
The owner asked for all four pieces, designed step by step with options to choose from; the owner added the
execution planner while answering "priority on 419c".

## 1. Decisions

| # | Question | Owner's answer |
|---|---|---|
| P1 | What "a product's recipes" means | A recipe can belong to a product, run in its projects **and answer its calls** |
| P2 | Product toolbelt | **The product sets the limit**; its projects can only narrow it; recipes answering product calls get **Auto** add-ons only |
| P3 | Recipe answers to calls | **You choose per use case**: live (time limit, then the use case's model answers as a fallback) or queued (ticket now, answer via the planner) |
| P4 | Gate before a recipe answers a use case | **It must pass that use case's exam**, scoring at least as well as the model it replaces; then you approve |
| E1 | Priority on 419c | Replaced by an **execution planner**: scheduled runs and on-demand runs in free windows, managing machines and execution |
| E2 | What it plans | **Everything except live replies** (live product calls and your open chats answer at once; it keeps room for them) |
| E3 | Who goes first | **It proposes a plan; you approve** |
| E4 | Plan not approved in time | **Approved patterns repeat** ("every day", "every week"); new or changed jobs wait for your OK |
| E5 | Where | **Machines › Planner** tab; Home's Inbox says when a plan waits |
| E6 | Durations | **Measured**: a new job learns for **3 runs** (time, memory, model loads, what it waits on), then gets windows sized to its slowest run **+25%** (+50% if its times vary a lot, slowest > 1.5× fastest); re-measured every run |
| E7 | Overruns | **Finish, shift the rest**; anything that would miss its deadline or hit quiet hours moves to the next free window; Home says what moved |
| E8 | Chains | **Both**: "after X" chains you set, and jobs that share a model grouped so it loads once |
| W1 | History | **Decisions + one call summary per day**, newest first; a day opens its calls |
| W2 | Pipeline | **Flow with stages inside**: the product's flow; each NexusHub step shows its recipe's stages as chips with today's numbers; a chip opens that stage's runs |
| W3 | Gallery | **NexusHub's answers + the product's finished work**, both rated |
| T1 | Requests | **The product asks** through an "ask" address (its service key) **+ NexusHub notices** from the call log **+ you write one down** |
| T2 | On Accept | **You pick each time**: work on it here (New chat), hand to the product's session (task note), or make a planner job |
| T3 | "Open the product's session" | **Both**: a terminal tab in NexusHub (product folder, Claude Code started, you drive) **and** Copy the command |
| N1 | Five steps | As drawn (section 7) |
| N2 | Formalize a project | **Project + its threads + its picks** come along; picks prefill steps 2–4; recipes used are offered to link; undo for 10 minutes |

Standing rules that shape this: NexusHub never edits product code (sessions only); Manifold stays local-only and
paper money; YUGA never a product; keys stored hashed and shown once; no paid pay-per-use; 24 GB floor on 419c;
quiet hours 04:30–07:45 and 18:10–18:45 UAE; nothing runs in Manifold's GPU window; downloads need your OK.

## 2. Piece 1 — Product setup (screenshots `area2-setup-*.jpg`)

### 2.1 Use cases served
Each use case shows what answers it and how:
- **one model** (as today: model + fallback);
- **⛓ recipe · live** — the product waits up to a time limit you set (default 90 s); past it, the use case's model
  answers and the call is marked *fallback*;
- **⛓ recipe · queued** — the product gets a ticket at once; the planner runs the recipe in the next window; the
  product collects the answer with its ticket (queued needs the planner, build step 4).

**Change…** switches a use case. Switching to a recipe needs: the recipe is published, it **passes the use case's
exam** with a score ≥ the model it replaces (same exam, measured; "—" if not run), and your OK. A use case with no
exam: you decide after a test run on a sample question. Every switch is a History decision.

### 2.2 Recipes
Every product page gets a **Recipes** box (CineForge's layout lacks one today): the product's recipes with version,
★ rating, runs, and what they answer. **＋ New recipe for <product>** and **Link an existing recipe**. A product's
recipes are offered first in its projects' New chat.

### 2.3 Toolbelt
The same tick boxes as a project (Toolbelt step 4): **Everything on** with exceptions, or **Pick**. It is the limit
for every project in the product — a project can only narrow it. A recipe answering a product call gets only the
product's **Auto** add-ons (nobody is there to press "Give it"); never "Ask me".

## 3. The execution planner (screenshot `area2-planner.jpg`)

**Machines › Planner**: a timeline per machine (419c, Mac) for today and tomorrow, shading quiet hours, Manifold's
GPU window (never planned into) and the room kept for live replies.

- **Plans**: exams, training, scouts, batch and nightly recipe runs, queued recipe tickets, and on-demand requests
  (placed in the next free gap). **Doesn't plan**: live product calls and your open chats — they answer at once;
  the planner keeps room for them.
- **Tomorrow's plan** lists each job: when, where, what it was sized from ("3 runs · 58 min +25%") and its status:
  ✓ approved pattern · ⏳ new, needs your OK · ◌ learning. Buttons: **Approve the plan**, **Approve one by one…**,
  **Move a job…**. Home's Inbox: "Tomorrow's plan waits for you".
- **Not approved in time**: approved patterns (daily/weekly) run; new or changed jobs wait.
- **Learning**: a new job runs in free gaps for 3 measured runs (time, peak memory, model loads, what it waited on),
  then gets windows sized to its slowest run +25% (+50% when slowest > 1.5× fastest). "—" until measured; never a
  made-up time.
- **Chains**: "after X" — it starts after X ends plus X's buffer; if X fails, it waits and Home says so. Jobs that
  share a model are placed together so the model loads once.
- **Overrun**: the job finishes (never cut off); later jobs shift; any that would miss "needed by" or hit quiet hours
  go to the next free window; Home lists what moved.
- **Always kept**: 24 GB floor, quiet hours, GPU window, bookings, one turn at a time per machine (the existing
  machine queue runs what the planner releases).

## 4. Piece 2 — What it did

- **History**: one timeline, newest first. Decisions (use case switches, model promotions, toolbelt/rules changes,
  plan approvals, requests accepted) with who, when and why; plus one line per day of calls ("412 calls · 3 errors ·
  p50 2.1 s", measured from the call log). Clicking a day lists its calls.
- **Pipeline** (combined option 1): the product's flow left to right. NexusHub draws its own steps from the use cases
  at once; you add the product's own steps (e.g. Idea, Shoot, Edit) around them. Each NexusHub step shows its
  recipe's stages as chips with today's runs, time and failures, and queued tickets waiting; a one-model use case is
  a single step. Clicking a chip opens that stage's runs.
- **Gallery**: (1) the answers NexusHub gave the product (recipe, model or fallback), kept only as long as the
  product's data rule allows (e.g. CineForge 30 days), and (3) the product's finished work when it sends it back via
  its ask address (after a change in each product's own session). Both rated ★; ratings feed recipe track records
  and exams.

## 5. Piece 3 — Talking to it

- **Requests** land in the product's Requests box and Home's Inbox, each marked with where it came from:
  - **sent by <product>** through its **ask address** (`POST /api/v1/products/<id>/requests`, its service key;
    starts once the product's own session adds it);
  - **noticed** by NexusHub from the call log (calls to an unknown use case, a big slowdown, repeated errors) —
    suggestions you Accept or Dismiss;
  - **written by you** (＋ New request: what, by when, from which session).
- **Accept** asks where the work goes: **Work on it here** (New chat in the product, request filled in), **Hand to the
  product's session** (a task note its Claude session picks up — for code), or **Make a planner job**. The request
  shows its route and progress; Decline is kept so "noticed" ones don't repeat; Later stays.
- **Open <product>'s session**: (a) a terminal tab in NexusHub, in the product's folder, with Claude Code started —
  you type, NexusHub never does; the task notes waiting for that session are listed beside it to paste; (b) **Copy**
  the folder and start command, for your own terminal or the Claude app.

## 6. Piece 4 — Making a new product

Started from ＋ next to Products, or **Formalize as product** on a project.

1. **Name and purpose** — name, colour, one line; **product folder** (for its session); **data rule** (e.g. stays
   inside NexusHub like Manifold, how long answers are kept).
2. **Use cases** — each with model + fallback, or a recipe (after its exam), live or queued.
3. **Page layout** — pick boxes and place them on the grid (pipeline, gallery, requests offered).
4. **Toolbelt, recipes, rules** — the toolbelt limit, linked recipes, rules for its projects, and its scheduled
   planner jobs.
5. **Keys and create** — mint its service key (shown once), its ask address, review, create.

**Formalize**: the project becomes the product's first project with all its chats; its toolbelt picks, team and
rules prefill steps 2–4 for you to edit; recipes used in its chats are offered to link; undo for 10 minutes.

## 7. How it is built (outline; each step gets its own plan)

- **Products move from code to data**: `shared/products.ts` keeps the built-in five as defaults; new products and
  per-product settings live in `data/products.json` (SIT and tests use their own). Product ids stay lowercase words;
  YUGA is refused.
- **Recipe answering a use case**: the service gateway looks up the use case's answerer; for a recipe it runs the
  recipe's stages (local and subscription only, as today) with the time limit, then falls back to the model; the
  call log records `answeredBy: recipe@version | model | fallback`.
- **Planner**: a job list (`data/planner.json`: job, kind, machine, model, pattern, chain, needed-by, measurements),
  a planner that builds tomorrow's plan from patterns + requests + measurements, and a releaser that hands due jobs
  to the existing machine queue. Pure planning logic in `shared/planner.ts` so it is fully testable offline.
- **History, gallery, requests**: per-product append-only files; the gallery stores answers only within the data rule
  and deletes them after (to the Trash, as all deletes).

## 8. Build order (each its own PR, tested on SIT)

1. **Products as data + Recipes box + product toolbelt limit** (no behaviour change for calls).
2. **A recipe answers a use case, live** (exam gate, time limit, fallback, Use cases box, History decision).
3. **Planner core**: jobs, learning measurements, Machines › Planner timeline, plan + approval, patterns, chains,
   grouping, overrun shift, Home items. Starts with exams and nightly recipe runs.
4. **Queued recipe answers** (tickets via the planner).
5. **History** timeline.
6. **Pipeline** (flow with stage chips; your own steps).
7. **Gallery** (NexusHub answers + ratings; finished work once a product sends it).
8. **Requests** (noticed + yours first; the ask address; Accept routes).
9. **Open the product's session** (terminal tab + Copy).
10. **Making a new product** (five steps + Formalize).

## 9. Not in this design

- Changes inside the products themselves (adding the ask address, sending finished work): done in each product's
  own session, never from NexusHub.
- Area 3 (project extras) and area 4 (Claude in recipes).
