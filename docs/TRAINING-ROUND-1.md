# Training round 1 — the new fleet starts on a good footing

**Status:** proposal (2026-10-08) for owner approval. **Owner rule:** before Manifold v1.4 (the Claude edition) is deployed with its phase-3 additions, one round of training and logic upgrades runs on the new fleet (Ornith, Qwen3.8, Gemma 4, Laguna, Laya). That includes **training Laya for the Manifold use cases** and giving **Laya a real part in Think Tank**. Method and ladder: `TRAINING-PLAN.md`. All training on 419c.

## 1. Where we start (exam board, 2026-10-08)

| Use case | Best today | Weak spot | Gap ID |
|---|---|---|---|
| Referee (Think Tank) | Kolibri 98.7% (teacher) · Qwen3.8 95% · **stock Laya 55% (live)** · Laya head 82% (shadow) | Hidden blockers caught 30–60% | SG-2 |
| Manifold validator | 0.63 balanced accuracy (0.5 = coin flip) | Challenges almost everything; `PASS` almost never right | SG-1 |
| Manifold supervisor (maker-checker) | Qwen3.8 96%, Laguna 96% | Laguna's heartbeat JSON shape | LG-4 |
| Manifold strategy writing | 100% format (all residents) | Quality only provable by out-of-sample backtests | — |
| Greyspace code | Gemma 2/2 static checks | Not compiled yet; Gemma slow | GM-1 |

## 2. The round

### Laya (small, fast checkers on the Mac; trained on 419c)

| ID | What | Data | Target to promote | Then |
|---|---|---|---|---|
| **L1** | **Referee head v2**: a better base (Ettin 400m/1B vs ModernBERT), top layers unfrozen, hard examples | Current curated set **re-labelled by Kolibri** (teacher pass v2, fixed script) + shadow disagreements from real debates | Held-out ≥ 90% **and** hidden blockers ≥ 70% (today 82% / 30%) | **Laya becomes the live Think Tank referee** (replaces stock Laya, 55%). One-click rollback |
| **L2** | **Point-support head** (does the reviewer actually back each point?) for Think Tank | Converge's recorded per-point verdicts + Kolibri labels | Its own exam ≥ 85% | Laya checks each point in live debates, not just the final sign-off |
| **L3** | **Manifold validator head** (PASS / BLOCK / AUDIT_APPROVED / AUDIT_CHALLENGED) | Manifold's real validator history (verdicts that held up, from the Manifold session) + synthetic proposals written by Gemma/Qwen, **labelled by Kolibri**; the 30 exam cases stay unseen | Balanced accuracy ≥ 0.80 (today 0.63) | Runs beside the Qwen validator in shadow, then becomes the first opinion with Qwen as second |
| **L4** | **Tool-call pre-check head** for Manifold's maker-checker (is this call consistent with the mission?) | Every maker/checker pair from the new services (30-day log) + exam cases | ≥ 95% agreement with the LLM checker on action tools | A 26 ms safety net before the LLM checker; never the only check |
| **L5** | **Manifold decision gate** (Manifold's own Laya on :8005) | Manifold's gate verdicts | Same decisions, better calibrated | Shadow head beside :8005. **Manifold owns the gate**; done with the Manifold session |

### Big models (logic first, training only where data allows)

| ID | What | Why not more |
|---|---|---|
| M1 | **Forced answer shapes** everywhere Manifold reads JSON: strategy (done), checker (done), heartbeat (LG-4, schema per call) | Cheapest fix; no training needed |
| M2 | **Validator instructions** reviewed with the Manifold session: why every model "challenges everything" (rung b) before L3 decides | A prompt problem may be half the gap |
| M3 | Strategy quality: start the **weekly strategy batch** (out-of-sample backtests only) to build the ≥ 300 ranked strategies preference training needs | Training now would overfit (owner rule: out-of-sample only) |
| M4 | LLM adapters (LoRA on Qwen3.8) **deferred** to round 2: needs the 55 GB original weights (per-model approval) and a measured gap the Laya heads can't close | Heads are faster, cheaper and reversible |

### Logic upgrades

| ID | What |
|---|---|
| U1 | **Multi-turn supervisor exam**: feed the `<tool_response>` back and check the follow-up call (the LG-3 upgrade path) |
| U2 | **Maker-checker exam**: a pair of models is scored together (maker proposes, checker approves/challenges); catches "both wrong" cases |
| U3 | **Kolibri windows become NexusHub bookings** (phase 2/3 scheduler) instead of a script; v1.3 is paused by the booking, with a guard |
| U4 | **Greyspace compile check** through the Unity bridge (Greyspace session), so code scores mean "it builds" |
| U5 | **Every promotion follows** exam → shadow (≥ 1 week of real traffic) → owner promotes → live, with rollback; recorded in `GAP-REGISTER.md` |

## 3. Order and time (estimates, to be measured)

1. **Kolibri window** (~2.5 h on 419c, v1.3 paused, guard on). Covers teacher pass v2 on the referee set, labels for L2 and L3's synthetic set, and a re-check of the validator exam. *Needs an owner-approved time.*
2. **L1 + L2** training on 419c: minutes per run, alongside the resident models (47 GB free). Ettin vs ModernBERT bake-off.
3. **L3** once the Manifold session supplies validator history. **L4** once about 2 weeks of maker-checker traffic exist.
4. Exams → shadow week → promotion decisions brought to the owner one by one.
5. U1/U2 exams are built while the training runs.

**Ready for v1.4 phase 3 when:**
- L1 is live in Think Tank;
- L3 is in shadow at ≥ 0.80;
- M1/M2 are done;
- U1/U2 exams exist and every primary/backup passes them;
- no open gap is above "watch".

## 4. What the owner decides

1. Approve round 1 as above.
2. A time for the **Kolibri window** (about 2.5 h with v1.3 paused).
3. Ask the Manifold session for validator history (L3) and decision-gate verdicts (L5).

## Status 2026-10-09 — L1 referee (owner's strict rule)

- Labels: owner spot-checks (56 verdicts) → Kolibri alone 91%, word rule 89%, **Kolibri + word rule where they agree: 96%** (owner-approved). Set v3 = 497 train + 31 val consensus rows; exam = 44 owner verdicts (never trained on).
- Imbalance (93 endorse vs 404 not) made candidates reject clean endorsements; balanced training + a yes/no line tuned on val fixed most of it.
- **Best: Ettin-400m (balanced, line 0.07) — 39/44 on the owner exam; wrongly endorses 1/32, wrongly rejects 4/12.** Live stock Laya: 12/44 (endorses all 32 objections).
- Next: owner judges the 76 rows where the labellers disagreed (more endorsement examples) → retrain → shadow. Ettin needs a serving path (it is a full model, not a Laya head).

### v4 (2026-10-09): v3 + owner's 76 disagreement verdicts (573 train: 122 endorse / 451 not)
| Candidate | Line (val) | Owner exam | Wrongly endorses | Wrongly rejects |
|---|---|---|---|---|
| Ettin-400m v3 (`v20261009-095410`) | 0.07 | **39/44** | 1/32 | 4/12 |
| Ettin-400m v4 (`v20261009-120837`) | 0.05 | 39/44 (tie) | 1/32 | 4/12 |
| Laya unfrozen-4 v4 (`v20261009-120245`) | 0.08 | 37/44 (v3: 35) | 0/32 | 7/12 (v3: 9) |

Shadow week runs Ettin v3 + Laya v4 (`trainer/shadow.json`). Fix: Ettin v3's tuned line (0.07) was missing from its `meta.json`, so shadow answers before 18:20 used 0.5; the raw `p` was recorded, so those turns can be re-read at 0.07.
