# Operating NexusHub for Manifold — one page

**Status:** in operation since 2026-10-08. The Manifold Claude edition (port 3310) calls models **only** through NexusHub. Manifold v1.3 (port 3004) still calls 419c directly (see `MANIFOLD-SIDE-BY-SIDE.md`). Paper money only.

## 1. What Manifold calls

| Service | Serves | Default → fallback | Key file (`data/service-keys/`) | Limits |
|---|---|---|---|---|
| `manifold.strategy_generation` | New strategies, forced `StrategySchema` | Ornith → Qwen3.8 | `manifold.strategy_generation.key` | 2 at once, 300 s |
| `manifold.supervisor` (maker) | Next tool-loop step | Qwen3.8 → Laguna (pinned per call) | `manifold.supervisor.key` | 2 at once, 120 s |
| `manifold.supervisor_check` (checker) | `checks[]` + APPROVE/CHALLENGE; an APPROVE with a failing check is refused | Laguna → Qwen3.8 (pinned to the other model) | `manifold.supervisor_check.key` | 2 at once, 120 s |

All replies use one envelope: `status`, `result`, `provenance.model` (the model that actually answered), `error`. Call text is kept 30 days. The contract is in `SERVICES.md`.

## 2. What Manifold sees when something is wrong

| Situation | Reply | Manifold's rule |
|---|---|---|
| Pinned model's machine down, or in a booked window | **503** + reason ("provider ollama-419c is disabled") | Maker: try the other model. Checker: no usable check → stop the step |
| Too many calls at once | **429** | Retry shortly |
| No answer in time | **504** | Treat as no answer |
| Checker contradicts its own check | `status: failed` + reason | No usable check → stop |
| Model returned no valid JSON | `status: failed` | No usable answer |

Manifold's own risk gate is the final authority for every order. On 2026-10-08 it refused an over-cap order a checker had wrongly approved.

## 3. Daily rhythm on 419c

- **Resident and always loaded:** Ornith, Qwen3.8, Gemma 4. 32k context, keep-alive on, about 47 GB free.
- **Heavy batches (debate batches, many-model exams) only in a booked window**: the 2026-10-08 night batch made 21% of v1.3's calls fail (gap OP-1).
- **Exams and training batches** share 419c. **Live calls come first:** if a live call times out because of an exam, stop the exams (restarting NexusHub marks them "stopped"; re-run later). The phase-2 scheduler will do this automatically.
- **Kolibri windows** unload the residents for about 1.5–2.5 h. v1.3 is paused, and Qwen/Ornith calls return 503 while Laguna keeps serving. They are announced to the Manifold session beforehand.

## 3a. Exam rotation

Every two weeks (owner, 2026-10-09): Saturday 08:00 UAE on even ISO weeks (launchd `com.nexushub.exam-rotation` → `scripts/exam-rotation.sh --fortnightly`). Every use-case exam on Laguna, Qwen3.8, Gemma 4 and Ornith, one lane per machine. It measures and records; learning comes from training on the recorded rounds.

## 4. Checks (2 minutes)

1. NexusHub up: `curl localhost:3200/v1/services` returns the three services with `available: true`. Login service `com.nexushub.server` (auto-restarts).
2. 419c models loaded: Studio → Fleet, or `ssh 419c 'curl -s localhost:11434/api/ps'`.
3. Recent calls: Studio → Services, or `GET /api/v1/services/<id>/calls/stats` (admin).
4. Live readiness test (2026-10-08): strategy ok (Ornith, 14.6 s), maker ok (Qwen3.8, 7.6 s), checker ok (Laguna, 5.4 s, checks listed).

## 5. Known gaps (`GAP-REGISTER.md`)

- **LG-5 open:** the checker can rationalise a breach. It's now refused when its own check fails, but a careless check list can still pass. The maker-checker exam (U2) and the Laya pre-check (L4) are next.
- **Validator (SG-1)** is weak for every model; the 40-case exam is re-run tonight.
- **No automatic alerting yet**; problems show in Studio and in Manifold's audit log.
