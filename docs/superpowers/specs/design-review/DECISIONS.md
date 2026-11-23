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

## Open (carried into the page sessions)
D-3 Qwen session log · D-4 lessons into prompts · D-5 Kimi terms · D-6 Stop for paste tools

## Page sessions
| # | Page | Status | Decisions |
|---|---|---|---|
| 1 | New chat | **concept approved 24 Nov** | NC-1: "Before you start" card on step 3 above Start lists privacy tier, Enters owed, tokens (NexusHub's share), notes on new models (24 Nov); NC-2: seat list in step 2 with model and role per seat, "＋ Add a seat" repeats any tool; step 1 picks tools only (24 Nov); NC-3: in stays-local (Manifold) chats cloud blocks stay visible, greyed, labelled "stays local", with one line above (24 Nov); NC-4: Recipe run type lists published recipes and fills the seat list; each recipe also has "▶ Run in a new chat" opening the same launcher pre-filled (24 Nov) |

## Cross-page topics opened 24 Nov
- **Privacy wording (confirmed 24 Nov):** "Stays inside NexusHub": the chat's work never leaves the owner's machines; Manifold is the first product with the rule; any project could be set this way later.
- **VS-1 Visual system (24 Nov): C.** One theme file (colours, fonts, corners, glow) + every page built from shared modules with style variants (glass / flat / outline) + layout presets per page (compact / comfortable / focus). Tool colours stay fixed across themes.
- **Animated helper:** first options (orb / character / spark) not enough; owner wants more innovative, dynamic-per-page options. Helper rules decided page by page.
