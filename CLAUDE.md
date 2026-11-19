# NexusHub-Claude — working rules

This repository is the Claude-driven line of NexusHub. Upstream (Kimi-driven) is
`github.com/apurv2793/NexusHub`; changes flow between the two only by explicit
owner decision.

## The owner
Not a software engineer. Explain outcomes in plain language, lead with what
changed and what it means for them, and ask before anything destructive or
outward-facing (deleting features, publishing, touching the real fleet).

## Before every commit
```bash
npm run lint      # strict type-check: server/, shared/, src/, tests/
npm --prefix web run lint   # screens: style + React rules, zero findings
npm run build     # Studio (web/) build — ON MAIN ONLY: the live app serves web/dist from disk.
                  # On a branch, scripts/check.sh builds into a throwaway folder instead.
npm test          # real server on a temp DB, fully offline
```
All three must pass. A bug fix lands with a test that fails without it.

## Ground rules
- Tests stay offline: no real model, Laya, or Kimi calls (see tests/helpers.ts).
- Never fabricate numbers (README "Honesty contract"). Unmeasured = null/"—".
- Never return secrets from an endpoint; store keys hashed or not at all.
- `docs/AUDIT-HANDOFF.md` is the source of truth for what is open — update it
  when an item closes or a new one is found.
- Work on a branch, open a PR into `main`; CI must be green before merge. Owner 2026-10-20: no GitHub-hosted
  minutes — CI runs only on the 419c self-hosted runner (registered 2026-10-21). `scripts/check.sh` runs the four
  checks locally first (pre-push hook; deploy.sh re-runs them before any restart).

## Current owner setting
Kimi is kept away from this version for now (owner, 2026-10-07): run with
`NEXUSHUB_LOCAL_ONLY=true`. All "brain" calls go through `server/services/brain.ts`
— never call `kimiComplete` directly from new code.

## Map
server/ (backend: engine/, routes/, services/, auth.ts, net.ts) · shared/types.ts ·
web/ (**Studio**, the Claude-designed UI, at `/` in web/src/studio — see docs/STUDIO-DESIGN.md; the old Control Room
at `/legacy` until the owner retires it; old `/studio/*` links redirect) · web/prototypes/ (front-end prototypes, served at /proto/<name>/) · archive/legacy-prototype/ (old UI, reference only) · tests/ · scripts/

Studio rules: plain-language labels from `studio/lib/words.ts`; every score shows its
source; unmeasured values render as "—" (`Measured`); destructive actions go through
`Confirm`; build only with the shared shadcn components in web/src/components/ui.
