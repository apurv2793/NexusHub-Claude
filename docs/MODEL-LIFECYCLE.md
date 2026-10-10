# Model lifecycle — every training and enhancement lives in NexusHub, and every model is swappable

**Status:** standard (owner, 2026-10-09): "all future trainings and enhancements should be part of NexusHub and should be modular on the models so that transitioning to better trained versions is easier." Laya is part of NexusHub too: products reach it through NexusHub services.

## 1. Three layers — products only ever see the first

| Layer | What it is | Who changes it | Example |
|---|---|---|---|
| **Service** (stable contract) | What a product calls: input/output shape, limits, data rule | Rarely; versioned if the contract changes | `manifold.supervisor_check`, `greyspace.unity_code`, `manifold.laya` |
| **Deployment** (routing) | Which model version serves a service now, plus its backups | NexusHub, one config edit, owner-approved | `greyspace.unity_code` → Laguna, backup Ornith |
| **Model version** (artifact) | A base model, optionally + a trained layer, with an id | Training produces a new one; never edited in place | `laya-manifold-calibrated`, `nexushub.referee.endorse/v20261008-130518`, later `qwen3.8:27b+validator@v1` |

**Rule:** a product never names a model file, adapter or Laya instance. It names a service. Swapping in a better-trained version is a deployment edit. No product code changes, no downtime.

## 2. What counts as an enhancement (all versioned, all in NexusHub)

| Kind | Lives in | Version id |
|---|---|---|
| Prompt / instruction change | the service card or the product's prompt (exam-checked here) | card `notes` + git commit |
| Forced answer shape | `config/schemas/*.json` | file + git commit |
| Laya head (small classifier) | `trainer/runs/<use case>/<version>/` (`meta.json`: base, data hash, training, exam gate) | `v<date-time>` |
| Full encoder (e.g. Ettin) | `trainer/runs/<use case>.<base>/<version>/` | `v<date-time>` |
| LLM adapter (LoRA) | `trainer/runs/<use case>.<base>/<version>/` → served as `<base>+<use case>@vN` (Ollama `ADAPTER` / vLLM multi-adapter) | `@vN` |
| Training data | `trainer/data/<use case>/…` with `quality-report.json`, owner spot-check, gold set | file hash |

Training runs only on 419c (`trainer/train_on_419c.sh`). Data needs an approved quality report, or TRIAL mode, which can never be promoted.

## 3. Promotion path (the same for every kind)

1. **Train** → new version folder with `meta.json`.
2. **Exam**: the use-case exam on the board (held-out data the version never saw). It must beat the current version on the headline without getting worse on the costly mistake (false approvals, wrong verdicts).
3. **Shadow** (≥ 1 week of real traffic): the new version answers beside the live one; its answers are recorded, never used.
4. **Owner promotes**: the deployment's `primary` becomes the new version, and the previous one moves to `fallbacks[0]`.
5. **Rollback** is the reverse edit: one line, at once.

The gap register records why each version was trained, and the exam board shows its scores next to every other model.

## 4. Laya in NexusHub

- `config/model-registry.json → layaEndpoints` lists every Laya instance NexusHub fronts:
  - `laya-manifold`, Manifold's calibrated Laya, :8005;
  - `laya-nexushub`, the referee, :8010.
- **`manifold.laya` service** (live 2026-10-09): Manifold's council sends its `/v1/predict` body to NexusHub. NexusHub forwards it to the deployment's active Laya version, records the call (30 days, material for L5), and replies with provenance. Upgrading the council's Laya to a NexusHub-trained head is a deployment edit.
- Think Tank's referee (L1) follows the same path: stock Laya → trained head v2 → … each promoted by exam and shadow.
- Shadow referee candidates are listed in `trainer/shadow.json`; the head server (:8011) scores each one beside the live head and every debate turn records their answers (`refereeShadow[].shadow`), never used for decisions.

## 5. What this means day to day

- New model or better training → exam board → shadow → one-line switch.
- Products keep working through every switch: same service, same reply shape, `provenance` says which version answered.
- Nothing is trained or served outside NexusHub. A product that needs a new capability asks for a service card.

## 6. Version control and the improvement cycle (owner, 2026-10-09)

- **One private GitHub repo per model:** `nexushub-model-{laya,ettin,ornith,qwen,gemma,laguna,kolibri}`. Each holds the model card, source and digest, serving settings, roles, latest exam results, and every trained version (meta, held-out results, weight checksums). `scripts/model_repos.py --push` regenerates them from NexusHub's records. **Weights:** promoted versions are attached to a GitHub Release (≤ 2 GB per file); trial and shadow versions stay on 419c and the Mac with checksums in the repo.
- **Monthly improvement cycle:** first Saturday, 14:00 UAE (launchd `com.nexushub.improvement-cycle` → `scripts/improvement_cycle.py --monthly`), after the morning exam rotation. It reports the work the models did per service, the exam board, which training tracks have enough verified material, the open gaps, and **proposals for the owner**. Approved trainings then follow §3. Report: `docs/improvement/<YYYY-MM>.md`.
