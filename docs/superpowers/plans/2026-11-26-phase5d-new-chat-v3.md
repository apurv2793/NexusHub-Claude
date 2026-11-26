# Phase 5d: New chat v3 Implementation Plan

> **For agentic workers:** lean plan (owner preference); code is written test-first in the branch.

## Goal (NC-1 v3, NC-2, NC-3; owner 24 and 26 Nov, sheet 68)
- **NC-2:** step 1 picks tools (blocks); step 2 is a **seat list**: one row per seat with its AI, model and role,
  ⇅ to move up, ✕ to remove, and "＋ Add a seat" that can repeat any tool (two Claude seats on different models, two
  Qwen seats in their own terminals).
- **NC-3:** in a project that stays inside NexusHub (Manifold), cloud blocks stay visible, greyed, labelled "stays
  inside", with one line above the blocks.
- **NC-1 v3:** the "Before you start" card on step 3 above Start: privacy tier, Enters owed (owner-driven turns,
  counted the way the run will ask for them), tokens (which tools are measured, attributed or "—"), Kimi note, and this
  chat's choices: View (EC-1), Judging (EC-4, debates with an AI judge), Round review (EC-3, debates), CLI prompts
  (review first / automatic after a Ready check). Feedback follows the judging level. Local turns may wait in the
  machine's line (shown when a local machine is booked or not answering).

**Out of scope:** NC-4 recipe picking (phase 6, recipes), lessons in prompts (Memory page), "Your defaults" (5f;
until then the card starts from today's defaults and the last view choice).

## Shared
- `shared/runPlan.ts`: `LOCAL_ONLY_PRODUCTS` (server and page use one list) and
  `entersOwed({ mode, rounds, judging, seats, judge })` → `{ total, parts }`: one Enter per owner-driven turn (Qwen,
  Antigravity, Kimi); a debate seat speaks every round; an owner-driven judge gives the verdict plus its round scores;
  Kimi's first turn takes two (its start command can't carry the turn).

## Server
- Chat creation accepts `view` (sentences / track); `judging` and `review` already accepted.

## Web (`Launcher.tsx`)
- State `seats: Array<{ key, model?, role? }>` replaces the picked-keys list; the blocks add / remove a tool's seats.
- Step 2 seat list; step 3 card; creation sends `view`, `judging`, `review`, `autoSend`.

## Tests
1. Unit: `entersOwed` for a 3-round debate with Qwen + Claude and a Kimi judge (Standard), a single Antigravity chat,
   two Qwen seats, local-only.
2. API: a debate with two Qwen seats on different models and `view: 'track'` → seats s1/s2, both kept, view stored;
   an unknown view is ignored at creation (default).
