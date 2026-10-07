# Training for better performance — per use case

**Status:** proposal (2026-10-07). Builds on `MODEL-PLATFORM.md` (§5 data gates, §7b per-model strategy) and `SERVICES.md` (feedback, retention). EdgeXpert-india is **not involved** (owner). All training on 419c, outside 02:00–05:00 UAE.

## 1. The idea in one paragraph

"Better" means something different for each job: a referee must catch hidden blockers, a strategy writer must produce strategies that pass Manifold's checks *and* hold up out of sample, a supervisor must emit valid JSON. So every use case first gets an **exam** (a fixed set of cases with known answers) and a **number** to improve. Then we take the cheapest step that moves the number; training a layer is only one of those steps, and usually not the first.

## 2. The ladder — cheapest step first

| Step | What it is | Cost | When it's enough |
|---|---|---|---|
| 1. **Measure** | Exam per use case; every candidate model scored on it | Low | Always first — without it, "better" is a guess |
| 2. **Pick the best model** | Bake-off on the exam (incl. Kolibri-1 when it serves) | Low | Often the biggest single gain |
| 3. **Constrain the output** | Ollama structured outputs: pass the JSON **schema** itself, not just "json" | Very low | Format errors (supervisor JSON, Manifold `StrategySchema`) |
| 4. **Better instructions + examples** | Prompt/template changes, a few worked examples | Low | Style, missing fields, tone |
| 5. **Train a small layer (SFT)** | Head (Laya) or LoRA adapter on a frozen base, from verified examples | Medium | The model knows *how* but not *our* way |
| 6. **Train on outcomes (preference)** | Pairs "this answer did better than that one" (DPO) | Medium–high | Quality judged by results (backtests, sign-offs) |
| 7. **Distil** | A smaller/faster model learns from the best one's verified answers | High | Speed or memory is the bottleneck |

## 3. Per use case

| Use case | "Better" means (number) | Today (measured) | Next cheap step | Training (when data allows) | Data needed / source |
|---|---|---|---|---|---|
| `nexushub.referee.endorse` (Laya head) | Catch hidden blockers without blocking real sign-offs | Held-out 0.82 (base 0.53); hidden-block caught 3/10; real 5/5; in shadow | Collect shadow disagreements from real debates | **Unfreeze the top encoder layers** (small LoRA on ModernBERT) + hard-example mining; recalibrate | ≥ 30 real hidden-blocker cases (shadow log + owner check) |
| `nexushub.referee.point_support` | Agrees with reviewers' per-point verdicts | — (stock Laya) | Build its exam from Converge rounds | New Laya head, same pipeline as endorse | Converge per-point verdicts (already recorded) |
| `nexushub.decide` (Think Tank) | Signs off on good answers in few rounds; owner rates the answer | 3/3 signed off, median 3 rounds, ~17 min | **Owner rating** (👍/👎 + note) on each answer in Studio; parallel turns for speed | Coordinator (draft writer) LoRA on Qwen3.8: SFT on ratified drafts, then preference on ratified vs rejected drafts | ≥ 100 debates with ratings |
| `manifold.strategy_generation` (Ornith) | ① passes Manifold checks V2–V6 ② out-of-sample backtest quality | 1/1 verified + backtested (too few to judge) | **Pass `StrategySchema` as the output schema** (step 3); run a 30-prompt exam for a real pass-rate | ① format LoRA on VERIFIED (only if step 3 isn't enough) ② preference tuning ranked by **out-of-sample** results only (owner rule) | ≥ 300 backtested strategies → a deliberate weekly **strategy batch** (P3 lane) |
| `manifold.supervisor` (Laguna) | Valid JSON / correct tool call | — | Structured outputs with the tool schema | LoRA "supervisor-json" only if invalid rate stays > ~2 % | Supervisor calls with schema pass/fail |
| `manifold.validator` (Qwen3.8) | Right verdict on cases with known answers | — | Adversarial exam from Manifold's known cases | LoRA on verdicts that held up (first LLM-layer candidate: dense base, vLLM-friendly) | Validator verdicts + later outcome |
| `manifold.decision_gate` (Manifold Laya :8005) | Same decisions as the live gate, better calibrated | live gate untouched | Shadow a NexusHub head beside :8005 | Laya head (anti-slop) | Gate 3 verdicts, post-remediation only |
| `nexushub.code_review` | Findings that turn out real | — | Track whether each finding was fixed | Review LoRA on Qwen3.8 | Findings + fix/no-fix |
| `greyspace.unity_code` (plan only) | Compiles + review score | — | **Bake-off** (step 2) | Coding LoRA on the winner from stored build rounds | Build rounds (brief, code, compile, review) |
| `yuga.manas.signal` | — | YUGA owns it | — | **Not trained by NexusHub** | — |

## 4. What has to exist first (in order)

1. **Exam board** — `trainer/exams/<use_case>/` (cases + expected answers + scoring) and one runner that scores any model *through the services*, so the score is what callers actually get. Results appear on Studio → Models as a per-use-case leaderboard (measured only).
2. **Structured outputs** in the model service: a card may carry an output JSON schema; NexusHub passes it to Ollama (`format: <schema>`) and reports schema failures. Biggest cheap win for Manifold.
3. **Outcome capture**: owner rating on Think Tank answers; shadow-vs-stock log for the referee (already recorded per debate); Manifold feedback (done).
4. **Original weights** for the first LLM layer (Qwen3.8 27B ≈ 55 GB) — downloaded to 419c only after owner approval (per-model rule). GGUF files can't be trained.
5. **LoRA trainer image** on 419c (PEFT, same Docker approach as the Laya trainer) and two serving paths for adapters: Ollama `ADAPTER` (GGUF LoRA) now, vLLM multi-adapter later.

## 5. Practical limits (honest)

- **Data is the bottleneck, not GPUs.** Manifold calls are on request only; a few per day gives dozens per month — enough for exams, not for quality training. Hence the owner-approved weekly strategy batch.
- **Memory on 419c:** serving Ornith + Qwen3.8 + Nemotron takes ~74 GB. An LLM LoRA run needs the serving models unloaded for its window (estimate 30–60 GB per run; to be measured) — scheduled by the fleet scheduler, never in 02:00–05:00.
- **Overfitting risk for strategies:** train only on out-of-sample results, keep a later time period untouched as the final exam, require a minimum trade count.
- Every layer still goes **exam → shadow → owner promotes → live**, with one-click rollback.

## 6. Proposed order

1. Exam board + baselines for referee, strategy_generation, supervisor, Think Tank (a few days).
2. Structured outputs for Manifold services; re-measure.
3. Referee head v2 (unfrozen top layers) from shadow data → promote if it clears the exam.
4. Owner ratings in Studio; weekly strategy batch (P3) with Manifold backtests.
5. First LLM adapter: `manifold.validator` or strategy format on Qwen3.8 — whichever exam shows the biggest gap (needs weights approval).
6. Preference tuning for strategies once ≥ 300 backtested; Think Tank coordinator once ≥ 100 rated debates.
