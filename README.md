# NexusHub v2

Local LLM multi-agent workflow studio: build dialectic-debate workflows on your own
models, refine them with a Kimi advisory brain, judge consensus with a calibrated
Laya referee, and publish the results as tested, authenticated APIs — callable from
plain HTTP **or any Anthropic SDK**.

> v2 is a ground-up refinement of the original AI-Studio prototype. See
> `../PLAN.md` for the subsystem roadmap and `../MODELS.md` for the fleet roster.

## Status — all subsystems verified live

- [x] **S0 — Foundations**: modular server, SQLite persistence, env config
- [x] **S1 — Provider layer**: real fleet discovery, health watchdog, honest errors
- [x] **S2 — Workflow engine**: protocol drivers, Laya referee consensus scoring,
      turn quality gates, Kimi judge reports, template feedback loop
- [x] **S3 — Kimi advisory brain**: design / refine / testgen / publish-review,
      human-gated suggestions
- [x] **S4 — API publishing**: enforced auth/rate/concurrency, Anthropic-compatible
      export, contract test rig, OpenAPI export
- [x] **S5 — Control Room UI**: Build / Run / Publish workspaces + Advisor dock
- [x] **S6 — Packaging**: one-command boot, smoke suite, this README

## Quick start

```bash
cp .env.example .env   # fill in KIMI_API_KEY
./scripts/start.sh     # backend :3000 + Control Room UI :7100
```

Open http://localhost:7100/ — the UI proxies API calls to the backend.

Verify the whole stack end-to-end (11 checks, uses one cheap dry-run):

```bash
./scripts/smoke.sh
```

## Architecture

```
┌──────────────────────────────────────────────────────────────┐
│ Control Room UI (web/, React+Vite+Tailwind, :7100)           │
│   Build · Run · Publish workspaces + Advisor dock            │
└──────────────────────────┬───────────────────────────────────┘
                           │ /api/*, /v1/* (vite proxy)
┌──────────────────────────▼───────────────────────────────────┐
│ Backend (server/, Express+tsx, :3000, SQLite at data/)       │
│                                                              │
│  engine/          orchestrator (protocol drivers), executor  │
│                   (real provider turns), sse, requests       │
│  services/        providerService (fleet watchdog),          │
│                   layaReferee (consensus + quality gates),   │
│                   advisorService (Kimi brain),               │
│                   apiGateway (auth/rate/concurrency),        │
│                   contractTestService (dry-run + Kimi judge) │
│  routes/          providers, workflows, templates, batches,  │
│                   publishedApis, advisor, gateway (/v1/*),   │
│                   system, tailscale                          │
└───┬──────────────┬───────────────┬──────────────┬────────────┘
    │              │               │              │
┌───▼────┐  ┌──────▼─────┐  ┌──────▼──────┐  ┌───▼─────────┐
│ Fleet  │  │ Laya       │  │ Kimi        │  │ External    │
│ Ollama │  │ referee    │  │ (advisory + │  │ callers     │
│ 419c & │  │ :8010      │  │ participant)│  │ /v1/run,    │
│ MacBook│  │ (greenfield│  │ agent-gw    │  │ /v1/messages│
│ LMStudio│ │  instance) │  │             │  │             │
└────────┘  └────────────┘  └─────────────┘  └─────────────┘
```

### Honesty contract

- **No fabricated numbers.** Consensus scores come from the Laya referee (or the
  judge-LLM fallback, labeled). If scoring is unavailable, the run says so.
- **No silent simulation.** Dry-runs are explicit (`dryRun: true`) and visibly
  labeled everywhere. Provider failures surface as errors.
- **Human-gated advisor.** Kimi produces suggestions; nothing mutates workflows,
  templates, or APIs until you click *Accept*.
- **Contributor stance lock.** All agents run as neutral contributor-debaters until
  the owner explicitly assigns roles (the role vocabulary exists in the types for
  later use).

## Using the pieces

### Design a workflow with Kimi

Advisor dock → describe a goal → *Design workflow*. Kimi returns a draft using only
your **live** fleet's provider/model IDs. Accept the suggestion to create the
workflow, then press **Run** in Build.

### Refine an existing run

Advisor dock → *Refine a workflow*. Kimi reads the actual transcript and round
scores and proposes diff-style changes (agent swaps, threshold/round tuning, new
agents). Accept/reject per suggestion.

### Publish an API

Publish workspace → *+ Publish API* on a completed workflow. You get:

```
POST /v1/run/<slug>                    # async (202 + status_url) or ?wait=true
GET  /v1/run/<slug>/requests/<id>      # poll status/result
GET  /api/v1/published-apis/<id>/openapi.json
```

Auth, rate limits, and concurrency caps are enforced for real (401/429). API keys
are shown once in the Publish workspace (*Show key*).

### Anthropic-compatible export

Any Anthropic SDK works out of the box:

```python
from anthropic import Anthropic
client = Anthropic(base_url="http://localhost:3000", api_key="nx_live_...")
msg = client.messages.create(
    model="eventbus-idempotency",          # a published slug
    max_tokens=4096,
    messages=[{"role": "user", "content": "Should our consumers be idempotent?"}],
)
print(msg.content[0].text)                 # the panel's synthesised consensus
```

The response carries a `nexushub` extension block with consensus score, scoring
source, and duration. `GET /v1/models` lists published slugs. For cheap integration
tests, send the NexusHub extension header `x-nexushub-dry-run: true`.

### Contract tests

Advisor → *Generate tests* on a workflow → accept → Publish workspace → *Run
contract tests*. Cases dispatch as **dry-runs** through the real gateway + engine,
then Kimi judges each pass criterion against the actual consensus report. Results
persist on the API record.

## Configuration

All via `.env` (see `.env.example`): fleet endpoints, Kimi brain credentials/model,
Laya referee URL, gateway timeouts, DB path, persistence interval.

## Repo layout

```
server/    backend (modular Express; engine/, services/, routes/)
web/       Control Room UI (React + TS + Vite + Tailwind)
scripts/   start.sh (one-command boot), smoke.sh (11-check verification)
data/      SQLite state (gitignored)
src/       legacy prototype UI + shared types (types are canonical)
```

## Desktop launcher

A macOS app bundle lives at `~/Desktop/NexusHub.app` (icon: `assets/nexushub.icns`).
Double-clicking it is idempotent: it boots the backend (:3000) and Control Room
(:7100) if they aren't running — logs in `~/Library/Logs/NexusHub/` — then opens
the UI in your default browser. If you move this repo, update `APP_ROOT` inside
`NexusHub.app/Contents/MacOS/nexushub`.
