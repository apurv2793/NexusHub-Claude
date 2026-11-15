# NexusHub × Manifest Greyspace — how NexusHub and Opus 5.5 deliver the game

**Status:** v2. **Owner, 2026-10-08: go ahead with Phase 0 support; Kolibri in the bake-off.** Greyspace code changes stay with the Greyspace session.
**Live on NexusHub:** compile gate (Unity's bundled C# compiler, project read-only, about 0.6 s), `greyspace.check` (lint + compile, no model), and `greyspace.unity_code` / `greyspace.code_review` (provisional, until the bake-off).
**Inputs:**
- The Greyspace session's status read, checked against `apurv2793/manifest-greyspace` main @ e8f5b8e:
  - Unity 6.4, 40 scripts.
  - Phases 1–8 of the engine plan done.
  - Self-estimate ≈ 4.3 vs target ≥ 8.2 on the frontier-games rubric.
- The game's own docs: `Docs/GREYSPACE-CHARTER.md`, the Phase 0 plan (stale, needs reconciling), and greyspace-track `specs/` and `04-backlog.md`.

## 1. The idea

**Opus 5.5 is the director; NexusHub is the studio floor.**
- Opus 5.5, in the Greyspace Claude Code session, decides *what* gets built and judges whether it is good.
- NexusHub decides *which local model* drafts each piece and runs the checks. It catches the cheap mistakes before Opus or the owner spends time on them, and records every round so the local models can be trained on Greyspace's own work.

Today's bottleneck is the owner's hand loop: open Unity, wait for the compile, press Play, report back. Bugs that compile but play wrong are the costly ones: melee missing 3 of 4 enemy types, 0 XP from Stalkers, a pickup that was impossible. The plan attacks that bottleneck first.

## 2. Who does what (the Greyspace session's split, adopted)

| Work | Done by | Checked by |
|---|---|---|
| Architecture, the scene split, cross-system feel (combat, camera, lighting), save-data format | **Opus 5.5** | Owner |
| Art bible, story bible, visual judgement, final screenshot critique | **Opus 5.5** (blind visual critic) + owner | Owner |
| Bounded single-file C# from a tight brief | **Local model** via NexusHub (bake-off winner per task kind) | House-rule lint → second local model → compile + tests → Opus review |
| House-rule review: no `Shader.Find`, no raw Input, no per-frame `Find*`, `.material` vs `.sharedMaterial`, no namespaces, collider removed, `[Serializable]` | **NexusHub linter** (rules, no model) + local reviewer | — |
| EditMode tests for pure logic (damage, skill tree, save round-trip) | Local model | Unity test run (pass/fail) |
| Bulk data: SpawnGroup / ComboData / SkillNode `.asset` values, item stats | Local model | Schema + range checks, then Opus spot-check |
| Console and build-log triage | Local model (fast: Laguna) | Opus |
| First-pass dialogue drafts (story bible) | Local models only (owner rule: story stays local) | Opus + owner |
| Escalation after 3 failed local rounds | Opus 5.5 writes it | Owner |

## 3. One coding task, end to end

```
Opus (Greyspace session) ── brief + house rules + the files it touches ──► NexusHub  greyspace.unity_code
   1. maker      : a local model drafts the C#                (Gemma / Ornith / Qwen / Laguna by task kind)
   2. lint       : NexusHub house-rule linter (instant, deterministic) — a fail goes straight back to the maker
   3. checker    : a different local model reviews against the brief, checks[] first (as for Manifold)
   4. compile/test gate on the Mac: official Unity CLI — `unity test --mode EditMode` → junit + exit code
   5. Opus review (blind: doesn't know which model wrote it) → pass = commit on a branch → Play-mode check
   escalation: 3 failed rounds → next local model → Opus writes it
```

- **Every round is stored in full**: brief, code, lint result, review, compile/test result, score. This replaces Manifest OS's hash-and-score memory, which can't be trained on, and is the data for a future Greyspace coding adapter.
- **Why NexusHub on the Mac matters:** Unity runs only on the Mac, and so does NexusHub. Once the official Unity CLI is installed, NexusHub runs step 4 itself. The owner only plays what has already compiled and passed its tests.
- **Play-check and lint as built (15 Nov):** `server/greyspace/playcheck.ts` drives the gate Editor with `unity --non-interactive command --project-path <gate> --result-only …` (Greyspace's names: `editor.playmode stop`, `script recompile`, `script recompile_status`) and runs test briefs with `unity test <gate> --mode EditMode [--filter X] --timeout 600 --output <xml>`, counting from the NUnit report. Old names are a logged one-time fallback (`ponytail:`) until beta.17 is checked live. The house-rule linter (`UNITY_RULES` in `server/exams/scoring.ts`) is path-scoped by folder under `Assets/Scripts/`: Core/Formats/Bots plain C#, saved data in Lists, no Rigidbody in Bases/Screens and Bases/Ship, no per-frame spawning or materials in Bases/TopDown and Bases/Horde, physics allowed in Bases/CloseCamera and Bases/Vehicles, scenes only from `Editor/SceneBuilder.cs`, device reads only in `Bases/Screens/InputBridge.cs`.
- **Play-mode checks without the owner:** the planned debug commands and autopilot "ComboBot" (Phase 0, Workstream D) let a scripted run play a fight and report hits, XP and deaths, so bugs like "melee misses 3 enemy types" are caught by a test, not by hand.

## 4. The bake-off, rebuilt (exam `greyspace.unity_code` v2)

- **Scoring:** compile gate (fail = 0), then behaviour 0–4 (EditMode/PlayMode checks), rules 0–3 (linter), style 0–2, rounds 0–1. Max 10, scored blind.
  - Today's static-only results (Gemma 2/2, others 67%) are a weak signal: Groq looked fine on paper and didn't compile.
- **Briefs:** rebase the 3 existing ones on current main, then grow to about 10, about 2 per task kind: pure logic, gameplay MonoBehaviour, modify existing code, EditMode test, `.asset` data, log triage.
- **Contestants (current fleet):** Laguna S 2.1 (Mac), Ornith 1.5, Qwen3.8, Gemma 4 (419c). Kolibri-1 is optional (window only). qwen3-koinon-t1 is excluded, and the role lock enforces it.
- **Output:** the winner per task kind becomes the default route; backups follow the gap-register rule (within 10 points of the primary or an open fix).

## 5. Services NexusHub adds (same pattern as Manifold)

| Service | What it returns |
|---|---|
| `greyspace.unity_code` | Drafted C# plus provenance; maker-checker inside; full round record |
| `greyspace.lint` | House-rule findings (no model; instant) |
| `greyspace.tests` | EditMode tests for given code |
| `greyspace.content` | `.asset` data drafts against a schema |
| `greyspace.triage` | Console/build-log diagnosis |
| *later* `greyspace.story` / `greyspace.world_design` | Local-only drafts for the bibles |

Manifest OS's `unity_code` slot then calls NexusHub instead of its own failover list.

## 6. Order of work (fits the Greyspace charter's Phase 0)

1. **Owner at the Mac, once:** install the official Unity CLI (Workstream A; the path has a space, so it is symlinked to `~/greyspace`). This unlocks the compile/test gate. Nothing else needs the owner.
2. **NexusHub, about 1–2 days:** linter, exam v2 with the compile gate, bake-off on the current fleet, then the `greyspace.unity_code` service with maker-checker and round records.
3. **Greyspace session + NexusHub, Phase 0:**
   - Workstream B (tests): local drafts the tests, Unity runs them.
   - Workstream D (debug commands + ComboBot): local drafts, Opus reviews.
   - Workstream C (scene split): Opus leads; local drafts each extracted file.
   - Backlog #5 (game rules out of Unity): makes much of the game testable on 419c, headless.
4. **Phase 1 vertical slice and beyond:** Opus keeps feel, lighting and visuals; local models take the volume work (data, tests, single-file systems, triage).
5. **Training:** after about 100 stored rounds, a Greyspace coding adapter on the bake-off winner (round 2+ of the training plan).

## 7. Capacity and limits (honest)

- **The Mac gets busier:** Unity Editor + LM Studio (Laguna) + Laya + NexusHub. Heavy Unity sessions may need Laguna unloaded. NexusHub will route Greyspace drafts to 419c while Unity is compiling.
- **419c:** Greyspace is the lowest-priority tenant, behind live Manifold calls. Gemma is the best static scorer, but slow (about 6 tokens/s), so drafts are minutes, not seconds.
- **Quality ceiling:** local models are for bounded, checkable pieces. The jump from 4.3 to 8.2 is mostly art, feel and polish, which stays Opus + owner work. Local models buy back time; they don't replace taste.

## 8. Decisions for the owner

1. Move Greyspace from "plan only" to **execution for Phase 0 support** (NexusHub side as in §6.2; Greyspace code changes stay with the Greyspace session).
2. A time at the Mac to **install the official Unity CLI** (§6.1).
3. **Scope now:** `unity_code`, `lint`, `tests`, `content`, `triage`. Story and world later, local-only.
4. Route **Manifest OS's `unity_code`** through NexusHub once the bake-off has a winner.
5. Kolibri-1 in the bake-off: yes or no.
