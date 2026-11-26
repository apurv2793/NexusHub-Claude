# Phase 7a: Lessons (memory service + Memory page) Implementation Plan

> **For agentic workers:** lean plan (owner preference); code is written test-first in the branch.

## Phase 7 split
- **7a** lessons: local drafts, Keep / Edit / Bin, plain files, "add to prompts" switch, check again, Memory page,
  launcher line, run.json records lessons used, "not helping?" flag (PJ-5 C, ST-2 A) — this plan
- **7b** archive: 180 days (Your defaults), weekly Confirm, max-compression pack, unpack on open, summary line outside,
  ★ runs and runs behind a lesson skipped, Show archived, archive list in Trash & backups (PJ-4)

## 7a design
- **Draft:** in a chat, after a question has finished AI answers, "✦ Draft lessons (local)" asks the local brain model
  (non-thinking, JSON schema, machine line, refused in quiet hours) for 0–3 one-line lessons, each about a model in that
  run or its recipe. Drafts wait in `data/memory/drafts.json`; nothing else is written.
- **Keep / Edit / Bin** on Settings → 🧠 Memory → Drafts. Keep writes one line to `data/memory/models/<model>.md` or
  `data/memory/templates/<recipe>.md`: readable text · date · source run · in prompts or not, plus a hidden comment
  with what NexusHub needs. Bin sets the draft aside. Remove copies the line to the Trash first.
- **Fingerprint:** a local model's Ollama digest (else its register entry hashed) when kept; read again at start,
  every 10 minutes and on opening Memory. Changed → "check again", out of prompts until Re-approve. Version unknown →
  not in prompts (fails closed). Cloud lessons: check again after 60 days.
- **Prompts:** a new turn carries its model's lessons (and its recipe's) that are kept, switched on and current; they
  go into the `{lessons}` blank or at the end of the prompt. New lessons start with the switch from Your defaults
  (off). `run.json` lists the lessons a run used.
- **⚑ not helping?:** a switched-on lesson used in 5+ questions whose ★ average is no better than the same model's
  questions without it.
- **New chat card:** "🧠 N lessons for these AIs: k go into prompts" with the lines.

## Tests (`tests/memory.test.ts`)
Lesson state rules (switch, version change, unknown version, cloud 60 days); file line round trip; not-helping rule;
end to end with a stub model and stub Ollama digest: draft never in prompt → keep (edited, default off) not in prompt →
switch on → in prompt and run.json → digest change → check again, out → re-approve → in → remove → Trash.
