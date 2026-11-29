# Toolbelt Library: Library, Inbox, trusted sources and hand-off (design)

Owner-approved in brainstorming, 28–29 Nov 2026 (redesign area 1, parts 1–3). Screens were drawn in the real pages on
the SIT copy (local branch `toolbelt-proto`, example rows only, never merged); screenshots are in
`mockups/toolbelt-library-v2/`. Scouts, the sandbox and the Creator Lab are later parts and are **not** in this
design: their tabs keep today's "not built yet" plan.

## 1. Decisions the owner made

| # | Question | Owner's answer |
|---|---|---|
| D1 | What first | Library + Inbox first; scouts, sandbox and Lab later |
| D2 | What the Library lists | Both, clearly split: NexusHub's own toolbelt (handed per chat / project) **and** a read-only view of what each AI already has installed. NexusHub never edits an AI's own settings |
| D3 | Safety | A checklist now; a real sandbox test comes with the scouts |
| D4 | Who gets add-ons in a multi-AI chat | "Each seat gets what it can take": Claude from day one; Qwen, Antigravity and Kimi once each is checked (in the owner's real-tools test); local models never. Each seat says what it has |
| D5 | Parts 1, 2, 3 | Approved as drawn |

Standing rules that shape this design: keys live in files only and are never shown; no paid pay-per-use tools; downloads
need the owner's OK; Qwen, Antigravity and Kimi are owner-driven (NexusHub never starts them or presses Enter); deletes go
to the Trash; peer or subagent messages are never the owner's approval.

## 2. Words used here

- **Add-on**: something that gives an AI a new ability. Three kinds: **connector** (an MCP server: a small program
  that lets the AI reach a service, e.g. GitHub), **skill** (written instructions plus files), **plugin** (a bundle of
  either, from a Claude plugin list).
- **Source**: where an add-on comes from (a website, a GitHub owner, a registry). Each source on the owner's list is
  **Trusted** or **Known**; anything not on the list is **Unknown**.
- **Health**: whether the add-on started and answered at its last check: green, red (with the reason) or grey (not
  checked yet).
- **Permission**: Ask me / Auto / Off (section 4).

## 3. Part 1 — the Library tab (`/toolbelt`)

Screenshot: `mockups/toolbelt-library-v2/part1-library.jpg` (today: `today-library.jpg`).

The page frame stays as it is: Settings tree on the left, the four tabs Library · Inbox · Scouting · Creator Lab.

1. **Counts row**: connectors · skills · needs a fix (red) · waiting in the Inbox. Real numbers; "—" before the list loads.
2. **NexusHub's toolbelt** table, one row per approved add-on:
   - Add-on name and kind
   - Source and its tag (✓ trusted / ◐ known / ⚠ unknown)
   - Health light and reason, with the time of the last check
   - Permission switch: Ask me · Auto · Off
   - Works with: one mark per AI (✓ can take it, ? not checked yet). Local models are never listed
   - Key file: "present", "missing" (red), or "no key needed". The key itself is never read into the page
   - Used in: the projects and recipes that use it, or "—"
3. **Details strip** for the clicked row:
   - what it says it reaches;
   - the last check's result in one line (e.g. "started, listed 26 actions, stopped");
   - **↻ Check now**;
   - **Retire**, which moves it to the Trash with a confirm and can be restored.
4. **Already installed in each AI** (read-only, lock icon): one box per AI listing the add-ons in that tool's own
   settings. Claude Code's are read from its settings files. Qwen, Antigravity and Kimi show "— not read yet"
   until the real-tools test confirms where each keeps them. Never edited: "change them in that tool".
5. The "Guards that never switch off" card stays.

## 4. Permissions

| Permission | Meaning |
|---|---|
| **Ask me** | Every new add-on starts here. When a chat would use it, New chat asks "Give Claude GitHub for this chat?" (**Give it** / **Not this time**). A recipe asks once, when you press Run (section 7.3) |
| **Auto** | Handed over without asking, in chats and in projects set to "Everything on" |
| **Off** | Kept in the Library, never handed over |

Rules:
- Ask me → Auto needs the owner's click on the switch. Nothing moves itself up.
- A red (unhealthy) add-on is never handed over, whatever its permission. The place that would have used it says
  why ("PDF reader: key file missing").
- Every permission change and every hand-over is written to the Toolbelt log (who, what, when, which chat).

## 5. Part 2 — the Inbox tab (`/toolbelt/inbox`)

Screenshot: `part2-inbox.jpg`.

### 5.1 How things arrive
- **＋ Add one yourself**: paste a link or a name (a GitHub page, a registry listing, a Claude plugin name) and press
  **Read it**. NexusHub fetches that page's text and the add-on's own description file if it has one (a manifest or
  README). **Nothing is installed or run.** It lands as an Inbox card, never straight in the Library.
- Scout finds and Lab creations arrive here later (filters exist but stay dimmed until then).
- Every new card also appears in Home's Inbox as a "when you have time" item. It never nudges or stops anything.

### 5.2 Each card's checklist
| Line | Where it comes from | When it can't be told |
|---|---|---|
| Source + tag | Matched against the owner's sources list (section 6) | ⚠ unknown |
| Signed | The registry or release says so (e.g. a signed GitHub release) | "—" |
| Says it reaches | Read from its description by a **local model**, labelled "what it says". The owner can correct it | "—" |
| Cost | Free / needs a key / paid per use, from its description | "—" |
| Key goes in | The file to create, e.g. `~/.nexushub/keys/brave` | — |
| Works with | Which AIs could take this kind of add-on (Claude now) | — |

The local model only fills these fields from the fetched text. It never decides, and its output is shown as a draft.
"Says it reaches" is a claim; checking what an add-on really does needs the sandbox (a later part).

### 5.3 The four buttons
- **Approve → Ask me**: it joins the Library with permission Ask me. Approving is the owner's OK to download it.
  For a ⚠ unknown source, Approve asks once more: "Unknown maker, not signed, can run commands on this Mac. Approve
  anyway?"
- **Decline**: removed and remembered, so scouts never bring it back.
- **Later**: stays in the Inbox.
- **To Lab**: dimmed until the Creator Lab exists.

Hard stop: **paid per use** cannot be approved (Approve is disabled, with the reason). It can be declined or kept
under Later.

### 5.4 First health check
It runs right after Approve, never before. It starts the add-on once, asks what it can do, then stops it; that
turns the light green or red. See 8.3.

## 6. Part 3a — trusted sources (Scouting tab)

Screenshot: `part3a-sources.jpg`.

- The existing "Trusted sources per provider" list becomes **editable now**, because it sets the tag on every Inbox
  card: the owner's cards, the scouts' and the Lab's.
- Each source has a three-way switch: **Trusted · Known · Remove**.
- **＋ Add source** asks the owner once. Every change is logged and can be undone.
- The starting list stays as today, with one change: **Google · Gemini becomes Google · Antigravity** (Google's
  official MCP servers, Antigravity extensions), because the Gemini CLI can no longer be used. The scout schedule
  table's Gemini row is fixed in the scouts part, not here.
- **Matching**: an add-on's address is checked against each source's address. The longest match wins, e.g.
  `github.com/brave` before `github.com`. No match means ⚠ unknown.

## 7. Part 3b — how add-ons reach chats, projects and recipes

### 7.1 New chat, step 2 (screenshot `part3b-new-chat.jpg`)
The TOOLS row becomes:
- **Always:** read files · search.
- **Auto items** listed as ticked, e.g. "✓ Brave search (Auto)".
- **One yellow question per Ask me item** the chat's project allows, e.g. "GitHub is 'Ask me': give it to Claude for
  this chat? ✓ Give it · Not this time", with what it reaches and its health.
- **A seat note**, e.g. "Each seat gets what it can take: Claude GitHub, Brave search · Qwen its own add-ons only
  (not checked yet) · local models none".

The answer holds for that chat only. "Save as a template" keeps the choices.

### 7.2 Projects (screenshot `part3c-new-project.jpg`)
- New project step 3 (Toolbelt) and the project page's "Toolbelt & rules" block list the Library's items as tick
  boxes, each with its health light.
- **Everything on**: all approved items are allowed; untick to leave one out (the exceptions).
- **Pick for this project**: only ticked items are allowed.
- Permissions are only changed in the Library; this page only allows or blocks.
- A chat inside a project offers only what the project allows.
- "Stays inside NexusHub" projects use local models only, so they get no add-ons. The step says so.

### 7.3 Recipes (screenshot `part3d-recipe-stage.jpg`)
- A stage's typed-in **Tools** box is replaced by a picker of Library items, plus "No tools needed".
- A local-model stage shows "local models take no add-ons" instead of the picker.
- A recipe runs unattended, so Ask me items are asked **once, when the owner presses Run**. Nothing pauses mid-run
  for this.
- A red or missing item fails the publish check ("Tools per stage"), the same way a missing AI does today.
- Recipes that already exist keep their old tool names. The check flags any name that isn't in the Library, and the
  fix is one click: pick it from the Library or choose "No tools needed".

## 8. How it is built

### 8.1 Stored data
One file, `data/toolbelt.json` (SIT: `NEXUSHUB_TOOLBELT_FILE`), written atomically like `workspace.json`:

```ts
type Trust = 'trusted' | 'known' | 'unknown';
interface Source { id: string; match: string; label: string; level: 'trusted' | 'known'; provider: string; addedAt: string }
interface AddOn {
  id: string; name: string; kind: 'connector' | 'skill' | 'plugin';
  from: string;                       // the link or name the owner gave
  trust: Trust; signed: boolean | null;
  reaches: string | null; cost: 'free' | 'key' | 'paid' | null; keyFile: string | null;
  launch: { command: string; args: string[] } | { url: string } | null;   // connectors only
  state: 'inbox' | 'library' | 'declined';
  permission: 'ask' | 'auto' | 'off';
  health: { light: 'green' | 'red' | 'grey'; why: string | null; at: string | null; actions: number | null };
  worksWith: Record<'claude' | 'qwen' | 'antigravity' | 'kimi', 'yes' | 'unchecked' | 'no'>;
  addedAt: string; decidedAt: string | null;
}
interface ToolbeltFile { sources: Source[]; addons: AddOn[]; log: Array<{ at: string; what: string; addon?: string; chat?: string }> }
```

- Projects keep today's `toolbelt: 'all' | 'pick'` and gain `toolbeltItems: string[]`: the exceptions under
  "all", or the ticked items under "pick".
- Recipe stages keep `tools: string[] | null`. The values become add-on ids. Old free-text names stay until fixed
  (7.3).

### 8.2 Server: `server/routes/toolbelt.ts` (new), under `/api/v1/toolbelt`
- `GET /`: sources, add-ons and counts. Key files are reported as present or missing only.
- `POST /inbox` `{ from }`:
  1. Fetch the page.
  2. Send the text to the local drafter for the checklist fields.
  3. Match the source.
  4. Write an `inbox` card.
  - Refusals: no URL or name; fetch failure (reported, nothing stored).
- `POST /:id/decide` `{ action: 'approve' | 'decline' | 'later', confirmUnknown? }`:
  - paid → 400;
  - unknown without `confirmUnknown` → 409 with the warning text;
  - approve → `library` + `ask`, then queue the first health check.
- `PUT /:id/permission`; `POST /:id/check`; `POST /:id/retire` (moves the entry to the Trash through
  `moveToTrash`, restorable).
- `GET/POST/PUT/DELETE /sources`.
- `GET /installed`: read-only listing of Claude Code's add-ons from its settings files. The others return "not read
  yet".
- Home's Inbox gains a "when you have time" item per `inbox` card.

### 8.3 Health check
- **Command connectors** (stdio): NexusHub starts the launch command with a plain environment. The key file's
  contents are passed in an environment variable only if the add-on's description names one; never in arguments.
  It then sends the two standard MCP messages, `initialize` and `tools/list`, counts the actions, and stops the
  program. Time limit 20 s. Written by hand as about 40 lines of JSON-RPC, with no new library.
- **URL connectors**: the same two messages over HTTP.
- **Skills and plugins**: health is "files present", with no start.
- **When it runs**: after approval, on **Check now**, and daily at 03:00. Never in quiet hours. Never on 419c (the
  Mac only).
- Missing key file → red "key file missing", without starting anything.

### 8.4 Handing an add-on to Claude
When a chat turn starts, NexusHub:
1. works out the allowed set: project allows ∩ (Auto, plus Ask me items the owner said "Give it" to) ∩ healthy;
2. writes `<run folder>/mcp.json` with only those connectors;
3. starts `claude -p` with `--mcp-config <run folder>/mcp.json` and `--allowedTools` for exactly those connectors'
   actions.

Claude's own installed add-ons (D2) are untouched. Qwen, Antigravity and Kimi get nothing from NexusHub until checked
(`worksWith` stays `unchecked`). Their seat note says so.

### 8.5 Pages
- `Toolbelt.tsx`: the Library and Inbox tabs as drawn; the Scouting tab's sources become editable.
- `Launcher.tsx`: the TOOLS row.
- `Projects.tsx`: the Toolbelt step and block.
- `Recipes.tsx`: the stage picker and the check.
- `Home.tsx`: the Inbox item.
- The guides (`shared/guides/toolbelt.ts`, `workspace.ts`, `recipes.ts`) get steps for the new controls, so the
  journey test covers them.

### 8.6 Tests (offline; stub add-on, stub local model)
- Inbox:
  - read → card with tag, from a stub page;
  - paid can't be approved;
  - unknown needs a confirm;
  - decline is remembered.
- Health: a stub MCP program answers `initialize` + `tools/list` → green with its action count; one that hangs →
  red "no answer in 20 s"; a missing key file → red with nothing started.
- Sources: longest match wins; removal is logged and can be undone.
- Hand-off: `mcp.json` holds exactly the allowed and healthy connectors, and red, Off and project-blocked ones are
  left out.
- Recipes: a red item fails the publish check; an old free-text name is flagged.
- Keys: no API response ever contains a key file's contents.
- Guides: the journey test passes on SIT with seeded example add-ons (SIT only).

## 9. Build order (each step is its own PR, checked on SIT)

1. **Store + Library + Inbox + sources**: the file, routes, the Library and Inbox tabs, editable sources, and Home's
   Inbox item. Works with no health check yet: every light is grey.
2. **Health check**: the stdio and HTTP check, key-file check, Check now, and the daily run.
3. **Hand-off to Claude in chats**: New chat's TOOLS row, Ask me questions, seat notes, `mcp.json` and
   `--allowedTools`.
4. **Projects and recipes**: tick boxes, the stage picker, the publish check.
5. **"Already installed" for Qwen, Antigravity and Kimi**: after the owner's real-tools test says where each keeps its
   add-ons and whether it can take NexusHub's.

## 10. Not in this design (later parts)

- Scouts: who searches, how often, and the Gemini row fix.
- The sandbox, the To Lab button, the Creator Lab.
- Moving an add-on to Auto automatically after clean use. The owner always clicks.
- Add-ons for local models.
