# One app: merging Control Room and Studio

**Status:** approved by the owner (2026-10-10). Backend ready for every screen (phase B, done). Next: the owner explores several design directions in Claude Design before one is chosen (owner, 2026-10-10: "more design ideas before finalizing").

**Update 2026-10-11 (owner):** the main front end is now **The Citadel**: every screen is a building in one 3D world, Pixel on mobile. See `docs/CITADEL-PLAN.md`. This document's screen inventory (§1, §1a) stays the checklist of what must exist. Studio and the Control Room stay live as fallback and verification point.

**Owner ask:** "merge control room and studio to become a one stop shop for all the screens", with the new UI generated in Claude Design on the same base.

**Base:** Studio stays the foundation. That means its code (`web/src/studio`), its plain-language words (`studio/lib/words.ts`) and its rules: every score shows its source, unmeasured values show "—", and risky actions ask first. Control Room screens move into it. Nothing is lost.

## 1. Every screen today

| Screen | Lives in | What it does | In the merged app |
|---|---|---|---|
| Home | Studio | Ask box, answers waiting for you, status | **Home**. It also gains Control Room's top status bar (machines, VRAM, loaded models). |
| Debates (list + detail) | Studio | Every debate, live rounds, the agreed answer | **Debates** |
| Build | Control Room | List of debates/workflows with quick actions | Merged into **Debates** (same data) |
| Run | Control Room | Watch a debate run live | Merged into **Debates → detail** |
| Panels | Studio | Ready-made agent groups (read-only) | **Build → Panels** |
| Design (template editor) | Control Room | Create, edit and evolve panels | **Build → Panels → Edit / New** |
| Canvas (visual flow maker) | Control Room | Drag agents onto a board, set model, role and order, run or save | **Build → Canvas** |
| Advisor dock | Control Room | "Describe a goal → get a draft panel", refine and test | **Build → Ask the advisor** (side panel). Already uses the local models; its "Kimi" label is out of date. |
| Services | Studio | Product contracts (Manifold, Greyspace), keys, calls | **Services** |
| APIs | Studio | Published APIs, keys | **APIs** |
| Publish | Control Room | Publish a debate as an API, contract tests | Merged into **APIs** (one place to publish and manage) |
| Models + exam board | Studio | Every model, exam scores, who does which job | **Models** |
| Repository (catalog) | Control Room | What the fleet runs plus what could be added, with fit per machine | **Models → Catalog** tab |
| Fleet | Studio | Machines, Tailscale, health | **Fleet** |
| Settings | Studio | Settings | **Settings** |
| Legacy prototype (`src/`) | dev only | Old screens (see §1a) | **Every feature comes across** (owner); then the code is archived |

### 1a. Old-prototype features → new home (owner, 2026-10-10: all of them come across)

The server endpoints for all of these still exist; only the screens are missing.

| Old feature | Endpoint(s) | In the merged app |
|---|---|---|
| Request queue (orchestrator) and dispatch | `/orchestrator/requests`, `/orchestrator/dispatch` | **Debates → Queue** tab |
| Batch jobs: create, start, pause, reset, delete | `/orchestrator/batches*` | **Debates → Batches** tab |
| Pause a running debate | `POST /workflows/:id/pause` | **Debate detail** header (next to Stop) |
| Delete a debate | `DELETE /workflows/:id` | Debates list and detail, through `Confirm` |
| Delete a published API | `DELETE /published-apis/:id` | **APIs** card, through `Confirm` |
| Analytics charts (agreement and tokens per round/agent) | workflow data | **Debate detail → Analytics** section |
| Export consensus report | workflow data | **Debate detail → Export report** (Markdown/JSON download) |
| API examples in curl / Python / JavaScript | — | **APIs → How to call it** gains Python and JS tabs |
| Copy an argument | — | Copy button on each turn in Debate detail |
| Machine ping, benchmark | `/tailscale/nodes/:id/ping`, `/benchmark` | **Fleet → Machines** card buttons |
| Free GPU memory (purge VRAM), unload a model | `/tailscale/nodes/:id/purge-vram`, `/system/providers/:id/unload` | **Fleet → Memory & load**, through `Confirm` that warns it interrupts live work (v1.3, debates) |
| System benchmark | `/system/benchmark` | **Fleet** header button |
| Node-graph template builder with auto-layout and zoom | — | Folded into **Build → Canvas** (auto-layout + zoom added) |
| Provider add / edit / test / delete | `/providers*` | Already in **Fleet**; adds **Edit** |

**Archived 2026-10-10** (owner): `src/` → `archive/legacy-prototype/` (git tag `legacy-prototype-final`); root `index.html`, `build:legacy` and the dev-mode Vite middleware removed. Every row above still has to appear in the merged app; `docs/FRONTEND-API.md` lists the endpoints for each.

**New screens worth adding** (data already exists; your call):
- **Training & versions:** shadow tests, trained versions, promotion and rollback buttons (docs/MODEL-LIFECYCLE.md).
- **Calendar:** 419c bookings and windows (`GET /v1/calendar`).

## 2. Navigation (one sidebar)

```
Home · Debates (List · Queue · Batches) · Build (Panels · Canvas · Advisor) · Services · APIs · Models (Board · Catalog · Training) · Fleet (+ Calendar) · Settings
```

## 3. Phases

| # | What | Who and where | Done when |
|---|---|---|---|
| **B** ✅ | **Backend ready for any front end** (done 2026-10-10): endpoints for Training & versions, Calendar, promote/rollback; the prototype slot `/proto/<name>/`; the shared data layer `nx.js` with committed sample data; the old prototype archived. Contract: `docs/FRONTEND-API.md`. | `server/`, `web/prototypes/` | Lint, build, 99 tests green |
| **0** | **Design exploration in Claude Design:** 3–4 distinct directions for the merged app, built from this repo (`docs/FRONTEND-API.md`, the NexusHub design system, the sample data). Each direction is a working prototype that can also run at `/proto/<name>/` against the live server. The owner compares and picks (or mixes). | Owner in Claude Design; Claude Code drops chosen prototypes into `web/prototypes/` to test live | Owner picks a direction |
| **1** | **Foundation:** Studio serves at `/`. Control Room moves to `/classic` as a safety net. | `web/` | Both reachable, tests green |
| **2** | **Move the Control Room screens in:** panel editor, canvas, advisor, publish, catalog. Each is rebuilt with Studio's shared components and plain words. | `web/src/studio` | Every row in §1 has a home in the new app |
| **3** | **Apply the chosen direction** to every screen: colours, type and layout from phase 0, through the shared components, so one change restyles everything. | `web/src/components/ui` + pages | Matches the artboards; light and dark; phone width works |
| **2b** | **Bring the old prototype's features in** (§1a) | `web/src/studio` | Every row in §1a works in the new app |
| **4** | **Retire:** after a week of you using the new one, remove `/classic`. (The old prototype is already archived in `archive/legacy-prototype/`, tag `legacy-prototype-final`; its features are still owed per §1a.) | `web/` | Lint, build, tests and CI green; PR merged |

## 4. Rules carried over

- Plain words from `words.ts`. Every score shows its source. Unmeasured values show "—".
- Destructive actions go through `Confirm`.
- No new screen calls Kimi; everything goes through `brain.ts`.
- Each phase ships as its own PR with lint, build and tests green.

## 5. Owner decisions

1. Screen map: **keep everything from both apps; bring every old-prototype feature across, then archive the old prototype** (owner, 2026-10-10).
2. Design system: **a new NexusHub design system, built from Studio's current look** (owner, 2026-10-10). Manifold keeps its own.
3. New screens (Training & versions, Calendar): **included in the first design round** (owner, 2026-10-10).
