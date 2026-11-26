# Phase 5e: Projects history, compare, stays-inside switch Implementation Plan

> **For agentic workers:** lean plan (owner preference); code is written test-first in the branch.

## Goal (owner 25 Nov, sheets 33–35)
- **PJ-1 A:** "Stays inside NexusHub" is set in Space & rules: locked on for projects in Manifold, a plain switch for
  any other project (new project board and project home). Chats inherit it (no cloud AIs; summaries are local anyway).
  Switching it on is refused while the project's team or threads use a cloud AI (same rule as moving into Manifold).
- **PJ-2 A:** the project's History block is a list of runs (one row per question asked in its threads), newest first:
  type, question, ⚑ flags (stopped turn, skipped seat, restart, mixed line-up), thread, date, ★ rating, tokens (sum of
  what was measured; "x of y measured" when partial; "—" when none), Open files. Filters: type, rating, thread.
- **PJ-3 A:** tick two runs → Compare: side by side, one row each for question, thread, seats, rounds, judging,
  verdict, your rating, tokens, time, flags, final answer, files. The better value is shaded (higher score / rating,
  fewer tokens / less time; only when both are measured). "Only rows that differ" switch.

**Out of scope:** PJ-4 archiving after 180 days, PJ-5 lessons (later phases); timeline and grouped views (not chosen).

## Shared (`shared/history.ts`, pure)
`runRows(chats)` → rows; `compareRows(a, b)` → `[{ label, a, b, better?: 'a' | 'b' }]`.

## Server
- Project `staysInside?: boolean`; `shared/runPlan.staysInside` reads it as well as the product.
- Create accepts it (refused with a cloud team); `PATCH /projects/:id {staysInside}` (Manifold can't switch it off;
  on is refused while a cloud AI is in its team or threads).
- `GET /chats/:id/files/read?path=` returns one run-folder file as text (path must stay inside the run folder;
  200 KB cap).

## Web
- History block → run list + filters + compare; Open files lists the folder and shows a file.
- Space & rules switch on the new project board; locked / switch line in Toolbelt & rules on project home.

## Tests (`tests/projects-history.test.ts`)
1. `runRows` / `compareRows` on two chats (flags, tokens partial, verdict score, better side).
2. Stays-inside: create with a cloud team refused; switch on refused while a thread uses cloud; Manifold can't switch
   off; a stays-inside project refuses a cloud chat.
3. File read: a real file comes back; `../` and absolute paths are refused.
