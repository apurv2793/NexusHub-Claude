# Front-end contract: build any NexusHub UI on the real backend

**For:** whoever designs or prototypes the merged NexusHub app (Claude Design, Claude Code, a person).
**Status:** backend complete for every screen in docs/UI-MERGE-PLAN.md (2026-10-10). The UI is open: several design directions will be prototyped before one is chosen.

## 1. How a prototype runs

| Where | Data | How |
|---|---|---|
| **Claude Design** (or any sandbox without the server) | Sample data from the real server | Load `web/prototypes/_shared/sample/fixtures.js` (sets `window.NX_FIXTURES`), then `web/prototypes/_shared/nx.js`. Reads return the sample; writes answer `{ ok: true, practice: true }` and change nothing. |
| **NexusHub server** (`/proto/<name>/`) | The live API, same sign-in | Put the prototype in `web/prototypes/<name>/index.html` and load `../_shared/nx.js` **without** the fixtures. Open `http://localhost:3200/proto/<name>/`; `http://localhost:3200/proto` lists them all. |

The same prototype code works in both places: it only ever calls `window.nx`:

```js
nx.mode()                       // 'sample' | 'live'
await nx.get('/workflows')      // GET  /api/v1/workflows → { workflows: [...] }
await nx.post('/workflows/ID/cancel')
await nx.put('/published-apis/ID', { status: 'paused' })
await nx.del('/templates/ID')
await nx.signIn(token)          // only when the server has an admin token (401 → "Sign in needed")
const stop = nx.stream('ID', (type, data) => {/* live debate events, §4 */})
```

Errors throw `Error` with `.status` (HTTP code) and `.data` (the JSON body). Starter: `web/prototypes/starter/`.

Fresh sample data: `npm run ui:fixtures` (full, gitignored, `web/prototypes/_fixtures/`) or `npx tsx scripts/ui-fixtures.ts --max-debates 4 --trim --out web/prototypes/_shared/sample` (the small committed set). Secrets are removed by `scrub()`; key prefixes such as `nx_live_ab12…` stay because the UI shows them.

## 2. Rules every screen keeps

- **Look and words:** the NexusHub design system (https://claude.ai/artifact/UG6bocigvkRfPacu1cwbhd) for tokens, status tones and writing rules; the plain-language vocabulary is `web/src/studio/lib/words.ts` (*debate* not workflow, *panel* not template, *agreement* not consensus score).
- **Honesty:** every score shows its source (`scoringSource`: `laya` → "Laya referee", `judge_llm`, `dry_run` → "Practice run", `unavailable` → "Not measured"). Unmeasured = "—", never 0.
- **Safety:** every action marked ⚠ below goes through a confirm dialog that says what will happen. Keys are shown once (create/rotate responses carry the full key exactly once).
- **Status by word and colour**, never colour alone. Works at phone width.
- Types for every response: `shared/types.ts`; the current UI's client with typed calls: `web/src/lib/api.ts`.

## 3. Screens → endpoints

All paths below are under `/api/v1` (that is what `nx` prefixes).

### Home
| Block | Calls |
|---|---|
| Status sentence, setup card | `GET /system/health`, `GET /system/monitor` (GPU memory, models loaded, warnings), `GET /providers` |
| Ask the panel | `GET /templates` → `POST /templates/:id/instantiate {title, taskDescription, autoStart, dryRun}` → open the new debate |
| Needs you · Running now · Recent answers | `GET /workflows` (filter by `status`: `awaiting_input`, `running`, `completed`; hide ids starting `wf-exec-`) |

### Debates (tabs: List · Queue · Batches)
| Block | Calls |
|---|---|
| List with filters and search | `GET /workflows` |
| Delete a debate ⚠ | `DELETE /workflows/:id` |
| Queue (requests coming in through published APIs) | `GET /orchestrator/requests`, cancel ⚠ `POST /orchestrator/requests/:id/cancel`, dispatch `POST /orchestrator/dispatch` |
| Batches | `GET /orchestrator/batches`, create `POST /orchestrator/batches`, `POST /orchestrator/batches/:id/start` · `/pause` · `/reset` ⚠, delete ⚠ `DELETE /orchestrator/batches/:id` |

### Debate detail
| Block | Calls |
|---|---|
| Header, question, answer, rounds, transcript | `GET /workflows/:id` (+ live: `nx.stream(id, …)`) |
| Start / Pause / Stop ⚠ | `POST /workflows/:id/start` · `/pause` · `/cancel` |
| Agents need your input | `POST /workflows/:id/respond {answer}` or `{skip: true}` |
| Your verdict on the answer | `POST /workflows/:id/rating {value: 'up'|'down', note?}` (finished debates only) |
| Publish as API | `POST /published-apis {name, slug?, workflowTemplateId}` → `{api, apiKey}` (key shown once) |
| Save as a panel | `POST /workflows/:id/promote-to-template` |
| Analytics (agreement and tokens per round and agent), Export report, Copy an argument | computed in the page from `GET /workflows/:id` (no extra endpoint) |

### Build (Panels · Canvas · Advisor)
| Block | Calls |
|---|---|
| Panel library | `GET /templates`, `GET /templates/:id` |
| Create / edit / delete ⚠ a panel | `POST /templates`, `PUT /templates/:id`, `DELETE /templates/:id` (custom panels only) |
| Quick generate | `POST /templates/generate-from-prompt {prompt}` |
| Run a panel | `POST /templates/:id/instantiate` |
| Canvas: agents on a board → debate | `GET /providers` (models per machine) → `POST /workflows {title, taskDescription, protocol, agents[], maxRounds, consensusThreshold, autoStart}` (2+ agents) |
| Advisor: design from a goal | `POST /advisor/design {goal}` |
| Advisor: refine a debate, refine a panel (Evolve), generate tests, publish review | `POST /advisor/refine {workflowId}`, `/advisor/refine-template {templateId}`, `/advisor/testgen {subjectId, count?}`, `/advisor/publish-review {apiId}` |
| Advisor sessions and suggestions | `GET /advisor/sessions`, `GET /advisor/sessions/:id`, `POST /advisor/sessions/:id/suggestions/:sid/accept` · `/reject` |

The advisor runs on the local models (`brain.ts`); never label it "Kimi".

### Services
| Block | Calls |
|---|---|
| Every service, who serves it, use stats | `GET /services/overview`, `GET /services/:id/calls/stats` |
| Caller keys | `GET /services/keys`, new `POST /services/:id/keys {caller}` (shown once), revoke ⚠ `DELETE /services/keys/:keyId` |
| Training export (owner tooling) | `GET /services/:id/training-export` |

### APIs (published)
| Block | Calls |
|---|---|
| List, stats | `GET /published-apis` → `{apis: [...]}` |
| Publish | `POST /published-apis {name, slug?, workflowTemplateId}` |
| Accept calls on/off | `PUT /published-apis/:id {status}` |
| Rotate key ⚠ | `POST /published-apis/:id/rotate-key` (shown once) |
| Delete ⚠ | `DELETE /published-apis/:id` |
| Contract tests | `GET /published-apis/:id/contract-tests`, `POST /published-apis/:id/contract-tests/run` |
| How to call it (curl, Python, JavaScript) | `GET /published-apis/:id/openapi.json`; the external call is `POST /v1/run/<slug>` with the API key |

### Models (Board · Catalog · Training)
| Block | Calls |
|---|---|
| Model register | `GET /model-register` |
| Exam board, run an exam | `GET /exams`, `POST /exams/:useCase/runs {target}` (target: `{kind:'model', provider, model}` · `{kind:'laya'}` · `{kind:'laya-head'}` · `{kind:'service'}`), `GET /exams/runs/:id` |
| Per-product jobs, panel seats, trained layers, role locks | `GET /model-platform` |
| Catalog of models you could add (fit per machine, install command) | `GET /catalog/models` |
| **Training & versions** (new) | `GET /training/versions` (every trained version: data size, held-out result, tuned line, owner-exam result), `GET /training/shadow` (shadow candidates vs the live referee on real debate turns, plus `trainer/shadow.json`) |
| **Promote / roll back** ⚠ (new) | `GET /deployments`; `POST /deployments/:key/promote {provider, model}` (old primary → first backup); `POST /deployments/:key/rollback` (undo) |

### Fleet (+ Calendar)
| Block | Calls |
|---|---|
| Providers: list, add, edit, test, remove ⚠, check all | `GET /providers`, `POST /providers`, `PUT /providers/:id`, `POST /providers/:id/test`, `DELETE /providers/:id`, `POST /providers/refresh-all` |
| Machines (Tailscale): list, add, refresh, ping, benchmark, remove ⚠ | `GET /tailscale/nodes`, `POST /tailscale/nodes`, `POST /tailscale/nodes/:id/refresh` · `/ping` · `/benchmark`, `DELETE /tailscale/nodes/:id` |
| Free GPU memory ⚠, unload a model ⚠ | `POST /tailscale/nodes/:id/purge-vram`, `POST /system/providers/:id/unload` (confirm must say it interrupts live work: v1.3 trading, debates) |
| System benchmark | `POST /system/benchmark` |
| Memory & load, calls per model | `GET /fleet/load` |
| **Calendar** (new) | `GET /calendar` (bookings, recurring windows, who is up now) |

### Settings
| Block | Calls |
|---|---|
| Sign in / out, access status | `GET /auth/status`, `POST /auth/login {token}`, `POST /auth/logout` |
| Version, saving health | `GET /system/health` |
| Theme | client-side only |

## 4. Live debate events (`nx.stream`)

`initial_state`, `round_started`, `turn_started`, `turn_completed`, `round_completed`, `clarification_requested`, `clarification_answered`, `workflow_completed`, `workflow_error`. Simplest correct handling: on any event, re-read `GET /workflows/:id`.

## 5. Status words (from `words.ts`)

| Field | Values → words |
|---|---|
| Debate `status` | pending → Not started · running → Debating · awaiting_input → Needs your answer · paused → Paused · completed → Finished · failed → Failed · cancelled → Cancelled |
| Answer `verdict` | reached → Agreement reached · partial → Partial agreement · impasse → No agreement |

Tones: live (sky), attention (amber), good (emerald), bad (red), neutral; tokens in the design system.

## 6. The Citadel (`/citadel`)

The production front end being built from the Claude Design prototype (docs/CITADEL-PLAN.md). It uses this same contract:
- **Reads:** `web/src/citadel/shared/data.ts` (`loadCitadelData`, the 12 GETs in §3 Home/Fleet/APIs/Services plus per-debate detail).
- **Writes:** `act.*` in the same file. Phase 0: start a debate, rate an answer, answer the agents, free GPU memory.
- **Guard:** `tests/citadel-guard.test.ts` fails if the Citadel calls a path the server lacks.
