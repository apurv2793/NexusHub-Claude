# NexusHub × Manifest Greyspace — model orchestration plan

**Status:** PLAN ONLY (owner, 2026-10-07: "plan only for now"). Nothing here is executed until the owner says so.
**Decisions so far:** NexusHub owns model orchestration for the Greyspace Unity build; the Manifest OS `unity_code` router moves into NexusHub.
**Source of truth for the game:** `apurv2793/manifest-greyspace` (main @ e8f5b8e) — `Docs/GREYSPACE-CHARTER.md`, `Docs/superpowers/plans/2026-10-07-phase-0-foundation.md` (read its RECONCILE banner).

## 1. Roles (from the Greyspace charter)

| Who | Does | Never does |
|---|---|---|
| **Opus (Claude Code, the Greyspace session)** | Writes the brief, directs, reviews, final call; writes code itself only as the last escalation step | Isn't called through an API (no Anthropic API key — Claude participates only through Claude Code) |
| **NexusHub** | Picks the model per task, sends the brief, runs the review loop, keeps scorecards, escalates, records everything for future training | Runs Unity or judges "fun" |
| **Local models** | Write the C# | Self-grade |
| **The Mac** | Compiles and plays (official Unity CLI route only; ToS §17.2) | — |

## 2. Flow for one Unity coding task

```
Greyspace session (Opus) ── brief + house rules + files ──► NexusHub  POST /v1/tasks  (use case greyspace.unity_code)
                                                              │
                     model chosen by scorecard (bake-off winner first), role locks applied
                                                              ▼
                                         local model writes C#  ──► NexusHub checks:
                                                              │      • house-rule lint (no namespaces, no Shader.Find,
                                                              │        transform.position +=, InputRouter only, …)
                                                              │      • compile result reported back by the Mac
                                                              ▼
                     Opus reviews (scores against the brief) ──► pass → merge on the Mac, Play-test
                                                              └──► fail → NexusHub retries with the review notes
   escalation after 3 failed rounds:  local winner → next local → GLM 5.1 (NIM) → Opus writes it
```

Every round is stored **with full text** — brief, code, compile result, review, score. (Manifest OS's RouterMemory keeps only a prompt hash and a score, so it can't become training data.) These records are the raw material for a future Greyspace coding adapter, entering the §5 data workflow in MODEL-PLATFORM.md.

## 3. The bake-off (Workstream E) as a NexusHub benchmark

- **Contestants** (owner-approved): Laguna S 2.1 (Mac, LM Studio), qwen3.8-fixed:27b, nemotron-3.5-lightning:30b, ornith-1.5:35b (419c, Ollama). Kolibri-1 if it runs on 419c and the owner adds it. **qwen3-koinon-t1 is excluded**, and NexusHub's registry role lock enforces it.
- **Briefs:** pure logic (DamageCalc), gameplay MonoBehaviour (HealthOrb), modify existing code (ChargerEnemy telegraph). Briefs must be re-based on current main first: InputRouter instead of GameInput, `GreyspaceScene.cs` is now 610 lines, MaterialCache/AudioManager exist.
- **Scoring:** compile gate (pass/fail on the Mac), then rules 0–3, behaviour 0–4, style 0–2, rounds 0–1 (max 10). Scored blind: the reviewer doesn't know which model wrote it.
- **Output:** a per-model scorecard in NexusHub; the winner per task kind becomes the default route for `greyspace.unity_code`.

## 4. Moving the `unity_code` router out of Manifest OS

1. Register use cases in `config/model-registry.json`: `greyspace.unity_code`, `greyspace.story`, `greyspace.world_design`.
2. NexusHub exposes the route (OpenAI-compatible, plus a task endpoint with the review loop).
3. Manifest OS's `unity_code` slot calls NexusHub instead of its own failover list. The never-installed `qwen3-coder-next` slot is deleted (as the Phase 0 plan already says).
4. Manifest OS's other task kinds stay where they are until there's a reason to move them.

## 5. Constraints carried over

- 419c can't run Unity (ARM Linux); it only writes code. The 419c clone of Greyspace is 33+ commits behind and must be pulled before use.
- 419c is shared with YUGA: avoid 02:00–05:00 UAE; Manifest work is the lowest-priority tenant there.
- New or sensitive story/world material goes only to local models.
- No self-grading; a blind critic and proof of play are required.

## 6. Open questions for the owner (when execution starts)

1. Run the bake-off before or after Phase 0 Workstream A (Unity CLI bridge)? Only the compile gate needs the bridge.
2. Add Kolibri-1 as a contestant if it serves on 419c?
3. Should NexusHub also route `story` / `world_design`, or only `unity_code` for now?
