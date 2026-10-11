# The Citadel: every NexusHub screen as a building in one world

**Status:** detailed plan, 2026-10-11, waiting for the owner's approval. It replaces the "merge into Studio" direction of `docs/UI-MERGE-PLAN.md` for the main front end. Studio and the Control Room stay running as the fallback (§3).

**Source design:** Claude Design handoff "NexusHub — The Citadel (3D + Pixel)", running live at `http://localhost:3200/proto/citadel/` (files in `web/prototypes/citadel/`, handoff spec in `web/prototypes/citadel/HANDOFF.md`).

## 1. Owner decisions (2026-10-11)

| # | Decision |
|---|---|
| D1 | Every NexusHub screen is built inside the world. Nothing important is left only in Studio. |
| D2 | **3D Citadel is the main world.** The **Pixel Citadel is the mobile version**: phones and small screens get Pixel automatically, with the same screens and data. |
| D3 | The Citadel keeps the **prototype's look**: dark, gold and fantasy fonts, from the MANIFOLD design-system tokens, kept to the Citadel only. Studio keeps the NexusHub design system. |
| D4 | **No invented numbers.** Per-turn damage numbers are removed. Every number in the world is measured, or shows "—" (§5). |
| D5 | **Each screen is its own building, and its look shows what it does** (a harbour for APIs, a clock tower for the calendar…). |
| D6 | **The current screens stay active** as fallback and verification point: Studio `/studio`, Control Room `/`, and the same backend. |

**Interpretation to confirm (D5):** clicking a building flies the camera to it, and the building "opens" into an **interior panel** with the full working controls (tables, forms, buttons) in the Citadel look. The building itself shows live state from outside, for example ships in the harbour, one per published API. If D5 instead means *no panels, everything as world objects*, §4 and §6 change. Say so before phase P1.

## 2. What the owner gets

- **One address:** `http://localhost:3200/citadel`. It is 3D on a desktop and Pixel on a phone, with a manual switch in the top bar.
- **About 20 buildings,** one per screen (§4). Hovering shows the fantasy name, the plain name and a live status line. Clicking opens the building's working interior.
- **The arena** plays debates live, not just replays. Agents walk out of their guild hall, argue turn by turn with their real words, and the verdict comes home as a trophy.
- **The orb** narrates in plain words and takes typed commands ("start a quest about…", "open the harbour", "free GPU memory").
- **Every interior has an "Open in Studio ↗" link** to the same record (§3).

## 3. Fallback and verification (D6)

- **Studio** (`/studio`) and the **Control Room** (`/`) stay live and unchanged. They are retired only when the owner says so.
- **One backend.** The Citadel calls the same `/api/v1` endpoints (`docs/FRONTEND-API.md`). Anything done in the Citadel shows in Studio at once, and the other way round. There is no separate data.
- **Verification point per building:** each interior links to its Studio twin (table below, last column). After each phase, the owner does each new action in the Citadel and checks the result in Studio.
- **Prototype stays too:** `/proto/citadel/` remains as the design reference until P5.
- **Automated guards:**
  - (a) A test scans the Citadel code for every API call and fails if the server has no such route.
  - (b) The debate director (§7) is a pure module with unit tests: same debate in, same steps out, no numbers it did not read from the record.
  - (c) The existing 105 backend tests keep running.

## 4. Building catalogue: one building per screen

Legend: ⚠ = needs a confirm dialog that says what will happen. "Proto" = state in the current prototype (✅ works · 👁 view only · 📋 listed only · — absent).

| # | Building · plain name | Shows from outside (live) | Interior: working controls | Endpoints (`/api/v1`) | Proto | Studio twin |
|---|---|---|---|---|---|---|
| B1 | **Oracle Keep · Home** | Orb brightness = system health; status banner | Status sentence; setup (models online, saving, debates so far); ask box → choose guild → start | `GET /system/health`, `/system/monitor`, `/providers`; `POST /templates/:id/instantiate` | ✅ orb · 👁 | Home |
| B2 | **Arena · Live debate** | Duel in progress; crowd size = rounds left | Live turns, transcript, round agreement with its source, sign-off votes, Laya referee check; Start · Pause · Stop ⚠; answer the agents | `GET /workflows/:id`, `stream`; `POST …/start` `/pause` `/cancel`⚠ `/respond` | ✅ replay only | Debate detail |
| B3 | **Quest Board · Debates list** | Pinned notices = running and waiting debates | All debates; filters (running, needs you, finished, failed); search; open; delete ⚠ | `GET /workflows`; `DELETE /workflows/:id`⚠ | 📋 | Debates |
| B4 | **Trophy Hall · Answers** | One chest per finished debate, glowing when new | Verdict, score + source, agreed / disagreed / next steps, who wrote it; rate ▲▼ with note; export report (.md/.json); analytics (agreement and tokens per round and agent, all measured); copy an argument; publish as API | `GET /workflows/:id`; `POST …/rating`; `POST /published-apis` | ✅ rate, export · 📋 analytics | Debate detail (answer) |
| B5 | **Guild Halls · Panels** | One hall per panel, banner in its colour, heroes idle inside | Panel details, track record; start a debate from it (practice-run option); save a debate as a panel | `GET /templates`; `POST /templates/:id/instantiate`; `POST /workflows/:id/promote-to-template` | ✅ start | Panels |
| B6 | **Recruiting Hall · Panel editor** | Notice of the last panel changed | Create / edit / delete ⚠ a panel; agents (name, role, model, temperature); quick generate from a sentence; evolve | `POST` `PUT` `DELETE`⚠ `/templates`; `POST /templates/generate-from-prompt`; `POST /advisor/refine-template` | 📋 | Control Room · Design |
| B7 | **War Table · Canvas** | Map table with pieces = the draft roster | Place agents, order of speaking, model per agent, protocol, rounds, agreement %; create and run, or save a draft (2+ agents) | `GET /providers`; `POST /workflows` | 📋 | Control Room · Canvas |
| B8 | **Seer's Tower · Advisor** | Crystal glows while the advisor works | Design from a goal; refine a debate; generate tests; publish review; sessions with accept / reject per suggestion | `POST /advisor/design` `/refine` `/refine-template` `/testgen` `/publish-review`; `GET /advisor/sessions`; `POST …/accept` `/reject` | 📋 | Control Room · Advisor |
| B9 | **Courier Station · Request queue** | Couriers arriving and leaving = live requests | Requests from published APIs with status; dispatch; cancel ⚠ | `GET /orchestrator/requests`; `POST /orchestrator/dispatch`; `POST …/cancel`⚠ | 👁 count | (new; old prototype) |
| B10 | **Caravan Yard · Batches** | Caravans loaded = batch progress | Create a batch; start, pause, reset ⚠, delete ⚠; task progress | `/orchestrator/batches*` | 👁 count | (new; old prototype) |
| B11 | **Embassy · Services** | One flag per product (Manifold, Greyspace) | Each service: who serves it now, rules, use stats, how to call; caller keys: new key (shown once), revoke ⚠ | `GET /services/overview`, `/services/:id/calls/stats`, `/services/keys`; `POST /services/:id/keys`; `DELETE /services/keys/:id`⚠ | 📋 | Services |
| B12 | **Harbour · Published APIs** | One ship per API; sails up = accepting calls | Publish; accept calls on/off; rotate key ⚠ (shown once); delete ⚠; contract tests; how to call (curl, Python, JavaScript) | `/published-apis*`; `openapi.json` | 👁 list | APIs + CR Publish |
| B13 | **Armoury · Model register** | One weapon per model on the rack; lit = loaded | Every model: status, where it runs, jobs it serves, exam scores | `GET /model-register`, `/model-platform` | 👁 loaded only | Models · register |
| B14 | **Proving Grounds · Exam board** | Training dummies; active = exam running | Exam per job with results per model; run an exam (choose model) | `GET /exams`; `POST /exams/:useCase/runs`; `GET /exams/runs/:id` | — | Models · exam board |
| B15 | **Mine · Model catalog** | Ore carts = candidate models | Models you could add, fit per machine, copy the install command | `GET /catalog/models` | 📋 | Control Room · Models |
| B16 | **Alchemist's Lab · Training & versions** | Bubbling flasks = shadow tests running | Trained versions (data size, held-out result, line, owner exam); shadow results vs live; deployments; promote ⚠ / roll back ⚠ | `GET /training/versions` `/training/shadow` `/deployments`; `POST /deployments/:key/promote`⚠ `/rollback`⚠ | 📋 | (new) |
| B17 | **Smithies · Machines** | One forge per machine; fire = real memory load | Machine status, ping, benchmark, refresh, add, remove ⚠; memory & load, calls per model (24 h); free GPU memory ⚠; unload a model ⚠ (warns it interrupts v1.3 and debates) | `/tailscale/nodes*`; `GET /fleet/load`; `POST …/purge-vram`⚠; `POST /system/providers/:id/unload`⚠; `POST /system/benchmark` | ✅ free GPU · 👁 | Fleet |
| B18 | **Bellows House · Model providers** | One bellows per provider; pumping = online | Providers: add, edit, test, remove ⚠, check all | `/providers*` | 👁 | Fleet · providers |
| B19 | **Clock Tower · Calendar** | Clock face shows the next booking; bell before a window | Bookings, recurring windows (exam rotation, reboot), who is up now | `GET /calendar` | — (sky only) | (new) |
| B20 | **Gatehouse · Settings** | Gate open = signed in | Sign in / out, access status, version, saving health; sound; 3D ↔ Pixel | `GET /auth/status`, `/system/health`; `POST /auth/login` `/logout` | 👁 | Settings |

The top bar (machines, servers, GPU memory, trophies, clock) and the orb are on every screen. Coverage check: every row of `docs/FRONTEND-API.md` §3 and `UI-MERGE-PLAN.md` §1/§1a is in this table. Phase reviews re-check the table against those docs.

## 5. Honesty rules for the world (D4 and the repo's honesty contract)

1. **Team HP** = 100 − the round's **measured** agreement. If a round was not measured, the bar does not move and reads "not measured". The prototype's straight-line guess toward the final score is removed.
2. **No per-turn numbers.** Hits, blocks and sparks stay as animation only. Which effect plays comes from the agent's real vote where there is one (endorse → strike lands, amend → glancing blow, object → parry). Otherwise it is neutral. No "−12", no "+n DISCORD".
3. **Hero bars** show a real value: the agent's own sign-off score (0–100) from the Converge votes. When there is none, the bar is hidden. The invented hero HP is removed.
4. **Every score shows its source** (Laya referee, judge model, practice run, not measured). This applies to the verdict banner, the trophy and the HP bar label.
5. **Forge fire, crowd, ships, flasks** are driven only by real values (memory load, rounds left, API status, shadow tests). Decoration that carries no data must not look like data.
6. **Plain names always visible:** fantasy name + plain name on every tooltip, interior title and confirm dialog. Example: "Seal desk · API keys".
7. **Seats tell the truth.** A hero named after a switched-off model (the Kimi seat) shows the model that really answered: "Kimi seat · ran on qwen3.8:27b".

## 6. How a building works

- **Outside:** the building's look shows its function, and its live state is animated from real data (§4 column 3). Hover shows a tooltip: fantasy name · plain name · one live status line.
- **Click:**
  1. The camera flies in (≈0.6 s; instant with reduced motion).
  2. The interior panel opens: the Citadel look, full height, with real controls equal to the Studio twin.
  3. Esc or ✕ flies back out.
- **Interior panel parts:**
  - header: fantasy title, plain subtitle, live status;
  - body: the working screen;
  - footer: "Open in Studio ↗" and "Was in the old UI" (from `nexus-map.js`).
- **Risky actions (⚠):** a confirm dialog says in plain words what will happen, with Cancel as the default. Secrets are shown once with Copy and "I've saved it".
- **Pixel (mobile):** each building is a room in the tower cross-section. The same interior component opens full screen.
- **Accessibility:** a **"List view"** button lists every building as a plain button, so the keyboard and screen readers can reach every screen without the 3D scene. Focus is always visible, and reduced motion is respected.

## 7. Build: where the code goes

| Part | Location | Notes |
|---|---|---|
| Route | `web/src/main.tsx` → `/citadel/*` | Lazy-loaded; Studio and Control Room untouched |
| Data hooks | `web/src/citadel/data/` | On the typed client `web/src/lib/api.ts` (same calls as `nx.js`), polling + live stream |
| Debate director | `web/src/citadel/director/` | Pure TypeScript: debate record → steps (walk, turn, effect, round end, verdict) under §5; unit tests in `tests/` |
| HUD | `web/src/citadel/hud/` | Top bar, party roster, quest card, orb dock, tooltip, confirm, verdict banner, list view |
| Buildings | `web/src/citadel/buildings/B01-oracle-keep/` … | Each: `meta.ts` (names, endpoints, Studio twin, old-UI rows), `Interior.tsx`, `Exterior.ts` (what state drives the 3D/pixel look) |
| 3D world | `web/src/citadel/world3d/` | three.js via **@react-three/fiber + drei** (new dependencies, owner-approved with this plan); instanced terrain, building placement, heroes, camera rig, time-of-day light, auto quality |
| Pixel world | `web/src/citadel/worldPixel/` | One canvas loop; rooms = buildings; sprite sheets |
| Look | `web/src/citadel/ds/` | MANIFOLD tokens copied and scoped under `.citadel` (D3), so they cannot leak into Studio |
| 3D assets | `web/public/citadel/models/` | KayKit CC0 packs, fetched by `scripts/fetch-citadel-assets.sh` (pinned versions + sha256, licence file kept). Not loaded from a CDN at run time. |
| Sprites, audio | `web/public/citadel/sprites/`, `/audio/` | Placeholders now; real art in P5 |

## 8. Phases

Each phase: its own branch and PR; lint, build and all tests green; owner verifies each new action in the Citadel against its Studio twin before the next phase starts.

| Phase | Delivers | Done when |
|---|---|---|
| **P0 · Foundations** | `/citadel` route; data hooks; director under §5 with tests; HUD; 3D world from the prototype with the existing buildings; Pixel auto on phones; list view; asset fetch script | Matches the prototype on live data with no invented numbers; API-route guard test passes |
| **P1 · Debates** | B1 Oracle Keep, B2 Arena **live** (stream) with start/pause/stop and answers, B3 Quest Board, B4 Trophy Hall (analytics, export, rate, publish) | A real debate can be started, watched live, answered, stopped and rated entirely in the Citadel, each result visible in Studio |
| **P2 · Building panels** | B5 Guild Halls, B6 Recruiting Hall, B7 War Table, B8 Seer's Tower | A panel can be created, edited, run from the war table, and improved by the advisor |
| **P3 · Outside world** | B9 Courier Station, B10 Caravan Yard, B11 Embassy, B12 Harbour | Keys (create/rotate/revoke) work with shown-once; batches run; queue visible |
| **P4 · Models & machines** | B13 Armoury, B14 Proving Grounds, B15 Mine, B16 Alchemist's Lab, B17 Smithies, B18 Bellows House, B19 Clock Tower, B20 Gatehouse | Exams run, shadow results read, promote/rollback with confirm, machines managed, calendar shown |
| **P5 · Finish** | Real building models where KayKit has none, real pixel sprite sheets, real audio, performance pass, phone pass, accessibility pass | Every §4 row ✅ in both worlds; owner decides whether to retire anything |

**Art per building:**
- The 3D look of each building is mocked in Claude Design (by the owner) during or before its phase.
- Claude Code builds from KayKit parts until real art exists.
- Buildings KayKit cannot depict get a composed stand-in and a note: Harbour, Alchemist's Lab, Clock Tower, Bellows House, Proving Grounds.

## 9. Risks and how they are handled

| Risk | Handling |
|---|---|
| 20 buildings is a lot of art | Composed KayKit stand-ins first; real art per phase from Claude Design; function never waits for art |
| 3D performance on weaker machines | Auto quality tiers (from the prototype); Pixel on small screens; list view always available |
| Fantasy names hide meaning | Plain name always shown (§5.6); list view uses plain names first |
| Two front ends drift from the backend | One typed client; API-route guard test; Studio twin check each phase |
| New dependencies (three.js, r3f, drei) | Added in P0 only, pinned; Studio bundle unaffected (lazy route) |
| Live mode differs from replay | Director consumes the same steps from stream events and from a finished record; tested on both |

## 10. Not in scope

- New backend features. Every building uses endpoints that exist today.
- Changes to Manifold or Greyspace.
- Retiring Studio or the Control Room (D6).
