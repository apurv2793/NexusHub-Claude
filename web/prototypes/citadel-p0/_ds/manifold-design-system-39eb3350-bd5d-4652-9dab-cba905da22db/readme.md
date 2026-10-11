# MANIFOLD Design System

The shared design system for **MANIFOLD** — a small, ambitious idea: an *agentic
OS* (the long arc is "JARVIS, or better") that drives a family of products. The
first product riding on it is **YUGA·SOL**, a finance-intelligence layer
conceived in Claude & Claude Code. New ideas will ship through MANIFOLD over
time; this system keeps them all visually and behaviourally coherent.

> One dark substrate, two product accents:
> **Gold** = YUGA·SOL (finance intelligence) · **Purple** = MANIFOLD / Forge (the agentic OS + its governance console).

This system is a faithful extraction of the real product's *"MANIFOLD Design
System v2.1"* and the **CDEO Operator Journey Doctrine v1.0** — a tokens-only,
primitive-composition contract. The governing rule is **retain-and-extend, never
blind replacement**: tokens, names and primitives here mirror the source so a
consuming design or PR drops straight in.

---

## Products represented

| Product | What it is | Accent | Surface |
|---|---|---|---|
| **MANIFOLD** | The agentic OS / ecosystem launchpad. Hub for all products; home of the operator's session, sprint and agent fleet. | Purple | flat hub + **Forge** console |
| **YUGA·SOL** | Client-facing finance intelligence: portfolio, live signals (KARMA), VARA compliance, HERMES brief. UAE-VARA targeted. | Gold | flat |
| **Forge** | MANIFOLD's *governance workspace* — EXEC-agent dashboards, gates, chronicle, CLAF health. The command-center. | Purple | `forge-root` grid + scan-line |
| *(KOINON, CIC)* | Co-operative-intelligence and distributed-core layers, surfaced as launchpad tiles. | Purple | — |

The operator (OPR-001) is **one person in five modes** — SCAN, DECIDE, BUILD,
GOVERN, AUDIT — not five users. The design serves the *mode*, not a role per UI.

### Sources (for whoever has access)

- **Codebases (read-only, mounted):**
  - `yuga-dev/` — the YUGA·SOL product app. Design truth lives in
    `yuga-dev/ui/` (Vite/React/TS): `src/tokens/{colors,typography}.ts`,
    `src/components/primitives/`, `src/components/karma/SignalCard.tsx`,
    `src/pages/*`, and the doctrine in `ui/design/{DOCTRINE.md, invariants.md,
    JOURNEY_MAP.md, tokens/}`.
  - `manifold/` — the MANIFOLD platform + **Forge** console. UI in
    `manifold/ui/` (Vite/React/TS): `src/components/forge/primitives/{Card,
    StatusChip,StateChip,DataRow}.tsx`, `src/components/yuga/*`,
    `src/components/forge/ForgeFrame.tsx`, `src/pages/forge/*`, `src/App.tsx`.
- The shared Tailwind theme/`:root` token closure lives in the product's
  `@manifold/ui` preset (not mounted here) and is reproduced faithfully in
  `tokens/`.

No Figma was provided; everything here is derived from the codebases above.

---

## Content fundamentals — how the platform writes

**Voice:** terse, technical, operator-to-operator. Plain-language labels over
jargon where it counts ("3 things need you"), but unafraid of the platform's
dense vocabulary where the operator lives.

- **Casing & type of label.** Chrome labels are **UPPERCASE mono** with wide
  tracking (`KARMA`, `SANGHA AGREE`, `VARA CHECKS`, `PLATFORM LIVE`). Running
  prose is sentence case in Inter. Numbers, IDs and hashes are always mono.
- **Person.** Largely impersonal/system voice ("3 things need you", "no replay
  data — nothing fabricated"). Welcome moments address the operator directly
  ("Welcome back, OPR-001"). Rarely first-person.
- **Code-name heavy.** Agents and surfaces carry mythological / Sanskrit names —
  KARMA, HERMES, PRAHARI, MANTHAN, VELES, SANGHA, BODHI, BRAHMA, ALECTO, ZEUS,
  KRATOS, JARVIS, KOINON. Treat these as proper nouns, set in mono.
- **Honesty about emptiness.** Never a bare "No data yet". Empty states say
  *why* and *when* ("expected 06:00 GST", "blocked by G2 gate", "nothing
  fabricated"). This is an invariant.
- **Compliance-forward.** Finance surfaces carry the standing marker:
  *"AI-Generated · SIMULATION MODE · Not financial advice. Past performance does
  not guarantee future results."* UAE VARA is the named regime.
- **Status vocabulary.** LIVE · COMPLIANT · PARTIAL · PENDING · INTACT · STALE ·
  ACTIVE · CANDIDATE. Decisions read as PLACE / SKIP, gates as PASS / FAIL.
- **Emoji:** essentially none in the chrome. The narrative *feed* uses a small
  fixed glyph set (🛡 degradation, 🧯 CAPA, 🚪 gate, ♟ champion). Do not sprinkle
  emoji elsewhere.

---

## Visual foundations

**Mood.** A dark, cool, instrument-panel aesthetic — financial terminal meets
mission-operations console. Calm and dense; information-rich without noise.

- **Colour.** Near-black cool canvas (`#08080f`; Forge deepens to `#07070e`).
  Surfaces step up `#0f0f1a → #161624 → #1e1e30`. Two brand accents only: gold
  `#d4a843` (YUGA·SOL) and purple `#a855f7`/`#c084fc` (MANIFOLD/Forge). Status is
  green `#4ade80` / amber `#fbbf24` / red `#f87171` / slate neutral, plus
  operator-blue `#60a5fa` and cyan `#06b6d4`. **Tokens only** — never inline hex
  (lint-enforced invariant I-1). Tints are `rgba(var(--rgb-x), α)` at 0.05–0.3.
- **Type.** Two families. **Inter** for prose + large display; **JetBrains Mono**
  for nearly all technical chrome — labels, IDs, numerals (tabular), chips,
  statuses, timestamps. The platform is *mono-forward*: when in doubt, data is
  mono, uppercase, wide-tracked.
- **Backgrounds.** YUGA·SOL surfaces are **flat** on canvas. The MANIFOLD/Forge
  console adds an ambient **purple grid + top glow + faint scan-line**
  (`.forge-root` + `.forge-scanline`). No photographic imagery, no illustration,
  no decorative gradients — the one sanctioned gradient is a barely-there welcome
  banner wash and the Forge ambient glow.
- **Cards.** Surface `#0f0f1a`, **1px** hairline border `#1e1e30`, radius 8–12px
  (`--r-md`/`--r-lg`). Depth comes from surface steps + borders, **not** shadow.
  A coloured **left rule** marks meaning (regime on a SignalCard; product accent
  on a panel). Selected cards gain a soft gold/purple glow (`--shadow-gold` /
  `--shadow-glow`) — the only place blur appears.
- **Chips & badges.** Tiny mono pills, 4px radius, `rgba` tint background + 1px
  ring of the same hue. `StatusChip` (outcome/health) vs `StateChip` (FSM state,
  with a dot) vs `Badge` (signal direction, rounded, with ▲▼ arrows).
- **Borders & dividers.** 1px `#1e1e30` everywhere; data rows separated by
  hairline underlines, not boxes.
- **Shadows.** Sparse. `--shadow-panel` for elevated overlays; coloured glows for
  selection only. No drop-shadows on cards.
- **Radii.** Restrained — 4px chips, 8px cards/buttons, 12px panels, full pills.
- **Motion.** Quick and functional: 120 / 200 / 320ms on `cubic-bezier(.4,0,.2,1)`.
  Fades and colour transitions; pulsing dots for *live/running*. **No bounce, no
  decorative loops.**
- **Hover / press.** Hover lifts border to the accent at ~0.3–0.4α or brightens a
  button ~12%; nav rows tint with `rgba(white,0.05)`. Press darkens. No scale
  jumps on primary controls.
- **Transparency & blur.** Used deliberately: the Forge side-rail floats on a
  translucent surface with a 2px blur; tints carry semantic colour at low α.
  Otherwise surfaces are opaque.
- **Layout.** A 32px global **Spine** (product switcher · D-tag · alerts ·
  identity) tops both apps; a 208px product **Sidebar** on the left; content
  scrolls; a non-blocking right **side-rail** for triage/workspace. Density is
  high — product body text runs 8–13px (mono), which is correct for this
  instrument aesthetic; foundation/spec text stays larger.

---

## Iconography

Two systems, no bespoke drawing:

- **Heroicons (outline, 1.5 stroke)** for product navigation — the real Sidebar
  uses inline Heroicon paths (KARMA bars, PRAHARI shield-check, VELES chart,
  KOINON users, etc.). Re-use Heroicons; the kit ships a few inline.
- **Unicode glyphs** for product marks, quick-nav and inline data: `◈` YUGA·SOL,
  `⬡` MANIFOLD/KOINON, `◉` CIC, `⚡` VELES, `☀` HERMES, `⊞`/`◳` panels, `●` status
  dots, `▲▼` direction, and the distinctive **`☽`** crescent for AAOIFI / Islamic
  eligibility.
- **Emoji** only inside narrative feeds (🛡 🧯 🚪 ♟). Never as decoration.
- The brand mark (`assets/yuga-icon.svg`) is a gold MANIFOLD ring + purple inner
  ring + gold forge-bolt on near-black — copied verbatim from the product.

Rule: copy real icons in; never hand-roll SVG icon shapes or substitute emoji
for an icon system.

---

## Index — what's in this folder

- **`styles.css`** — the single entry point consumers link. `@import`s only.
- **`tokens/`** — `fonts.css`, `colors.css`, `typography.css`, `spacing.css`,
  `effects.css` (motion, shadows, Forge surface), `base.css` (reset).
- **`components/`** — reusable React primitives (compiled into `_ds_bundle.js`):
  - `core/` — **Button · StatusChip · StateChip · Badge · Card/CardSection ·
    DataRow · EmptyState**
  - `data/` — **MetricGauge · SignalCard · ProductCard**
  - `chrome/` — **Spine**
  - each has `<Name>.jsx`, `<Name>.d.ts`, `<Name>.prompt.md`, and a directory
    `*.card.html` thumbnail.
- **`ui_kits/`** — full interactive recreations:
  - `yuga_sol/` — login → portfolio home → KARMA signal workspace.
  - `manifold_forge/` — ecosystem launchpad → Forge exec console (fleet +
    side-rail triage).
- **`guidelines/`** — foundation specimen cards (Colors, Type, Spacing, Brand).
- **`assets/`** — `yuga-icon.svg` (brand mark).
- **`SKILL.md`** — Agent-Skills entry point for downloading/using this system.

Namespace for `@dsCard` HTML: `window.MANIFOLDDesignSystem_39eb33`.

### Substitutions & caveats
- **Fonts** are loaded from Google Fonts (Inter + JetBrains Mono) — these are the
  product's genuine typefaces, not substitutes.
- Components are *cosmetic* recreations (no live data/API); they cover the
  platform's visual + interaction vocabulary, not every surface.
