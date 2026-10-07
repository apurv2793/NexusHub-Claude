# Model portfolio & capacity — how many models, where, and how it stays manageable

**Status:** proposal (2026-10-07), the operational companion to `STRATEGY.md` and `TRAINING-PLAN.md`. The owner asked for this because many candidate models (Gemma 4 31B, Ettin/DeBERTa, Kolibri, …) compete for limited local hardware.

## 1. The real limit is memory, not disk

| Machine | Memory | Taken today | Free for models | Disk free |
|---|---|---|---|---|
| **419c** (GB10) | 121 GB shared | OS + YUGA ≈ 6–10 GB · Ornith ≈ 28 · Nemotron ≈ 27 · Qwen3.8 ≈ 20 (as loaded) | **≈ 15–20 GB** with 3 models resident | 2.8 TB |
| **Mac** (M5 Max) | 128 GB, also your desktop | Apps + Laguna (LM Studio) + Laya + heads; koinon loads when MANAS asks | **≈ 13 GB** measured tonight | 1.1 TB |

**Found tonight:** live Manifold v1.3 loads **`qwen3.8:27b`** while NexusHub uses **`qwen3.8-fixed:27b`**. That's the same weights under two names, so 419c can end up holding **two copies (~20 GB wasted)**. One name for both would free a whole slot.

## 2. Every model gets a tier

| Tier | Meaning | Rules |
|---|---|---|
| **Resident** | Always loaded; serves live jobs | Fixed **slots per machine**: 419c = 3 chat models, Mac = 1 chat model + small encoders. Adding one means retiring or demoting one (one in, one out), decided by exams. |
| **On-demand** | Loaded when called; first call waits 10–30 s | Only for rare jobs; may push out an idle resident model; never for P0/P1 |
| **Window-only** | Too big to sit beside the others (Kolibri ~76 GB) | Runs only in **booked windows** with the serving models unloaded; used as **teacher/evaluator**, never on the live path |
| **Candidate** | Being examined | Exams only, then promoted or rejected; tested where it disturbs least (the Mac if it fits, otherwise a 419c window) |
| **Archive** | Not used for 30+ days | Removed from memory, and from disk with owner approval (re-downloadable); the register keeps its exam history |
| **Reserved / retired** | Owned by another system (koinon) / out of NexusHub use | NexusHub never loads or retires them |

## 3. Rules that keep it manageable

1. **Slots, not wishes.** A machine's resident set fits its budget with headroom (≥ 15 GB on 419c for YUGA and spikes). Studio shows "fits / would not fit" before anything is promoted.
2. **One copy per base.** No duplicate names for the same weights.
3. **Grow by layers, not models.** New jobs get a **head** on the shared encoder (MBs) or an **adapter** on a resident base (100s of MB), not a new 20 GB model.
4. **Heavy models teach; small models serve.** Kolibri (98.7% referee) labels and checks training data in windows; what it knows is distilled into the tiny Laya head that serves every debate.
5. **Families stay diverse** in the resident set, so independent judges always exist.
6. **Tenant order on 419c:** YUGA's 02:00–05:00 → live v1.3 → NexusHub live jobs → exams → windows. Today v1.3 calls 419c directly, so heavy windows need v1.3 paused. **Moving v1.3 behind NexusHub's queue (phase 2)** removes that.

## 4. Proposed target portfolio

| Where | Tier | Model | Jobs |
|---|---|---|---|
| 419c | Resident | **Ornith 1.5 35B** | Manifold strategies, quant reasoning, debate seat |
| 419c | Resident | **Qwen3.8 27B** (one name) | Validator, coordinator, debate seat; **base for future adapters** (vLLM, phase 4) |
| 419c | Resident (3rd slot) | **Nemotron 3.5** *or* **Gemma 4 31B**, whichever wins the exams | Debate seat, judge / validator (new family either way) |
| Mac | Resident | **Laguna S 2.1** | Manifold supervisor, debate seat; fastest strategy writer (6 s) |
| Mac | Resident (small) | **Laya encoder + heads** (+ **Ettin/DeBERTa** base if it beats ModernBERT) | Referee checks; future decision heads |
| Mac | Reserved | koinon | YUGA MANAS only |
| 419c | Window-only | **Kolibri-1** | Teacher/evaluator for referee data; re-exams |
| — | Candidate | Gemma 4 31B, Ettin/DeBERTa | Exams first |

## 5. What NexusHub builds for this

| Phase | Build | Effect |
|---|---|---|
| 1 (now) | Register gains **tier**, **measured footprint** and **host** per model; Studio shows the slot budget per machine | You see what fits before deciding |
| 2 | **Scheduler with the residency plan** and **windows as bookings** (the Kolibri window becomes a NexusHub booking, not a script); v1.3 calls routed through NexusHub | Heavy windows no longer need v1.3 paused; nothing loads beyond budget |
| 3 | **Teacher pipeline:** window-only models label data for small layers through the same quality gates | Big-model quality at small-model cost |
| 4 | **vLLM multi-adapter** on the Qwen3.8 base | Several jobs share one 20 GB base |

## 6. Future-proofing (so change stays cheap)

- **Use cases are the stable contract.** Products call `manifold.strategy_generation`, not "Ornith". Swapping a model is one deployment-map edit.
- **Exams are the regression suite.** Any change (new model, Ollama upgrade, new adapter) re-runs the exams before it goes live.
- **Engines and machines are plug-ins.** Ollama, LM Studio, vLLM and OpenAI-compatible servers are providers; a new machine is a register entry plus a provider. Nothing in products changes.
- **Monthly scouting and re-exam** keep the portfolio current; the register keeps every verdict and its evidence.
- **Budget alarms** on the Fleet view warn before a machine runs out of headroom.

## 7. Decisions for the owner — **all five approved (owner, 2026-10-08)**

Applied: Gemma 4 31B and Ettin encoders (400m, 1B) downloading to 419c (2026-10-08); one Qwen3.8 name and v1.3-behind-NexusHub go to the Manifold side / phase 2.

1. Approve the **tiers and slot budgets** (§2–3).
2. **Gemma 4 31B** (~20 GB disk) to 419c as the candidate for the 3rd slot. It sits the exams in a window; it replaces Nemotron only if it clearly wins.
3. **Ettin / DeBERTa** (~1–2 GB) to the Mac as a candidate base for referee heads.
4. **One Qwen3.8 name** for v1.3 and NexusHub (frees ~20 GB). Needs a check that both work with the same template; a Manifold v1.3 change goes through the Manifold side.
5. Put **routing v1.3 through NexusHub's queue** on the phase 2 list.
