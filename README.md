# NexusHub 3 — Claude-driven line

> This repository is maintained by Claude Code on behalf of the owner. The
> Kimi-driven upstream is [apurv2793/NexusHub](https://github.com/apurv2793/NexusHub).
> Working rules: [`CLAUDE.md`](CLAUDE.md). Open items: [`docs/AUDIT-HANDOFF.md`](docs/AUDIT-HANDOFF.md).

NexusHub is the owner's private AI workbench. It runs several AI models side by
side on the owner's own machines (a MacBook and the 419c GPU box) plus the AI tools
they subscribe to, and keeps every run, rule and result in one place:

- **Chats with several models at once**: Single, Duel, Debate (rounds, a judge,
  a review after each round), Ask all, or a Recipe. Claude answers through its own
  CLI; Qwen, Antigravity and Kimi are **owner-driven**: NexusHub types the prompt
  into their terminal and the owner presses Enter. Local models answer directly.
- **One turn at a time per machine**, a 24 GB memory floor on 419c, quiet hours,
  and a line-up that parks work with a plain reason instead of overloading.
- **Model services for the products** (Manifold, Ashbound, CineForge, SIDESHOW;
  Greyspace paused): keyed APIs, exams, a trial lane per thinking level, promotion
  gates with undo, backups that take over when a main model stops answering.
- **Recipes** that drive chats (stages, branches, loops with a limit), a track
  record per version, and **lessons** a local model drafts and the owner keeps.
- **Studio** (the web app): Home (what needs you, stopping a run first), Workspace
  (chats, projects, archive), Products, Toolbelt, Models, Machines, Recipes and
  Settings (terms per tool, themes, your defaults). Every page has **? Guide**,
  **✦ Show me**, **⌇ Threads** and **⌘/ Ask** (answered by a local model, with its
  sources).

Standing rules the code enforces: local-only helpers (drafts, summaries, lessons,
⌘/), no pay-as-you-go APIs, keys in files only, YUGA models never touched, nothing
deleted (the Trash keeps it), unmeasured numbers show "—".

## Status — version 3.0.0 (28 Nov 2026)

- [x] Multi-model runs build, phases 0–12 (design
      [`2026-11-26-multi-model-runs-design.md`](docs/superpowers/specs/2026-11-26-multi-model-runs-design.md)):
      run folders, metering, turn runner and machine queue, context summaries,
      round review and structured judge, recipes in chats, memory and archive,
      model trial lane, products split, needs-you feed, settings pages, guides
      and helper.
- [x] 333 offline tests (`npm test`), plus two end-to-end runs against the SIT
      copy: every button clicked (`scripts/e2e-clicks.mjs`) and every guide played
      as a user (`scripts/e2e-seed.ts` then `scripts/e2e-journeys.ts`).
- [x] Chat redesign (5 Dec 2026, design
      [`2026-12-05-chat-redesign-design.md`](docs/superpowers/specs/2026-12-05-chat-redesign-design.md),
      roadmap [`2026-12-05-chat-redesign-roadmap.md`](docs/superpowers/plans/2026-12-05-chat-redesign-roadmap.md)):
      one dock of AI terminals, recipes made of blocks with Standoff → Treaty,
      one start screen, a running page and a recipe builder. See CHANGELOG.
- [x] The dock simplified to one window per AI per chat, open until the chat
      is closed (owner, 5 Dec). See CHANGELOG.
- [ ] The owner's Standoff → Treaty review of NexusHub with the real tools.
- [ ] Owner test of the real tools (Qwen, Antigravity, Kimi), then the
      experiment phase.
- [ ] Not built yet, each marked so on its page: Toolbelt Library scouts, Inbox
      and Creator Lab; product pipeline, gallery and recipes; machine temperature
      readings; a few smaller finishes. Big areas get a design review first.

The original v2 subsystems (provider layer, workflow engine with Laya referee,
Kimi advisory brain, API publishing, Control Room UI) are still in the code; see
"Architecture" below.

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

## Desktop launcher

A macOS app bundle can live at `~/Desktop/NexusHub.app` (icon: `assets/nexushub.icns`).
The bundle itself is not part of this repo — only its icon is. Double-clicking it is idempotent: it boots the backend (:3000) and Control Room
(:7100) if they aren't running — logs in `~/Library/Logs/NexusHub/` — then opens
the UI in your default browser. If you move this repo, update `APP_ROOT` inside
`NexusHub.app/Contents/MacOS/nexushub`.
