# The Citadel: module specifications (one per building)

**Companion to** `docs/CITADEL-PLAN.md`, which holds the decisions, phases and fallback rules. This file says exactly what each building does: what the owner sees, every action, the endpoint behind it, the rules, and how to check it in Studio.

**Every interior uses one shared layout:**
- header: fantasy title · plain subtitle · live status;
- body: the module;
- footer: "Open in Studio ↗" · "Was in the old UI".

**Every module has four states:** loading (skeleton), empty (says what will appear and how to add the first item), error (what went wrong + Retry), normal.

**Every risky action (⚠)** opens a confirm dialog that says what will happen. "Keep it" is the default.

**Every secret** is shown once, with Copy and "I've saved it".

**Endpoints** are under `/api/v1` unless they start with `/v1`. Request shapes are in `docs/FRONTEND-API.md`.

---

## Part A: the three walkthroughs the owner asked for

### A1. Panels (templates): create a new one, edit one, and the visual flow view with its editor

**Where:** the **Recruiting Hall** (B6) holds a panel's settings and its agents. The **War Table** (B7) is the visual flow view and editor of the *same* panel. They are two views of one draft, and switching between them keeps all changes.

**What a panel is (today's data, `WorkflowTemplate`):**
- title, category, description, overview;
- protocol (Dialectic · Red team · Task breakdown · Delphi · Converge), rounds (1–10), agreement target (5–100%);
- may ask you questions (yes/no + how many);
- **agents** (each: name, role, stance, instructions, model or seat, creativity, colour);
- **flow diagram** (a box per agent with a position and phase; arrows of a type: proposes / critiques / concedes / combines / hands over);
- an example walk-through, tags, and a service contract (what a caller must supply when it is published as an API).

**Create a new panel. Three ways in, one editor out:**
1. **From scratch:** Recruiting Hall → "Found a new guild".
   - Opens the editor with 3 agents on today's seats: Qwen, Laguna, Gemma, all neutral contributors (the house default).
2. **From a sentence ("Quick draft"):** type what the panel should do.
   - `POST /templates/generate-from-prompt` returns a draft. It is rule-based, on real seats, and invents no numbers.
   - The draft opens in the editor. Nothing is saved until "Save".
3. **With the advisor:** Seer's Tower (B8) → "Design from a goal".
   - `POST /advisor/design` returns suggestions.
   - "Open in editor" loads one as a draft; "Accept" saves it directly (`POST /advisor/sessions/:id/suggestions/:sid/accept`).
4. **Save:** `POST /templates`. The new guild hall rises in the Guild district, with its banner in the panel's colour.

**Edit an existing panel:**
1. Guild hall → "Edit this guild" (custom panels), or "Make my own copy" (built-in panels, which cannot be overwritten). Either opens the Recruiting Hall with the panel loaded (`GET /templates/:id`).
2. Change anything in the **Settings** tab or the **Agents** tab (A2), or switch to the War Table for the flow view.
3. **Save:** `PUT /templates/:id`.
   - **Evolve:** "Ask the seer to improve it" (`POST /advisor/refine-template`).
   - The suggestion appears as a side-by-side diff (old ↔ proposed). Accepting saves a **new version** (version n+1, linked to its parent); the old version stays listed under "Earlier versions".
4. **Delete ⚠** (custom panels only): `DELETE /templates/:id`. The confirm says how many debates used it; those debates stay.

**Visual flow view (War Table):**
- **The table:** a map table seen from above (3D), or the war-room wall (Pixel).
  - Each agent is a **piece** in its colour, carrying its name and role.
  - **Lanes** show the protocol's rounds, e.g. Converge = "independent proposals" → "shared draft, review and sign-off". Lane names come from the protocol (the engine's round titles).
  - **Arrows** show who answers whom and how (proposes, critiques, concedes, combines, hands over).
- **Editing in the flow view:**
  - **drag** a piece to arrange it;
  - **speaking order:** each piece has a numbered seal (1st, 2nd…). Changing the number reorders who speaks first in every round. *This changes how the debate runs.*
  - **draw an arrow** from one piece to another and pick its type; click an arrow to relabel or remove it;
  - **click a piece** to open its agent card (same fields as A2);
  - **add / remove a piece:** add opens a blank agent card; remove asks first;
  - **auto-arrange** (lays pieces out by phase) and **zoom / pan** (from the old prototype's node builder).
- **Honest label, always visible on the table:** *"Agents speak in the order shown, every round. Arrows document intent; they do not change who speaks."* Today's engine runs agents in turn and does not branch. If branching flows are wanted later, that is a backend change (§C, A7).
- **Run from the War Table:**
  - "Start a quest with this guild" → `POST /templates/:id/instantiate` (practice-run option).
  - "One-off battle, don't save the guild" → `POST /workflows` with the drawn roster (2+ agents, validated).
  - Either way the party marches to the arena.
- **Save:** same as the Recruiting Hall (`POST` / `PUT /templates`). Positions, arrows and order are saved with the panel.

**Validation before Save** (the same rules the server enforces for debates):
- 1–12 agents;
- every agent has a name, a provider that exists, a model, and creativity 0–2;
- the protocol is one of the five;
- rounds 1–10; target 5–100%.

Errors appear next to the field in plain words, e.g. "Laguna's model server isn't one NexusHub knows". The server applies the same check (backend addition A1).

**Verify in Studio:** the panel appears in Studio → Panels with the same agents. Running it from Studio gives the same speaking order.

### A2. Assigning roles: who each agent is, and which model plays it

There are three layers. The Citadel shows all three, each in its own place:

| Layer | What it decides | Where in the Citadel | Endpoint |
|---|---|---|---|
| **1. The agent's part** (per panel) | Name, role, stance, instructions, creativity, colour | Agent card: Recruiting Hall → Agents tab, or click a piece on the War Table | `PUT /templates/:id` |
| **2. Which model fills the seat** (fleet-wide) | e.g. "the Qwen seat is served by qwen3.8:27b on 419c, backup Gemma" | **Armoury** (B13) seat board; change it in the **Alchemist's Lab** (B16) | `GET /deployments`; `POST /deployments/:key/promote` ⚠ · `/rollback` ⚠ |
| **3. Role locks** (per model) | A model reserved for one job only (e.g. the MANAS signal model) | Armoury: a lock icon with "reserved for …" | read: `GET /model-register`; edit: backend addition A4 |

**The agent card, field by field:**
- **Name:** free text.
- **Role:** free text with suggestions from existing panels (e.g. "Primary Solution Architect", "Failure-mode analyst").
- **Stance:** pick one, each with a one-line plain meaning.
  - *Contributor:* argues on merit; this is the default.
  - *Proponent:* builds the case for.
  - *Skeptic:* hunts for weaknesses.
  - *Arbiter:* weighs and reconciles.
  - *Empiricist:* asks for evidence.
  - *Safety auditor:* looks for harm and risk.
- **Instructions:** the agent's system prompt in a text box. "Start from the stance's standard wording" fills a sensible default.
- **Model,** two choices:
  - **Seat** (recommended): pick a seat (Qwen, Laguna, Gemma, Ornith…). The card shows the model behind the seat today and its backup. When the seat's model changes in the Alchemist's Lab, every panel using that seat follows, with no edits needed.
  - **Fixed model:** pick a model server, then one of the models it reports. A model reserved for another job is greyed out with "reserved for <job>" (the server refuses it anyway).
- **Creativity:** a temperature slider 0–2 with plain marks: 0.2 focused · 0.6 balanced · 1.0 inventive.
- **Colour:** used for the banner, the piece and the hero's cape.

**Changing who plays a seat, for the whole fleet:**
1. Alchemist's Lab → choose the seat → "Promote another model" → pick the model.
2. The confirm ⚠ lists every panel and service that uses this seat.
3. `POST /deployments/:key/promote`. The old model becomes the first backup, so "Roll back" undoes it in one click.
4. From then on, the hero in the world shows the new model in its name line.

**Verify in Studio:**
- Studio → Models shows the same seat → model.
- A debate run from Studio uses it (each reply's model line).

### A3. Managing services (what Manifold and Greyspace call)

**Where:**
- **Embassy** (B11): one flag per product, one envoy's desk per service.
- **Harbour** (B12): published debate APIs.
- **Alchemist's Lab** (B16): which model serves each service.

**For each service, the Embassy interior shows:**
- **Identity:** name, product, kind (one model answer · yes/no decision · workflow job · check · Laya), stage (planned / shadow / canary / live), and a Ready / Not ready pill with the reason.
- **Served by now:** primary model and machine; backups in order; whether the last calls used a backup.
- **Rules:** time limit, data rule, how long call text is kept, answer-length cap, forced answer shape (schema name), "approve only if all checks pass", keeps negatives (checker services).
- **Use:**
  - model services: calls (30 days), verified / rejected / waiting, 7-day verified rate, typical time, backtested;
  - workflow services: runs, finished, failed.
  - Source: `GET /services/overview`, `/services/:id/calls/stats`.
- **Recent calls:** last 20 with ok/failed, model, time and reason. Needs backend addition A5; today only successful calls are kept.
- **How to call it:** address + Copy; link to the contract doc.
- **Caller keys:** table of caller · key start · created · last used.
  - **New key:** name the caller → `POST /services/:id/keys` → shown once.
  - **Revoke ⚠:** `DELETE /services/keys/:keyId`. The confirm says that caller stops working at once.
- **Training material:** "Download verified examples" → `GET /services/:id/training-export?level=…` (owner only).
- **Change the model:** "Change who serves this" goes to its deployment in the Alchemist's Lab (A2 flow, same confirm).

**Creating a new service or editing its rules:** today this is done in `config/model-registry.json`, by owner decision, through a Claude Code session. In the Citadel:
- **without A3:** the Embassy shows rules read-only, with "Ask for a change". This records a request note for the next session.
- **with backend addition A3:** a form ("Open a new embassy desk") with validation, which writes the registry and keeps a change history.

**Published APIs (Harbour):**
- publish a finished debate as an API (`POST /published-apis`, key shown once);
- sails up/down = accepting calls (`PUT {status}`);
- limits 1–10000;
- rotate key ⚠ (shown once);
- delete ⚠;
- contract tests (run, last 3 results);
- how to call (curl / Python / JavaScript tabs, OpenAPI link).

**Verify in Studio:** Studio → Services shows the same keys, numbers and model, and Studio → APIs the same API state.

---

## Part B: module specs for all 20 buildings

Format for each module: **Outside** (live look) · **Inside** (sections) · **Actions** (→ endpoint) · **Rules** · **Verify in Studio** · **Phase**.

### B1 · Oracle Keep · Home (P1)
- **Outside:** the orb's glow reflects health: ok / degraded / failing; a banner names any offline machine.
- **Inside:**
  - status sentence;
  - setup: models online x/y, saving working or failing, debates so far, local-only note;
  - "Ask the panel": question, guild, practice run;
  - "Needs you" list;
  - "Running now";
  - last 5 answers.
- **Actions:** start a debate → `POST /templates/:id/instantiate {title, taskDescription, autoStart, dryRun}`, then the party marches to the arena.
- **Rules:** the status sentence is built only from measured values; unknown values show "—".
- **Verify:** Studio Home shows the same counts.

### B2 · Arena · Live debate (P1)
- **Outside:**
  - heroes duel during a live debate;
  - crowd fill = rounds done / rounds max;
  - a "!" banner when the agents ask you something.
- **Inside (quest card + transcript drawer):**
  - question;
  - round x/y;
  - per turn: speaker, model that answered, text, argument title, referee flag;
  - per round: agreement % + source, sign-off votes, Laya referee confirmations;
  - live progress ("Laguna is writing…").
- **Actions:**
  - Start → `POST /workflows/:id/start`;
  - Pause → `/pause`;
  - Stop ⚠ → `/cancel`;
  - answer → `/respond {answer}` or `{skip:true}`;
  - live updates via `GET /workflows/:id/stream` (re-read the record on each event).
- **Rules:** honesty rules §5 of the plan. Replay mode, for finished debates, uses the same director.
- **Verify:** Studio debate detail shows the same turns, scores and state.

### B3 · Quest Board · Debates list (P1)
- **Outside:** pinned notices: red = needs you, blue = running, a count of finished.
- **Inside:**
  - tabs (All · Running · Needs you · Finished · Failed/stopped, each with a count);
  - search;
  - table: question · state · agreement + source · updated;
  - copies made by API calls are hidden.
- **Actions:**
  - open a debate (arena or trophy);
  - Delete ⚠ → `DELETE /workflows/:id`.
- **Verify:** Studio → Debates shows the same counts.

### B4 · Trophy Hall · Answers (P1)
- **Outside:** one chest per finished debate; it glows for 24 h after a new verdict.
- **Inside:**
  - verdict and score + source;
  - who wrote the answer;
  - sign-off box;
  - the answer: agreed / still disagree / next steps / why it stopped;
  - **Analytics:** agreement per round (measured only); tokens per agent and round; time per turn;
  - **Rate:** ▲▼ + note;
  - **Export:** .md and .json report;
  - Copy an argument;
  - Publish as API;
  - Save as a panel.
- **Actions:**
  - `POST /workflows/:id/rating {value:'up'|'down', note}`;
  - `POST /published-apis {name, workflowTemplateId}`;
  - `POST /workflows/:id/promote-to-template`.
- **Verify:** Studio debate detail shows the same rating and answer.

### B5 · Guild Halls · Panels (P2)
- **Outside:** one hall per panel; banner in the panel's colour; heroes idle inside; hall size grows with use.
- **Inside:**
  - what it's for;
  - agents (with their seat → model);
  - protocol, rounds, target, may ask you;
  - track record ("used n times; agreement reached in m; average x%", or "not used yet");
  - versions.
- **Actions:**
  - start a debate (question + practice run) → `POST /templates/:id/instantiate`;
  - Edit / Make my own copy → B6.
- **Verify:** Studio → Panels.

### B6 · Recruiting Hall · Panel editor (P2)
- **Outside:** the notice board shows the last panel changed; scaffolding appears while a draft is unsaved.
- **Inside:** tabs Settings · Agents · Example · Contract (when published); draft bar (Save · Discard · Open on War Table).
- **Actions:** walkthrough A1 + A2.
- **Verify:** Studio → Panels and the Control Room Design tab show the same panel.

### B7 · War Table · Visual flow editor (P2)
- **Outside:** pieces on the table mirror the panel last opened.
- **Inside:** walkthrough A1 (flow view).
- **Actions:** walkthrough A1 + A2.
- **Verify:** the Control Room Canvas / Design shows the same agents and order.

### B8 · Seer's Tower · Advisor (P2)
- **Outside:** the crystal pulses while a session is working.
- **Inside:**
  - "Design from a goal";
  - quick actions: improve a debate, improve a panel, generate tests, review a published API;
  - sessions list (kind, status, prompt, time, model used);
  - suggestions with rationale: Open in editor · Accept · Reject.
- **Actions:**
  - `POST /advisor/design {goal}` · `/refine {workflowId}` · `/refine-template {templateId}` · `/testgen {subjectId, count}` · `/publish-review {apiId}`;
  - `GET /advisor/sessions`;
  - `POST /advisor/sessions/:id/suggestions/:sid/accept` · `/reject`.
- **Rules:** label "runs on your local models". Never say Kimi.
- **Verify:** the Control Room Advisor dock shows the same sessions.

### B9 · Courier Station · Request queue (P3)
- **Outside:** couriers on the road, one per running request; a queue of waiting couriers.
- **Inside:** requests table (API, title, status, priority, queued / started / finished, result summary).
- **Actions:**
  - dispatch a request to a published API → `POST /orchestrator/dispatch`;
  - cancel ⚠ → `POST /orchestrator/requests/:id/cancel`.
- **Verify:** old-prototype feature; there is no Studio twin, so it is checked against the API response itself and the related debate in Studio → Debates.

### B10 · Caravan Yard · Batches (P3)
- **Outside:** caravans; cargo loaded = tasks done / total.
- **Inside:**
  - batches list;
  - create (title, mode sequential/concurrent, concurrency 1–8, tasks: API + title + priority + depends-on);
  - per batch: progress, tasks and their states.
- **Actions:**
  - `GET` · `POST /orchestrator/batches`;
  - `POST /orchestrator/batches/:id/start` · `/pause` · `/reset` ⚠;
  - `DELETE` ⚠.
- **Rules:** tasks respect each API's own limits (N3).
- **Verify:** the debates each task created appear in Studio → Debates.

### B11 · Embassy · Services (P3)
- Walkthrough A3.
- **Verify:** Studio → Services.

### B12 · Harbour · Published APIs (P3)
- **Outside:** one ship per API; sails up = accepting calls; a ship leaving = a call in flight.
- **Inside:** walkthrough A3 (published APIs) + stats (calls, succeeded, typical time, last call) + advisor publish-review notes.
- **Actions:**
  - `GET` · `POST /published-apis`;
  - `PUT /published-apis/:id {status | limits}`;
  - `POST …/rotate-key` ⚠;
  - `DELETE` ⚠;
  - `GET` · `POST …/contract-tests(/run)`;
  - `GET …/openapi.json`.
- **Verify:** Studio → APIs.

### B13 · Armoury · Model register and seats (P4)
- **Outside:** a weapon per model on the rack; lit = loaded in memory now; a lock icon = role-locked.
- **Inside:**
  - model register (model, status, where it runs, jobs it serves as primary or backup, exam scores);
  - **seat board** (each seat → model now + backups);
  - role locks;
  - per-product job tables;
  - trained layers.
- **Actions:** read-only here. Changes happen in B16 (seats); role-lock edits need A4.
- **Endpoints:** `GET /model-register`, `/model-platform`, `/deployments`.
- **Verify:** Studio → Models.

### B14 · Proving Grounds · Exam board (P4)
- **Outside:** a training dummy per exam; one is being struck while an exam runs.
- **Inside:** one card per exam (job, cases, description, results per model with the headline score and date); "Running" line.
- **Actions:** Run exam → choose the target (a model, the Laya referee, the trained head, the Think Tank service) → `POST /exams/:useCase/runs {target}`; watch `GET /exams/runs/:id`.
- **Rules:** exams are live-first: the card says "will wait for live calls" when 419c is busy.
- **Verify:** Studio → Models → Exam board.

### B15 · Mine · Model catalog (P4)
- **Outside:** ore carts, one per candidate model.
- **Inside:** candidates with kind filters; fit per machine (fits / tight / unknown); approximate size; Copy the install command.
- **Actions:** `GET /catalog/models`; copy only. Pulling a model stays a manual, per-model owner approval.
- **Rules:** the catalog lists some outdated entries today. Each candidate shows "as of <date>"; refreshing the list is a data task, not UI.
- **Verify:** the Control Room Models tab.

### B16 · Alchemist's Lab · Training & versions, deployments (P4)
- **Outside:**
  - flasks bubble while a shadow test runs;
  - a new flask appears per trained version.
- **Inside:**
  - **Trained versions:** use case, base, created, training rows, held-out result, tuned line, owner-exam result, status.
  - **Shadow test:** turns scored, per candidate (endorse rate, agreement with the live referee, errors), with a "not enough data yet" note under 20 turns.
  - **Deployments:** every seat and service → primary + backups + stage.
- **Actions:**
  - Promote ⚠ → `POST /deployments/:key/promote {provider, model}`;
  - Roll back ⚠ → `/rollback`.
  - The confirm lists the affected panels and services (A2).
- **Endpoints:** `GET /training/versions`, `/training/shadow`, `/deployments`.
- **Rules:** promoting a *trained referee head* (not a deployment) is out of scope until the head server supports it. The card says "ask Claude to promote" with the shadow numbers attached.
- **Verify:** Studio → Models (seats), plus `config/model-registry.json` history.

### B17 · Smithies · Machines and load (P4)
- **Outside:**
  - one forge per machine;
  - fire height = memory held by loaded models ÷ machine memory (real);
  - smoke when a model is swapped in;
  - dark forge = offline.
- **Inside:**
  - per machine: state, IP, OS, ping, last seen, GPU memory bar, loaded models with when they unload, calls per model in the last 24 h (typical / slowest / swaps), notes;
  - add machine; remove ⚠;
  - refresh, ping, benchmark;
  - system benchmark.
- **Actions:**
  - `/tailscale/nodes*`;
  - `GET /fleet/load`;
  - free GPU memory ⚠ → `POST /tailscale/nodes/:id/purge-vram`;
  - unload a model ⚠ → `POST /system/providers/:id/unload`.
  - The confirm says: "This interrupts live work: v1.3 trading calls and running debates".
- **Verify:** Studio → Fleet.

### B18 · Bellows House · Model providers (P4)
- **Outside:** one bellows per provider; pumping = online; still = offline; a red flag = switched off (e.g. Kimi).
- **Inside:** providers table (provider, state, models, response time); add; edit; test; remove ⚠; check all.
- **Actions:** `GET` · `POST /providers`, `PUT /providers/:id`, `POST /providers/:id/test`, `DELETE` ⚠, `POST /providers/refresh-all`.
- **Rules:** a provider's address must pass the allowlist (loopback, tailnet, named hosts); errors are shown in plain words.
- **Verify:** Studio → Fleet → Model providers.

### B19 · Clock Tower · Calendar (P4)
- **Outside:**
  - the clock face shows time to the next booking;
  - the bell rings (sound) 10 min before a window;
  - the sky's day/night follows the real clock.
- **Inside:**
  - who is up now (419c, LM Studio);
  - bookings (what, machine, from–to, effect);
  - recurring windows (exam rotation Saturday 08:00 even weeks; Sunday 07:00 reboot).
- **Actions:** `GET /calendar`; read-only. New bookings stay an owner decision made through a Claude Code session, unless backend addition A6 is approved.
- **Verify:** `GET /v1/calendar` (what Manifold sees) shows the same.

### B20 · Gatehouse · Settings (P4)
- **Outside:** gate open = signed in or no token needed; closed = sign-in required.
- **Inside:**
  - access (status, sign in with the admin token, sign out);
  - version, last save, saving errors;
  - sound on/off;
  - 3D ↔ Pixel;
  - list view;
  - "Open Studio" and "Open Control Room".
- **Actions:** `GET /auth/status`, `/system/health`; `POST /auth/login {token}` · `/logout`.
- **Verify:** Studio → Settings.

**Always on screen:**
- top bar: machines · servers · GPU memory · trophies · clock;
- orb dock: narration in plain words, typed commands, quick chips;
- party roster;
- needs-you button;
- list view (every building as a plain button).

---

## Part C: backend additions: decisions needed

The Citadel can be built entirely on today's endpoints except where these are approved. Each is small, tested, and works in Studio too.

| # | Addition | Why | Recommendation |
|---|---|---|---|
| A1 | Templates: same validation as debates on create/edit (agents, provider, model, protocol, limits) | A broken panel is refused at Save, not mid-debate | **Do it (P2)** |
| A2 | Deployments: reorder backups and change stage, besides promote/rollback | Full seat management in the Alchemist's Lab | Do it in P4 if wanted; until then, file edit by owner request |
| A3 | Services: create/edit a service card (owner-only, validated, change history) | Manage services fully in the Embassy | Ask the owner: it changes today's rule that "service changes are made in the registry file by owner decision" |
| A4 | Role locks: edit which jobs a model is reserved for (owner-only) | Edit locks in the Armoury | Same as A3 |
| A5 | Record failed service calls too, and list the last 20 calls per service | Problems visible in the Embassy without asking Manifold | **Do it (P3)** |
| A6 | Calendar: create or cancel a booking | Book 419c windows from the Clock Tower | Later; booking today is owner + session |
| A7 | Branching flows (arrows that change who speaks) | Real flow control from the War Table | Not planned; engine change |
| A8 | Retry once when a model answers in the wrong format (JSON services) | Fewer checker failures (Laguna) | **Do it (P3)**, alongside A5 |

---

## Part D: building art: reference images

- **Slot per building:**
  - `web/public/citadel/art/<id>.webp`, e.g. `b12-harbour.webp`;
  - 1024 × 1024, transparent background, three-quarter view from the 3D camera's angle (≈35° down), warm painterly style matching the KayKit world, footprint about one hex.
- **In 3D:** the image stands on the building's hex as an upright painted cut-out that turns to face the camera within ±15°. It gets soft ground shadow and time-of-day tint, so it sits in the scene. Click and hover work on it exactly like a 3D building.
- **In Pixel:** the same image, scaled down and colour-reduced, is the room's backdrop (or the owner supplies a pixel version: `<id>.pixel.png`).
- **Until an image exists:** the KayKit stand-in (composed from parts) or a plain labelled placard. Function never waits for art.
- **Replacing:** drop a new file in the slot; no code change. A real 3D model later replaces the cut-out the same way: `<id>.glb` takes priority over `<id>.webp`.
- **Making the images:** the owner creates or approves them in Claude Design or any image tool (Claude Code cannot paint images). The plan includes a one-page brief per building (name, function, what it must show, the live state it animates) to hand to the image tool.

---

## Part E: what only the Citadel can do (creative layer, proposals for the owner)

Studio shows NexusHub; the Citadel can make it *felt*. Every idea below is driven only by data NexusHub already records (honesty rule). Each one names its data source and whether it needs anything new. **These are proposals: the owner picks which to build.** Each fits into the phase named.

| # | Idea | What you see | Real data behind it | New backend? | Phase |
|---|---|---|---|---|---|
| E1 | **Weather = system health** | Clear sky when all is well. A storm cloud over a forge whose machine is failing calls; fog over the arena when the Laya referee is down; rain on the Embassy when a service is not ready | `/system/health → referee` outage counts, `/providers` state, `/services/overview` ready flags | No | P1 |
| E2 | **Ravens from the products** | A raven lands on the Embassy for each live call from Manifold or Greyspace: grey for heartbeat checks, gold for a verified strategy. You can *see* Manifold using NexusHub | service-call records (`calls/stats`, A5 recent-calls list) | A5 | P3 |
| E3 | **Heroes with real careers** | A hero's banner shows rank stripes (debates taken part in), medals (sign-offs that the referee confirmed) and an "exam crest" (best exam score for its model). Hovering gives the plain numbers | workflow history per agent; ratification votes; `/exams` results | No (computed in the page) | P2 |
| E4 | **Bonds and rivalries** | In the guild hall, a gold thread links agents who usually agree and a red one links agents who usually don't. Thickness = how often | `pairwiseAgreements` stored on each debate | No | P2 |
| E5 | **The shadow judges** | On the arena's judge stand, the live referee sits in the middle and the two shadow candidates (Ettin, Laya v4) sit beside it. Each turn, all three raise a flag (endorse / not), so you watch the shadow week happen. The lab's scoreboard keeps the tally | `refereeShadow` on each round, `/training/shadow` | No | P1 (stand) · P4 (lab tally) |
| E6 | **The road to the crown** (model lifecycle made visible) | In the Alchemist's Lab, each candidate walks a road with gates: exam → shadow week → owner promotes → live. "Promote" is the crowning; "Roll back" returns the crown. A candidate that has not passed a gate shows it plainly ("shadow week: 3 of 7 days, 84 turns") and promoting early needs a second confirm | `/training/*`, `/deployments`, `/exams`, `docs/MODEL-LIFECYCLE.md` rules | No | P4 |
| E7 | **Bounty board** | The Quest Board carries "bounties": the open gaps from the gap register (e.g. "LG-4 Laguna heartbeat shape: watch"), each with its owner and status | `docs/GAP-REGISTER.md` | A9: a read-only `GET /gaps` that parses the register | P3 |
| E8 | **Night shift** | During a booked window (Kolibri, training) the forge works under lanterns and a sign says "v1.3 paused until 23:30", so you know why things are slow | `/calendar` bookings + provider state | No | P4 |
| E9 | **The Chronicle** | The orb reads a short evening chronicle of the day: debates run and their verdicts, models swapped in, outages, what Manifold called. Written by the local brain from the day's records only, with every number taken from the records and listed under the text | debates, service calls, fleet load, referee counts | A10: `POST /chronicle` (brain summary over records, numbers attached) | P5 |
| E10 | **Time-lapse** | A slider at the bottom replays the last 24 h of the realm in a minute: forges flaring with load, couriers, debates, swaps | `/fleet/load` history, debate timestamps, service-call times | Light: A5 times + existing load history | P5 |
| E11 | **Tournament day** | On exam-rotation Saturdays the Proving Grounds hold a tournament: each model's exam results fill a bracket and the Armoury hangs the winner's banner per job. No predictions, only finished results | `/exams` results, rotation calendar | No | P4 |
| E12 | **Ask the hall** | In a guild hall: "How have we done?". The orb answers from the panel's own track record (runs, agreements reached, average agreement, common reasons for stopping), quoting the records | template stats + its debates | No (template stats + brain via existing advisor) | P2 |
| E13 | **Owner's seal** | Rating an answer (▲▼) stamps a wax seal on its trophy. Sealed trophies are what the training sets learn from, and the Alchemist's Lab shows "n sealed answers ready for training" | `ownerRating` on debates, improvement-cycle counts | No | P1 (seal) · P4 (count) |
| E14 | **Watchtower (TV) mode** | For a spare screen: the camera slowly tours buildings that have live activity, the orb narrates, and nothing can be clicked (safe to leave on) | everything already on screen | No | P5 |
| E15 | **First visit tour** | The orb walks a new viewer through the town building by building, in plain words; you can re-run it from the Gatehouse | static text per building (`meta.ts`) | No | P5 |
| E16 | **Typed commands that act** | The orb takes plain requests: "start a red-team quest about the payments API", "free memory on 419c", "show Laguna's exam results". It turns each into the matching action, with the confirm dialog for anything risky | existing endpoints; the local brain parses the request | No (advisor/brain) | P2 |

**Default proposal:** build E1, E3, E4, E5, E6, E8, E11, E12, E13 and E16 inside their phases. None of these needs a new backend. Decide E2/E7 together with A5/A9, and E9, E10, E14, E15 in P5.
