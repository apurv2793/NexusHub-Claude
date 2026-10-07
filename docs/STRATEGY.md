# NexusHub strategy — how it runs and grows from here

**Version 1 · 2026-10-07 · owner: Apurv · written by Claude (NexusHub-Claude line)**
Companion plans: `MODEL-PLATFORM.md` (models, data gates), `OPERATING-MODEL.md` (queues, routing), `SERVICES.md` (service cards), `TRAINING-PLAN.md` (per-use-case training), `architecture/` (diagrams), `AUDIT-HANDOFF.md` (what's open).

---

## 1. In one sentence

**NexusHub is your model operating system:** products ask it for an outcome ("a validated strategy", "a signed-off answer", "a yes/no decision"); NexusHub picks the right model on your own hardware, runs it safely, measures how well it did, and uses the verified results to get better — with you deciding only at the few points that matter.

## 2. Where we are (honest baseline, 2026-10-07)

| Area | State |
|---|---|
| **Serving** | 2 live services: Think Tank (`nexushub.decide`) and Manifold strategy generation (Ornith). Manifold routes all its strategy jobs through NexusHub. Per-caller keys, standard reply, named fallbacks. |
| **Model choice** | Deployment map + role locks for 7 panel seats and 10 use cases; koinon locked to MANAS; four different models per panel. |
| **Learning** | Full pipeline proven once: data gates → owner spot-check → train on 419c → exam → shadow. One Laya head in shadow (held-out 0.82 vs 0.53). Manifold feedback + 30-day retention live. |
| **Operations** | NexusHub and the head server start at login; Fleet view shows memory, loaded models, calls; 419c holds 3 models. |
| **Measured usage** | 3 Converge debates (3/3 signed off), 1 Manifold call (verified + backtested). **Too little data to judge quality yet.** |
| **Not built** | Exams per use case, queues/priorities, scheduler, structured outputs, owner ratings, any LLM layer, vLLM. |

**Fixed constraints:** one owner, closed team · two machines (Mac 128 GB, 419c GB10 121 GB) · local models only (Kimi off) · EdgeXpert-india not involved · YUGA's systems and data untouched, 02:00–05:00 UAE kept free on 419c · products keep their own code (NexusHub offers contracts, never edits them).

## 3. What success looks like

Not dates — conditions you can check on the Studio screens:

1. **Coverage:** every model call from Manifold (and later Greyspace) goes through NexusHub; nothing else calls 419c's models directly except YUGA.
2. **Measured:** every live use case has an exam, a current score, and a trend line. No unmeasured claims anywhere.
3. **Improving:** every live trained layer beats its base on its exam and showed no regression in shadow.
4. **Efficient:** new use cases add a layer (MBs–hundreds of MBs), not a new model (tens of GBs).
5. **Trustworthy:** zero silent fallbacks, zero fake "ok"s, every failure loud and explained.
6. **Light on you:** about 30 minutes a week of your time — spot-checks and promotions — and nothing else.

## 4. Principles (the rules every decision follows)

1. **The use case is the unit, not the model.** Products ask for jobs; models are interchangeable behind them.
2. **Measure before changing anything.** No exam, no change.
3. **Cheapest step first.** Pick the best model → constrain the output → better instructions → small trained layer → outcome training → distillation.
4. **Your hardware, local first.** Cloud only as a named, per-use-case exception you approve.
5. **Honesty contract.** Measured or "—"; fallbacks named; "unsure" is a valid answer; failures loud.
6. **You decide at irreversible points only.** Data approval, promotions to live, downloads, new machines, product switches. Everything else runs on its own and is logged.
7. **Products stay sovereign.** NexusHub publishes contracts and keys; product sessions change their own code.
8. **One base, many layers.** Grow by adding small layers on shared bases, not by adding models.
9. **Build only what an exam or a real bottleneck demands.** No speculative infrastructure.

## 5. How it runs — the loop

```
 SERVE ─► RECORD ─► VERIFY ─► CURATE ─► TRAIN ─► EXAM ─► SHADOW ─► PROMOTE ─► (back to SERVE)
 service   call kept  product/  data gates  419c,     must beat  runs beside  you approve;
 call      30 days    owner     + your      outside   the base   live, never  one-click
                      verdict   spot-check  02–05                decides      rollback
                                  ▲ you                                          ▲ you
```

**Rhythm**

| Cadence | What happens | Who |
|---|---|---|
| Every call | Serve, record, named fallback, provenance | Automatic |
| Daily | Purge expired unverified calls; shadow-vs-live comparison; fleet report (memory, swaps, queue waits) | Automatic |
| Weekly | Strategy batch (P3 lane) → Manifold backtests; data curation; **owner review (~30 min)**: spot-check sheet, promotion candidates, approvals; retrain only where gates pass | You + automatic |
| Monthly | Re-run all exams on all candidate models (incl. new releases such as Kolibri-1); review the use-case portfolio; retire what isn't used | Automatic + your review |

## 6. Four workstreams

| Workstream | Purpose | Next items |
|---|---|---|
| **A. Serve** | Turn jobs into dependable services | Structured outputs (JSON schema) · more model services for Manifold (validator, supervisor) · decision services (Laya heads) · Greyspace when it leaves plan-only |
| **B. Orchestrate** | Use two machines fully without collisions | Job ledger + lanes P0–P4 · fleet scheduler (residency, windows, swaps) · bring batch scripts into P3 · parallel debate steps |
| **C. Learn** | Make each use case measurably better | Exam board · outcome capture (owner ratings, shadow log) · referee head v2 · first LLM adapter · preference training for strategies |
| **D. Operate & govern** | Keep it safe, visible and recoverable | Alerts (verified-rate, disk, failures) · backups of the database and trained layers · key rotation · audit log of owner decisions · `AUDIT-HANDOFF.md` kept current |

## 7. Roadmap — phases with "done when"

| Phase | Focus | Done when |
|---|---|---|
| **1. Measure** *(next)* | Exam board + baselines for referee, strategy generation, supervisor, Think Tank · structured outputs for Manifold services · 👍/👎 ratings on Think Tank answers | Every live use case shows a measured score on Studio → Models |
| **2. Control** | Job ledger, lanes P0–P4 (P0 defined), fleet scheduler, batch scripts moved into P3, parallel debate steps | Only YUGA calls 419c directly; queue waits and swaps visible and falling |
| **3. Learn** | Referee head v2 promoted · weekly strategy batch running · first LLM adapter (Qwen3.8 base, after your weights approval) served via Ollama adapter | At least one LLM layer live, beating its base on its exam, clean in shadow |
| **4. Scale on one base** | vLLM multi-adapter on 419c · several layers on Qwen3.8 · Kolibri-1 decision · strategy preference training (≥ 300 backtests) · Think Tank coordinator layer (≥ 100 rated debates) | ≥ 3 live layers share one base; each extra use case costs < ~1 GB |
| **5. Extend** | Greyspace build & review service (when you lift plan-only) · Manifold propose → validate · decision-gate shadow | A second product runs on NexusHub services end to end |

Phases overlap where independent; each starts only when the previous one's "done when" is visible on screen.

## 8. Portfolio — where effort goes first

| | Low readiness (little data) | High readiness |
|---|---|---|
| **High value** | **Invest:** strategy quality (outcome training), Think Tank coordinator | **Do now:** strategy format (structured outputs), referee head v2, validator exam |
| **Lower value** | **Wait:** code review layer, point-support head | **Quick wins:** supervisor JSON (structured outputs), Fleet alerts |
| **Out of scope** | YUGA MANAS (owned by YUGA) · Greyspace (plan only) · EdgeXpert-india | |

## 9. Scorecard (shown in Studio, measured only)

| Area | Measures |
|---|---|
| **Per use case** | Exam score (and trend) · best model · layer in shadow/live |
| **Service health** | Availability · median and slowest-10 % time · fallback rate · "unsure" rate · failures by reason |
| **Learning** | Verified rate (7 days) · curated rows · spot-check pass rate · layers promoted / rolled back |
| **Fleet** | Memory per machine · models loaded · swaps · queue wait per lane · time in the 02–05 window (should be 0) |
| **Your time** | Decisions waiting · minutes in the weekly review |

## 10. Who decides what

| Decision | Automatic | You |
|---|---|---|
| Which model serves a call (within the deployment map) | ✓ (logged) | Changing the map |
| Fallback to a listed backup | ✓ (named in the reply) | — |
| Purging unverified calls after 30 days | ✓ (logged) | — |
| Training data used for a run | — | ✓ spot-check approval |
| Training run on 419c (approved data, outside 02–05) | ✓ | — |
| Shadow a layer that passed its exam | ✓ | — |
| **Promote a layer to live** | — | ✓ |
| Download model weights · add a machine · switch a product's routing | — | ✓ |
| Cloud use for any use case | — | ✓ (per use case) |

## 11. Risks and how we handle them

| Risk | Handling |
|---|---|
| **Too little data** to train well | Exams first; cheap steps first; owner-approved weekly strategy batch; train only when the minimums in `TRAINING-PLAN.md` are met |
| **Overfitting** (strategies look good on paper) | Out-of-sample results only; a later time period kept untouched as the final exam; minimum trade counts |
| **Single points of failure** (NexusHub on the Mac; 419c on Wi-Fi) | Products keep a recorded fallback path; auto-restart; **wired network for 419c**; backups of state and layers |
| **Memory contention** (YUGA, batch scripts, training) | Scheduler with residency plan and windows; batch work in P3; training only in booked windows |
| **Model churn** (new releases every month) | Monthly re-exam of all candidates; switching is a one-line deployment change |
| **Judges sharing a family** with what they judge | Family map enforced in the data gates; Nemotron and qwen3:30b stay untrained as independent judges |
| **Complexity creep** | Principle 9; every component must point to an exam result or a measured bottleneck |
| **Shared box with YUGA** | Read-only toward YUGA; 02–05 kept free; nothing YUGA-owned is touched |

## 12. Decisions for you now

1. **Approve this strategy** as the frame (principles §4, roadmap §7, decision rights §10).
2. **Weekly owner review:** a fixed ~30-minute slot (day of your choice); I prepare one sheet each week.
3. **Weekly strategy batch size** for learning data (suggest 20 strategies/week through NexusHub, backtested by Manifold).
4. **Wired network for 419c** (operational, from today's outage).
5. Later, when Phase 3 starts: approval to download Qwen3.8 27B original weights (~55 GB) to 419c.
