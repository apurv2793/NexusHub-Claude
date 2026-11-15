# Converge protocol — draft & ratify

**Goal:** a final, coordinated answer that the whole panel has explicitly signed off on, with a confidence score that means something, and no way for the debate to go round in circles.

## Why the existing protocols plateau around 60%

Seen in real runs (2026-10-07): four agents said "HOLD" every round for the same reasons, yet the referee scored 53–66% and the run hit its round limit.

1. **The referee read fragments.** Each turn was cut to ~320 characters and the whole round to ~1,900 before scoring, so it compared the openings of essays.
2. **Essays drift.** Every round each agent rewrites a 300-word essay in its own words. The wording differs even when the conclusion matches, and the referee scores the wording.
3. **Nothing converges on a single text.** There is no shared answer to agree to — only parallel essays — so "agreement" is never a concrete yes/no.
4. **Loops.** Skipped questions were stored as "answered: declined" with no instruction not to re-ask, so agents asked the same questions every round. Objections could be repeated indefinitely.

## The flow

```
Round 1  PROPOSE    each agent, independently (anonymised):
                     proposal ≤250 words, then a fixed block:
                       POSITION: <decision, one sentence>
                       CONFIDENCE: <0-100>
                       KEY_POINTS: - … (max 4)
                     (only round where agents may ask the operator questions)
            │
            ▼
         COORDINATE  the brain model merges proposals into ONE draft:
                       summary · answer · numbered points P1..Pn ·
                       numbered open issues I1..Im · next steps · assumptions
            │
            ▼
Round 2+ REVIEW     each agent sees ONLY the draft (no peer essays) and replies:
                       VOTE: ENDORSE | AMEND | OBJECT
                       SCORE: <0-100, readiness to sign this as the final answer>
                       P#: AGREE | AMEND: <replacement> | OBJECT: <reason>
                       I#: <choice> — <reason>   (OBJECT as the choice = rejects every option)
                       NEW_ARGUMENT: <new consideration | none>
            │
            ▼
         COORDINATE  apply amendments, resolve issues by majority, freeze
                     repeat objections as recorded dissent → next draft
            │
            └── repeat until a stop rule fires (no redraft after the review round that hits the
                cap or stagnates: the answer is the draft the panel voted on)
```

## Stop rules (checked by the server after every review round)

| Rule | Condition | Outcome |
|---|---|---|
| **Ratified** | every agent voted ENDORSE or AMEND with SCORE ≥ 70, no OBJECT, average SCORE ≥ the panel's target, **and** the referee confirms every endorsement (when reachable) | Agreement reached |
| **Stable** | the coordinator's new draft is identical to the previous one | Stop — further rounds can't change anything |
| **Stagnant** | average SCORE rose by less than 3 points since the previous review round | Stop — diminishing returns |
| **Cap** | `maxRounds` reached | Stop |

## Anti-loop guarantees (server-enforced, not left to the models)

1. **One shared text.** After round 1 agents never see each other's essays, only the draft — nothing to echo or re-argue.
2. **Short, structured replies.** Per-point verdicts instead of essays.
3. **Issue ledger.** Every OBJECT (or DISAGREE) given as the choice on an issue is counted. At 2 objections the issue is frozen as *recorded dissent* and is shown to agents as "do not re-debate".
4. **Questions asked once.** Operator questions are allowed only in round 1 and are de-duplicated. A declined question becomes an explicit assumption; agents are told not to ask it again.
5. **Hard caps.** `maxRounds` and per-turn timeouts still apply.

## The Laya referee: how it's used (and why this way)

Laya is a fast classifier ("System 1"), not a writer: it answers short yes/no, choice and 0-4 questions about a text. It reads about **430 tokens** of input per question (~1,900 characters) and **silently drops the end** of longer text. Findings from probing the installed checkpoint (2026-10-07):

| Question shape | Behaviour on real debate replies |
|---|---|
| One 0-4 "how much do the agents agree?" over a digest of all agents | Blurry: unanimous sign-off scored 59-66/100 (the probability-weighted level, ×25, drifts to the middle; the end of the digest is cut) |
| Per reply: *"Does the reviewer endorse the draft without a blocking objection?"* (yes/no) | Sharp: real endorsements 0.84-0.89, a rejection 0.09 |
| Per point: *"Do all reviewers accept this point without objection?"* over that point's verdict lines | Useful: unanimously accepted points 0.81-0.90, an amended/unverified point 0.40, objections 0.30 |
| 4-way verdict choice (approve / minor notes / changes / reject) | Unreliable (confidence 0.27-0.55, one endorsement read as "reject") — not used |

So Converge uses Laya in two places, each with one short, sharp question:

1. **Sign-off confirmation (per agent).** Every review reply is checked separately. A draft is only *ratified* when, in addition to the vote rules below, the referee confirms every agent's endorsement (p ≥ 0.5). An agent cannot simply claim agreement. The review round's score is the referee's mean p × 100.
2. **Point support (per point) → better answers.** Each point of the reviewed draft is checked against the reviewers' verdicts on it. Points below 0.5 go back to the coordinator as *"REFEREE CHECK — tighten or drop these"*, and any still unconfirmed in the final answer are marked as such.

If Laya is unreachable, nothing is recorded and ratification rests on the agents' votes alone — and the stop reason says so.

## Measuring (and later training) the referee

The installed Laya package has no training loop and `laya-serve` can't load a modified checkpoint without a custom launcher, so "training" starts with **measuring on your own data**:

```bash
npm run laya:export                         # real Converge reviews/points → data/laya-evals.jsonl
<laya venv>/bin/laya-evals run data/laya-evals.jsonl --model english --json data/laya-evals-report.json
```

The report gives accuracy and ECE (calibration error) for exactly the questions the referee asks. Labels come from the agents' own structured votes, so they are weak — correct them by hand before relying on them. First run (8 rows, all endorsements): accuracy 1.00, ECE 0.13, ~70 ms per check. It needs **objections and amended points** (and ideally 50-200 rows) before the numbers say anything about catching disagreement.

Next steps, in order, once enough labelled rows exist: (1) re-measure; (2) if confidence is off, re-calibrate via per-language temperatures in a launcher (`Router(agent_kwargs={"lang_temperatures": …})`); (3) only if accuracy is the problem, fine-tune a copy of the checkpoint with a custom training loop and serve it from a local directory.

## What the confidence score means

The final answer carries two independent numbers:

- **Panel sign-off** — each agent's own SCORE on the *final draft* (average and lowest, and how many endorsed). This is the direct answer to "how confident is the panel in this exact text?"
- **Referee confirmation** — the Laya referee's independent check that each reply really endorses the draft (mean p over agents), plus how many sign-offs it confirmed.

"Agreement reached" requires the ratification rule above. Both numbers are always shown with their source; neither is ever estimated or invented.

## Failure handling

- If the coordinator (brain model) fails, the draft is unchanged → the *Stable* rule stops the debate and the report says why.
- If an agent ignores the format, its vote counts as "no vote" — it cannot help ratify a draft.
- Practice (dry-run) debates skip the coordinator entirely and are labelled as such.

## Where it lives

- `server/engine/converge.ts` — prompts, parsing, coordinator, ledger, stop rules.
- `server/engine/protocols.ts` — the `converge` driver hooks.
- Built-in panel **"Think Tank — Converge"**: the Think Tank agents on this protocol (up to 5 rounds, 85% target).
- Studio shows each review round's vote tally and the final sign-off on the answer card.
