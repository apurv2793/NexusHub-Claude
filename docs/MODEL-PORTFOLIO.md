# Model portfolio & capacity — how many models, where, and how it stays manageable

**Status:** decided (2026-10-08; proposal 2026-10-07), the operational companion to `STRATEGY.md` and `TRAINING-PLAN.md`. The owner asked for this because many candidate models (Gemma 4 31B, Ettin/DeBERTa, Kolibri, …) compete for limited local hardware.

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

## 4. The fleet — decided (owner, 2026-10-08)

Chosen from the use-case exams of 2026-10-07/08 (Studio → Models → exam board). A change to this table needs an exam result that beats the incumbent.

| Where | Tier | Model | Memory (loaded) | Serves |
|---|---|---|---|---|
| 419c | Resident 1 | **Ornith 1.5 35B** (MoE) | 22.1 GB measured | Manifold strategy writing (fastest on 419c, ~70 tokens/s), quant reasoning, panel seat |
| 419c | Resident 2 | **Qwen3.8 27B** — one name, `qwen3.8:27b`, shared with Manifold v1.3 | 19.6 GB measured | Manifold validator, NexusHub local brain, panel seat. Called in **raw mode** (see §4c) |
| 419c | Resident 3 | **Gemma 4 31B** | ~20 GB file; loaded size measured at next load | Panel seat and "Kimi" stand-in, judge, tool-calling supervisor candidate, Greyspace code. Slow (~6 tokens/s): never for bulk work |
| Mac | Resident | **Laguna S 2.1** (LM Studio) | — | Manifold supervisor (live), panel seat; fastest model we have (5–6 s answers) |
| Mac | Resident (small) | **Laya encoder + heads** (+ Ettin if it beats ModernBERT) | < 2 GB | Referee on every debate turn (26 ms) |
| Mac | Reserved | koinon | — | YUGA MANAS only (role-locked) |
| 419c | Window-only | **Kolibri-1** | 73.6 GB | Teacher/evaluator in booked windows (referee 98.7%) |
| — | Removed | Nemotron 3.5 (deleted 2026-10-08, replaced by Gemma 4), qwen3:30b (retired 2026-10-07), the `qwen3.8-fixed` name (same weights as `qwen3.8:27b`, retired 2026-10-08) | | |

**Panel seats stay four families:** Laguna (Poolside), Ornith (Qwen-3.5 MoE), Qwen3.8, Gemma (Google).

### 4a. Who serves which use case (best exam result → primary)

| Use case | Primary | Fallback | Evidence (2026-10-08) |
|---|---|---|---|
| `manifold.strategy_generation` | Ornith | Qwen3.8 | All four residents 100% with format forced; Ornith is the fastest on 419c |
| `manifold.supervisor` | **Qwen3.8** (owner, 2026-10-08) | Laguna | Qwen3.8 96% in 18 s; Gemma 96% in 29 s; Laguna 91% in 4 s after the scorer fix (was 74%). Laguna's open gap is in `GAP-REGISTER.md` |
| `manifold.validator` | Qwen3.8 | — | No model above 0.63 (Qwen 0.58 after the fix) balanced accuracy (0.5 = coin flip): a **trained judge head** is the plan, not a bigger chat model |
| `nexushub.referee.endorse` | Laya head | Qwen3.8 / Laguna as judges | Kolibri 98.7% (teacher), Qwen3.8 95%, Laguna 94%, Ornith 92% (2 s), Gemma 91%, Laya head 82%. All miss many hidden blockers (40–60%) except Kolibri |
| `greyspace.unity_code` | plan only | — | Gemma 2/2 answered pass static checks; Ornith/Laguna/Qwen 67% |

### 4b. How the hardware is coordinated

1. **419c holds exactly three resident chat models, and Ollama allows three.** Before 2026-10-08 four names competed (Ornith, `qwen3.8:27b` for v1.3, `qwen3.8-fixed` for NexusHub, plus Nemotron/Gemma), so Ollama unloaded and reloaded models all night (67 reloads in one hour, each 10–40 s of waiting). One Qwen name ends that.
2. **Residents stay loaded** (done 2026-10-08): 419c Ollama runs with `OLLAMA_KEEP_ALIVE=-1` and `OLLAMA_CONTEXT_LENGTH=32768`, the same window Manifold v1.3 asks for. A model is reloaded whenever a caller asks for a different window, so **all callers use 32k**. Measured with all three loaded: 47 GB free; 0 reloads after the change (previously up to 67 an hour).
3. **Nothing else loads on 419c outside a booked window.** Candidates are examined on the Mac when they fit; otherwise in a window with the residents unloaded (the Kolibri pattern).
4. **One queue lane per machine.** Exams and batch jobs run one at a time per machine, behind live work. Order: live product calls → NexusHub live services → exams → windows.
5. **Spread by machine.** Fast, frequent jobs sit on the Mac (Laguna, Laya); heavier reasoning on 419c. Each use case's fallback is on a resident model, never a model that would need loading.
6. **Every change re-runs the exams** (new model, Ollama upgrade, new head) before it serves.
7. **Every exam failure goes to `GAP-REGISTER.md`** with a cause and a fix rung; backups must stay within 10 points of the primary.
8. **Two Manifolds, side by side, for good** (owner, 2026-10-08). The Claude edition (port 3310) calls models only through NexusHub. v1.3 (port 3004) calls 419c directly and shares the residents. The keep-alive restart needs its own 3-minute v1.3 pause (`MANIFOLD-SIDE-BY-SIDE.md`).

### 4c. Known server issue: Qwen tool calls

Ollama 0.32.13's built-in Qwen tool-call reader fails (HTTP 500 `"EOF"`) whenever a Qwen3.8 reply contains `<tool_call>` — the model's answer is correct, the server crashes reading it. NexusHub calls Qwen in **raw mode** (`promptFormat: "chatml-raw"` in the register), which returns the model's exact text. Manifold's Qwen and Agentic OS calls use `/api/generate` (Manifold session, 2026-10-08), so they are not exposed; the finding was passed to the owner for live v1.3.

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
