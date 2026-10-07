# Use-case catalogue — workflow templates and model deployments

**Status:** proposal (2026-10-07). Sources: the Manifold-claude and Manifest Greyspace sessions, the per-model repos, the installed models (checked live), and today's NexusHub runs. Greyspace items are **plan only** (owner). Nothing here changes a live system.

Each use case gets two things:
- **Workflow template** — how the work flows: who does what, in what order, how it's checked, and when it stops.
- **Model deployment** — which model serves it, on which machine and engine, with which trained layer (if any), its fallbacks, and its gates.

## 1. Today's templates — review

| Template | Protocol | Status | Recommendation |
|---|---|---|---|
| Think Tank | Delphi | Runs | Keep (owner's panel) |
| Think Tank — Converge | Converge | Runs; real debates today | Keep — default for decisions |
| Code Review Panel | Red teaming | Runs | Keep; becomes the review half of Greyspace's build loop |
| Formal Dialectic Debate | Dialectic | Runs | Demo personas — retire or turn into a real use case |
| Adversarial Red Teaming | Red teaming | Runs | Demo — retire (Code Review Panel covers it) |
| Delphi Consensus Seeking | Delphi | **Broken** — needs `mistral:latest` on 419c (not installed) | Retire (Think Tank covers it) |
| Divergent Brainstorming | Task decomposition | **Broken** — needs `qwen2.5:7b` on 419c (not installed) | Retire, or rebuild on installed models |

Templates also hard-code `providerId` + `modelId` per agent, so changing which model serves a role means editing every template. → Templates should name a **use case role**; the deployment map (§4) resolves it to a model at run time. That way, swapping a model means one edit, and the role lock and evaluation gates apply automatically.

## 2. Use-case catalogue

| ID | Product | The job | Workflow shape | Status |
|---|---|---|---|---|
| `nexushub.decide` | NexusHub | Hard questions → one agreed answer | **Converge** (draft & sign-off) | Live |
| `nexushub.code_review` | NexusHub | Review a diff, ship verdict | Red teaming → verdict | Live |
| `nexushub.referee.endorse` | NexusHub | Does a reply really endorse the draft? | Single decision (Laya head) | Pilot A (training data in curation) |
| `nexushub.referee.point_support` | NexusHub | Do reviewers accept this point? | Single decision (Laya head) | Next head |
| `manifold.supervisor` | MANIFOLD OS | Tier 1: JSON / tool-dispatch checks, heartbeat seat | Single call + schema gate | Live in Manifold (Laguna) |
| `manifold.quant_reasoning` | MANIFOLD OS | Tier 2: strategy synthesis, options | Proposal → validator review | Live in Manifold (Ornith) |
| `manifold.validator` | MANIFOLD OS | Tier 4: validate / arbitrate disputes | Review with structured verdict | Live in Manifold (Qwen) |
| `manifold.decision_gate` | MANIFOLD OS | Typed decisions, anti-slop Gate 3 | Single decision (Laya) | Live in Manifold (Laya :8005) |
| `manifold.strategy_generation` | MANIFOLD OS | Generate strategies, audits, stress tests, chart deduction | Converge-style panel | **Conflict (verified):** manifold-claude `app/server/localModelEngine.ts:43` defaults to `qwen3-koinon-t1:latest` for `generateStrategy`, `auditOrgan`, `stressTest`, `deduceStrategyWithChart`, `testBenchmark`. That profile forces one token (BUY/SELL/HOLD, `num_predict 32`), so these jobs can't work on it unless a stored setting overrides the default (line 61). Not changed here. |
| `yuga.manas.signal` | YUGA·SOL | BUY / SELL / HOLD | Single classification | Live (koinon profile) |
| `greyspace.unity_code` | GREYSPACE | Write Unity C# to a brief | **Build & review loop** (new) | Plan only |
| `greyspace.story` / `greyspace.world_design` | GREYSPACE | Story / world material (local only — new IP) | Converge panel | Plan only |

## 3. Workflow templates per use case

### A. Converge — `nexushub.decide` (exists)
Proposals → one coordinated draft → structured votes → server-enforced stop rules → answer signed off by every agent and confirmed by the Laya referee. Default for any open question in any product.

### B. Build & review loop — `greyspace.unity_code` (new, plan only)
A Converge variant where the "draft" is code, not prose:
1. **Builder** (deployment's coder model) writes the code from the brief + house rules.
2. **Mechanical gates:** house-rule lint (no namespaces, no `Shader.Find`, `transform.position +=`, InputRouter only, …), then the Mac reports compile pass/fail.
3. **Blind reviewers** score against the brief: rules 0–3, behaviour 0–4, style 0–2, rounds 0–1.
4. Reviewer notes go back to the builder; at most 3 rounds, then escalate: next local model → GLM 5.1 → Opus (Claude Code) writes it.
5. Every round is stored with full text → future training data (through the §5 data gates in MODEL-PLATFORM.md).

### C. Proposal → validation — `manifold.quant_reasoning` + `manifold.validator` (new)
Converge with fixed roles: Ornith proposes, Qwen validates and arbitrates, Laguna checks the JSON schema, Laya gates the result (anti-slop + endorsement). It mirrors Manifold's own tier structure and 4-gate firewall. Offered to Manifold as a service. Manifold's code and repos are not changed by NexusHub (Manifold house rule).

### D. Single decision — `*.referee.*`, `manifold.decision_gate`, `yuga.manas.signal`
No debate: one call to a decision model (Laya head or a role-locked profile), with calibrated confidence, provenance and an abstain path ("not sure" is a valid answer; it's never forced).

### E. Code review — `nexushub.code_review` (exists)
Red-teaming panel → SHIP / SHIP-WITH-FIXES / DO-NOT-SHIP. Becomes stage 3 of template B.

## 4. Model deployments per use case

| Use case | Primary | Host · engine | Trained layer | Fallback | Gates |
|---|---|---|---|---|---|
| `nexushub.decide` | Laguna + Ornith + Qwen3.8-fixed; coordinator = local brain (qwen3.8-fixed) | Mac LM Studio · 419c Ollama | — (adapters later) | Drop a seat if its host is down (honestly labelled) | Converge stop rules; Laya sign-off check |
| `nexushub.referee.endorse` | Laya base + **endorse head** | Mac · head server :8011 (shadow) → referee | Head (26.5M) — Pilot A | Laya base on :8010 | Data gates → eval gate → shadow → owner promotes |
| `nexushub.referee.point_support` | Laya base + point head | same | Head (next) | Laya base | same |
| `manifold.supervisor` | Laguna S 2.1 | Mac LM Studio :1234 | **LoRA "supervisor-json"** (repo method MLX LoRA r16) — trains on 419c, needs trainable weights | Base Laguna | Manifold's schema gate + eval gate |
| `manifold.quant_reasoning` | Ornith 1.5 35B | 419c Ollama | LoRA later (QLoRA r32, repo method) | Qwen3.8 | Manifold firewall |
| `manifold.validator` | Qwen3.8 27B | 419c Ollama | LoRA later (adversarial data) | — | Manifold firewall |
| `manifold.decision_gate` | Manifold's Laya :8005 (live, untouched) | Mac | NexusHub Laya heads offered in shadow | Live Laya | Eval gate vs live |
| `yuga.manas.signal` | `qwen3-koinon-t1` (role-locked) | Mac Ollama | Optional shadow **decision head** (Phase 4) | — | Never replaced without owner approval |
| `greyspace.unity_code` | Bake-off winner (Laguna / qwen3.8-fixed / nemotron / ornith / Kolibri?) | Mac LM Studio · 419c Ollama · 419c vLLM | Coding LoRA later, from stored build rounds | Next local → GLM 5.1 (NIM) → Opus | Lint → compile → blind review |
| `greyspace.story` | Local only (Kolibri for German/English?) | 419c | — | Local only | Owner review |

**Capacity on 419c (121 GB):** Ornith (~22 GB) + Qwen3.8 (~17 GB) + nemotron (~18 GB) can sit together; **Kolibri (~79 GB FP8) cannot sit beside them**, so it only runs in evaluation windows. That's another reason multi-adapter serving (one base, many layers) matters.

## 5. How deployments become real in NexusHub

1. `config/model-registry.json` gains a `deployments` map: use case → primary {provider, model, layer} + fallbacks + gates.
2. Templates name roles (`role: "builder"`, `use_case: "greyspace.unity_code"`) instead of fixed models; NexusHub resolves them at run time.
3. **Promotion is explicit:** `shadow → canary → live`, each step owner-approved, each with its evaluation report attached, and rollback in one edit.
4. Products call NexusHub by use case (`POST /v1/run/<use_case>` or OpenAI-compatible with `model=<use_case>`).

## 6. Decisions for the owner

1. Retire the 4 demo templates (2 of them broken), or rebuild them on installed models?
2. `manifold.strategy_generation` uses koinon in Manifold's code — reassign it to another model (e.g. Ornith), or should koinon's lock include it?
3. Build order: (a) deployment map + role-based templates in NexusHub, (b) template C for Manifold, (c) template B for Greyspace (when Greyspace leaves plan-only).
