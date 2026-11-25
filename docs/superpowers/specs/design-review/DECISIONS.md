# Design review (multi-model runs): decisions log

Owner, 24 Nov 2026: go page by page with mockups and choices, finalise every page before any build.
Baseline: `../2026-11-24-page-by-page-plan.md` (analysis points AP-01 to AP-60), `../2026-11-24-solution-plan-v3.md`.
Each page gets a decision pack (mockup, options, review points, functions, backend dependencies, objective
alignment). Decisions are recorded here as they are made, with the date and the option chosen.

## Already decided
| ID | Decision | Date |
|---|---|---|
| D-1 | Workspace chats own runs; old debate engine frozen, functions borrowed | 24 Nov |
| D-2 | Steps 0 and 1 built (PR 183) | 24 Nov |
| — | Gemini through Antigravity, owner-driven (option B) | 23 Nov |
| — | Kimi on only when switched on for a chat | 23 Nov |
| — | Debates take up to 4 speakers | 23 Nov |
| — | CLI prompts reviewed first by default; automatic after a Ready check | 23 Nov |

## Open items: owner answers 24 Nov
| ID | Owner said | Status |
|---|---|---|
| D-3 | Read Qwen's log to pick up the answer, or have every AI answer in a target format | **Direction set:** both. Answer file in one layout (Answer · Key points · Confidence · Assumptions) asked from every tool; Qwen's log read only as backup. Layout details confirmed on page 2 (EC-1 tile, EC-4 judge) |
| D-4 | Justify the flow and the memory function first | Open; flow diagram with the memory page (page 3). Page 2 feeds it via EC-4 |
| D-5 | Fine, but check it suits several rounds | **Yes:** each round is a fresh call carrying earlier rounds in the prompt; memory stays in NexusHub. Owner to glance at how the Kimi plan counts calls |
| D-6 | Discuss implications from design to function first | **Closed 24 Nov = EC-5 B** (sheet 29) |
| — | Inkling at "medium" | Planned: all five exams once thinking level can be sent per call (MD-2) |
| — | Step 1b | In the sample debate run, alongside the design revision |

## Page sessions
| # | Page | Status | Decisions |
|---|---|---|---|
| 1 | New chat | **concept approved 24 Nov** | NC-1: "Before you start" card on step 3 above Start lists privacy tier, Enters owed, tokens (NexusHub's share), notes on new models (24 Nov); NC-2: seat list in step 2 with model and role per seat, "＋ Add a seat" repeats any tool; step 1 picks tools only (24 Nov); NC-3: in stays-local (Manifold) chats cloud blocks stay visible, greyed, labelled "stays local", with one line above (24 Nov); NC-4: Recipe run type lists published recipes and fills the seat list; each recipe also has "▶ Run in a new chat" opening the same launcher pre-filled (24 Nov) |
| 2 | Existing chat | **signed off 24 Nov** (full view sheet 32) (sheet 22: page 1 → page 2 handoff; gap EC-7 seats changing mid-run) | EC-1: **Y** both views (A sentences / B track + sentences); switch on the Before-you-start card and in the chat header; last choice becomes the default (24 Nov). EC-2: **B** spotlight on "Type it in" (page dims, terminal centred, one line; lifts on answer or Esc; counts Enters down) (24 Nov). EC-3: **B** round-review card (review mode pauses: edit any answer with original kept, note for next round, Continue; auto mode shows it without waiting) (24 Nov). EC-4: **hybrid A + B**; when each is used set by a framework (sheet 27); owner: **Light dropped; Standard and Thorough are the evaluation standard; owner chooses the level per chat**; one 4×25 scoring sheet; delivery: **D1 card for Standard, D1 + D2 scoreboard for Thorough, D3 written report (run folder) always on** (24 Nov). EC-5 (= D-6): **B** Stop makes NexusHub stop waiting at once (turn "stopped by you", late answer ignored); spotlight asks the owner to press Ctrl-C in the tool; NexusHub never presses keys there; stopped turn goes to the round-review card (Redo / Skip this seat); A may be added on top later (24 Nov). EC-6: **A** one banner after an unplanned restart, one line per affected seat, nothing re-runs without a click; report records it (24 Nov). EC-7: **B** seats change between rounds on the round-review card (swap model, add, drop; page-1 checks re-run; "mixed line-up" left out of model comparisons; recipe runs marked "changed from recipe") (24 Nov). Full view sheet 32 **signed off 24 Nov** |
| 3 | Projects | **signed off 25 Nov** (full view sheet 38); review started 24 Nov (sheet 33: page 2 → page 3 handoff; PJ-1..4 + new PJ-5 lessons and memory = D-4. **PJ-1 A** (owner 25 Nov): "Stays inside NexusHub" set in Space & rules; locked on for Manifold projects, a switch for others. **PJ-2 A** (25 Nov, sheet 34): history = list with filters (type, rating, thread), newest first, flags + tokens on each line, Open files. **PJ-3 A** (25 Nov, sheet 35): compare = side by side, better value shaded, "Only rows that differ" switch. **PJ-4 A, changed by owner** (25 Nov, sheet 36): after 180 days, runs are **archived with maximum compression instead of going to Trash**; asked with Confirm (max once a week); ★ runs and runs behind an approved lesson stay unpacked; archived runs stay in history (tag + "Show archived" filter) and unpack on open/compare; archives are never auto-deleted. Exact space saving measured at build, not promised now; owner 25 Nov: **keep the Confirm**. **PJ-5 C** (25 Nov, sheet 37): lessons flow = raw material → local draft (Laguna) → owner Keep/Edit/Bin → plain .md files (date, source run, model fingerprint) → launcher card always; per-lesson "add to prompts" switch, default off; model version change → "check again", out of prompts until re-approved; each run records lessons used; Compare shows with vs without; "not helping?" flag after 5+ runs with no gain. Full view: sheet 38) | — |
| 4 | Recipes | **signed off 25 Nov** (full view sheet 43); gap found after sign-off: Canvas view (live today) not reviewed → RC-5 (sheet 44); review started 25 Nov (sheet 39: page 3 → page 4 handoff + RC-1) | **RC-1 A+C** (25 Nov): each stage prompt is one box with clickable blank chips; you either write it yourself or press "Draft it for me" (local model, free) and edit the draft in the same box; ✓ Check flags unknown blanks either way; live "what the model sees" preview. **RC-2 A** (25 Nov, sheet 40): each stage sees earlier work as full / summary / none; summaries by a local model only, labelled; same rule for debate rounds. **RC-3 C** (25 Nov, sheet 41): recipe page = stats card (runs, ★ avg, judge avg, tokens per measured run with "x of y measured", flags) with version chips, run list one click away, Compare versions via PJ-3; archived runs counted. **RC-4 C** (25 Nov, sheet 42): two buttons on a recipe: "▶ Run with checks" opens the page 1 launcher pre-filled (seats changeable, Before-you-start card); "⚡ Run now" asks only the question and starts. Safety kept on Run now: the stays-inside / cloud check runs before starting, not at the end. Full view: sheet 43. **RC-5 A** (25 Nov, sheet 44): Canvas kept as a second view of the same recipe (one file); block click = same prompt editor; arrow click = full/summary/none + branch condition; ☁ marks; loops allowed with a max repeat count. ✦ Describe it drafts with a local model in stays-inside projects |
| 5 | Products | **signed off 25 Nov** (full view sheet 48); review started 25 Nov (sheet 45: pages 3–4 → page 5 handoff + PR-1) | **PR-1 A** (25 Nov, sheet 45): badge "🔒 Stays inside NexusHub" next to the product name + 🔒 on each of its projects (same mark as page 1 and 3). **PR-2 A** (25 Nov, sheet 46): only Manifold locked; other products choose per project (matches PJ-1 A). **PR-3 B** (25 Nov, sheet 47): two products: Greyspace (Unity) paused + read-only, keeps its projects, runs and the stale Unity exam (marked "stale, not run"); Ashbound new, with the Ashbound engine code exam. Follow-on: Compare must accept runs from two products. Full view: sheet 48 |
| 6 | Models | **review started 25 Nov** (sheet 49: pages 1–5 → page 6 handoff + MD-1) | MD-1..3 (pack 16; pack scores superseded by MODEL-TRIAL doc) |

## Cross-page topics opened 24 Nov
- **Privacy wording (confirmed 24 Nov):** "Stays inside NexusHub": the chat's work never leaves the owner's machines; Manifold is the first product with the rule; any project could be set this way later.
- **VS-1 Visual system (24 Nov): C.** One theme file (colours, fonts, corners, glow) + every page built from shared modules with style variants (glass / flat / outline) + layout presets per page (compact / comfortable / focus). Tool colours stay fixed across themes.
- **Animated helper:** first options (orb / character / spark) not enough; owner wants more innovative, dynamic-per-page options. Helper rules decided page by page.


## After the build (owner, 24 Nov)
- **Experiment phase:** once the whole solution is built, run every set template and new recipe to decide best fits and adjustments. Results feed memory (PJ-5) and Recipes (page 4).
