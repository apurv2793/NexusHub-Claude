# NexusHub v2

Local LLM multi-agent workflow studio: build dialectic-debate workflows on your own
models, refine them with a Kimi advisory brain, judge consensus with a calibrated
Laya referee, and publish the results as tested APIs.

> v2 is a ground-up refinement of the original AI-Studio prototype. See
> `../PLAN.md` for the subsystem roadmap and `../MODELS.md` for the fleet roster.

## Status

- [x] **S0 — Foundations**: modular server, SQLite persistence, env config
- [ ] S1 — Provider layer (real fleet discovery, health, streaming)
- [ ] S2 — Workflow engine v2 (protocol executors, Laya referee, template feedback)
- [ ] S3 — Kimi advisory brain (design/refine/test/publish assistance)
- [ ] S4 — API publishing & contract testing
- [ ] S5 — UI redesign (Build / Run / Publish + Advisor dock)
- [ ] S6 — Packaging & docs

## Quick start

```bash
cp .env.example .env   # fill in KIMI_API_KEY
npm install --legacy-peer-deps
npm run dev            # http://localhost:3000
```

State persists in `data/nexushub.db` (SQLite, WAL mode) — workflows, providers,
templates, published APIs, requests, and batches all survive restarts.

## Architecture

```
server/
  index.ts            entry: express app, CORS, route mounting, vite/static
  config.ts           env-driven configuration (Kimi, Laya, fleet endpoints)
  db.ts               better-sqlite3: one JSON-doc table per collection
  state.ts            live mutable state graph (loaded from DB or seed)
  store.ts            snapshot persistence loop (dirty-check every 3s, flush on exit)
  seed.ts             demo seed data (prototype heritage — replaced by real fleet in S1)
  engine/
    executor.ts       per-agent turn execution (Ollama / OpenAI-compat / Gemini / sim)
    orchestrator.ts   debate rounds, consensus scoring, webhooks
    requests.ts       orchestrated request execution with agent handoffs
    batches.ts        batch job execution (concurrent/sequential)
    sse.ts            server-sent event broadcast
  routes/             providers · workflows · publishedApis · batches · templates
                      · system · tailscale
src/                  React 19 frontend (redesigned from scratch in S5)
services/laya/        greenfield Laya referee deployment (port 8010)
```

## The roster (verified fleet)

| Model | Machine | Role in studio |
|---|---|---|
| `poolside/laguna-s-2.1` | MacBook · LM Studio | contributor-debater |
| `qwen3.8:27b` / `qwen3.8-fixed:27b` | edgexpert-419c · Ollama | contributor-debater |
| `nemotron-3.5-lightning:30b` | edgexpert-419c · Ollama | contributor-debater (1M ctx) |
| `ornith-1.5:35b` | edgexpert-419c · Ollama | contributor-debater |
| Kimi `k2d8-preview` | cloud | advisor brain + optional participant |
| Laya 0.3.21 | MacBook `:8010` | calibrated referee (consensus/quality/gating) |

All agents default to neutral `contributor` stance until the user assigns roles.
