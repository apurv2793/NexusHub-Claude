# NexusHub Studio — Claude-designed UI

**Where:** `web/src/studio/`, served at **`/`** since W7 (15 Nov 2026; old `/studio/*` links redirect, the Control Room moved to `/legacy`) · **Status:** v0.1 · **Owner decision (2026-10-07):** keep the 53 shadcn components; build a separate Claude-designed UI alongside the existing Control Room.

The Control Room (`/`) stays exactly as it is. Studio is a second, independent take on the same backend — same API, different idea of who the user is and what they came to do.

---

## 1. The thinking

### Who is this for?
The Control Room was designed like an **operations console**: dense, dark, telemetry first — VRAM bars, latencies, protocol names. That suits someone watching a GPU fleet.

The owner of this project is not watching a fleet. They come to NexusHub to **ask a hard question, have a panel of AI agents argue it out, and get an answer they can trust and share.** The fleet matters only when it's in the way.

So Studio is **question-first**, not telemetry-first.

### The four jobs, in order of frequency

| # | Job | Where it lives |
|---|---|---|
| 1 | **Ask** a panel a question | Home — the ask box is the first thing on screen |
| 2 | **Follow** a debate and **step in** when the agents need me | Run page — "Needs your input" is impossible to miss |
| 3 | **Use** the answer: read it, trust it (or not), share it as an API | Run page answer card · APIs |
| 4 | **Fix** the setup when something is broken | Fleet · Settings |

Everything else (protocol tuning, template editing, batches) is secondary and can stay in the Control Room for now.

### Principles

1. **Lead with the outcome.** Every screen opens with a plain sentence about what's going on ("2 debates running, 1 needs your answer"), then the detail.
2. **Honesty is visible, not buried.** Every score shows *who measured it* (Laya referee / judge model / not measured / dry-run). Unmeasured numbers show "—" with a tooltip saying *not measured*, never a zero that looks like data. Dry-runs carry a banner.
3. **Plain words over jargon.** "Debate" not "workflow", "round" stays, "answer" not "synthesised solution", "agreement" not "consensus score" where the context allows. Technical names appear as secondary text for people who want them.
4. **Never lose the user's place.** Every view has a real URL (`/studio/runs/:id`), so reload, back, and sharing a link all work — the Control Room loses its view on reload.
5. **Nothing destructive in one click.** Remove, rotate key, cancel → confirmation dialog that says what will happen.
6. **Secrets shown once, on purpose.** A new API key appears in a dialog with a copy button and a clear "you won't see this again".
7. **Accessible by default.** Built on the Radix-based shadcn components (keyboard, focus, screen-reader roles for free), body text ≥ 14px, status never conveyed by colour alone (always a word too), works on a phone.
8. **Calm by default, dark when you want it.** Light theme by default for reading long debates; dark theme and "follow system" in Settings.

### Why reuse the 53 kept components
They were installed but never used. Studio is where they earn their place: `sidebar`, `card`, `badge`, `button`, `dialog`, `alert-dialog`, `tabs`, `table`, `accordion`, `tooltip`, `select`, `textarea`, `switch`, `skeleton`, `progress`, `chart`, `sonner`, `breadcrumb`, `empty`, `separator`, `scroll-area`, `dropdown-menu`, `input`, `label`. One component library means consistent behaviour and accessibility across every screen.

---

## 2. Screens (v0.1)

### Home — `/studio`
- **Status sentence** at the top ("All quiet" / "1 debate needs your answer").
- **Ask box**: type the question → pick a panel (template) → *Start debate*. Option: "practice run (no real models)" = dry-run, clearly labelled.
- **Needs you**: debates waiting for an answer to the agents' questions — first, highlighted.
- **Running now**: live debates with round progress.
- **Recent answers**: last finished debates with verdict, agreement and who measured it.
- **Setup health** strip: models online, saving OK — links to Fleet when something is wrong.

### Debates — `/studio/runs`
Table of all debates; tabs by state (All / Running / Needs you / Finished / Failed), search by question.

### Debate — `/studio/runs/:id`
- Header: the question, state in words, rounds done / planned, *Cancel* (confirmed).
- **Needs your input** card (when waiting): the agents' questions, an answer box, *Send* or *Let them continue without me*.
- **The answer** (when finished): verdict, the answer itself, what they agreed on, what they still disagree on, next steps — with the agreement score and its source badge.
- **Agreement by round**: small chart, unmeasured rounds shown as gaps, not zeros.
- **The debate**: rounds as sections; each turn is a collapsible card with agent, model, time, length and any quality flag from the referee.
- Updates live (server-sent events) with a slow safety poll.

### Library — `/studio/library`
Panels (templates) as cards: what each is good for, how many agents, how it has performed so far ("not used yet" when there's no data). *Use this panel* jumps to the ask box with it selected.

### Fleet — `/studio/fleet`
The gap the Control Room never filled (it only existed in the legacy UI):
- Model providers: state in words, models, measured latency (or "—"), *Test*, *Add provider* (dialog; the server's URL safety rules are explained inline when it refuses), *Remove* (confirmed).
- Machines (Tailscale nodes): reachable?, ping, loaded models, *Refresh*.

### APIs — `/studio/apis`
- Each published API: on/off switch (pause), usage, success rate, key prefix, *Rotate key* (confirmed → key-once dialog), copyable example call, *Run contract tests*.
- *Publish a debate as an API* from any finished debate.

### Settings — `/studio/settings`
Theme (light / dark / system), admin session (signed in? sign out), link back to the Control Room, version.

### Not in v0.1 (deliberately)
- **Template editor & canvas** — stays in the Control Room.
- **Batches** — v0.2; the engine supports them, the screen is the next obvious addition.
- **Advisor dock** — v0.2; it fits best as a side panel on the Debate page ("ask Kimi how to improve this panel").

---

## 3. How it's built

- Same Vite app as the Control Room (`web/`), mounted at `/studio/*` with **react-router** (already a dependency, previously unused). One build, one server, no duplicated API client.
- Studio scopes its own colour tokens under `html.studio` so it never changes the Control Room's look.
- Data: the shared `web/src/lib/api.ts`. Polling uses `Promise.allSettled` so one failing endpoint never blanks the page. Sign-in uses a proper dialog instead of `window.prompt`.
- Location: `web/src/studio/` — `StudioApp.tsx` (routes + shell), `pages/`, `components/`, `lib/`.

## 4. Open questions for the owner
1. Is "debate" the right everyday word, or do you think of them as "questions" / "panels"?
2. Should practice (dry-run) be on or off by default in the ask box?
3. When Studio covers everything you use, should it become the default at `/` (Control Room moving to `/control`)?
