# Design review: coverage tracker (axis 2)

Owner, 24 Nov 2026: "follow the journey but separately also track progress per page in terms of coverage so we don't
miss out on any aspect (dual axis review approach)."

- **Axis 1, journey order** (how the sessions run): 1 New chat → 2 Existing chat → 3 Projects → 4 Recipes →
  5 Products → 6 Models → 7 Machines → 8 Home → 9 Settings → 10 Frame & Guides. The backend (B) is reviewed with
  each page that depends on it.
- **Axis 2, coverage** (this file): every page × every aspect, and every analysis point (AP-01 to AP-60 from
  `../2026-11-24-page-by-page-plan.md`) assigned to at least one page. A page is signed off only when every cell is ✔.

Legend: ✔ done · ◐ in progress · ○ not started · — not applicable

## A. Aspects per page

| # | Page | Baseline (today) | Review points mapped | Mockup options | Functions | Backend deps | Objective fit | Journey step | Tests (existing + new) | Guide steps | Decisions made | Signed off |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | New chat | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ (NC-1..4) | ✔ concept approved 24 Nov (visual system and helper to follow) |
| 2 | Existing chat | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ signed off (see DECISIONS.md) |
| 3 | Projects | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ signed off (see DECISIONS.md) |
| 4 | Recipes | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ signed off (see DECISIONS.md) |
| 5 | Products | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ signed off (see DECISIONS.md) |
| 6 | Models | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ signed off (see DECISIONS.md) |
| 7 | Machines | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ signed off (see DECISIONS.md) |
| 8 | Home | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ signed off (see DECISIONS.md) |
| 9 | Settings | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ signed off (see DECISIONS.md) |
| 10 | Frame & Guides | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ signed off (see DECISIONS.md) |
| B | Backend (cross-cutting) | ✔ | ✔ | — | ✔ (per page "Backend it needs") | ✔ | ✔ | — | ✔ (per page "Tests") | — | ✔ | ✔ decided through the pages; build plan next |

Baseline = the page's rows in `docs/REQUIREMENTS-TRACE-2026-11-23.md` Appendix A plus the live build.

## B. Analysis points per page (every AP appears at least once)

| Page | Points | Covered in session |
|---|---|---|
| 1 New chat | AP-06, 11, 16, 18, 19, 24, 44, 60 | ✔ (NC-1: 16/24/44/60 · NC-2: 19 · NC-3: 06/18 · NC-4: 11) |
| 2 Existing chat | AP-01, 02, 03, 14, 21, 26, 27, 30, 36, 37, 38, 41, 42, 48, 56 | ✔ (DECISIONS.md) |
| 3 Projects | AP-06, 28, 30, 32 | ✔ (DECISIONS.md) |
| 4 Recipes | AP-06, 11, 17, 33, 34, 35, 38 | ✔ (DECISIONS.md) |
| 5 Products | AP-06, 18 | ✔ (DECISIONS.md) |
| 6 Models | AP-48, 60 | ✔ (DECISIONS.md) |
| 7 Machines | AP-25, 26 | ✔ (DECISIONS.md) |
| 8 Home | AP-14, 16, 25, 44, 51 | ✔ (DECISIONS.md) |
| 9 Settings | AP-10, 15, 29, 31, 32, 51, 57 | ✔ (DECISIONS.md) |
| 10 Frame & Guides | AP-02, 51, 56 | ✔ (DECISIONS.md) |
| B Backend | AP-03, 04, 05, 07, 08, 09, 12, 13, 20, 21, 22, 25, 26, 28, 32, 33, 35, 36, 39, 40, 41, 42, 43, 45, 46, 47, 49, 50, 52, 53, 54, 55, 58, 59 | ✔ (DECISIONS.md) |
| Owner tests | AP-24, 59 (step 1b on the real tools) | ○ still to run (step 1b, owner) |
| Document only | AP-23 (baseline count corrected) | ✔ |

Check: AP-01 … AP-60 all appear above (verified 24 Nov).

## C. Session log
| Date | Page | Question | Choice | Notes |
|---|---|---|---|---|
| 24 Nov | (all) | Review order | **A: follow the journey**, plus this coverage tracker (dual axis) | owner |
| 24 Nov | 1 New chat | Q1 Where the before-you-start facts go (tier, Enters owed, tokens, model notes) | **B: "Before you start" card on step 3, above Start** | AP-06/18, 24, 16/44, 60 |
| 24 Nov | 1 New chat | Q2 Same tool twice (e.g. Claude opus vs sonnet) | **B: seat list in step 2 ("＋ Add a seat"); step 1 stays a tool picker** | AP-19; backend: per-seat model, folder, terminal |
| 24 Nov | 1 New chat | Q3 Chat inside Manifold (stays local): how cloud blocks show | **A: greyed, labelled "stays local", one line above the blocks** | AP-06/18 |
| 24 Nov | 1 New chat | Q4 Recipe run type (target; fixed chain stays, labelled, until step 6b) | **C: both doors: pick a published recipe in the launcher (fills the seat list) + "▶ Run in a new chat" on each recipe opens the same launcher pre-filled** | AP-11 |
| 24 Nov | 1 New chat | Revised page (06-newchat-revised.html) | **Approved as the concept.** Owner correction: the privacy idea is about work staying inside NexusHub (on your machines), not "inside Manifold"; wording to become "Stays inside NexusHub" (to confirm) | next: modular visual system + animated helper |
| 24 Nov | Cross-page | Visual system | **VS-1: C: one theme file + shared modules with style variants + layout presets per page** | flexibility in art style and colours |
| 24 Nov | Cross-page | Privacy wording | **Confirmed: "Stays inside NexusHub"** (work never leaves the owner's machines; Manifold is the first product with the rule) | AP-06/18 |
| 24 Nov | Cross-page | Helper look | Owner wants more options, more innovative and dynamic per page; rules decided page by page | next screen |
| 24 Nov (night) | 2 Existing chat | Decision pack prepared: EC-1 turn states · EC-2 your turn · EC-3 review and steer · EC-4 judging and rating · EC-5 Stop for Qwen / Antigravity (D-6) · EC-6 after a restart | not yet decided | mockups/09-existing-chat-pack.html |
| 24 Nov (night) | 3–10 | Decision packs prepared (mockups/10-packs-pages-3-10.html): PJ-1..4, RC-1..3, PR-1..3 (incl. Greyspace → Ashbound), MD-1..3 (incl. thinking level per model), MC-1..2, HM-1..2, ST-1..3, FG-1..2 | not yet decided | review in journey order |
| 24 Nov (night) | 1 | Approved view updated: "Stays inside NexusHub" wording | v2 | mockups/11-page1-newchat-approved-v2.html |
| 24 Nov (night) | 2 | Preview with every recommendation (not decided) | — | mockups/12-page2-existing-chat-preview.html |
| 24 Nov (night) | 3–10 | Deep packs (page-1 depth): questions with 3 full options + recommendation, preview, sign-off pack | not yet decided | mockups/13-…20-*.html (gen_packs.py) |
| 24–26 Nov | 2–10 | All questions answered and every page signed off | see DECISIONS.md (sheets 22–68) | consolidated: ../2026-11-26-multi-model-runs-design.md |
