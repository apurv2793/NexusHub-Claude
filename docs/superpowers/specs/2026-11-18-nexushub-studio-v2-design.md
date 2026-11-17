# NexusHub Studio v2: design decisions (piece 1, look, layout and pages)

Owner round-table sessions, 17–18 Nov 2026. Mockups are in `.superpowers/brainstorm/34054-1794944506/content/` (local only, not committed).

## Direction
- NexusHub becomes the owner's main workspace and reduces dependence on Claude chats.
- It is a layer over the four subscription CLIs plus the local models:
  - Claude Code
  - Kimi Code (K3 later)
  - Gemini CLI (not installed; needs the owner's OK to download)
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

## Next
- Page round tables: Workspace, Products, Models, Machines, Settings.
- Then mobile, reusing the compact patterns.
