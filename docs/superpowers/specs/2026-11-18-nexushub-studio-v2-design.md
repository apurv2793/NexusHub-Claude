# NexusHub Studio v2: design decisions (piece 1, look, layout and pages)

20 Nov: Alibaba trial removed by owner; Alibaba = Token Plan only.

Owner round-table sessions, 17–18 Nov 2026. Mockups are in `.superpowers/brainstorm/34054-1794944506/content/` (local only, not committed).

## Direction
- NexusHub becomes the owner's main workspace and reduces dependence on Claude chats.
- It is a layer over the four subscription CLIs plus the local models:
  - Claude Code
  - Kimi Code (K3 later)
  - Gemini CLI (installed 19 Nov, v0.68.0; owner signs in once with "Login with Google", no API key)
  - Qwen Code with the Alibaba Token Plan (paste only)
- Local models run on the Mac and 419c.
- The CLI windows live inside NexusHub. Answers come back through per-task folders.
- A usage meter covers every tool. Unmeasured values show as "—".
- Six build pieces, each designed and built on its own:
  1. Shell, look and pages (this doc)
  2. Inbox
  3. CLI windows and meters
  4. Prompts, conversations and files (absorbs W2 and W3)
  5. Inter-window combos and the workflow creator (absorbs W4)
  6. Product cards

## Style (locked)
- **Base: H2 "Holo Glass Noir".**
  - Deep navy background, frosted glass panels with cut corners, faint scanlines.
  - Neon colours: cyan `#00fff0` and magenta `#ff3df2`.
  - Typefaces: Chakra Petch for UI text, JetBrains Mono for numbers and code, Unbounded for headings.
- **Organism layer:**
  - **O2 Synapse Edges** on every page: a spark circles the edge of a panel while it is working, and synapse dots appear during hand-offs. Panels are still when idle.
  - **O3 Living Core** on Home: the neural heart.
  - **O1 Neon Nervous System** is reserved for piece 5 (the template and AI workflow creator).
- **One colour per tool, everywhere:** Claude orange, Alibaba amber, Gemini blue, Kimi teal, Mac ice-blue, 419c green.
- **Rules that apply to every page:**
  - Plain words.
  - Colour is always paired with a word or icon.
  - A "reduce motion" switch.
  - Every page opens with a status sentence.

## Frame (L2)
- Slim icon rail with hover labels.
- A dock of live tool windows at the bottom (D toggles it; it is hidden on Home).
- The Inbox drawer slides in from the right (key I).
- ⌘K jumps anywhere; Esc closes panels.

## Pages: 10 old pages become 6
| New page | Old pages it replaces |
|---|---|
| Home | Today, Live |
| Workspace | Token Plan desk, Debates, Panels |
| Products | Services, APIs |
| Models | Models |
| Machines | Fleet, Live detail |
| Settings | Settings |

`/legacy` is removed (owner already approved).

## Home (FINAL 18 Nov; mockup: docs/superpowers/specs/mockups/home-final.html)
- **Centre: the Living Core.**
  - Upper half: cloud subscriptions (Claude, Kimi, Gemini, Alibaba).
  - Lower half: local models branching per machine (Mac, then 419c). Each model is a sub-branch.
  - Branch status code is S3: light and motion, plus a hex icon at the tip.

    | Status | Icon | Branch |
    |---|---|---|
    | Running | ▶ | Bright, with a moving spark |
    | Idle | ‖ | Dim |
    | Waiting | ⧗ | Dashed and breathing |
    | Off | ○ | Grey dotted |
    | Failed | ✕ | Red flicker |
    | Needs you | ! | Magenta |
  - The centre of the core shows a busy count.
  - Click a branch to open that tool or machine.
- **Left column:**
  - Products today: Manifold, CineForge, Greyspace, SIDESHOW.
  - **Day dial, compact D2:**
    - One face with two rings: inner AM (00–12), outer PM (12–24).
    - Each ring has a thick planned lane and a thin unplanned lane.
    - Arc colours:

      | Status | Colour |
      |---|---|
      | Done | Cyan |
      | Running | Green |
      | Failed | Red |
      | Needs you | Magenta |
      | Coming up | Faint violet |
      | Manifold quiet hours | Grey dotted |
    - A "now" hand, and the time at the centre.
    - Hovering shows a tooltip (what, who, when, planned or not, a one-line result), linked to a scrollable activity list.
    - A count row (running, done, failed, needs you, coming up) doubles as a filter.
    - Wheel or ◀ ▶ moves through yesterday, today and tomorrow. Tomorrow shows planned items only.
    - **The compact dial is also the mobile pattern.**
- **Right column (R1 Ops), in order:**
  1. Running now
  2. Needs you (max 3, with "see all")
  3. Memory gauges for the Mac and 419c (free memory, floor tick at 24 GB on 419c, red below the floor)
  4. Plan usage against limits
  5. Health chips (Mac awake, 419c memory, tunnel, gate, backup)
- No dock on Home.
- **Branch labels (locked):** two lines on every label, "Status + number".
  - Line 1 is the name: CLAUDE, KIMI, GEMINI, QWEN · ALIBABA, MAC, 419c, or the model with its size (e.g. "Qwen 3.8 · 27B").
  - Line 2 is the state word plus one number (e.g. "running · 38% window", "waiting · 3/50 asks", "3 loaded · 29.8 GB free").
  - The job and other details show on hover.
- **Labels place themselves:**
  - Each label tries 32 spots around its anchor, outward from the core first, and takes the first spot that touches no branch, icon, the nucleus or another label.
  - Placement is measured after the fonts load.
  - Text has a dark halo so it stays readable over the glow.
  - Checked in the mockup: all 11 labels have 0 overlaps.
- **Status ticker** (replaces the "All systems up" sentence):
  - A strip across the top that revolves right → left (the ticker convention; owner 18 Nov) and pauses on hover.
  - Each item has a colour light and a tag:

    | Tag | Colour | Example |
    |---|---|---|
    | Overall | Green | 5/5 health |
    | Needs you | Magenta | Count, and the oldest waiting time |
    | Running | Tool colour, pulsing | Elapsed time, or a progress bar such as 7/12 |
    | Waiting | Amber | Alibaba paste |
    | Done | Cyan | Last 3 results |
    | Failed | Red | — |
    | Next | Violet | Upcoming planned items |
  - Updated live: finished jobs move from running to done.
  - The clock sits beside the ticker.
- **Top-right "N need you" badge, replacing the "⌘K search" button:**
  - Hovering it opens an action table with these columns: select, what, from, waiting, action.
  - Quick yes/no items (approve, decline, later) are handled right there.
  - Work items (↗ Rate, ↗ Fix) open in the Workspace.
  - Tick several items, then "Work on N selected in Workspace →" opens them all there.
  - Clicking the badge (or pressing I) opens the full Inbox drawer.
  - ⌘K search stays as a keyboard shortcut only.
- **Both side columns end level:** the activity list and the Health panel stretch to fill the page height, so no blank space is left below them.

## Workspace structure (decided 19 Nov)
- **Three workspace types:**
  - **Chat:** standalone, fixed format.
  - **Project:** fixed format.
  - **Product:** a template made of modules, one per product.
- **Moving up:**
  - Chat → project (new or existing).
  - Chat or project → product. A chat sent to a product always lands inside a project there.
- **Every tool window is a live terminal** (the real Claude Code, Qwen Code, Gemini CLI or Kimi Code). Each window has a Terminal ↔ Clean switch.
  - Local models get a chat panel instead.
  - Terminal routes are loopback-only: never reachable through the 419c gate or tunnel.

## Side rail (FINAL 19 Nov; mockup: docs/superpowers/specs/mockups/new-chat-final.html)
- **One tree on the left of every Chat, Project and Product screen**, with three sections:
  - **✎ Chats:** standalone chats, last 5 plus "See more".
  - **▦ Projects:** standalone projects, each opening to show its tasks.
  - **◆ Products:** each product opening to show its projects, then their tasks.
- "+ New chat", "+ New project" and search sit at the top. ▶ marks anything running.

## New chat (FINAL 19 Nov; same mockup)
- **Disjoint from projects and products:** a new chat is always standalone.
- **Launcher: L3 Mondrian.**
  - Each AI is a block: cloud on top, local below.
  - A picked block fills with its tool colour and shows its role.
  - Unavailable AIs are greyed out with the reason.
  - The white centre block shows the run type; click it to change.
  - YUGA models are never offered.
- **Step rail: R2a, a Mondrian column whose current tile grows** and whose other tiles shrink to a one-line summary. Three steps:
  1. **Compose:** pick AIs and the run type.
  2. **Roles & extras:** For/Against/Judge with swap; the judge is you or an AI; rounds; save as template.
  3. **Ask & start.**
  - "Skip to ask" is always available.
- **Run types:**

  | Type | AIs |
  |---|---|
  | Single | 1 |
  | Duel | 2 |
  | Debate | 2–3, with a judge |
  | Ask all | 3–5 |
  | Recipe | a chain of 2–4 |

  Types that don't fit the number picked are greyed out with the reason.
- **Any slot can be cloud (☁) or local (⌂).** Quick picks: Cloud vs local, Local only, Cloud only, All available.
- **"You'll run" line** under every setup. It shows:
  - the run type, who takes which role, and the number of rounds;
  - the tools;
  - for cloud models: tokens and Alibaba asks (a sample estimate);
  - for local models: the 419c memory and quiet-hours check;
  - any warnings.
- **Chat toolbelt is fixed:** reading files and search.

## Moving chats and projects (FINAL 19 Nov; same mockup)
- **M1:** a "↗ Move to…" button in the chat header. A project's header has "◆ Add to product…".
- **M2:** drag a chat or project in the side rail.
  - Valid drop spots get a pink outline, and a "new project" drop zone appears.
  - A project can only be dropped onto a product.
- **Both open the same dialog,** with three choices: New project, Existing project, or Product (new project inside it, or an existing one).
  - The dialog shows "what you'll get" and "what changes".
  - While it is open, a pink "will land here" line in the side rail shows the exact spot.
  - A product's rules must be ticked before moving into it, or into a project that belongs to it.
- **After the move:**
  - The side rail updates: the item sits in its new home with a "moved" tag.
  - A banner in the chat offers Undo for 10 minutes.
  - Nothing is deleted.

## Existing chat (FINAL; mockup: docs/superpowers/specs/mockups/existing-chat-final.html)
- **Run panel:** E2 growing cards that shrink to the E4 slim strip.
- **Changing a run:** the old run row is replaced by a hover "Change this run" window: a large Mondrian plus the R2a rail (Compose / Roles / Apply).
- **View per run type:**
  - Single → Notebook (kept answers ★).
  - Duel → Lanes.
  - Debate and Ask all → Mondrian blocks.
  - Recipe → set for each recipe.
- **Terminal placement (paste-only AIs such as Alibaba):**
  - Single: inline, in the answer cell.
  - Duel: inline, in Alibaba's lane (newest turn card only).
  - Debate and Ask all: fixed tile. Tiles never resize; the current round is drawn taller so the terminal stays readable.
  - Recipe: chosen when the recipe is set up. Claude suggests a placement from the recipe's structure; the owner accepts or changes it.
- **Recipe setup must fill a "Chat view" section before Save:** one turn is, default view, other views on offer, result shown as, terminal placement.
- **Sessions:** one session per paste-only AI per chat, continuing across entries, rounds and questions. Older entries keep the captured answer and a "⌨ turn N" link back into the session.
- **Paste flow:**
  1. NexusHub builds the prompt (question + run-type rules + what the other AIs said).
  2. The prompt shows in the AI's own spot.
  3. "⤓ Paste" types it into Qwen Code's input line, in the terminal in that spot. It is not sent.
  4. The owner presses Enter. Always.
  5. The answer is captured back into the spot, and the terminal folds away.
- **Editing:**
  - Before paste: "✎ Edit" (this turn only; "↺ Reset" restores the original).
  - After paste, before Enter: edit in the terminal line, or "↺ re-paste".
  - After the answer: "✎ Fix capture" or "↻ Redo".
- **Fallback:** "⧉ Copy" for pasting into the owner's own terminal.

## New project (FINAL; mockup: docs/superpowers/specs/mockups/new-project-final.html)
- **Opened from:** "＋" next to PROJECTS in the side rail, Home, or "↗ Move to… → New project" on a chat (the chat becomes thread 1).
- **Linked Mondrian board (P2), five blocks in order:** 1 Brief → 2 Team → 3 Toolbelt → 4 Space & rules → 5 Start.
  - Linked by arrows; "Next ▸" follows the links, "◂" goes back, and any block can be clicked.
  - The current block grows to fit its editor; the others shrink to a summary. Colours: white = current, cyan = done, amber = partly done.
- **Brief:** name *, goal *, done looks like, deadline (optional). Every chat in the project gets it as background.
- **Team:** default AIs (cloud and/or local) and default run type for new chats, plus machines (Mac, 419c with floor and quiet hours). Each chat can override.
- **Toolbelt, two modes:**
  - **Everything on, called when needed (default for new projects):** every approved Library item is available; AIs see a short menu and load an item only when needed. "Ask me" items still pause; "Off" items stay off; per-project exceptions are allowed.
  - **Pick for this project:** only ticked items are plugged in.
- **Space & rules:** folder *, starting files, always-on rules (locked), project rules.
- **Start:** review, then "Create project ▸" opens thread 1 with the launcher prefilled.

## Existing project (FINAL, to refine during use and migration; mockup: docs/superpowers/specs/mockups/existing-project-walkthrough.html)
- **A project is a folder of chats ("threads") with a home page.** Only four places: side rail ⇄ setup board (once) ⇄ project home ⇄ a thread.
- **Project home:** the setup board comes alive as five blocks (Progress · Threads · History · Workspace · Toolbelt & rules). Click a block and it grows.
- **A thread is the normal Existing chat screen,** with three extras:
  - the path at the top ("◂ Project › Thread");
  - the project brief sent as background;
  - a 📁 button that slides the workspace window (project folder files plus terminals working in it) in on the right.
- **History:** every run, ◆ decision, file change, tool call and skill use, filterable and linked back to its moment. ★ decisions tick off Progress.
- **How threads are born:**
  1. **Planning session (thread 0):** offered at Create ("Start with a planning session", on by default). An Ask all run proposes thread cards (goal, run type, team, depends-on); the owner keeps, edits or drops each, then clicks "Add to project". "↻ Re-plan" works any time.
  2. **"＋ New thread"** for unplanned work.
  3. **"⤴ Spin off"** from any message, linked back to it.
  4. **A chat moved in** via "↗ Move to…".
- **Planned threads** show in order with "needs" arrows; the next ready one offers "▶ Start", which opens the New chat launcher filled in from the card.

## Product template (FINAL; mockup: docs/superpowers/specs/mockups/product-template.html)
- **A product workspace is the product's control room.** It shows:
  - what NexusHub serves the product;
  - how that is going;
  - what the product has asked for;
  - the projects done for it.
- **Products:** Manifold, Greyspace, CineForge, SIDESHOW. YUGA is never shown.
- **Each product has its own template:** modules and their placement, plus its AIs, toolbelt, recipes and rules. Changing a template changes only that product; old versions are kept for undo.
- **Core modules (in every product; can be moved, not removed):**
  - Overview
  - Use cases served
  - Live calls & health
  - Projects
  - Rules & toolbelt
  - History
- **Optional modules:** Exams & scores, Requests from the product, Code (opens the product's own session only), Machines & tenancy, Service keys, Pipeline, Gallery, Recipes. New modules can come from the Creator Lab.
- **Editing: PT2 free Mondrian grid.** Drag modules onto a 12-column grid; they snap to grid lines and resize from the corner.
  - **The owner places each use case** as its own tile (or groups them) wherever they want.
  - No automatic layout: Claude does not draft it.
- **Clicking a module grows it;** the others shrink to a side column.
- **Code is never changed from NexusHub.** The Code module opens the product's own session.
- **Service keys** are minted by the owner, stored hashed, and never shown.
- **Making a product (linked steps):**
  1. Name & purpose
  2. Use cases (written to the registry, with model and fallback)
  3. Template (PT2 grid)
  4. Toolbelt, recipes & rules (inherited by projects inside)
  5. Keys & create
  - Started from "Formalize as product" on a project, or ＋ next to PRODUCTS.
  - A formalized project becomes the product's first project.

## Instruction guide on every page (owner rule)
- **Every NexusHub page has a "? Guide" button.** It plays a step-by-step walkthrough of that page's functions, in the order you would use them.
- **Same format as the project walkthrough mockup:**
  - a "📍 you are here" map;
  - one step per screen;
  - a pink outline on the thing to click;
  - "YOU DO / THEN YOU SEE";
  - ◀ ▶ and arrow keys.
- **Built from the page's real controls.** When a page changes, its guide is updated in the same change; a guide step pointing at a missing control is a bug.

## Toolbelt Library (FINAL; mockup: docs/superpowers/specs/mockups/toolbelt-library.html)
- **Lives in Settings → Toolbelt Library,** with four screens: Library · Inbox · Scouting · Creator Lab.
- **Scouting (cloud models on a schedule):**
  - Claude weekly, Gemini weekly, Alibaba monthly (paste-only, so the owner presses Enter), Kimi off while local-only.
  - A local model on 419c deduplicates and summarises after each run.
  - A monthly deep sweep runs all scouts together.
  - Scouts use their own subscriptions, never pay-as-you-go keys.
- **Trusted sources per provider:** a list per provider (Anthropic, Google, Alibaba, Moonshot) plus shared sources. Each source is tagged trusted (normal checks) or known (extra checks); anything else gets the strictest checks. The starting list is the owner's to edit, and adding a source needs the owner's OK.
- **Scout level E2:** finds are installed and tested in a sandbox, then wait in the Inbox for the owner.
- **Inbox:** every find or Lab creation arrives with its sandbox results. Actions: Approve / Decline / Later / To Lab. Approved items start as "Ask me" and can move up to Auto after clean use. Unused or failing items are retired to Trash with the owner's OK.
- **Creator Lab (NexusHub's own workshop):**
  - Four experiment types: Combine, Synthesize, Adapt, Improve.
  - Stages: Idea → Build → Test → Review → Ready for you, which lands in the Inbox.
  - Roles: Claude builds; Gemini reviews; Alibaba gives a second opinion (as a paste turn); local models write tests and run them repeatedly.
  - Ideas come from tool-log gaps, repeated steps, owner requests and scout finds.
  - Self-written skills are versioned, improved from feedback, and can be rolled back.
- **Guards that never switch off:** sandbox only (no keys, no project files, no account access, no 419c for unvetted items); nothing new joins without the owner's OK; new items start as "Ask me"; always-on rules apply; every change is logged and can be undone; the Lab keeps the 419c 24 GB floor and quiet hours.

## Models (FINAL layout; mockup: docs/superpowers/specs/mockups/models-machines-settings-recipes.html)
- **Two views on one page, switched at the top:**
  - **▦ Wall (MO2):** cloud tools on top, local models below. Click a model and it grows to show what it serves (main and backup), exam scores with their source, speed, and actions: Try in a chat, Run exams, Compare, Retire.
  - **⊞ Use-case map (MO3):** use cases × models, main and backup, from the live registry. Change who serves what in place, with Confirm.
- Dropped: the plain table (MO1) and lifecycle lanes (MO4). Candidate → live gates stay as buttons in a model's detail.
- YUGA models are hidden and never offered. Unmeasured values show "—".
- **Features (FINAL 19 Nov, owner confirmed all):**
  - MUST: change who serves each use case (Confirm); YUGA hidden and locked; every score shows its source, "—" if unmeasured; download a model asks per model; ▶ Run exams on a model; Promote / retire with the owner's OK at each gate; alert in the Studio when a main model is down and its backup takes over; ? Guide.
  - SHOULD: 💬 Try in a chat; ⇄ Compare two models; speed per model, measured live.
  - LATER: cost/benefit notes per cloud trial.
  - Already in the backend: exams per use case, model register, backup routing, fleet load, phone alert on outage. New: map editing, download flow, promote/retire gates, in-Studio takeover alert, compare, per-model speed.

## Machines (FINAL layout MX3; same mockup)
- **Cards + shared schedule + live console** (combines MA1 cards, MA3 schedule, MA4 live numbers):
  - Top: one card per machine (419c, MacBook) with a memory bar (loaded models, free, hatched 24 GB floor) and actions: Load / unload, Book a window, Why slow?
  - Below: both machines' 24-hour schedules stacked to compare: quiet hours (419c 04:30–07:45 and 18:10–18:45 UAE), scouts, Lab, booked windows, a now-line.
  - Right: live console (calls per minute, queue, swaps, response times, errors, CI runner), switch 419c / Mac, plus alerts. "—" until measured.
- Book a window checks quiet hours, the floor and bookings, then asks the owner to confirm.
- **Features (FINAL 19 Nov, owner confirmed all):**
  - MUST: machine cards with memory bar (loaded, free, 24 GB floor); load / unload with Confirm, refused below the floor; online/offline + phone alert after 15 min; live console (calls/min, response times, errors, "—" if unmeasured); shared 24 h schedule (quiet hours, scouts, Lab, bookings, now-line); Book a window (checks quiet hours, floor, clashes, then Confirm); ? Guide.
  - SHOULD: Why slow? in plain words; ping / refresh / speed test; free GPU memory (Confirm); CI runner status; last backup time; temperature and power (419c: nvidia-smi + /sys/class/thermal, native, no installs; Mac shows "—", needs sudo).
  - LATER: add a new machine.
  - Already in the backend: fleet load, system monitor, unload, Tailscale ping/refresh/benchmark/purge-vram, live metrics, phone alert, last backup. New: schedule view, booking, floor check on load, Why slow?, CI runner status, temperature/power.

## Settings (FINAL layout; same mockup)
- **Base: list on the left, panel on the right (SE1).** Guardrails first; locked rules are shown, never switched off here.
- **Style switch in Settings › Appearance, both kept:** search on/off (type, then jump; also ⌘K) and the panel as rows or as Mondrian blocks.
- Every change goes into the change log with undo.
- **Features (FINAL 19 Nov, owner confirmed all):**
  - MUST: 🔒 Guardrails (shown, never switchable here); 🔑 Keys (file exists / readable / last changed, values never shown, no paste box); 🎛 Owner switches shown; change log with undo; 👤 Access (admin token stored hashed); 🎨 Appearance (search on/off, rows or Mondrian, motion, density); ❓ Guides (replay any page's ? Guide, also the POC test checklist); 🔔 Notifications (Inbox and phone, alert quiet hours; phone channel address hidden like a key).
  - SHOULD: 🗑 Trash & backups (view, restore, last backup); flip an owner switch with Confirm + log entry; ⏱ Schedules (same data as Machines); 🧰 Toolbelt Library settings; old-key reminder (90+ days); ℹ About.
  - LATER: export / import settings.

## Recipe studio (FINAL; same mockup)
- **What it is:** where recipes (reusable multi-AI workflows, the "Recipe" run type) are made. Not product templates.
- **Place:** ⧉ Recipes in the side rail. The recipe list has "＋ New" next to its title.
- **Build it one way (either / or):** ✦ Describe (Claude drafts), ▤ Stages (linked stage blocks) or ◇ Canvas (blocks and arrows, for splits, branches and loops). It is the same recipe underneath, so the chips on top can still switch views later.
- **Builder journey:** open Recipes → ＋ New → pick one way → fill the Chat view section (Claude suggests the terminal placement) → Save draft.
- **Validation journey:** ✓ Check (structure, guardrails, AIs, memory; ✗ must be fixed, ⚠ is information; "fix ▸" jumps to the spot) → ▶ Test run in a sandbox (no product data, paper money only, pauses for paste steps) → judge at the Decide stage (★ unlocks Publish) → Publish with Confirm (shows in New chat → Recipe list; old runs keep their version) → a "⚠ needs re-check" badge appears when a model or tool the recipe uses changes.
- **Canvas:**
  - Palette: AI step, You (judge), Side by side, Merge, Decision, Tool step, Note.
  - Typed arrows: hands on, challenges, agrees in part, merges; send back (loop) needs a max number of rounds, then goes on anyway.
  - Decision rules are written in plain words; Claude checks they are clear.
  - Click a block to edit it on the right: AI, role, gets, hands on, tools, time limit.
  - Live red dots with a one-click fix; ▶ Preview path shows run order without calling any AI.
  - Tidy, zoom / fit, mini-map, undo / redo, duplicate; ✦ Ask Claude makes a change you keep or undo. View only on a phone.
  - Shows in Stages as side-by-side blocks, a fork block and "↺ back to N, max R".
- Dropped: RC4 "save a run as a recipe" (not picked).
- **Features (FINAL 19 Nov, owner confirmed all):**
  - MUST: ＋ New built one way (Describe / Stages / Canvas); save draft, edit, versions (old runs keep theirs); Chat view section with Claude's terminal suggestion; ✓ Check with fix ▸; ▶ Test run in a sandbox (no product data, paper money, pauses for paste steps); ★ rating at Decide unlocks Publish; Publish with Confirm → New chat → Recipe; loops need a max number of rounds; "⚠ needs re-check" badge; Canvas basics (palette, typed arrows, block editor, red dots with fix); ? Guide.
  - SHOULD: Canvas extras (tidy, mini-map, undo / redo, duplicate, ✦ Ask Claude); ▶ Preview path; run history per recipe (cost "—" until measured); copy a recipe as a start; retire to Trash.
  - LATER: export / share.
  - Already in the backend: templates with versions, generate-from-prompt, workflow run / pause / respond / rating / stream / promote-to-template. New: Canvas, Check, sandbox walls, publish gate, re-check badge, loop limits.

## Adding new rules, features and components later (owner question, 19 Nov)
- **One list per kind, and the screens read that list.** Nothing is typed into a screen by hand:
  - Guardrails: one file (`shared/guardrails.ts`). Each entry has plain words, where it is enforced in code, and the test that proves it.
  - Owner switches, Settings panels, Toolbelt tools, recipe blocks and Models/Machines actions: same pattern, one list each.
- **A new guardrail, step by step:**
  1. The owner says it in chat.
  2. It gets one new entry, its code check and its test, all in one PR.
  3. CI fails if any entry has no check or no test ("no rule without a guard").
  4. After merge it appears in Settings › Guardrails, the change log, and the ? Guide / POC checklist automatically.
- **Removing or weakening a guardrail:** only on the owner's word in chat, through a PR. Never from a screen.
- **A new feature:** first it is added to its page's lineup in this spec (MUST / SHOULD / LATER, backend yes / new), with a ? Guide step and a POC test row. Then it is built.
- **A new component:** built only from the shared components (`web/src/components/ui`) and plain words from `words.ts`, so it matches the style without a redesign.

## Manual testing in the POC period (owner rule)
- When the POC period starts, the owner manually tests **every feature and every user journey on every page** (Home, Workspace, Products, Models, Machines, Settings, Recipe studio, then mobile).
- Each page's "? Guide" walkthrough doubles as its test script: each step is checked as pass / fail with a note.
- A page is not signed off until its journeys pass. Failures are fixed and retested.
- Besides the guided steps, the owner also does impromptu checks: every other button, and moving between tabs and pages (owner, 19 Nov).
- **Guide mockups (also the test scripts):**
  - Models: `docs/superpowers/specs/mockups/models-guide.html`, 18 steps (first draft of final, 19 Nov).
  - Machines: `docs/superpowers/specs/mockups/machines-guide.html`, 17 steps (good draft, 19 Nov).
  - Recipe studio: `docs/superpowers/specs/mockups/recipe-studio-guide.html`, 24 steps: build (Describe path), check, sandbox test, judge, publish, re-check badge, ⋯ menu, then Canvas (good draft, 19 Nov).
  - Settings: `docs/superpowers/specs/mockups/settings-guide.html`, 21 steps: guardrails (enforced-by + test, no switch), keys (no values, no paste box), access, owner switches with Confirm, change log with Undo, notifications, schedules, Toolbelt, Trash restore, guide replay, appearance switch, search (draft).
  - Each step: YOU DO / THEN YOU SEE, a pink outline on the click, a POC test line with ✓ Pass / ✗ Fail / note.

## Next
- Workspace pages, in order:
  1. ~~Existing standalone chat~~ (final)
  2. ~~New project (initiation, including the toolbelt)~~ (final)
  3. ~~Existing project (history and workspace window)~~ (final)
  4. ~~Toolbelt Library~~ (final, done early)
- ~~Product template~~ (final).
- ~~Models, Machines, Settings, Recipe studio layouts~~ (final). Next: feature lineups, one page at a time: ~~Models~~ → ~~Machines~~ → ~~Recipe studio~~ → ~~Settings~~ (final). Next: ? Guide walkthroughs (also the POC test scripts): ~~Models~~ (first draft of final) → ~~Machines~~ (good draft) → ~~Recipe studio~~ (good draft) → Settings (draft), then Mobile.
- Then mobile, reusing the compact patterns.
