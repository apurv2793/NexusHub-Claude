# NexusHub as the model platform — one base model, many use-case layers

**Status:** v3 (2026-10-07) — Pilot A in progress; owner rules recorded in §6, grounded in the Manifold-claude and Manifest Greyspace sessions, the per-model repos, and a read-only survey of the hardware. Awaiting owner go-ahead (§9). Nothing is built yet.

## 1. The idea in plain words

Keep **one base model loaded once** and give each use case a small trained layer on top of it, instead of a separate full model per job.

| Kind of model | Base (loaded once) | Per-use-case layer | Layer size |
|---|---|---|---|
| Chat / code models (Laguna, Ornith, Qwen, coders) | the LLM | **LoRA adapter** ("skill pack") | 50–500 MB vs 18–51 GB for a copy |
| Decision models (Laya) | the text encoder (ModernBERT-large, 421M) | **task head** (+ optional small adapter) | a few MB |

NexusHub becomes where those layers are **trained, tested, versioned, deployed and routed**, and every system (MANIFOLD OS / manifold-claude, YUGA·SOL, MANIFEST GREYSPACE) asks NexusHub for "use case X" instead of a hard-coded model.

This fits the owner's existing decision for Manifold — *"train the models separately only, each of them have their own roles and should be perfecting that"*: each model keeps its role; the layers specialise it per use case.

## 2. What exists today (verified)

| Model | Role today | Where it runs | Trainable weights on disk? | Existing training method (repo) |
|---|---|---|---|---|
| **Laya** | Typed decisions; NexusHub referee (:8010); Manifold's Gate 3 copy (:8005) retired 12 Nov 2026 (LY-10) | Mac (MPS) | **Yes** — `/Volumes/Extreme SSD/manifold_models/laya/model.safetensors` (645 MB) | `manifold_laya/training/train_rlcd.py`, `calibrate_temperature.py` |
| **Laguna** `laguna-s-2.1` | Manifold Tier-1 supervisor; NexusHub agent | LM Studio, Mac | No — only GGUF (Q4) | `manifold_laguna/training/train_mlx_lora.py` (MLX LoRA r16/α32) |
| **Ornith** `ornith-1.5:35b` (MoE) | Manifold Tier-2 quant reasoning; NexusHub agent | Ollama, 419c | No — only GGUF (Q4) | `manifold_ornith/training/train_qlora.py` (QLoRA r32/α64) |
| **Qwen** `qwen3.8:27b` | Manifold Tier-4 validator; NexusHub agent | Ollama, 419c | No — only GGUF | `manifold_qwen` (QLoRA, adversarial data) |
| **qwen3-koinon-t1** | **MANAS T1** — YUGA·SOL BUY/SELL/HOLD signal (a profile: base `qwen3:30b` + fixed instruction) | Ollama, Mac | n/a | — **role-locked; never used for coding or anything else** |
| Coders for Greyspace (`qwen3-coder:30b`, GLM 5.1 via NIM) | Unity C# builders, Claude-directed | Mac Ollama / NIM | No | — (Phase 0 bake-off planned in Greyspace) |
| **Kolibri-1** (Aleph Alpha, released 2026-10-03) | Candidate — not installed anywhere | — | Weights public (FP8, 78.9 GB, Apache 2.0) | None published yet |

**Kolibri-1, assessed 2026-10-07:** MoE, 78B total / 3.46B active per token, English + German, reasoning mode and tool calling, 1M-token context (262K native). Vendor-reported LiveCodeBench 85.9, GPQA Diamond 84.3, AIME 96.9. Runs **only on vLLM with Aleph Alpha's plugin** (no Ollama/llama.cpp yet). Vendor minimum is 2× A100 80 GB or 1× H200; 419c (GB10, 121 GB unified) is below that list — the FP8 weights fit but tightly, with little room for long context, and crowd out 419c's other models while loaded. No adapter-training recipe yet. → **Evaluation candidate first** (serve on 419c in a vLLM container, run NexusHub benchmarks: Greyspace coding briefs, Manifold reasoning), not yet a base for adapters. Download needs owner approval (per-model rule). Sources: huggingface.co/Aleph-Alpha/Kolibri-1.

Weights note: GGUF files are for *running* a model, not training it. Training a chat-model adapter needs the original (Hugging Face / MLX) weights, which must be downloaded first; the adapter can then be converted to run beside the existing GGUF.

## 3. Hardware (read-only survey, 2026-10-07)

| Machine | Facts | Role |
|---|---|---|
| **EdgeXpert-419c** | NVIDIA **GB10** (Grace Blackwell), driver 580, CUDA 13.0, ARM64, Ubuntu 24.04, **121 GB** unified memory (97 GB free), **3.0 TB** disk free, Docker present; no PyTorch/vLLM/llama.cpp yet; Ollama 0.32.13 | Main trainer + multi-adapter serving (vLLM in Docker). **Corrects the Manifold repos, which list ~24 GB VRAM.** Shared with YUGA: **02:00–05:00 UAE is YUGA's training window** — NexusHub schedules around it; Manifest work is lowest priority there |
| **EdgeXpert-india** | GB10, ~121 GB (from SSH config; not surveyed) | **Not involved** (owner, 2026-10-07) |
| **MacBook Pro M5 Max** | 128 GB unified; Ollama, LM Studio, MLX | **No training** (owner rule). Data preparation, generation, curation and tests; hosts live Manifold services |

GB10 is ARM64 with very new CUDA → NVIDIA's ARM64 containers; nothing installed on the host itself. Verified: containers see the GB10 with `--gpus all` (no Docker reconfiguration, so YUGA's running containers are untouched). Trainer image: `nvcr.io/nvidia/pytorch:26.09-py3` + Laya (installed `--no-deps` so the container's GPU PyTorch is kept). Workspace: `~/nexushub-trainer` on 419c.

## 4. Architecture

```
  manifold-claude   YUGA·SOL   MANIFEST GREYSPACE (via Manifest OS)
          \            |            /
           ▼           ▼           ▼
   ┌──────────── NexusHub gateway: "use case" → base + layer + machine ─────────┐
   │   role locks (e.g. koinon = MANAS only) · per-project access · fallbacks    │
   └──────────────────────────────┬─────────────────────────────────────────────┘
  ┌────────────┬──────────────────┼───────────────────┬─────────────────────────┐
  │ REGISTRY   │ DATA FOUNDRY     │ TRAINING          │ EVALUATION GATE         │ DEPLOY
  │ bases,     │ collect · create │ jobs on 419c/Mac  │ held-out sets, Laya,    │ load layer on
  │ layers,    │ · verify · split │ (Docker), using   │ Converge panel judge,   │ serving node,
  │ use cases, │ per use case     │ the repos'        │ compare vs base and vs  │ shadow → canary
  │ lineage    │                  │ methods           │ current version         │ → live, rollback
  └────────────┴──────────────────┴───────────────────┴─────────────────────────┴──────────────
```

**Serving engines:** vLLM on 419c holds one base in GPU memory and selects adapters per request (true "same model, different layers"); Laya heads share one encoder process; Ollama/LM Studio keep running everything they run today.

## 5. Training-data workflow — no junk data, per model and use case

Every dataset belongs to exactly **one use case and one target model family**. Nothing reaches training without passing every gate below; each gate is code (`trainer/curate.py`), not a guideline.

| # | Gate | What it does | Fails the data when… |
|---|---|---|---|
| 1 | **Data card** (owner-approved) | Use case, target model, the exact question/task, label definitions with examples *and* counter-examples, input-size budget, required coverage (minimum per kind), allowed sources and generators, judges, thresholds | — (nothing is generated without one) |
| 2 | **Real first** | Only rows with recorded provenance (Manifold: post-remediation rows only; NexusHub: signed-off debates). Synthetic rows only fill coverage gaps, always tagged `synthetic` | — |
| 3 | **Generate with diversity** | Generators ≠ target model, never a role-locked model; ≥ 2 model families; varied personas; every claim must carry its own reasoning | — |
| 4 | **Mechanical filters** | Format, copied-template text, template-only replies (no real content), over the size budget (the model would silently lose the end), exact and near duplicates, **train↔test near-duplicates (leakage)** | the row is rejected, with the reason recorded |
| 5 | **Blind re-labelling** | A judge from a *different* model family answers each row without seeing the intended label; only agreements are kept | disagreements go to a review queue, never to training |
| 6 | **Coverage** | Each kind of example meets its minimum; balance between labels | status cannot be "approved" |
| 7 | **Owner spot-check** | Random sample per kind (`SPOT-CHECK.md`); owner or delegate rejects wrong rows | accepted < 95% → batch rejected, generator fixed, regenerated |
| 8 | **Freeze & version** | train / validation / held-out (held-out = real + a different generator), fingerprints, quality report | — |
| 9 | **Training gate** | Training on 419c refuses any dataset whose quality report is not `approved` | — |
| 10 | **Evaluation gate** | Trained layer must beat the base on held-out data, not get worse on the costly error or on calibration, and not regress on real rows | the layer is never served |
| 11 | **Feedback** | Live disagreements and owner corrections come back in at gate 4 as new candidates | — |

**First run, as evidence it works (2026-10-07, `nexushub.referee.endorse`, v1):** 360 generated training rows → 163 rejected as near-duplicates of the test set and 54 as exact duplicates (the generator wrote every clean endorsement as the same template), 48 "endorse-but-hidden-blocker" rows rejected by the blind judge as genuinely ambiguous. Left: 132 rows with only 3 positives, every coverage minimum missed → **not approved, training blocked**. Fix applied to *generation* (per-point reasoning, personas, judgeable traps), not to the gates; v2 regenerating.

## 6. Guard rails (from your existing rules)

- **Live systems untouched:** Manifold ports 3000/3002/3004 and Laya :8005, LM Studio :1234, 419c Ollama, `manifold-workspace`, the live v1.3 DB. Training and serving run in separate processes/containers on separate ports.
- **Per-model repos stay unchanged** — used as reference for methods and history; NexusHub keeps its own copies of trainers and outputs.
- **Role locks:** each base/profile lists the jobs it may do; koinon is MANAS-only.
- **Nothing replaces a live model in place:** new layers run in shadow, then canary, then live — only on owner approval, with one-click rollback.
- All local, $0 cloud; no Anthropic API (Claude participates via Claude Code only); no invented numbers — every score has a source.
- **All model training runs on EdgeXpert-419c, never on the Mac** (owner, 2026-10-07). `trainer/train_on_419c.sh` enforces it, and also refuses YUGA's window and unapproved data.
- **Data quality before quantity** (owner, 2026-10-07): the §5 gates are mandatory for every model and use case.
- 419c: avoid 02:00–05:00 UAE; never touch YUGA data.

## 7. Phases

| Phase | Outcome |
|---|---|
| **0. Groundwork** | Inventory per use case (data counts with provenance); confirm GB10 containers for PyTorch/vLLM run; decide which original weights to download (Laguna/Ornith/Qwen) and where they're stored; registry design |
| **1. Registry + gateway** | NexusHub knows bases, layers, profiles and use cases, with role locks; products call NexusHub by use case; today's models registered as they are |
| **2. Pilot A — Laya heads** *(in progress)* | Shared encoder + per-use-case heads (NexusHub referee endorsement, NexusHub point-support, Manifold Gate 3 anti-slop); trained with the repo's RLCD + temperature method on a **copy**; evaluated with `laya-evals` on held-out sets; served on a new port in shadow next to the live Laya |
| **3. Pilot B — first LLM adapter** | Laguna supervisor-JSON adapter (MLX LoRA, repo method) or a Greyspace Unity-builder adapter on a coder base, decided after Greyspace's bake-off; shadow-tested against the base |
| **4. Multi-adapter serving** | vLLM on 419c in Docker: one base, several adapters, per-request routing; memory measured before/after |
| **5. Flywheel** | Scheduled retraining from newly verified data, gated by evaluation, with rollback |

## 7b. Training strategy across the local models (2026-10-07)

**Rules that apply to every model**
1. **Train a layer, never the model.** The base stays frozen and shared; each use case gets its own head (Laya) or LoRA adapter (chat/code models). Rollback = unload the layer.
2. **Train only what the evaluation gate can measure.** A use case gets a layer when it has (a) a measured failure of the base, (b) enough verified data through the §5 gates, (c) a held-out exam with real rows. Until then: better prompts, workflow templates and gates — no training.
3. **Players are not referees.** A model never writes *and* judges the same rows, and never generates data for its own layer. Families (from the installed weights): **Qwen-3.5** (qwen3.8 27B, qwen3.8-fixed, Ornith 35B MoE) · **Qwen3** (qwen3:30b-a3b, koinon profile) · **Nemotron-H** · **Poolside** (Laguna) · **ModernBERT** (Laya). Qwen3.8 and Ornith are the same family, so they never check each other's data.
4. **All training on 419c** (Docker, outside 02:00–05:00 UAE), all data prep on the Mac. Chat-model original weights are downloaded only per model, after owner approval (GGUF can't be trained).

**Per model**

| Model (where) | Family | Layers planned | Data comes from | When | Notes |
|---|---|---|---|---|---|
| **Laya** encoder (Mac serve, 419c train) | ModernBERT | Heads: `referee.endorse` (now) → `referee.point_support` → Manifold anti-slop Gate 3 (shadow vs live :8005) → optional MANAS shadow head | Converge replies, Manifold Gate 3 verdicts (post-remediation only) | Now | Cheap: <1 min to train, ~50 MB per head, one encoder serves all heads (:8011) |
| **Qwen3.8 27B** (419c) | Qwen-3.5 | LoRA: `manifold.validator` (adversarial), later NexusHub coordinator / code review | Validator verdicts that held up; signed-off Converge drafts | After Laya; first LLM adapter candidate | **Shared base #1** for vLLM multi-adapter serving: dense, already serves 4 jobs. Needs original weights (~55 GB, ask) |
| **Laguna S 2.1** (Mac LM Studio) | Poolside | LoRA: `manifold.supervisor` JSON / tool-dispatch | Manifold supervisor calls with schema pass/fail | Alternative first LLM adapter | Repo method is MLX (Mac) → re-done as PEFT LoRA on 419c; serving path for the adapter in LM Studio to verify first |
| **Ornith 1.5 35B MoE** (419c) | Qwen-3.5 | QLoRA: `manifold.quant_reasoning`, `manifold.strategy_generation` | Strategies that passed Manifold's firewall + validator | After the first adapter proves the loop | MoE adapters are harder; weights ~70 GB (ask) |
| **Nemotron 3.5 Lightning 30B** (419c) | Nemotron-H | **None** | — | — | Kept untrained on purpose: second data writer + independent judge |
| **qwen3:30b-a3b** (Mac) | Qwen3 | **None** | — | — | Data writer + judge. Same base as koinon |
| **qwen3-koinon-t1** (Mac) | Qwen3 | **None from NexusHub** | — | — | Role-locked to MANAS; YUGA owns it |
| **Kolibri-1** (419c vLLM, downloading) | Aleph Alpha | None yet (no adapter recipe) | — | Evaluate first | Benchmark on Greyspace briefs + Manifold reasoning; needs ~79 GB → evaluation windows only |
| **Greyspace coder** (bake-off winner) | tbd | LoRA: `greyspace.unity_code` | Stored build rounds (brief, code, compile, review) | Plan only | Starts after the bake-off and owner go-ahead |

**Order:** Laya endorse → Laya point-support → Laya anti-slop (shadow) → first LLM adapter (Qwen3.8 validator *or* Laguna supervisor — whichever has more verified data) → vLLM multi-adapter on 419c with Qwen3.8 as base → Ornith → Greyspace coder.

## 8. Open conflicts found

- Greyspace's Phase 0 bake-off lists `qwen3-koinon-t1` on 419c as a *code builder*. Koinon is MANAS-only and is not on 419c. → Greyspace plan should drop it (owner confirmed koinon is not for coding).
- Manifold repos list 419c as ~24 GB VRAM; it is a GB10 with 121 GB unified memory.
- `manifold_laya/training/train_rlcd.py` trains from **ModernBERT-base with fresh heads** (README says ModernBERT-large) on data the handover marks tainted, and its default output is `/Volumes/Extreme SSD/manifold_models/laya` — if Manifold's live Laya (:8005) loads from there, running it with defaults would overwrite the live model. Not changed (repos stay unchanged); NexusHub's trainer starts from the pinned official checkpoint and writes only under `trainer/runs/`.
- Manifold's live DB names `poolside/laguna-s-2.1` as the Mac *Ollama* model, but Laguna runs in LM Studio — local calls fail (from the Manifold session's audit; not re-checked here).

## 9. Decisions needed

- ✅ Pilot A = Laya heads (2026-10-07). ✅ Chat-model weights: ask per model. ✅ Greyspace notified about koinon.
- ✅ All training on 419c. ✅ Mandatory anti-junk data workflow (§5).
- ⏳ Kolibri-1 download (78.9 GB) to 419c for evaluation — awaiting owner approval.
- ⏳ Data card approval and spot-check for `nexushub.referee.endorse` (owner or delegate).
