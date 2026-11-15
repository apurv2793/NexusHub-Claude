# NexusHub services — one standard card per use case

**Status:** draft for owner review (2026-10-07). No code yet. Once agreed, each card becomes an entry in `config/` that NexusHub enforces, and the Studio gets a "Services" page.
**Decided (owner, 2026-10-07):**
- The three kinds and the shared envelope (§1–2) are the standard.
- **Manifold call text:** kept for 30 days; only calls Manifold later marks as *verified* go into training; the rest is deleted at 30 days.
- **Time limits:** start with the proposed values, then set from measured runs.
- **YUGA** stays outside NexusHub serving (registered only for the koinon role lock).
- **Build order:** Think Tank service → `manifold.strategy_generation` model service → Services page in Studio.
- Demo services `ledger-consensus-evaluator` and `adversarial-security-triage`: **retired** (Think Tank published as `think-tank`).

**Built:** `nexushub.decide` (Think Tank) — `POST /v1/services/nexushub.decide`, key in `data/service-keys/think-tank.key` (owner only), 1 run at a time, 30-min limit.

**Built (2026-10-08): Manifold maker-checker** (owner decision in the Manifold session). Two model services, each with its own key file (`data/service-keys/<service>.key`):

| Service | Default model → fallback | Answer | Limits |
|---|---|---|---|
| `manifold.supervisor` (maker) | Qwen3.8 → Laguna | Next tool-loop step as text: one `<tool_call>` or a final answer | 2 at once (then 429), 120 s, text kept 30 days |
| `manifold.supervisor_check` (checker) | Laguna → Qwen3.8 | `{"checks":[{"rule","observed","limit","pass"}],"verdict":"APPROVE"\|"CHALLENGE","reason":"…","corrected_call":null\|{name,arguments}}`; an APPROVE with a failing check is refused (`status: failed`), forced with `options.json: true` | 2 at once, 120 s, text kept 30 days |

**Built (2026-11-15): `local.chat`**, the OpenAI-compatible door for the owner's Qwen Code CLI (`POST /v1/chat/completions`, pass-through to Laguna / Ornith / Qwen 3.8, local only, 2 at once, 600 s, call text never kept). docs/QWEN-CODE.md.

Request options for model services:
- `options.model` pins one of the service's own models. A pinned call **never falls back**: if that model can't serve, the reply is 503 with the reason; a model the service doesn't list is a 400.
- `options.maxTokens` (whole number) shortens the answer; it can never go above the card's own `maxTokens`.
- `options.json: true` returns `result.json` and forces the card's schema. `options.schema` (a JSON-schema object, under 20 KB) replaces the card's schema for that call, e.g. a heartbeat schema.
- `provenance.model` and `provenance.provider` always name the model that actually answered. The caller checks maker ≠ checker with them.
- Multi-turn: put the whole loop transcript (including `<tool_response>` blocks) in `input.prompt`. Assistant turns sent in `input.messages` are not passed on.

## 1. Three kinds of service

| Kind | What the caller gets | Endpoint (proposed) |
|---|---|---|
| **Model** | One answer from the model the deployment map picks (with fallbacks) | `POST /v1/services/<id>` · also OpenAI-compatible: `POST /v1/chat/completions` with `model: "<id>"` |
| **Decision** | YES / NO (or a choice) with calibrated confidence, and an honest "unsure" | `POST /v1/services/<id>` |
| **Workflow** | A template run as a job: accepted → status link → final result | `POST /v1/services/<id>` → `202` + `GET /v1/services/<id>/jobs/<jobId>` (optional webhook) |

**Public read endpoints (by design):** `GET /v1/services` (the catalogue: names, kinds, stages, limits) and `GET /v1/calendar` (bookings and who is up) need no key, so a caller can plan before it holds one. Neither returns secrets; every `POST` needs a key. NexusHub listens on loopback/tailnet only; if it is ever exposed beyond that, put these two behind a key.

## 2. The same envelope for every service

**Request**
```json
{ "input": { ... service-specific ... },
  "options": { "deadlineSeconds": 120, "allowFallback": true, "callerRef": "manifold:run-8812" } }
```

**Response**
```json
{ "service": "manifold.validator", "requestId": "req_…",
  "status": "ok | unsure | failed | queued | running",
  "result": { ... service-specific ... },
  "confidence": 0.82,
  "provenance": { "model": "qwen3.8:27b", "provider": "ollama-419c", "layer": null,
                  "usedFallback": false, "reason": null, "latencyMs": 41230, "queueMs": 0 },
  "error": null }
```
Rules: every number is measured or `null`; a fallback is always named with its reason; "unsure" is a valid answer, never forced; failures are loud, never a silent swap to an unlisted model.

## 3. What every card states

| Field | Meaning |
|---|---|
| **Kind · product · callers** | Who may call it (each caller product gets its own key) |
| **Input → output** | The service-specific part of the envelope |
| **Served by** | Primary model, fallbacks, stage (planned / shadow / live) — from the deployment map |
| **Time limit** | When the caller gets "failed: deadline" instead of waiting forever |
| **Data rule** | Where data may go (local only?) and whether full text may be kept for training |
| **Quality check** | How each answer is checked today |
| **Training signal · exam** | What tells us an answer was good, and the held-out exam a trained layer must pass |
| **Layer plan** | The add-on it may earn (head / LoRA), and on which base |

## 4. All cards at a glance

| Service | Kind | Product | Served by today | Stage | Ready to serve? |
|---|---|---|---|---|---|
| `nexushub.decide` (**Think Tank**) | Workflow | NexusHub, any | Converge panel: Laguna · Ornith · Qwen3.8-fixed + local-brain coordinator | live | Engine yes; service wrapper no |
| `nexushub.code_review` | Workflow | NexusHub, Greyspace | Code Review Panel (red teaming) | live | Engine yes; wrapper no |
| `nexushub.referee.endorse` | Decision | NexusHub (internal) | Laya base :8010 · trained head in shadow :8011 | live / head shadow | Internal only |
| `nexushub.referee.point_support` | Decision | NexusHub (internal) | Laya base :8010 | live | Internal only |
| `manifold.supervisor` | Model | MANIFOLD OS | Laguna S 2.1 (Mac) → qwen3:30b | live in Manifold | No (needs model service) |
| `manifold.quant_reasoning` | Model | MANIFOLD OS | Ornith 35B (419c) → Qwen3.8-fixed | live in Manifold | No |
| `manifold.validator` | Model | MANIFOLD OS | Qwen3.8 27B (419c) | live in Manifold | No |
| `manifold.strategy_generation` | Model (→ workflow later) | MANIFOLD OS | Ornith (owner decision) | planned | No — **Manifold is waiting for it** |
| `manifold.proposal_validation` | Workflow (template C) | MANIFOLD OS | Ornith proposes → Laguna schema → Qwen validates → Laya gate | planned | No |
| `manifold.decision_gate` | Decision | MANIFOLD OS | Manifold's own Laya :8005 (untouched) | live in Manifold | Not via NexusHub (heads offered in shadow later) |
| `yuga.manas.signal` | Decision | YUGA·SOL | koinon on the Mac, called by YUGA directly | live in YUGA | **Not served by NexusHub** — registered only for the role lock |
| `greyspace.unity_code` | Workflow (build & review) | GREYSPACE | Bake-off winner (tbd) | planned (plan only) | No |
| `greyspace.story` / `world_design` | Workflow | GREYSPACE | Local only (tbd) | plan only | No |

## 5. The cards

### `nexushub.decide` — Think Tank
- **Kind:** workflow · **Callers:** owner (Studio), any product via key
- **Input:** `question`, optional `context`, `rounds` (default 4), `target` score (default 85), `panel` (default: Think Tank — Converge)
- **Output:** `answer`, `summary`, agreed points, open issues, recorded dissent, ratification (votes, scores, referee confirmations), stop reason
- **Served by:** seats from the deployment map; coordinator = local brain · **Time limit:** proposed 30 min (to be set from measured runs)
- **Data rule:** local models only (local-only mode); full debate kept
- **Quality check:** Converge rules (everyone ≥ 70, no OBJECT, mean ≥ target) + Laya confirms each sign-off
- **Training signal:** ratified vs not; referee vs votes; owner's later verdict on the answer · **Exam:** held-out set of real debates (to build)
- **Layer plan:** coordinator LoRA on Qwen3.8 (later), referee heads (in progress)

### `nexushub.code_review`
- **Kind:** workflow · **Callers:** owner, Greyspace build loop (later)
- **Input:** `diff` or files, `brief`, house rules · **Output:** verdict SHIP / SHIP-WITH-FIXES / DO-NOT-SHIP, findings with severity and location
- **Served by:** Code Review Panel seats · **Time limit:** proposed 15 min
- **Data rule:** code stays local; findings kept · **Quality check:** structured verdict required; findings must cite a location
- **Training signal:** was the finding fixed / confirmed; did shipped code break · **Exam:** past reviews with known outcomes
- **Layer plan:** review LoRA on Qwen3.8 (later)

### `nexushub.referee.endorse` (internal)
- **Kind:** decision · **Callers:** Converge engine only
- **Input:** draft summary + one reviewer reply · **Output:** `endorses` YES/NO + confidence
- **Served by:** Laya base (decides); trained head v20261007-092117 in shadow
- **Data rule:** local; shadow answers kept per debate · **Quality check:** calibrated probability; shadow comparison
- **Training signal:** referee vs agent vote vs final outcome · **Exam:** `trainer/data/endorse/curated/heldout.jsonl` (78 rows, 5 real)
- **Layer plan:** Laya head (trained; promotion needs more real hidden-blocker cases)

### `nexushub.referee.point_support` (internal)
- Same shape as above; question: "do the reviewers accept this point?" · **Layer plan:** next Laya head

### `manifold.supervisor`
- **Kind:** model · **Callers:** MANIFOLD OS Tier 1
- **Input:** messages + the JSON schema / tool list the reply must follow · **Output:** reply text + `schemaValid` (checked by NexusHub)
- **Served by:** Laguna S 2.1 (Mac LM Studio) → qwen3:30b-a3b · **Time limit:** proposed 60 s
- **Data rule:** local; keep full text only if the owner allows Manifold traffic to be logged (decision §6)
- **Quality check:** JSON schema check on every reply (fail → one retry → "failed")
- **Training signal:** schema pass/fail, Manifold's downstream accept · **Exam:** Manifold supervisor calls with known-good output
- **Layer plan:** LoRA "supervisor-json" on Laguna (needs original weights; ask first)

### `manifold.quant_reasoning`
- **Kind:** model · **Callers:** MANIFOLD OS Tier 2
- **Input:** messages (strategy context) · **Output:** reasoning + structured proposal
- **Served by:** Ornith 35B (419c) → Qwen3.8-fixed · **Time limit:** proposed 5 min
- **Data rule:** local; logging per §6 · **Quality check:** Manifold's firewall (in Manifold); NexusHub checks structure only
- **Training signal:** proposal passed Manifold's firewall + validator · **Exam:** firewall-verified proposals
- **Layer plan:** QLoRA on Ornith (after the first LLM layer works)

### `manifold.validator`
- **Kind:** model · **Callers:** MANIFOLD OS Tier 4
- **Input:** proposal + evidence · **Output:** verdict (accept / reject / dispute) + reasons
- **Served by:** Qwen3.8 27B (419c) · **Time limit:** proposed 3 min
- **Data rule:** local; logging per §6 · **Quality check:** verdict must be one of the allowed values
- **Training signal:** verdicts that held up later · **Exam:** adversarial cases with known answers
- **Layer plan:** LoRA on Qwen3.8 — **first LLM-layer candidate**

### `manifold.strategy_generation`
- **Kind:** model now; Converge-style panel later · **Callers:** manifold-claude (`generateStrategy`, `auditOrgan`, `stressTest`, `deduceStrategyWithChart`, `testBenchmark`)
- **Input:** messages (+ chart data where used) · **Output:** strategy text / audit / stress-test result
- **Served by:** Ornith (owner decision; replaces koinon default) → Qwen3.8-fixed · **Time limit:** proposed 5 min
- **Data rule:** local · **Quality check:** structure per job type
- **Training signal:** strategy survives Manifold's validation and backtest · **Exam:** to build with Manifold
- **Status:** **built** — `POST /v1/services/manifold.strategy_generation`; contract below

#### Contract for manifold-claude (built 2026-10-07)

Replaces `queryLocalModel()`'s direct Ollama call for the strategy jobs. Everything else in Manifold (prompts, `extractJson`, the firewall) stays as it is.

```
POST http://127.0.0.1:3200/v1/services/manifold.strategy_generation
x-api-key: <Manifold's service key — created by the owner in NexusHub, shown once>
Content-Type: application/json

{ "input":   { "system": "<systemPrompt>", "prompt": "<prompt>" },
  "options": { "json": true, "temperature": 0.65, "callerRef": "manifold:generateStrategy" } }
```

| Manifold today (`/api/generate`) | Service |
|---|---|
| `model` (designated setting) | not sent — NexusHub picks it (Ornith, else Qwen3.8-fixed, named in the reply) |
| `system`, `prompt` | `input.system`, `input.prompt` |
| `format: "json"` | `options.json: true` (also checked: invalid JSON → `status: "failed"`, text kept) |
| `options.temperature` | `options.temperature` |
| `response` | `result.text` (and `result.json` when JSON was asked for) |
| `eval_count` / timing | `provenance.tokens`, `provenance.latencyMs`, `provenance.loadMs` |

**Replies:** `200` + `status: "ok"` · `200` + `status: "failed"` (bad JSON) · `401` bad/missing key · `429` busy (2 calls at once) → retry · `502` model error · `503` neither Ornith nor its fallback usable · `504` over the 300 s limit. Every reply names the model that answered and whether a fallback was used.

**Rollout (owner, 2026-10-07): option A.** Manifold adds an off-by-default setting (`direct` | `nexushub`); the owner flips it; if NexusHub doesn't answer (refused / 503 / 504), Manifold falls back to its existing path and records that. Contract sent to the "Manifold-core codebase review" session. NexusHub (and the trained-head server :8011) now start at login: launchd `com.nexushub.server` / `com.nexushub.heads` (`launchctl bootout gui/$UID/com.nexushub.server` to stop).

**Feedback + retention (built 2026-10-07):** `POST /v1/services/manifold.strategy_generation/feedback` `{requestId, level, failedCheck, runId, results}`; only the calling key may mark its own calls. Call text kept 30 days; unverified calls deleted hourly after that (batch log: `service-calls-purge.log`, ids only). Manifold's spec `nexushub_verified_strategy_call.v1` **approved by the owner** with the rule: VERIFIED → format training only; BACKTESTED → quality training, **out-of-sample results only** (in-sample dropped on arrival). Admin: `calls/stats`, `training-export?level=VERIFIED|BACKTESTED`. Owner order: Manifold wires feedback, then flips its switch to `nexushub`.

**Paper levels (owner, 2026-10-13):** two more levels after BACKTESTED, for `manifold.strategy_generation`:
`PAPER_HELD` (the idea's Paper Lab book is still active after 28 days) and `GRADUATED` (owner-confirmed under the 182-day rule).
Body: `{ requestId, level, runId, paper: { paperFrom, paperTo, perYearPct, maxDrawdownPct } }` (dates as ISO strings, numbers as
numbers). Order `VERIFIED → BACKTESTED → PAPER_HELD → GRADUATED`; a call's level only moves up (a lower level or NOT_VERIFIED after a
positive level is refused with 409), and an upgrade keeps the earlier out-of-sample results. `training-export?level=X` returns that
level and above; quality rows carry `outOfSample` and, from PAPER_HELD, `paper`.

**`manifold.learning` (owner, 2026-10-13):** Manifold's learning jobs (J1 post-mortem analyst, J4 weekly loop reviewer; later J3, J5)
get their own service instead of borrowing strategy_generation: same models (Ornith → Qwen → Gemma, pins allowed), 600 s, 2 at once,
own key (`data/service-keys/manifold.learning.key`), callers force the shape with `options.schema`. Call text kept 30 days, never
used for training (no feedback levels).

**Timeout:** Manifold aborts local calls at 90 s; Ornith measured median 31 s, slowest 10 % 64 s (debate turns, last 24 h). Recommend Manifold allows ≥ 180 s for this service.

### `manifold.proposal_validation` (template C)
- **Kind:** workflow · Ornith proposes → Laguna checks the schema → Qwen validates/arbitrates → Laya gates · **Output:** validated proposal or rejection with reasons · **Status:** after the model services exist

### `manifold.decision_gate`
- **Kind:** decision · Manifold's live Laya :8005 stays in charge. NexusHub may offer a trained head **in shadow** later; nothing replaces the live gate without owner approval.

### `yuga.manas.signal`
- **Kind:** decision · YUGA calls koinon directly; **NexusHub does not serve or log it.** Listed only so the role lock is enforced (koinon never serves any other job). Any shadow head is Phase 4 and owner-approved.

### `greyspace.unity_code` (plan only)
- **Kind:** workflow (build & review loop) · **Callers:** Greyspace session (Opus) via Manifest OS
- **Input:** brief, house rules, files · **Output:** C# files + lint result + compile result (reported by the Mac) + review scores
- **Served by:** bake-off winner → next local → GLM 5.1 (NIM) → Opus via Claude Code · **Time limit:** per round, proposed 10 min; max 3 rounds
- **Data rule:** local first; every round kept with full text · **Quality check:** lint → compile → blind review
- **Training signal:** compile pass + review score · **Exam:** the bake-off briefs
- **Layer plan:** coding LoRA on the winner's base

### `greyspace.story` / `greyspace.world_design` (plan only)
- **Kind:** workflow (Converge panel) · **Data rule:** **local models only** (new IP) · rest decided when Greyspace leaves plan-only

## 6. Decisions (all accepted as recommended, 2026-10-07)

1. The three kinds and the shared envelope (§1–2).
2. **Logging for training:** may NexusHub keep the full text of Manifold calls (needed to train Manifold layers later)? Options: yes / only when Manifold marks a call as verified / no.
3. Time limits: start with the proposed values, then set them from measured runs?
4. YUGA stays outside NexusHub's serving (registered only for the role lock)?
5. Build order after review: Think Tank service → `manifold.strategy_generation` model service → Services page in Studio.

**Thinking on/off (owner, 2026-10-15):** model services accept `options.think` (true / false; unset = the model's
default, which for Ornith is thinking on). It is passed to Ollama's chat `think`, recorded in the call record and the
timing log, and the daily speed report (`scripts/model-latency.py`) shows each model's thinking-on and thinking-off
calls as separate rows. `manifold.strategy_generation` allows 900 s (was 600 s) so thinking runs get a fair chance to
finish. Purpose: a one-week comparison of Ornith with and without thinking (time, timeouts, and Manifold's backtest results).
