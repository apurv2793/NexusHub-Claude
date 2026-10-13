# Training day — Saturday 17 Oct 2026 (SG-2 referee, L2 point support)

Owner decisions: plan the training for Saturday (2026-10-13). Re-planned the same day: **SG-2 and L2 on Saturday; SG-1 parked
until after both** — its exam tests Manifold's auditor prompt (never triggered: 0 C-suite sessions ever) and a PASS/BLOCK
arbitration Manifold decides in code, so no live Manifold decision uses a model there yet (Manifold session, 13 Oct).

Times are UAE (+04). Rules: all training on 419c; no EdgeXpert-india; no YUGA data; nothing is promoted on the day
(exam → shadow ≥ 1 week → owner promotes, U5).

## Goals

| Item | What it checks (live) | Today | Target to enter shadow |
|---|---|---|---|
| **SG-2** referee | Does a reviewer truly sign off the draft, or hide an objection? (Think Tank sign-off) | Live stock Laya 12/44 on the owner exam; best candidate Ettin-400m 39/44 (wrongly endorses 1/32, wrongly rejects 4/12); hidden blockers caught 30–60% by the big models | Owner exam ≥ 40/44 with ≤ 1 wrong endorsement, **and** hidden blockers ≥ 70% |
| **L2** point support | Does each reviewer really accept each point of the draft? (today stock Laya, one question per point) | No exam yet; stock Laya unmeasured on points | Its own exam ≥ 85%, and accepts an objected point ≤ 5% of the time |

L2 is scored per reviewer and point; a point counts as supported only when every reviewer accepts it (the rule stays in code).

## Before Saturday (NexusHub session, Wed–Fri)

| # | Task | Why |
|---|---|---|
| P1 | **Kolibri connection back** (disabled provider `419c vLLM — Kolibri-1`, `:8100`); `kolibri-window.sh` finds it by name, not by a fixed id | The old entry was removed on 12 Oct |
| P2 | **Window guard updated**: wait for NexusHub `busy` = 0 and no Manifold call in the last 20 min (timing log), instead of the old direct-v1.3 check; stay out of 05:30–06:45 (Manifold's nightly run) | Manifold reaches 419c only through NexusHub now |
| P3 | **SG-2 data**: v4 set + the real shadow turns + the owner's Friday verdicts on the referee disagreements + new hard "hidden blocker" examples (`foundry_endorse.py`, `amend_blocking`) | More of the case SG-2 misses |
| P4 | **L2 data**: ~490 reviewer × point rows from the 19 finished Converge debates (each reviewer's own `P1: AGREE / AMEND / OBJECT` line), plus synthetic point replies (minor vs blocking AMENDs). **Exam** held out by debate: clear AGREE/OBJECT rows + ~25 AMEND rows the owner judges on Friday | AMEND is where the meaning is ambiguous |
| P5 | **One chained script** (`scripts/overnight/saturday-training.sh`): window → teacher labels → restore 419c → train → exams → report. Dry run Thursday with Kolibri skipped (restore path tested) | Saturday needs one click |

## Saturday

| Time | Step | Who |
|---|---|---|
| 08:00 | Weekly exam rotation (automatic); the window waits for it to finish | — |
| **09:00** | **Owner clicks Run** on the Saturday command, approves the Tailscale link if asked | Owner (2 min) |
| 09:00–11:30 | **Kolibri window** (2.5 h hard cap, memory guard): Ollama on 419c paused; Kolibri labels (1) the referee set again (teacher pass v2) and the new hidden-blocker examples, (2) the L2 point rows and synthetic point replies | Unattended |
| 11:30 | **Restore**: Kolibri stopped, Ollama back, NexusHub's 419c connection re-enabled and tested | Unattended |
| 11:30–12:30 | **Training on 419c**: SG-2 — Ettin-400m, Ettin-1B, Laya unfrozen-4 on the v5 set; L2 — a Laya head and Ettin-400m on point rows | Unattended |
| 12:30–13:30 | **Exams**: SG-2 on the 44 owner verdicts + the hidden-blocker set; L2 on its held-out exam (stock Laya scored too, as the baseline) | Unattended |
| ~14:00 | **Report** to the owner: per candidate, score vs target, mistakes listed; candidates that pass go into shadow (`trainer/shadow.json`) | NexusHub session → owner |

**While 419c is lent to Kolibri (09:00–11:30):** Manifold's 15-minute health checks run on Laguna (Mac), their fallback;
Greyspace code review falls back to Laguna; no debates are started; the strategy factory is not affected (it runs ~05:40).
419c is free well before its Sunday 07:00 reboot.
Manifold's heartbeat council needs two different models. During the window (~10 module reviews) a review is recorded as
BLOCK (`G4_SUBSTITUTION`/`QUORUM`, nothing staged), and if the working model's answer is valid and Laya passes it, that
answer sets the module's status **provisionally**; the module is **re-reviewed by the full council once 419c is back**
(manifold-claude 43079b4, owner rule, 13 Oct). Nothing needed from NexusHub.

## Owner's part

1. **Fri 16 Oct, 19:00** shadow-week review: judge the referee disagreements and ~25 point replies marked AMEND
   (about 15 min). These go into SG-2's data and L2's exam.
2. **Sat 09:00**: one click (and the Tailscale approval).
3. **Sat ~14:00**: read the report; nothing changes live until you promote after the shadow week.

## If something goes wrong

| Problem | What happens |
|---|---|
| Kolibri runs out of memory or hits 2.5 h | Guard stops it; everything restored; labels done so far are kept; training runs on what exists (SG-2 first) |
| A candidate misses its target | Not put in shadow; the report lists the cases it got wrong |
| L2 has too few clear rows for a fair exam | L2 trains and is reported, but its exam is marked provisional; shadow only after the owner agrees |
| Exam rotation runs long | The window waits (up to 3 h) |

## After SG-2 and L2: SG-1 (parked)

Picked up once SG-2 and L2 are in shadow. First step then: decide with the Manifold session what a validator model would
actually check live (the auditor if C-suite sessions start, or the heartbeat PASS/BLOCK if it moves from code to a model),
re-cut the 40-case exam to that, and test a "Facts (computed by Manifold)" line before any training — the change that
took Manifold's own checker from 9/18 to 18/18.

## Built (prep status, 14 Oct)

| # | Done | Where |
|---|---|---|
| P1 | Kolibri connection back in NexusHub, switched off until the window | provider `419c vLLM — Kolibri-1 (evaluation)` |
| P2 | Window waits for NexusHub `busy` = 0, no strategy/learning call in 20 min, outside 05:30–06:45 | `scripts/kolibri-window.sh` |
| P3 | SG-2 new rows: hidden-objection and blocking-amend replies (gemma, 419c) + 16 real replies from this week, labelled by the owner's strict word rule; quality-checked by `curate.py` (Laguna as second opinion) | `trainer/data/endorse/topup-v5` → `new-v5` |
| P4 | L2: real point rows from 26 debates (strict rule: accepted only if every reviewer says AGREE) + gemma practice rows on 109 real points (label by construction); exam = 48 real rows from debates never trained on; quality-checked by `curate.py` | `trainer/foundry_points.py`, `cards/nexushub.referee.point_support.json`, `trainer/data/point_support/curated` |
| P5 | One click: preflight → Kolibri window (SG-2 new rows, strict reading) → merge (`consensus.py`) → 5 trainings on 419c → scoring on the Mac (`score_candidates.py`, reproduces the 9 Oct result 39/44 exactly) → report | `scripts/overnight/saturday-training.sh` (`--dry` changes nothing) |

Changes against the plan above: **Kolibri re-reads only the new SG-2 rows** (L2 labels follow the strict rule and are
cross-checked by Laguna, so Saturday's window is shorter). **The owner's Friday part is two spot-check sheets** (SG-2 new
rows, L2 rows) instead of judging ~25 AMEND replies one by one — the strict rule already decides AMEND.
Mac kept awake 08:45–14:30 (one-off launchd job) and for as long as the script runs.
