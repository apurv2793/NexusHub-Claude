# Toolbelt scouts and the sandbox (design)

Owner-approved in brainstorming, 1–2 Dec 2026 ("yes, write it up"). Part 2 of the Toolbelt Library redesign (area 1).
Part 1 (Library, Inbox, sources, health check, hand-off) is in `2026-11-29-toolbelt-library-design.md` on branch
`toolbelt-design` and is live. The Creator Lab is **not** in this design: it gets its own design later (Q5).

## 1. Decisions the owner made

| # | Question | Owner's answer |
|---|---|---|
| Q1 | Who searches | **Both local and cloud.** A local scout runs weekly by itself. Cloud AIs join only on the owner's press: **B1** a Deep look any time, and **B2** a scouting chat prepared after each local run, waiting on Home |
| Q2 | What "fits me" means | **C: both.** The owner's wishlist sets the main search; signals from the owner's own work add a few "you might also need" cards, each saying why. A wish always counts most |
| Q3 | How many cards a week | **B, 5.** The best 5 become Inbox cards; the rest that passed wait in a folded "Also found this week" list for 4 weeks, then go to the Trash. A wish always gets a card, even past 5 |
| Q4 | The sandbox | **B.** "▶ Try it in the sandbox" on each card. The click is the OK to download that one item. The card then shows what it did against what it claimed |
| Q5 | The Creator Lab | **A.** Designed separately, later, after the scouts have been used for a few weeks. The owner wants it built eventually |

Facts behind the choices (checked 1 Dec, read-only): the official MCP registry changed more than 4,000 entries in one
week; Claude's official plugin list has 316 plugins; both, and GitHub's public listing, can be read with no account or
key (GitHub allows 60 reads an hour that way). The Gemini CLI can no longer be used: Gemini is Antigravity, which the
owner drives. macOS has a built-in sandbox (`sandbox-exec`); Docker and Podman are not installed.

Standing rules that shape this: the Claude plan is for the owner's own use, so Claude never answers planned jobs by
itself (owner, 30 Nov); Qwen, Antigravity and Kimi are owner-driven and Kimi is off unless switched on per chat;
downloads need the owner's OK; keys live in files only; no paid pay-per-use tools; projects that stay inside NexusHub
send nothing to a cloud AI; quiet hours 04:30–07:45 and 18:10–18:45 UAE; deletes go to the Trash; tests run offline.

## 2. The local scout (weekly, by itself)

- **When:** Saturday 02:00 UAE (outside quiet hours), as a Planner job, so it shows in the Planner's day view. Also
  **▶ Run now** on the Scouting tab. One run at a time.
- **Where it looks** (public, read-only, no keys):
  1. The official MCP registry: only entries changed since the last run (`updated_since`, latest versions).
  2. Claude's official plugin list (`anthropics/claude-plugins-official`, its marketplace file).
  3. New public repositories of the GitHub owners on the sources list (Trusted and Known), since the last run.
  More lists can be added later as sources with a "list" address; not in this design.
- **How it narrows** (nothing is downloaded or run):
  1. Plain code drops: paid per use (when the listing says so), declined ones, ones already in the Inbox or Library,
     and ones already shown in an earlier week.
  2. Plain code keeps about the 100 whose name or description shares words with the wishlist or the needs (section 3).
  3. The local drafter (the same job that drafts summaries; local only) reads those ~100 in batches and gives each a
     fit score and one line of why, e.g. "matches your wish 'read PDFs'" or "from project Festival's goal". Its answer
     is read strictly; a batch it can't answer in shape is skipped and said in the run's log, never guessed.
- **What arrives:**
  - The best 5 become Inbox cards (source tag, checklist and why). Each card first goes through the normal "Read it"
    checklist (Library design §5.2). A wish with a find always gets one card, even past 5.
  - The others that passed wait in **"Also found this week (N)"**, folded, on the Scouting tab: name, source tag,
    why, and **＋ To Inbox**. Anything left there 4 weeks goes to the Trash.
  - Home's Inbox item counts the new cards ("when you have time"); it never stops anything.
- **The run's log** on the Scouting tab: when it ran, how many it read from each list, how many passed each step, how
  long it took, which batches the drafter couldn't answer. A list that fails to load is said, and the run goes on with
  the others.
- Quiet hours or no local model: the run waits for the next free hour that night, or says why it was skipped.

## 3. The wishlist and the needs (Q2: C)

- **Wishlist:** short lines the owner edits on the Scouting tab ("read PDFs", "post to GitHub", "gold price data").
  Up to 30 lines, 120 characters each. Each line shows what it found last time.
- **Needs, read by themselves** from:
  - each project's goal and brief;
  - tools recipe stages asked for that aren't in the Library (the recipe check's "not in your Toolbelt Library");
  - products' use cases;
  - the toolbelt log's "red" add-ons (something broken to replace).
- Each card says where its reason came from. A wish ranks above a need.
- Projects and products that **stay inside NexusHub** feed the local scout only; their words never go into a cloud
  question (section 4).

## 4. The cloud half (Q1: B1 + B2)

- **Prepared scouting chat (B2):** after each local run, NexusHub prepares a chat in a "Scouting" project:
  - the question: the wishlist, the needs that may leave this Mac (never those of stay-inside projects), and the
    names of this week's local finds, asking for better or missing add-ons, each with a link;
  - the seats: Claude ticked by default; Qwen and Antigravity can be ticked (owner-driven, Enter); Kimi not offered.
  - It waits on Home under "when you have time": **Open**, or **Skip this week**. Nothing is sent before the owner's
    ▶ Send (Claude) or Enter (Qwen, Antigravity), as in any chat.
- **Deep look (B1):** a button on the Scouting tab that opens the same kind of chat at any time, with a box for what
  to look for.
- **From answer to card:** a link in an answer gets **＋ To Inbox**. The press sends it through the normal "Read it"
  checklist. Nothing joins by itself; the 5-a-week limit is for the local scout only.
- The chat is an ordinary chat: rating, ★ and History work as anywhere else.

## 5. The sandbox (Q4: B)

- **▶ Try it in the sandbox** on an Inbox card (connectors that start with `npx`, `uvx` or `node`; web-address
  connectors are tried by the health check, which sends nothing private; skills and plugins: their files are
  downloaded and listed, nothing is run).
  - Not offered on paid items. An unknown maker asks the same extra confirm as Approve.
  - The click is the owner's OK to download that one item, said on the button's confirm.
- **Two steps,** on this Mac only (never on 419c):
  1. **Download** into a new empty temporary folder, with internet on for this step only (`npm`/`uv` caches kept
     inside that folder).
  2. **Run** inside macOS's sandbox with a profile that allows reading the system's own files and that folder,
     writing only in that folder, and **no internet, no keys, no home folder, no other files**. NexusHub sends the
     two standard MCP messages (`initialize`, `tools/list`), records the actions it offers, waits a few seconds, and
     stops it. What it tried to open and was blocked from (files, sites) is read from the sandbox's own report.
- **What the card shows:** its actions; what it reached for, each marked green when it matches the checklist's "says it
  reaches" and red when it doesn't; how long it took; "blocked" lines in plain words. Then Approve or Decline as today.
- **Limits:** 2 minutes for both steps; one sandbox at a time; never in quiet hours (it says when it can run); the
  temporary folder goes to the Trash afterwards (kept 7 days there, then cleared with the rest of the Trash rules).
- **Honest limits, said on the page:** a sandbox run shows what it does at start and when listing its actions, not
  everything it could do later; the macOS sandbox is an old, still-working tool, not a virtual machine.

## 6. The Scouting tab, rebuilt

Top to bottom:
1. **This week:** last run and next run, ▶ Run now, the run's log (section 2), and **Deep look**.
2. **Your wishlist** (section 3), editable.
3. **Also found this week (N)**, folded.
4. **Who scouts:** Local scout (weekly, Sat 02:00) · Scouting chat (after each run, your press) · Deep look (any
   time). The old rows (Claude weekly, Gemini weekly, Alibaba monthly) go: they no longer fit the rules.
5. **Your sources** (unchanged from part 1).
6. "What scouts may do" card, rewritten to match sections 2–5.

## 7. How it is built

- **Stored data:** `data/toolbelt.json` gains `wishlist: Array<{ id, text, addedAt }>`, `scout: { lastRunAt,
  lastSeen: string[] (ids already shown), runs: RunLog[] (last 20), aside: Find[] }`, and per add-on an optional
  `found: { by: 'scout' | 'chat', week, why }` and `sandbox: { at, actions, reached, blocked, ms, ok, why }`.
- **Server:** `server/services/scout.ts` (lists, narrowing, drafter batches; pure parts in `shared/scout.ts`),
  `server/services/sandbox.ts` (download + `sandbox-exec` run, reusing the health check's MCP messages), routes under
  `/api/v1/toolbelt/scout/*` and `/api/v1/toolbelt/:id/sandbox`. The scouting chat is made with the workspace's own
  chat routes, in a "Scouting" project created on first use.
- **Tests (offline):** stub lists (registry, plugin file, GitHub) and a stub local model; narrowing keeps wishes,
  drops paid/declined/owned/seen; at most 5 cards plus wishes; the aside list empties after 4 weeks into the Trash; a
  stay-inside project's words never appear in the cloud question; the sandbox refuses paid and asks for unknown; a
  stub MCP program that tries to read the home folder and open a site is blocked and reported; the folder goes to the
  Trash; nothing runs in quiet hours.

## 8. Build order (each its own PR, tried on SIT)

1. **Wishlist and the local scout:** wishlist, lists, narrowing, the drafter's ranking, 5 cards + aside, the run log,
   the Planner job, the Scouting tab's top half.
2. **The cloud half:** the prepared scouting chat on Home, Deep look, ＋ To Inbox from answers.
3. **The sandbox:** ▶ Try it in the sandbox, the card's results.

## 9. Not in this design

- The **Creator Lab** and the **⚗ To Lab** button (stays dimmed): its own design, after a few weeks of scouting.
  Notes for it: Claude cannot build by itself (owner, 30 Nov), so a Lab experiment will likely be a chat, with the
  sandbox from section 5 as its test bench.
- Moving an add-on to Auto by itself; add-ons for local models; Kimi as a scout.
