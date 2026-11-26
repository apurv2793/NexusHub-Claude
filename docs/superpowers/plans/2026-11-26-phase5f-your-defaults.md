# Phase 5f: Your defaults file Implementation Plan

> **For agentic workers:** lean plan (owner preference); code is written test-first in the branch.

## Goal (ST-4 A, owner 26 Nov, sheet 63)
One defaults file that every page reads. Defaults apply to new chats, recipes and projects; each chat can still change
its own (Before-you-start card, chat header). Standing rules are listed read-only: they change only by telling Claude in
a session, never by a click. The Settings page that shows and edits the file (CHANGED marks, Reset per row, Reset all)
comes in phase 11; until then the file and its API exist and every page uses them.

| Group | Default | Values | Recommended | Used now by |
|---|---|---|---|---|
| Chats | chatView | sentences / track | sentences | new chats, chats without a view |
| Chats | judging | standard / thorough | standard | new debates |
| Chats | roundReview | each / auto | each | new debates |
| Chats | cliPrompts | review / auto | review | new chats with Claude |
| Recipes | context (new stage sees earlier work) | full / summary / none | full | new chats (all run types) |
| Projects | archiveAfterDays | 90 / 180 / 365 | 180 | stored (PJ-4 later) |
| Lessons | lessonsInPrompts | off / on | off | stored (PJ-5 later) |
| Home | homeOpensOn | all / chats / projects / models | all | stored (HM-3 later) |

Standing rules (read-only): one chat turn at a time per machine; 24 GB floor and quiet hours 04:30–07:45 and
18:10–18:45 UAE; Manifold stays inside NexusHub.

Change from 5c: the chat view no longer comes from this browser's last choice; it comes from the defaults file
(ST-4 supersedes EC-1's "last choice": defaults change in one place, each chat keeps its own).

## Shared / server
- `shared/defaults.ts`: `RECOMMENDED`, `OPTIONS`, `GROUPS`, `STANDING_RULES`, `cleanDefaults()`.
- `server/services/defaults.ts`: `readDefaults()` (file `data/defaults.json`, env `NEXUSHUB_DEFAULTS_FILE`; missing or
  bad values fall back to recommended), `writeDefaults()` (atomic).
- `GET /api/v1/defaults` → `{ defaults, recommended, options, groups, rules }`; `PUT /api/v1/defaults` with any keys
  (unknown key or value → 400; `rules` → 400 "standing rules change only by telling Claude in a session");
  `{ reset: true }` → all recommended.
- Chat creation: a field not sent takes the default (view, judging, review, context, autoSend).

## Web
- `useDefaults()` (one fetch, cached). Launcher's card starts from it; ChatView's view falls back to it.

## Tests (`tests/defaults.test.ts`)
1. GET gives recommended values; PUT changes one, bad key / value / rules → 400; reset.
2. A chat created without settings takes the defaults (thorough, auto review, track view, summary context, auto
   send); a chat that sends its own keeps them.
