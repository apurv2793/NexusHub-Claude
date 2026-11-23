# Multi-model runs: page-by-page plan (every analysis point, on the pages we already have)

**What this is:** the owner asked (24 Nov) to take every point raised in the analyses and show, page by page on the
Studio v2 pages that already exist, how the design and the solution handle it, together with the backend setup.
**Starting point for each page:** the requirement rows in `docs/REQUIREMENTS-TRACE-2026-11-23.md` Appendix A (247 rows),
the live build (dadcf82) and PR 183 (steps 0 and 1, CI green, waiting for the merge word).
**Sources of the points:** Fable review 1 (23 Nov), Fable review 2 (24 Nov), Claude's own findings (R-1 to R-6, B-1 to
B-8), the avenues A-1 to A-15. Each point has one ID in §1 and appears on the page(s) and backend parts that own it.
**Steps** refer to `2026-11-24-solution-plan-v3.md` §4 (0 ✓, 1 ✓, 1b, 2, 3, 4, 5, 6a, 6b, 7).

---

## 1. Register of analysis points

| ID | Point (short) | Source | Owner (page / backend) | Step | Status |
|---|---|---|---|---|---|
| AP-01 | Owner is the scheduler; 6 actions per paste turn | F1, B-4 | Existing chat · runner | 1 | **Built** (start command carries prompt, pointer, auto pick-up) |
| AP-02 | Run stops when the tab closes | F1, B-5 | Existing chat · runner | 4 | Planned |
| AP-03 | Runs and terminals lost on restart; resume undefined | F1, F2 | runner · Existing chat | 4 | Defined (plan v3 §1); to build |
| AP-04 | Long prompt loses its start (brief, rules) | F1, R-1, B-1 | `shared/prompts.ts` | 0 | **Built** |
| AP-05 | Blunt 500/700/1,500-character cuts | F1 | `shared/prompts.ts` | 0 / 5 | Built (share of room); digests in 5 |
| AP-06 | No local-only check for Manifold chats | F1, R-2, B-2 | Launcher · Products · server | 0 | **Built** |
| AP-07 | Seats share one folder; answers not independent | F1, R-3, B-3 | runs service · terminals | 2 | Planned |
| AP-08 | Paste flattened to one line | F1, R-4 | terminals | 1 | **Built** (pointer + prompt file) |
| AP-09 | One JSON file, two writers | F1, R-5 | runs service | 2 | Planned |
| AP-10 | Claude / Kimi headless terms unrecorded | F1, R-6 | Settings · `docs/TERMS-NOTES.md` | 0 | **Built** (Kimi marked "owner to confirm", D-5) |
| AP-11 | Recipe run type not driven by Recipe studio | F1 | Recipes · Launcher · runner | 6b | Planned (L) |
| AP-12 | Three hand-off folder conventions | F1 | runs service · desk | 2 | Planned |
| AP-13 | Two orchestration engines | F1 | backend | — | **Decided D-1**: Workspace chats own runs; old engine frozen, functions borrowed |
| AP-14 | No tokens reach the chat | F1, B-6 | Existing chat · Home · metering | 1 / 3 | Local built; Claude, Qwen in 3 |
| AP-15 | Memory turns to folklore | F1, F2 | Settings memory page · memory service | 7 | Rules defined (approve, source, fingerprint / 60-day age) |
| AP-16 | Token value = quota windows, not money | F1 | Home · Launcher | 3 / 5 | "NexusHub's share" only |
| AP-17 | Trimming makes debates shallow | F1 | digests · Recipes context rule | 5 | Measured on fixed exam questions |
| AP-18 | Privacy tier undefined | F2 | everywhere | 0 | **Defined and built** |
| AP-19 | "Seat" defined two ways; same-tool seats collide | F2 | Launcher · terminals · runs | 2 | Defined (seat = slot); to build |
| AP-20 | Pointer typed into a bare shell | F2 | terminals | 1 | **Built** (`toolRunning`) |
| AP-21 | Capture: half-written, empty, wrong name, timeout | F2 | terminals · Existing chat | 1 / 2 | Stable-file + 15-min hint built; wrong-name fallback in 2 |
| AP-22 | 2 s vs 5 s contradiction | F2 | tests | 1 | Fixed: 1.5 s stability, 3 s polling |
| AP-23 | 38-action baseline inflated | F2 | doc | — | Corrected to ~30 |
| AP-24 | Approvals per turn never counted on real tools | F2 | step 1b | 1b | **Owner test** |
| AP-25 | No concurrency rule per machine | F2 | runner · Machines | 4 | One local turn per machine; others park |
| AP-26 | Guards: park or refuse? | F2 | runner · Existing chat | 4 | Defined: quiet hours / floor park; tier / Kimi refuse |
| AP-27 | Stop for paste tools = NexusHub driving the tool | F2 | Existing chat | 4 | **D-6 owner decision** |
| AP-28 | Manifest per chat, but setup changes per question | F2 | runs service | 2 | `run.json` per-question setup |
| AP-29 | Cloud model fingerprint invisible | F2 | memory | 7 | 60-day age limit for cloud lessons |
| AP-30 | Rating unit missing | F2 | Existing chat · Projects | 6a | Run rating 1–5 ★ |
| AP-31 | Curves a second truth | F2 | memory | 7 | Rebuilt from meta |
| AP-32 | Migration, backup, retention unplanned | F2 | runs service · Settings Trash | 2 | Migration script; 180-day Trash on Confirm |
| AP-33 | Per-seat size limits unstated | F2 | `shared/prompts.ts` | 6a | 4,000 local / 8,000 CLI / 9,000 paste |
| AP-34 | `{lessons}` blank while D-4 open | F2 | prompts | 6a / 7 | Blank only after D-4 |
| AP-35 | Unknown / re-filled blanks | F2 | prompts | 6a | Fill once; unknown refused |
| AP-36 | Prompt injection through answers | F2 | prompts | 0 | **Built** (quoted as data) |
| AP-37 | Review / steer states missing | F2 | Existing chat · runner | 6a | `review` state; steer box |
| AP-38 | Score scale clash (1–5 vs 0–100) | F2 | judge · Existing chat | 6a | 0–100, sign-off 70 |
| AP-39 | Claude JSON mode loses live text | F2 | cliTools | 3 | Streaming JSON |
| AP-40 | Qwen tokens "by time" fragile | F2 | metering | 3 | Labelled "attributed by time" |
| AP-41 | Early stop has no signal | F2 | prompts · runner | 5 | Debaters end with a fixed POSITION line |
| AP-42 | "Send only what is new" vs fresh sessions | F2 | runner | 5 | Per-seat "session is fresh" flag |
| AP-43 | ★ ratings too few to measure | F2 | tests | 5 | Fixed exam questions side by side |
| AP-44 | Quota window invisible to NexusHub | F2 | Home · Launcher | 3 | "NexusHub's share" / "—" |
| AP-45 | Each `claude -p` loads global setup | F2 | cliTools | 3 | Check a minimal mode |
| AP-46 | Digests via `brainComplete` reach Kimi | F2 | digests | 5 | `localComplete` only |
| AP-47 | ACP for Antigravity is a no | F2 | terms | — | Recorded |
| AP-48 | Claude via Antigravity is quota arbitrage | F2 | Existing chat · terms | 0 | Terms note; answer says "via Antigravity" (step 2 meta) |
| AP-49 | Kimi `-S` unverified | F2 | A-8 | 3 | Test before use |
| AP-50 | Old engine fold too big | F2 | backend | — | Frozen; borrow functions |
| AP-51 | Inbox dependency for alerts | F2 | Home · phone alert | 4 | Use strip + phone alert; batched, no text |
| AP-52 | Start command can carry the first prompt | F2 | terminals | 1 | **Built** |
| AP-53 | Missing tests (injection, competition, corruption, migration, alert text, double quota, same-tool seats) | F2 | tests | 0–4 | Injection built; others per step |
| AP-54 | Paste-tool stand-in for SIT | F2 | tests · SIT | 1b | To build |
| AP-55 | Deploy while runs in flight | F2 | ops | 4 | Drain Claude / Kimi; park paste turns |
| AP-56 | Guides must follow the new flow | F2 | Guides | each step | Workspace guide rewritten per step |
| AP-57 | Terms drift | F2 | Settings terms page | 0 | Notes file built; page in 6a |
| AP-58 | Scope creep (6b, 7) | F2 | plan | — | Gated behind 2–5 |
| AP-59 | Real tools never tested with a pointer | F2 | step 1b | 1b | **Owner test** |
| AP-60 | Inkling-style new models need exams before joining | A-13 | Models | now | Running (§3.8) |

---

## 2. Backend setup (applies to every page)

| Part | Today (after PR 183) | Target | Points | Step |
|---|---|---|---|---|
| **Prompts** `shared/prompts.ts` | One builder; brief never cut; answers quoted as data | Templates with blanks; per-seat limits; fill once; POSITION line for debaters; score 0–100 for judges | AP-04, 05, 33–36, 38, 41 | 0 ✓ / 5 / 6a |
| **Privacy tier** `workspace.ts`, `cli.ts` | Local-only for Manifold; refused at create, move, run, terminal | Also enforced in the runner and in digests; shown on every chat | AP-06, 18 | 0 ✓ / 4 |
| **Executors** `cliTools.ts`, `terminals.ts`, `/models/try` | Claude / Kimi `-p`; Qwen / Antigravity owner-driven (start-with-prompt, pointer, stable pick-up); local | Per-seat folders and terminals; Claude streaming JSON; minimal headless mode | AP-07, 19, 20, 21, 39, 45, 52 | 1 ✓ / 2 / 3 |
| **Runs service** (new `runs.ts`) | — | `data/runs/<chat>/run.json` (schema v1, per-question setup), seat folders, meta, migration, desk folded in, the only writer | AP-07, 09, 12, 28, 32 | 2 |
| **Runner** (new `runner.ts`) | Browser `run()` | Server state machine; resume rules; park / refuse; one local turn per machine; live updates via `sse.ts`; drain on deploy | AP-02, 03, 25, 26, 37, 42, 55 | 4 |
| **Metering** | Local output tokens | Claude streaming usage; Qwen attributed by time; Kimi / Antigravity "—"; NexusHub's share | AP-14, 16, 39, 40, 44 | 3 |
| **Digests** (new) | — | `localComplete` only; labelled | AP-17, 46 | 5 |
| **Memory** (new) | — | Approved lessons; fingerprint / 60-day expiry; curves from meta | AP-15, 29, 31, 34 | 7 |
| **Old engine** | Separate | Frozen; `refereeCheck`, `layaYesNo`, anti-loop rules borrowed | AP-13, 50 | 5 |
| **Alerts** | Phone alert for machines | "Your turn" alerts, batched, no text, "at the Mac" | AP-51 | 4 |
| **Tests / SIT** | Stand-in CLIs for Claude / Kimi; stability script | Paste-tool stand-in; server-driven stability; missing tests list | AP-53, 54 | 1b–4 |
| **Ops** | deploy.sh asks the owner; merge.sh checks CI | Drain / park runs on deploy; SIT copy of `data/runs` | AP-55 | 4 |

---

## 3. Page by page

Format per page: **Today** (what the page already does, from Appendix A) → **Points** → **Changes** (screen) →
**Backend** → **Test** → **Step**.

### 3.1 Frame / shell (side rail, banners, every page)
- **Today:** icon rail, SIT banner, ? Guide on every page, Inbox drawer, unmeasured "—" (SHELL-01…27).
- **Points:** AP-02 (runs keep going), AP-51 (your-turn alerts), AP-56 (guides).
- **Changes:** a small **"Your turn · N"** badge on the Workspace rail icon when a paste turn waits; clicking it opens that chat's strip.
- **Backend:** runner publishes waiting turns. **Test:** badge count equals waiting turns (e2e). **Step:** 4.

### 3.2 Home
- **Today:** Living Core (cloud branches above, local below), day dial, Running now / Needs you / Memory / Usage, health chips, ticker (HOME-01…36).
- **Points:** AP-14, 16, 44 (usage meter), AP-51 (needs you), AP-25 (machines busy).
- **Changes:**
  - **Core branches:** Gemini branch becomes **"Gemini · Antigravity"** (owner-driven); Qwen and Antigravity branches show "waiting for you" when a turn is typed.
  - **Usage rows:** per tool "NexusHub's share today: N tokens" or "—"; no window bars that NexusHub can't see.
  - **Needs you:** "Qwen turn waiting (chat X)" items with "Open".
  - **Running now:** turns the runner is driving, with the seat and round.
- **Backend:** today service reads the runner and metering. **Test:** a waiting paste turn appears in Needs you; a tool without usage shows "—". **Step:** 3 / 4.

### 3.3 Workspace · New chat (launcher)
- **Today:** Mondrian blocks; model menus from each tool; Kimi switch; review / auto; 2–4 speaker debates; "You'll run" line (WS-08…20); PR 183: Manifold projects refuse cloud blocks at Start.
- **Points:** AP-06/18 (tier), AP-19 (same-tool seats), AP-24 (Enters owed), AP-44 (quota), AP-11 (Recipe run type), AP-60 (new local models listed only after exams).
- **Changes:**
  - **Tier line:** "Stays on your machines (Manifold)" or "Cloud allowed"; cloud blocks greyed with that reason in local-only projects (today it only refuses at Start).
  - **"You'll run" line:** "You will press Enter N times"; "Tokens: NexusHub's share only".
  - **＋ another seat** on a picked cloud block (e.g. Claude opus + Claude sonnet).
  - **Recipe run type** lists published recipes (step 6b).
- **Backend:** `run.json` per-question setup; seat ids. **Test:** two Claude seats with different models; tier greying in a Manifold project. **Step:** 2 / 6b.

### 3.4 Workspace · Existing chat
- **Today:** Notebook / Lanes / Mondrian / Stages views; Claude / Kimi send with live output, Stop, Redo; Qwen / Antigravity terminals; Ready check; review / auto chip; PR 183: "⤓ Type it in", Your-turn strip, auto pick-up, 15-min hint, local tokens (WS-26…34).
- **Points:** AP-01, 02, 03, 14, 21, 26, 27, 30, 37, 38, 41, 48, 56.
- **Changes:**
  - **Turn states shown in plain words:** "Waiting for Qwen to start (press Enter in its terminal)", "Typed, press Enter", "Waiting for Qwen to save its answer", "Parked: 419c quiet hours until 07:45", "Stays local: not sent".
  - **Token chip:** measured, "attributed by time" (Qwen), or "—"; "via Antigravity" where true.
  - **Review state:** "✎ Edit before the next speaker sees it"; "Edited by you · Show original".
  - **Steer box** between rounds; **summary / full** toggle per round with "Summary by <local model>".
  - **Judge:** score 0–100 with deciding points; a verdict form when you judge.
  - **Run rating** 1–5 ★ when you close a question.
  - **Confirm** on Stop and Redo (Redo spends quota); Stop for Qwen / Antigravity per D-6.
  - **📁 Run folder** panel: plain names ("Round 1 · For · prompt"), read-only.
  - **Resume banner** after a restart: "NexusHub restarted. Claude's turn was interrupted: ↻ Redo. Qwen: press Enter after starting it again."
- **Backend:** runner states; resume rules; meta per answer. **Test:** tab closed run continues; restart resume; no double quota; review state blocks the next speaker. **Step:** 2–6a.

### 3.5 Workspace · New project / Existing project
- **Today:** 5-block setup board (Brief, Team, Toolbelt, Space & rules, Start); project home with Progress, Threads, History, Workspace, Toolbelt & rules (WS-35…49).
- **Points:** AP-06 (tier set by product), AP-28, 30, 32 (history, rating, retention).
- **Changes:**
  - **Space & rules:** shows the tier ("Stays on your machines" when the project is in Manifold), locked.
  - **History block:** runs with type, date, run rating, tokens or "—", "Open files", "Compare two".
  - **Workspace block (📁, today "not built"):** the project's run folders.
  - **Brief** saved as `brief.md` and sent whole.
- **Backend:** runs service lists runs per project. **Test:** history lists runs; compare opens two side by side. **Step:** 2 / 6a.

### 3.6 Products
- **Today:** control room per product, modules, templates, service keys, live calls (PROD-01…19).
- **Points:** AP-06 / 18 (tier lives at product level).
- **Changes:** Manifold shows **"Stays on your machines: chats and projects here never use cloud AIs"** in its header; the Projects module marks local-only projects. A product setting to change the tier is **not** offered (owner rule).
- **Backend:** `LOCAL_ONLY_PRODUCTS`. **Test:** header shows the tier; moving a cloud chat in is refused (built). **Step:** 0 ✓ (server) / 2 (screen).

### 3.7 Recipes (Recipe studio)
- **Today:** Describe / Stages / Canvas; Check; Test run; ★ to publish; versions (REC-01…26).
- **Points:** AP-11 (recipes drive chats), AP-17 (context rule), AP-33–35 (prompt blanks), AP-06 (tier check), AP-38 (score scale).
- **Changes:**
  - **Per stage:** a prompt box with blanks as chips (`question`, `brief`, `previous`, `opponent's last point`, `summary`, `steer`); context rule (full / summary / none).
  - **Check:** "Uses cloud AIs, so it can't run in stays-local chats"; "Unknown blank {x}".
  - **Judge / review stages:** score 0–100, sign-off 70.
  - **Run history per recipe** with run ratings (REC-23).
- **Backend:** templates in `shared/prompts.ts`; recipe interpreter (6b). **Test:** a published recipe runs end to end as a chat. **Step:** 6a / 6b.

### 3.8 Models
- **Today:** Wall and Use-case map; exams with sources; promote / retire gates; Try in a chat; Compare (MOD-01…17).
- **Points:** AP-60 (new models proven by exams first), AP-48 (Antigravity's Claude / GPT models).
- **Changes:** the **Wall shows Inkling 2 Mini** (Mac, Ollama) as a candidate with its exam scores next to Laguna's; promoting it needs your OK at each gate (exists). Cloud tile for Gemini reads "Gemini · Antigravity (you drive it)".
- **Backend:** registry entry for `inkling-2-mini` (candidate) after the exams. **Test:** exam results show their source. **Step:** now (exams running).

### 3.9 Machines
- **Today:** machine cards with memory bar and 24 GB floor, Load / unload with Confirm, book a window, live console, schedule (MACH-01…16). The Mac floor now counts LM Studio (PR 180).
- **Points:** AP-25 (one local turn per machine), AP-26 (park on quiet hours / floor).
- **Changes:** card line **"Chat turns parked: N"** with the reason; the live console shows the runner's queue per machine.
- **Backend:** runner concurrency and park. **Test:** two chats on 419c: second parks until the first finishes. **Step:** 4.

### 3.10 Settings (and Toolbelt Library)
- **Today:** Guardrails (now includes `manifold-local-only` and `answers-are-data`), keys, switches, appearance, notifications, Trash & backups, schedules, guides (SET-01…19).
- **Points:** AP-10 / 57 (terms), AP-15 / 29 / 31 (memory), AP-32 (retention), AP-51 (alert wording).
- **Changes:**
  - **📜 Terms:** one dated line per tool, from `docs/TERMS-NOTES.md`, with "owner to confirm" lines highlighted (Kimi, D-5).
  - **🧠 Memory:** proposed lessons (Approve / Edit / Decline), approved lessons with source run and expiry, Expire with Confirm.
  - **🗑 Trash & backups:** "Run folders older than 180 days: move to Trash" with Confirm.
  - **🔔 Notifications:** "Your turn" alerts on / off; quiet hours apply; text never includes prompts or answers.
- **Backend:** memory service; retention job. **Test:** guardrail list shows the new rules (built); memory approval flow. **Step:** 0 ✓ / 6a / 7.

### 3.11 Guides
- **Today:** a ? Guide per page, played by `e2e-journeys` (122 steps).
- **Points:** AP-56.
- **Changes:** Workspace guide gains: tier line, "⤓ Type it in", Your-turn strip, waiting / parked states, run rating; each step doubles as a journey test, updated in the same PR as the feature.
- **Step:** every step.

---

## 4. Step 1b (being prepared)
1. Test copy switched to PR 183's build with the **real** CLIs (after the exams finish on it).
2. Two prepared chats: **Single · Qwen** and **Single · Gemini · Antigravity**, same short question.
3. You: open each, click **⤓ Type it in**, press **Enter** in the terminal, approve the save if asked. NexusHub counts and records: Enters, approvals, whether the answer file appeared, whether it was picked up by itself.
4. Second turn in the same chat: the pointer line instead of the start command.
5. Built alongside: the paste-tool stand-in (AP-54) so SIT and e2e can play whole debates without you.

## 5. Decisions open
D-3 Qwen session log · D-4 lessons into prompts · D-5 Kimi terms · D-6 Stop for paste tools · D-7 merge PR 183.
