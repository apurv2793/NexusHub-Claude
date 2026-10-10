# NexusHub operating model — use cases, queues, routing, batches, orchestration

**Status:** proposal (2026-10-07). Nothing here changes a live system until the owner approves each step (§9).
**Goal:** every product (NexusHub, MANIFOLD OS, YUGA·SOL, MANIFEST GREYSPACE) asks NexusHub for a *use case*; NexusHub decides **which model, on which machine, when, and in what order** — so the fleet is used fully without products fighting over memory, and nothing important waits behind a bulk job.

## 1. The problem in plain words

The machines are big but not infinite, and models are heavy:

| Machine | Memory | Models that want to live there (size in memory) |
|---|---|---|
| **419c** (GB10) | 121 GB shared by CPU+GPU | Ornith 22.6 GB · Qwen3.8 17.7 GB (also "-fixed": same weights) · Nemotron 25.4 GB · Kolibri ~79 GB · training jobs · YUGA's own work |
| **Mac** (M5 Max) | 128 GB, also your desktop | qwen3:30b 18.6 GB · koinon 18.6 GB (MANAS, live) · Laguna (LM Studio) · Laya :8010 · Laya heads :8011 · Manifold live services |
| **EdgeXpert-india** (GB10) | ~121 GB | **Not involved** (owner, 2026-10-07) |

**Verified today:** 419c's Ollama is set to `OLLAMA_MAX_LOADED_MODELS=1` with a 262K-token context. A Converge debate that uses Ornith, Qwen and Nemotron on 419c therefore **unloads and reloads a ~20 GB model on every turn**. And NexusHub today sends every call straight to the machine: priorities are recorded on requests but not used, there is no per-machine queue, and agent turns run one after another.

"Without hardware constraint" can't mean infinite memory. It means **the products never have to think about hardware**: NexusHub queues, groups and routes work so the hardware is used well, and when something truly doesn't fit, it waits in line or goes to an allowed fallback — never a crash, never a silent swap to a worse model.

## 2. Use cases sorted into service classes

Every use case gets a class. The class sets priority, time limits and what may be done with it.

| Class | Use cases (today) | Priority | Time limit | May be delayed? | May fall back? |
|---|---|---|---|---|---|
| **P0 Protected-live** | `yuga.manas.signal`, `manifold.decision_gate` (Laya :8005) | Highest; own lane | Seconds | Never | Only to its own named fallback; koinon never shared |
| **P1 Interactive** | `nexushub.decide` (debate turns), `nexushub.referee.*`, `manifold.supervisor`, `greyspace.unity_code` build loop | High | ~2–5 min per call | Briefly | Yes, logged, same quality class |
| **P2 Product background** | `manifold.quant_reasoning`, `manifold.validator`, `manifold.strategy_generation`, `nexushub.code_review` | Normal | ~10–30 min | Yes | Yes, logged |
| **P3 Bulk** | data generation, blind judging, benchmarks, exams, bake-offs | Low | Hours | Yes, and paused for P0–P2 | Only to models allowed by the data card |
| **P4 Heavy windows** | training on 419c, Kolibri evaluation | Scheduled | Booked window | Runs only in its window | No |

**Time rules:** the old 02:00–05:00 UAE "YUGA training window" on 419c was **relaxed by the owner on 2026-10-08** — a survey found no AI training in it (most nightly YUGA jobs on 419c exit as standby no-ops). It will be **repurposed as booked windows**: heavy jobs (Kolibri evaluations, training runs, Ollama upgrades) book a time slot through the scheduler (phase 2), and the booking unloads/pauses what it must and restores it afterwards. Mac training: never. **Contract for bookings (agreed with Manifold, 2026-10-08):** when a booking makes a service unavailable, NexusHub answers **HTTP 503 with a reason** (never a hang or a wrong model), because Manifold treats 503/504 as "unavailable" and falls back; Manifold removed its own clock-based blackout and leaves availability to NexusHub.

## 3. Where each model lives — a residency plan

Instead of "whatever loaded last", NexusHub keeps a written plan per machine:

| Machine | Always loaded ("pinned") | Loaded on demand | Never alongside |
|---|---|---|---|
| **419c** | Qwen3.8 27B (busiest: 4 jobs incl. local brain) | Ornith, Nemotron (one extra at a time) | Kolibri (needs ~79 GB → evaluation windows only, everything else unloaded); training jobs (book memory, unload extras) |
| **Mac** | koinon (MANAS live), Laya :8010 + heads :8011 (small), Laguna | qwen3:30b (data writer/judge) | Nothing heavy while the owner is working interactively, if the owner says so |

**Proposed 419c settings change (owner + YUGA impact check first):** `OLLAMA_MAX_LOADED_MODELS=3`, with NexusHub asking for a context size per call (e.g. 32K instead of 262K) so three models fit: ~66 GB weights + their working memory, leaving room for YUGA. This setting belongs to the shared box — **not changed without approval**.

**Later (Phase 4 of MODEL-PLATFORM.md):** one Qwen3.8 base in vLLM with several adapters = one memory footprint, many jobs. That's the real answer to "same model, different layers" without memory growth.

## 4. Queues — one waiting line per model on each machine

```
 products ──► NexusHub gateway ──► job ledger (SQLite) ──► per-machine scheduler
                (use case →            (every job:            ├─ 419c: lane qwen3.8 · lane ornith · lane nemotron
                 class, route)          class, deadline,      ├─ Mac:  lane laguna · lane qwen3 · lane laya
                                        state, attempts)      └─ cloud (only where allowed): GLM via NIM
```

- **One lane per (machine, model)** with a concurrency limit (how many calls at once that model can take; start at 1–2 and measure).
- **Within a lane:** P0 → P1 → P2 → P3, oldest first inside a class. Each product gets a fair share inside a class so one busy product can't starve the others.
- **Model-aware ordering:** when the machine must swap models, the scheduler finishes the work already waiting for the loaded model first (up to a limit), then swaps — fewer swaps, same fairness.
- **Backpressure:** if a lane's queue is too long for a job's deadline, the gateway says so immediately ("busy, retry in N s" or "routed to fallback X") instead of hanging.
- **Preemption:** never mid-call. Bulk (P3) stops taking new calls the moment P0–P2 work arrives, and a training window can be cancelled cleanly (checkpointed).

## 5. Routing — which model serves a request

In order, for each call:
1. **Use case → deployment** (already built: `config/model-registry.json`).
2. **Role locks** (already built: e.g. koinon serves only MANAS).
3. **Health:** machine online, model installed (already built).
4. **Load and time rules (new):** queue wait vs. the job's deadline; YUGA window; training booking.
5. **Fallback chain** (already built): the next allowed model, **always logged on the result** ("served by X because Y was busy").
6. **Escalation** only where the use case allows it (Greyspace: next local → GLM 5.1 → Opus via Claude Code). Kimi stays off (local-only mode).

## 6. Execution order inside a workflow

Each workflow template becomes a small plan of steps with dependencies, so independent steps run at the same time on different machines:

| Template | Order |
|---|---|
| **Converge** (`nexushub.decide`) | Proposals **in parallel** (Laguna on Mac, Ornith/Qwen/Nemotron on 419c) → coordinator draft (one call) → reviews **in parallel** → referee + shadow checks (Laya, in parallel) → stop rules |
| **Build & review** (Greyspace, plan only) | Builder → lint → compile (Mac) → blind reviews in parallel → back to builder (max 3 rounds) → escalate |
| **Proposal → validation** (Manifold) | Ornith proposes → Laguna schema check → Qwen validates → Laya gate |
| **Single decision** | One call, P0/P1 lane |

Parallel reviews mean a 3-seat review round takes as long as the slowest seat, not the sum — once 419c can hold more than one model (§3), or seats sit on different machines.

## 7. Batches — bulk work done efficiently

- Bulk jobs (data generation, judging, exams, benchmarks) are cut into **small chunks** (e.g. 20 calls) so they can pause between chunks for higher-priority work.
- Chunks are **grouped by model**: all qwen3 judging first, then all Laguna judging, instead of interleaving (the Mac then loads each model once).
- **Resumable:** every chunk records its results; a stopped batch continues where it left off (the existing batch engine already runs tasks one by one; this adds chunking, model grouping and resume).
- Bulk runs default to **evenings/nights outside 02:00–05:00 UAE** on 419c, any time on the Mac's spare capacity.

## 8. What NexusHub records for every job

Use case, class, product, the model actually used (and why — primary or fallback), machine, queue wait, run time, attempts, result status, and for referee checks the shadow comparison. Shown in Studio (Models screen → a new "Fleet" view: lanes, queue lengths, what's loaded where, what's waiting). No invented numbers: unmeasured = "—".

## 9. Build order (each step owner-approved)

| Step | What | Effect for you |
|---|---|---|
| 1 | **Fleet view (read-only):** what's loaded where, memory, recent swaps, per-lane waits — measured | You see the bottleneck before anything changes |
| 2 | **419c settings:** up to 3 models loaded, per-call context size — *after* checking YUGA's needs | Debates on 419c stop swapping models every turn |
| 3 | **Job ledger + per-model lanes + priority classes** inside NexusHub | P0/P1 never wait behind bulk; fair between products |
| 4 | **Parallel steps in Converge** (proposals and reviews at the same time) | Rounds as fast as the slowest seat |
| 5 | **Chunked, model-grouped, resumable batches** for data/judging/exams | Bulk work stops blocking and survives restarts |
| 6 | **Products call by use case:** `POST /v1/run/<use_case>` (contract to Manifold for `strategy_generation` first) | Products stop hard-coding models |
| 7 | **vLLM multi-adapter on 419c** (Qwen3.8 base) | One memory footprint, many trained layers |
| 8 | ~~Second GB10 (EdgeXpert-india)~~ | **Not involved** (owner, 2026-10-07) |

## 10. Decisions for the owner

1. Approve the service classes in §2 (especially: what counts as P0).
2. May NexusHub propose the 419c Ollama change (§3) to the YUGA side, or is 419c's one-model setting deliberate for YUGA?
3. Build order: start with step 1 (Fleet view) — or straight to step 3 (queues)?
