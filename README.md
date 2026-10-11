# NexusHub v2 — Claude-driven line

> This repository is maintained by Claude Code on behalf of the owner. The
> Kimi-driven upstream is [apurv2793/NexusHub](https://github.com/apurv2793/NexusHub).
> Working rules: [`CLAUDE.md`](CLAUDE.md). Open items: [`docs/AUDIT-HANDOFF.md`](docs/AUDIT-HANDOFF.md).

Local LLM multi-agent workflow studio: build dialectic-debate workflows on your own
models, refine them with a Kimi advisory brain, judge consensus with a calibrated
Laya referee, and publish the results as tested, authenticated APIs — callable from
plain HTTP **or any Anthropic SDK**.

> v2 is a ground-up refinement of the original AI-Studio prototype. The audit
> that drove the current hardening pass, and what is still open, is in
> [`docs/AUDIT-HANDOFF.md`](docs/AUDIT-HANDOFF.md).

## Status — all subsystems verified live

- [x] **S0 — Foundations**: modular server, SQLite persistence, env config
- [x] **S1 — Provider layer**: real fleet discovery, health watchdog, honest errors
- [x] **S2 — Workflow engine**: protocol drivers, Laya referee consensus scoring,
      turn quality gates, Kimi judge reports, template feedback loop
- [x] **S3 — Kimi advisory brain**: design / refine / testgen / publish-review,
      human-gated suggestions
- [x] **S4 — API publishing**: enforced auth/rate/concurrency, Anthropic-compatible
      export, contract test rig, OpenAPI export
- [x] **S5 — Control Room UI**: Build / Design / Canvas / Models / Run / Publish
      workspaces + Advisor dock
- [x] **S6 — Packaging**: one-command boot, smoke suite, this README

## Quick start

```bash
cp .env.example .env   # defaults work as-is; see "Security" before changing HOST
./scripts/start.sh     # backend :3000 + Control Room UI :7100
```

Open http://localhost:7100/ — the UI proxies API calls to the backend.

**Two interfaces, same backend:** the original **Control Room** at `/`, and
**Studio** at `/studio` — the Claude-designed, question-first UI (plain language,
light/dark, works on a phone). Design rationale: [`docs/STUDIO-DESIGN.md`](docs/STUDIO-DESIGN.md).

Kimi runs through your local **Kimi Code CLI** login (`kimi` on your PATH or
`KIMI_CLI_PATH`) — no API key is needed or stored. `KIMI_API_KEY` is only an
optional fallback for machines without the CLI.

**Local models only:** set `NEXUSHUB_LOCAL_ONLY=true` in `.env` and Kimi is never
called. Kimi's seat in each panel, the final write-up, the judge-model fallback and
the advisor all run on one local model (`LOCAL_BRAIN_PROVIDER` / `LOCAL_BRAIN_MODEL`).
Every answer says which model wrote it.

Verify a running stack end-to-end (publishes a throwaway dry-run API, checks auth
for real, cleans up after itself; nothing is skipped):

```bash
./scripts/smoke.sh
```

Run the automated test suite (boots its own server on a temp database; fully
offline — no model, Laya, or Kimi calls):

```bash
npm test
```

## Security

- **The server listens on `127.0.0.1` only** by default. The management API
  (`/api/*`) can create, change, and delete everything, so it must not be
  reachable from the network without a login.
- **To share with a closed team**, set `HOST` to this machine's Tailscale IP and
  set `NEXUSHUB_ADMIN_TOKEN` (`openssl rand -hex 32`). The server refuses to start
  on a non-loopback address without a token. The Control Room asks for the token
  once and keeps an HttpOnly session cookie.
- **Published-API keys** are generated from the OS random source, stored only as
  SHA-256 hashes, and shown exactly once (on publish or *Rotate key*). Repeated
  bad keys from one address are throttled.
- **Provider keys** are write-only: they are never returned by any endpoint.
- **Outbound URLs** (provider endpoints, node IPs, webhooks) are validated.
  Providers may live on loopback, the tailnet (`100.64.0.0/10`), the Kimi host,
  or hosts listed in `ALLOWED_PROVIDER_HOSTS`.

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

Auth, rate limits, and concurrency caps are enforced for real (401/429). The API
key is shown **once**, when you publish — copy it then. If it is lost, use *Rotate
key* (the old key stops working immediately). *Pause* takes an API offline without
deleting it.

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

All via `.env` (see `.env.example`): listen address and admin token, Kimi CLI
path/model, Laya referee URL, allowed provider hosts, gateway timeouts, DB path,
persistence interval.

`NODE_ENV=production npm start` serves the built Control Room (`npm run build` →
`web/dist`) from the backend port, so a single process serves UI and API.

## Repo layout

```
server/    backend (modular Express; engine/, services/, routes/)
shared/    types shared by the backend and the UIs (canonical)
web/       Control Room UI (React + TS + Vite + Tailwind)
tests/     automated tests (node:test via tsx; `npm test`)
scripts/   start.sh (one-command boot), smoke.sh (end-to-end check of a running stack)
docs/      audit handoff: what was fixed, how it is tested, what is open
data/      SQLite state (gitignored)
web/prototypes/  front-end prototypes, served at /proto/<name>/ against the real API
archive/  the original prototype UI (reference only; tag legacy-prototype-final)
```

## The Citadel (game-world front end)

`http://localhost:3200/citadel`: every NexusHub screen as a building (docs/CITADEL-PLAN.md). The 3D models are vendored, not committed:

```bash
python3 scripts/fetch-citadel-assets.py   # pinned KayKit packs (CC0), sha256-checked
npm run build
```

Studio (`/studio`) and the Control Room (`/`) stay available as the fallback.

## Desktop launcher

A macOS app bundle can live at `~/Desktop/NexusHub.app` (icon: `assets/nexushub.icns`).
The bundle itself is not part of this repo — only its icon is. Double-clicking it is idempotent: it boots the backend (:3000) and Control Room
(:7100) if they aren't running — logs in `~/Library/Logs/NexusHub/` — then opens
the UI in your default browser. If you move this repo, update `APP_ROOT` inside
`NexusHub.app/Contents/MacOS/nexushub`.
