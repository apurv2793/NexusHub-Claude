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
                       I#: <choice> — <reason>
                       NEW_ARGUMENT: <new consideration | none>
            │
            ▼
         COORDINATE  apply amendments, resolve issues by majority, freeze
                     repeat objections as recorded dissent → next draft
            │
            └── repeat until a stop rule fires
```

## Stop rules (checked by the server after every review round)

| Rule | Condition | Outcome |
|---|---|---|
| **Ratified** | every agent voted ENDORSE or AMEND with SCORE ≥ 70, no OBJECT, and average SCORE ≥ the panel's target | Agreement reached |
| **Stable** | the coordinator's new draft is identical to the previous one | Stop — further rounds can't change anything |
| **Stagnant** | average SCORE rose by less than 3 points since the previous review round | Stop — diminishing returns |
| **Cap** | `maxRounds` reached | Stop |

## Anti-loop guarantees (server-enforced, not left to the models)

1. **One shared text.** After round 1 agents never see each other's essays, only the draft — nothing to echo or re-argue.
2. **Short, structured replies.** Per-point verdicts instead of essays.
3. **Issue ledger.** Every OBJECT on an issue is counted. At 2 objections the issue is frozen as *recorded dissent* and is shown to agents as "do not re-debate".
4. **Questions asked once.** Operator questions are allowed only in round 1 and are de-duplicated. A declined question becomes an explicit assumption; agents are told not to ask it again.
5. **Hard caps.** `maxRounds` and per-turn timeouts still apply.

## What the confidence score means

The final answer carries two independent numbers:

- **Panel sign-off** — each agent's own SCORE on the *final draft* (average and lowest, and how many endorsed). This is the direct answer to "how confident is the panel in this exact text?"
- **Referee agreement** — the Laya referee's independent measurement of the review round. It now scores the short structured replies, which fit in its input window in full.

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
