# Training day — Saturday 17 Oct 2026 (SG-1 validator, SG-2 referee)

Owner request (2026-10-13): plan the SG-1 and SG-2 training for Saturday. Times are UAE (+04).
Rules that apply: all training on 419c; no EdgeXpert-india; no YUGA data; paper context only; nothing is promoted
on the day (exam → shadow ≥ 1 week → owner promotes, U5).

## Goals

| Gap | Today | Target to enter shadow | Where it is used |
|---|---|---|---|
| **SG-2** referee misses hidden objections | Live stock Laya 12/44 on the owner exam; best candidate Ettin-400m 39/44 (wrongly endorses 1/32, wrongly rejects 4/12); hidden blockers caught 30–60% by the big models | Owner exam ≥ 40/44 with ≤ 1 wrong endorsement, **and** hidden blockers ≥ 70% | Think Tank sign-off check (`nexushub.referee.endorse`) |
| **SG-1** validator challenges everything | Balanced accuracy 0.54–0.77 on the 40-case exam (best Qwen3.8 0.771) | ≥ 0.80 on the 40 unseen cases, and PASS recall ≥ 0.6 | Shadow beside Manifold's Qwen validator |

## Before Saturday (NexusHub session, Wed–Fri)

| # | Task | Why |
|---|---|---|
| P1 | **Kolibri connection back** (disabled provider, `419c vLLM — Kolibri-1`, `:8100`) and `kolibri-window.sh` finds it by name, not by a fixed id | The old entry was removed on 12 Oct; the script pointed at its id |
| P2 | **Window guard updated**: wait for NexusHub `busy` = 0 and no Manifold call in the last 20 min (timing log), instead of the old direct-v1.3 check; stay out of 05:30–06:45 (Manifold's nightly run) | Manifold now reaches 419c only through NexusHub |
| P3 | **Validator data — synthetic route.** Manifold has only ~5 recorded validator decisions (Manifold session, 13 Oct), so no history export. ~300 synthetic proposals written by Gemma/Qwen in normal hours, built from the patterns of the 40 exam cases (never their text), unlabelled; the 40 exam cases kept out (checked by hash) | Kolibri labels them on Saturday |
| P3b | **Validator instructions review (M2)** with the Manifold session: why every model "challenges everything". Friday: re-run the 40-case exam (31 auditProposal + 9 heartbeat PASS/BLOCK cases) with the current auditor text and with a "Facts (computed by Manifold)" line added — the change that took Manifold's checker from 9/18 to 18/18 | Cheaper than training; may close part of the gap before Saturday |
| P4 | **Referee data**: v4 set + the 16 real shadow turns + the owner's Friday verdicts on the referee disagreements + new hard "hidden blocker" examples (`foundry_endorse.py`, `amend_blocking`) | More of the case SG-2 misses |
| P5 | **One chained script** (`scripts/overnight/saturday-sg.sh`): window → teacher labels → restore 419c → train → exams → report. Dry-run Thursday with Kolibri skipped (restore path tested) | Saturday needs one click |

## Saturday

| Time | Step | Who |
|---|---|---|
| 08:00 | Weekly exam rotation (automatic); the window waits for it to finish | — |
| **09:00** | **Owner clicks Run** on the Saturday command, approves the Tailscale link if asked | Owner (2 min) |
| 09:00–11:30 | **Kolibri window** (2.5 h hard cap, memory guard): Ollama on 419c paused; Kolibri labels (1) the referee set again (teacher pass v2), (2) the validator synthetic set, (3) re-checks the validator exam as a reference | Unattended |
| 11:30 | **Restore**: Kolibri stopped, Ollama back, NexusHub's 419c connection re-enabled and tested | Unattended |
| 11:30–12:30 | **Training on 419c**: SG-2 — Ettin-400m, Ettin-1B, Laya unfrozen-4 on the v5 set; SG-1 — Ettin-400m and a Laya head on validator history + Kolibri-labelled synthetic | Unattended |
| 12:30–13:30 | **Exams**: SG-2 on the 44 owner verdicts + the hidden-blocker set; SG-1 on the 40 unseen cases | Unattended |
| ~14:00 | **Report** to the owner: per candidate, score vs target, mistakes listed; candidates that pass go into shadow (`trainer/shadow.json`) | NexusHub session → owner |

**While 419c is lent to Kolibri (09:00–11:30):** Manifold's 15-minute health checks run on Laguna (Mac), as their fallback;
Greyspace code review falls back to Laguna; no debates are started; the strategy factory is not affected (it runs ~05:40).
419c is free well before its Sunday 07:00 reboot.

## Owner's part

1. **Fri 16 Oct, 19:00** shadow-week review: judge the referee disagreements (about 10 min). These verdicts go into SG-2.
2. **Sat 09:00**: one click (and the Tailscale approval).
3. **Sat ~14:00**: read the report; nothing changes live until you promote after the shadow week.

## If something goes wrong

| Problem | What happens |
|---|---|
| Kolibri runs out of memory or hits 2.5 h | Guard stops it; everything restored; labels done so far are kept; training runs on what exists |
| SG-1 trained on synthetic data only (expected) | Reported as such; it must still reach ≥ 0.80 on the 40 real cases to enter shadow. If it doesn't, the instruction fix (P3b) is the result for SG-1 this round |
| A candidate misses its target | Not put in shadow; the report says which cases it got wrong |
| Exam rotation runs long | The window waits (up to 3 h) |
