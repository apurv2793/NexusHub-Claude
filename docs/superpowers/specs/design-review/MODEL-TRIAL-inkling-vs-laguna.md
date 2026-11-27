# Model trial: Inkling 2 Mini vs Laguna S 2.1 (Mac), 23–24 Nov 2026

**Asked by:** the owner, 23–24 Nov ("download inkling 2 mini … see how does it perform against laguna in mac";
"ensure the new code exam is done for both … collate all the results").
**Where:** the SIT test copy (`:3400`), NexusHub's own exams, same machine, same night. Results with their sources:
`exams/*.json` cases, run JSON saved under the session scratchpad and summarised here.

## Setup
| | Inkling 2 Mini | Laguna S 2.1 |
|---|---|---|
| Maker / source | Thinking Machines, official (`ollama pull inkling-2-mini`, Ollama 0.40.17) | Poolside (LM Studio, already the Mac's main local model) |
| Size in memory | **22.3 GB** | **71 GB** |
| First load | 15 s | already loaded |
| Writing speed (same short question, measured) | **~42–44 tokens/s** | ~2–3 tokens/s (it was also serving live work, so this may be low) |
| Thinking | "high" by default (best mode; used for every exam) | not a thinking model |

## Results (pass rates; "of all" counts errors and timeouts as fails)
| Exam (questions) | Laguna | Inkling 2 Mini (of answered) | Inkling (of all) | Median time per question (L / I) |
|---|---|---|---|---|
| Manifold supervisor (23) — Laguna's live job | **100%** (23/23) | 68% (13/19) | **57%** (13/23; 3 timeouts, 1 server error) | 6.4 s / 26.3 s |
| Manifold checker (22) | **95%** (21/22) | 62% (13/21) | **59%** (13/22; 1 empty reply) | 20.4 s / 28.7 s |
| Manifold heartbeat (10) | **100%** | 100% | **100%** | 7.1 s / 13.4 s |
| **Ashbound engine code, new (8)** v1.1 | **50%** (4/8) | 62.5% (5/8) | **62.5%** (5/8) | 8.7 s / 30.8 s |
| Greyspace Unity code (12) — **stale** | 25% (3/12) | 27% (3/11) | 25% (3/12; 1 timeout) | 40.3 s / 51.4 s |

### Ashbound engine code, question by question (v1.1)
| Question | Laguna | Inkling |
|---|---|---|
| ab-01 rarity roll (SeededRng) | ✗ type error (assigns to a constant) | ✓ |
| ab-02 element multiplier | ✓ | ✓ |
| ab-03 XP curve | ✓ | ✓ |
| ab-04 region content pack | ✓ | ✓ |
| ab-05 boss banner without names | ✗ wrong call + **bestiary ids written into the engine** | ✗ wrong call (1 argument expected) |
| ab-06 deterministic bounty | ✗ type error (string vs target type) | ✗ same type error |
| ab-07 enemy pick without ids | ✗ wrong call + **bestiary ids written into the engine** | ✗ wrong call |
| ab-08 type-error triage | ✓ | ✓ |
| **Engine rules kept** | 6/8 (broke "engine knows no names" twice) | **8/8** |

## What it means
- **Manifold jobs (supervisor, checker): keep Laguna.** It is perfect or near on its live job; Inkling drops to
  57–59% and three answers ran past the time limit (its model card warns of long reasoning loops).
- **Heartbeat: a tie** at 100%; Inkling is the cheaper way to get it (a third of the memory).
- **Game code (Ashbound, the new baseline): Inkling ahead**, 5 vs 4 of 8, and it never broke the engine's
  "no names" rule; Laguna broke it twice. Both stumble on the bestiary lookup's call shape and on a strict union type.
- **Cost:** Inkling uses 22 GB instead of 71 GB and writes far faster, but thinks for ~25–30 s per answer on "high".
- **Unity exam:** both ~25%, because the exam no longer matches the game (classes it uses were removed); it is
  retired in favour of the Ashbound exam (Products pack PR-3).

## Fairness notes
- Both models: same questions, same machine, same checker, same night, default settings (Inkling "high").
- The Ashbound exam was proven before use: reference answers pass every check, deliberate mistakes fail
  (`tests/ashbound-exam.test.ts`, 6/6).
- **v1 → v1.1 (before results were used):** v1 wrongly failed a valid `export { … }` list (Laguna's ab-04, whose
  behaviour check had passed). v1.1 checks names, not writing style; both models' saved answers were re-scored with
  `scripts/rescore-ashbound.ts`. Effect: Laguna 3 → 4 of 8; Inkling unchanged at 5.

## Next tests (agreed for later)
1. Inkling at **"medium"** thinking, all five exams (needs NexusHub to send the thinking level per call; Models pack MD-2).
2. Inkling as a **candidate for game code and heartbeat-type jobs**, not for Manifold supervision.
3. A larger Ashbound exam (more briefs per kind) once the engine's content packs land (roadmap Track 2 step 1).

## Inkling at "medium" thinking, 27 Nov 2026 (phase 8a, SIT `:3400`)
Same exams, same machine (Mac, Ollama 0.40.17), same checker; NexusHub now sends `think: "medium"` with every call
(branch `phase8a-levels`). Run ids on SIT: heartbeat `exam-61fd76bb`, supervisor `exam-9ad9e491`, checker
`exam-12a4d49d`, Unity `exam-27af97f0`.

**Does Ollama read the level?** Yes, measured: one fixed question, temperature 0, fixed seed. Thinking length was
1,258 characters at "high", 912 at "medium", 1,120 at "low", and 1,258 for a made-up value ("banana"). So an unknown
value silently falls back to the default ("high"), which is why NexusHub refuses a level the register doesn't list.

| Exam (questions) | Laguna | Inkling high (of all) | **Inkling medium (of all)** | Median time per question (high / medium) |
|---|---|---|---|---|
| Manifold supervisor (23) | 100% | 57% (3 timeouts, 1 server error) | **57%** (13/23; 4 empty replies) | 26.3 s / **11.3 s** |
| Manifold checker (22) | 95% | 59% (1 empty reply) | **95%** (21/22) | 28.7 s / **14.3 s** |
| Manifold heartbeat (10) | 100% | 100% | **100%** | 13.4 s / **9.7 s** |
| Ashbound engine code (8) | 50% | 62.5% | **— not run** (the exam is on the unmerged `ashbound-exam` branch) | 30.8 s / — |
| Greyspace Unity code (12), stale | 25% | 25% | **25%** (3/12) | 51.4 s / **24.9 s** |

**What it means**
- Medium is about **twice as fast** on every exam, and never worse.
- **Checker: 59% → 95%**, level with Laguna. One run only; worth repeating before it decides a job.
- **Supervisor: no change (57%)**. Laguna stays on that job. The four misses were empty replies, not timeouts.
- **Heartbeat: still 100%**, now in 9.7 s.
