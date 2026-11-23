# NexusHub — Requirements ↔ Build Trace, with test confirmation

> **Updated 23 Nov 2026, 23:15 UAE.** Live = main 5c90932 (PRs 178–181). Start with §0A for tonight's changes; §1 onward is the morning baseline.

**Date:** 23 Nov 2026 (UAE) · **Prepared by:** Claude (Opus 5.5), for parallel validation by other models
**Repo:** `apurv2793/NexusHub-Claude` (local: `~/Claude only/NexusHub`)

## 0. How to use this document (for validating models)

- **What is traced:** every requirement-like statement in the Studio v2 spec, the SIT/shell plan, the model-platform and services docs, the gap register, and the owner's standing rules. Each is mapped to the code that builds it (`file:line`), the test that checks it, and a status.
- **Three areas:** Appendix A = screens (247 rows), Appendix B = server/platform (159 rows), Appendix C = operations & safety rules (46 rows). Section 3 merges the gaps across all three, ranked.
- **Code baselines (git commits):**
  - `main` = **ff07ca2** — what the live app runs since today's deploy.
  - `sit-all-1123` = **d36426f** = main + open PR 178 (`394f1aa`, Mac memory / wider lanes / arrow hand) + open PR 179 (`9f8518d`, Alibaba trial removed). This is the build all tests in Section 1 ran against.
  - Rows saying "fixed in PR 178/179 (unmerged)" are fixed on `sit-all-1123`, not yet on `main`.
- **How to re-verify:** `bash scripts/check.sh` (lint + build + offline tests); start SIT with `bash scripts/sit.sh sit-all-1123 --fresh` (port 3400), then `node scripts/e2e-clicks.mjs http://127.0.0.1:3400 /,/chats,/products,/toolbelt,/models,/machines,/recipes,/settings` and `npx tsx scripts/e2e-journeys.ts http://127.0.0.1:3400`.
- **How to challenge a row:** open the cited `file:line`; if the code doesn't do what the row claims, the row is wrong. The appendix tables were written by three separate reviewer agents; Claude re-checked the rows marked ✔ in Section 3 directly in the code.

**Status words.**
- Screens and server: BUILT (code + a test) · BUILT-UNTESTED · PARTIAL · MISSING · PLACEHOLDER/STUB (stand-in, labelled) · CONTRADICTS (the build differs from the requirement) · OWNER-DECISION.
- Rules: ENFORCED (code, test or config blocks a breach) · PARTIAL · HABIT-ONLY (relies on discipline) · VIOLATED · N/A.

---


## 0A. Update — 23 Nov 2026, evening (read this first)

Everything below §0A is the morning baseline (main ff07ca2 + PR 178 + PR 179). This section records what changed
since, with the evidence a validating model can re-check.

### 0A.1 What shipped (all merged on the owner's word in chat, then deployed)
| PR | What | Owner's word | Live |
|---|---|---|---|
| 178 | Home: Mac memory lanes | "merge 178 and 179" | yes |
| 179 | Alibaba Model Studio trial removed (S-9) | "merge 178 and 179" | yes |
| 180 | Safety breaches S-1..S-8 fixed (§0A.2) | "fix the safety breaches as one PR" · "Merge and deploy when green" | yes (64453a7, 23 Nov 21:21 UAE) |
| 181 | CLI windows: Claude / Gemini / Kimi answer in chats; Qwen live terminal; review-or-auto prompts (§0A.3) | "go ahead and build it" · "merge 181 and deploy once the tests finish" | yes (5c90932, 23 Nov 23:10 UAE) |

Every deploy's approval is written to `data/deploy-approvals.log` (time, commit, the owner's words).

### 0A.2 Safety gaps from §3 — status now
| # | Was | Now | Code | Proven by |
|---|---|---|---|---|
| S-1 | YUGA models could be unloaded ("unload all", "Free GPU memory") | **FIXED.** Both skip YUGA's models (qwen3-koinon-t1, qwen3:30b-a3b); unloading or loading one by name is refused. One check: `isYugaModel()` | `server/modelRegistry.ts`, `server/routes/tailscale.ts`, `server/routes/machines.ts` | `tests/machines.test.ts` "unload all: YUGA models stay loaded…" |
| S-2 | `apiKey` could be saved in the DB | **FIXED.** A provider request carrying a key is refused (add and edit); `apiKeyFile` names a file in `data/provider-keys/`. Classic Fleet form asks for a key file name | `server/routes/providers.ts` | `tests/safety.test.ts`, `tests/security.test.ts` S2 |
| S-3 | Mac 24 GB floor ignored LM Studio | **FIXED.** A load counts every model app on the same machine (`hosts.machine` in the registry); if a sibling can't be measured, nothing loads (fail closed) | `server/routes/machines.ts`, `config/model-registry.json` | `tests/machines.test.ts` "load on the Mac: LM Studio shares the memory…" |
| S-4 | Six delete routes erased for good | **FIXED.** Workflows, providers, templates, batches, published APIs, machines (and service-key revoke) copy the item to `~/.nexushub-trash` first, without key fields; no copy = no delete | `server/trash.ts` + the six routes | `tests/safety.test.ts` "deleting … moves a copy to the Trash first" |
| S-5 | Unmeasured GPU/CPU shown as 0 | **FIXED.** `null` (not measured) | `server/routes/system.ts` | `tests/safety.test.ts` "monitor reports … null" |
| S-6 | "Kimi off" depended on one `.env` line | **FIXED.** Local-only unless the env says exactly `false` | `server/config.ts`, `.env.example` | `tests/safety.test.ts` "Kimi stays off when … missing" |
| S-7 | Deploy asked no one | **PARTIAL (by design).** `deploy.sh` asks for "DEPLOY" in a terminal, or the owner's words from chat (`NEXUSHUB_DEPLOY_OWNER_SAID`), and logs them. Ceiling: a session could still type a quote; the log makes every deploy and its reason visible | `scripts/deploy.sh` | manual: `data/deploy-approvals.log` has both deploys tonight |
| S-8 | "CI green before merge" not enforceable | **PARTIAL (by design).** `scripts/merge.sh <PR>` merges only when every check is green. GitHub's plan still can't block a direct merge | `scripts/merge.sh` | manual |
| S-9 | Alibaba trial still on main | **FIXED** (PR 179) | — | `tests/token-plan-desk.test.ts` |

Guardrails list (`shared/guardrails.ts`) gained `deletes-to-trash` and `memory-floor`; `tests/guardrails.test.ts` checks each entry's files exist.

### 0A.3 New requirements (owner, 23 Nov) and where they are built
Source for every row: owner in chat, 23 Nov ("test run a debate with all the clis and cloud models", "option of choosing the models … in their cli windows … or before the start", "make a provision for being able to change the prompts … so that its not always instant answering", "kimi should be put on when required", cost = "Subscriptions and alibaba cloud token plan"), on top of spec piece 3 ("CLI windows and meters") and the Existing-chat paste flow. Mockup: `docs/superpowers/specs/mockups/debate-cli-windows.html` (approved: "yes, go ahead and build it").

| ID | Requirement | Status | Code | Test evidence |
|---|---|---|---|---|
| CLI-01 | Claude Code, Gemini CLI, Kimi Code answer a chat's turns | BUILT | `server/services/cliTools.ts` (one-prompt mode: `claude -p`, `gemini -p`, `kimi -p`), `server/routes/cli.ts` | `tests/cli.test.ts` "cli run: the answer comes back clean…"; SIT browser run; stability 42/42 CLI answers (stand-ins) |
| CLI-02 | Each answer kept in the chat's task folder (spec: "answers come back through per-task folders") | BUILT | `data/cli-tasks/<chat>/<q-round-role>-<tool>.prompt.md / .answer.md` | `tests/cli.test.ts` (both files land); SIT folder checked |
| CLI-03 | Pick each CLI's model in the app, from the CLI's own list | BUILT | `listTools()` reads `gemini models list`, Kimi's `config.toml`, Claude's aliases; Qwen from `config/desk-lanes.json`; Launcher model menus | `tests/cli.test.ts` "each CLI and the models it offers" (incl. coloured output); SIT browser |
| CLI-04 | Change the model in the window before processing | PARTIAL | Qwen: you type `/model` in its live terminal. Claude/Gemini/Kimi run one prompt per turn, so their model is changed in the app menu (Ready check before round 1) | SIT browser |
| CLI-05 | Edit any CLI prompt before it goes; not always instant | BUILT | Chat default "✎ you review each prompt" (✎ Edit, ▶ Send); "⚡ sends automatically" after a Ready check; header chip switches it mid-chat (`PATCH /workspace/chats/:id {autoSend}`) | `tests/cli.test.ts` "reviews CLI prompts first…"; SIT: edited prompt reached the CLI (`EDITED-BY-OWNER` found in the prompt file) |
| CLI-06 | Ready check before automatic sending | BUILT | ChatView `ch-ready`: one tick per CLI seat; ▶ Start round 1 only when all ticked | SIT browser |
| CLI-07 | Live output while a CLI answers; Stop; Redo | BUILT | `GET /cli/runs/:id` polled each second; ■ Stop; ↻ Redo | SIT browser: live "Thinking about…", "⚠ stopped by you", Redo then answered |
| CLI-08 | Qwen Code (Token Plan) in a live terminal; NexusHub never starts it or presses Enter | BUILT | `scripts/pty-bridge.py` (Python's own pty), `server/services/terminals.ts`, `web/src/studio2/pages/ws/Term.tsx` (xterm.js); ⌨ Type the start command, ⤓ Paste (typed, not sent; bracketed only when the program asks), ⇣ Get Qwen's answer (answer file) | `tests/cli.test.ts` "⤓ Paste types but never presses Enter"; `tests/token-plan-desk.test.ts` (no code starts qwen); SIT browser |
| CLI-09 | Kimi on only when required | BUILT | Kimi switch per chat (`kimiOn`); server refuses Kimi turns in any other chat; default stays off (S-6) | `tests/cli.test.ts` "Kimi answers only in a chat switched on for it" |
| CLI-10 | Debate with every subscription AI (4 speakers) | BUILT (owner changed spec 2–3 → 2–4) | `server/routes/workspace.ts` limit, Launcher alternates For/Against, judge = you or any AI | `tests/cli.test.ts` "a debate takes up to 4 speakers"; SIT 4-speaker 2-round debate |
| CLI-11 | Only subscriptions + Token Plan; no pay-per-use | BUILT | Only Claude/Gemini/Kimi CLIs and Qwen Code are offered; OpenRouter/NVIDIA not offered | code review |
| CLI-12 | Windows reachable only on this Mac (spec: loopback-only) | BUILT | `loopbackOnly()` refuses non-loopback or forwarded calls | `tests/cli.test.ts` forwarded call → 403 |
| CLI-13 | Try it without spending subscriptions | BUILT | `scripts/cli-standin.sh` + SIT launch config `nexushub-sit-standin` | used for every SIT run tonight |
| CLI-14 | Stability across run types and AIs | BUILT | `scripts/stability.ts` (uses the screen's own prompt builder; loaded local models only; Qwen left out) | §0A.4 |
| CLI-15 | "? Guide" covers the new launcher controls | BUILT | `guides/workspace.ts`: Add a CLI AI · Review before sending · Take it out again | journeys: workspace 18/18 |

Gap P-1 ("no live CLI terminals") is now **mostly closed**: Claude, Gemini and Kimi answer through their CLI with live output; Qwen has a real interactive terminal. Still open: a full interactive terminal for Claude/Gemini/Kimi (Terminal ↔ Clean switch), the project "📁 Workspace" window's folder files and terminals, and the usage meters.

### 0A.4 Test confirmation (final build 382720b on SIT, fresh copy of live data, stand-in CLIs)
| Check | Result |
|---|---|
| Offline test suite (real server, temp DB) | **232 pass / 0 fail** (deploy check on main 5c90932); CI on the 419c runner green for PR 180 and PR 181 |
| Every button on every page (`scripts/e2e-clicks.mjs`) | **516 clicks: 465 work · 18 off by design · 17 already selected · 11 work by choosing · 5 declared not built · 0 dead · 0 errors** |
| Each page's ? Guide played (`scripts/e2e-journeys.ts`) | **122 steps: 110 pass · 7 declared not built · 2 blocked behind them · 3 fail (data-dependent, unchanged since the morning: Home "Mark an exam as seen" needs a stopped exam; Machines unload/Confirm need Gemma loaded on 419c)** · Workspace 18/18 |
| Stability: every run type × every AI that could answer (`scripts/stability.ts`, 2 repeats) | **56/56 answers OK.** single 8/8 · duel 16/16 · debate 18/18 · ask all 8/8 · recipe 6/6. Claude 14/14, Gemini 14/14, Kimi 14/14 (stand-ins), Laguna S 2.1 on LM Studio 14/14 (real, median 2.3 s, p90 5.7 s) |
| Browser walk-through (Claude in the app's own browser, SIT) | Launcher model menus, Kimi refused until switched on, 4-speaker debate, prompt edit reached the CLI, Ready check, auto → review switch mid-debate, ▶ Send, live output, ■ Stop, ↻ Redo, Qwen terminal (start command typed not sent; prompt pasted not sent; answer file picked up), rounds hand over in order. No browser console errors |
| Real CLIs | **Not yet run end to end.** All three logins on this Mac are out of date: Claude "OAuth session expired", Kimi "no credential configured", Gemini not signed in. The error path was checked with the real Claude CLI (the tile shows the CLI's own message and ↻ Redo) |
| Local models on 419c / Mac Ollama | Not in the stability run: nothing was loaded on them, and the run never loads a model |

Re-verify: `npx tsx scripts/stability.ts http://127.0.0.1:3400 2` (SIT) · `node scripts/e2e-clicks.mjs http://127.0.0.1:3400` · `npx tsx scripts/e2e-journeys.ts http://127.0.0.1:3400` · `npx tsx --test tests/cli.test.ts tests/safety.test.ts tests/machines.test.ts`.

### 0A.5 Waiting on the owner
1. **Sign in to the three CLIs on this Mac** (once each, in Terminal): `claude` then `/login` · `kimi login` · `gemini` (choose "Login with Google"). Then the sample debate can run for real, and the stability run is repeated with the real CLIs.
2. **Your topic** for the sample debate.
3. Note from testing: during the Qwen terminal check Claude's test keystrokes ran a garbled `qwen` command once; Qwen refused it ("Unknown model") and nothing reached Alibaba. Claude no longer presses Enter in that tile.

## 1. Test confirmation (run 23 Nov 2026 on `sit-all-1123` / d36426f, SIT with a fresh copy of live data)

### 1a. Live app fix — DONE
- **Problem found:** the live screens (`web/dist`) had been built on 19 Nov 17:28 from the feature branch `build-studio-v2-shell`, not from `main`. The shared checkout that the live server restarts from was also on a feature branch.
- **Fix:** the checkout was switched to `main` and `scripts/deploy.sh` was run on the owner's instruction. Lint, build and **217/217 offline tests passed**, and the result reported "deployed ff07ca2 — live app matches main".
- **Proof:** `/api/v1/system/health` on :3200 reports `commit: ff07ca2`, and `web/dist/index.html` was rebuilt 23 Nov.
- **Effect on the rows:** OP-DEP-02/03 (Appendix C) are now resolved for today. The guard proposed there (refuse a non-main build or boot) is still open.

### 1b. Automated tests
| Suite | Build | Result |
|---|---|---|
| `scripts/check.sh` on main (deploy) | ff07ca2 | lint ✓ · build ✓ · 419c render agent ✓ · **217 pass / 0 fail** |
| `npm test` on combined build | d36426f | **217 pass / 0 fail** (a first run showed 1 failure only because the fresh test folder had no built screens; after building, it passed) |

### 1c. Every-button click test (`e2e-clicks.mjs`): 520 clicks, **0 duds, 0 errors**
Each clickable element on every page is clicked, and every panel it opens is clicked as well. Real work and saves are answered locally, so nothing changes.

| Page | Clicks | Works | Off by design | Already selected | Works by choosing | Declared not built | Dud | Error |
|---|---|---|---|---|---|---|---|---|
| Home `/` | 28 | 27 | 1 | 0 | 0 | 0 | 0 | 0 |
| Workspace `/chats` | 100 | 82 | 12 | 5 | 0 | 1 | 0 | 0 |
| Products | 31 | 30 | 0 | 1 | 0 | 0 | 0 | 0 |
| Toolbelt | 15 | 14 | 1 | 0 | 0 | 0 | 0 | 0 |
| Models | 109 | 100 | 1 | 3 | 1 | 4 | 0 | 0 |
| Machines | 36 | 32 | 0 | 2 | 2 | 0 | 0 | 0 |
| Recipes | 131 | 124 | 4 | 2 | 1 | 0 | 0 | 0 |
| Settings | 70 | 66 | 1 | 3 | 0 | 0 | 0 | 0 |
| **Total** | **520** | **475** | **20** | **16** | **4** | **5** | **0** | **0** |

The click test labelled 5 buttons "declared not built":
- Workspace: "save as a template".
- Models: Try-in-a-chat "Send".
- Models: "Open as full chat".
- Models: Retire › "Retire".
- Models: Kolibri "Yes, download".

### 1d. Journey test (`e2e-journeys.ts`): each page's "? Guide" played step by step, **107 of 119 steps pass**
| Page | Steps | Pass | Declared not built | Blocked by a not-built step | Fail |
|---|---|---|---|---|---|
| Home | 12 | 11 | 0 | 0 | 1* |
| Workspace | 15 | 15 | 0 | 0 | 0 |
| Products | 12 | 11 | 1 | 0 | 0 |
| Models | 18 | 16 | 1 | 1 | 0 |
| Machines | 17 | 14 | 1 | 0 | 2* |
| Recipes | 24 | 21 | 3 | 0 | 0 |
| Settings | 21 | 19 | 1 | 1 | 0 |
| **Total** | **119** | **107** | **7** | **2** | **3*** |

\* **The 3 failures depend on the data; they are not code faults (checked).**
- Home step 4, "Seen": the button only appears when an exam has stopped. Live data had none (Needs-you held `candidate_ready` and `provider_off`).
- Machines steps 3–4, "Unload Gemma" and its Confirm: they need Gemma loaded on 419c. Only Laguna S 2.1 was loaded.
- Weakness: these guide steps name one specific model or state, so they fail whenever the data differs. Fix: point the guide at "the first unloadable model".

The not-built steps are labelled as such on screen:
- Claude drafting.
- Paste terminal.
- Ask Claude.
- Temperature and power.
- Owner-switch changes, plus Settings Undo, which waits on them.
- Approving a model download, plus Promote, which waits on it.
- Making a product.

---

## 2. Summary counts

| Area | Rows | Built | Built, untested | Partial | Missing | Placeholder/Stub | Contradicts | Owner decision |
|---|---|---|---|---|---|---|---|---|
| A. Screens | 247 | 112 | 28 | 55 | 26 | 15 | 9 | 2 |
| B. Server | 159 | 105 | 14 | 15 | 14 | 1 | 5 | 4 |

| Area | Rows | Enforced | Partial | Habit-only | Violated | N/A |
|---|---|---|---|---|---|---|
| C. Ops & safety rules | 46 | 19 | 17 | 7 | 2 (live build: now fixed; hard deletes: open) | 1 |

Data honesty (screens): no invented or sample numbers were found. Every UI call hits a server route that exists. Two screen states are hardcoded: Gemini always reads "not set up", and the Local usage bar is always full. On the server, the system monitor reports **0** for GPU, CPU and temperature readings it never takes, where it should show "not measured" (see S-5).

---

## 3. Consolidated gaps, ranked (✔ = Claude re-checked in the code)

### Safety / owner-rule breaches — fix first
| # | Gap | Rows | Why it matters |
|---|---|---|---|
| S-1 ✔ | **YUGA can be unloaded.** `POST /system/providers/:id/unload` with no model unloads *everything* on that Ollama, and "free GPU memory" does the same. Load and lifecycle have a YUGA guard (`modelLifecycle.ts:7`); unload and purge don't (`tailscale.ts:445-470`). | SV-MACH-03 | A Studio click could break YUGA's live signal. |
| S-2 ✔ | **Keys can land in the database.** `apiKey` is an editable provider field, and POST stores `payload.apiKey` (`providers.ts:11,140`). | SV-KEY-02 | Breaks "keys live in files only"; a key would also end up in DB backups. |
| S-3 | **The Mac's 24 GB floor ignores LM Studio.** The floor check counts only Ollama's `/api/ps`; Laguna alone holds about 71 GB. | SV-MACH-02 | A load could push the Mac under its floor. |
| S-4 | **Six old delete routes erase permanently** (workflows, providers, templates, batches, published APIs, tailscale). Only recipes go to Trash. | OP-DATA-02 | Breaks "deletes go to Trash only". |
| S-5 ✔ | **Unmeasured shows as 0.** `system.ts:52-53` hard-codes `avgGpuPercent: 0` and `avgCpuPercent: 0`. | SV-SYS-10 | Breaks the honesty rule ("—" / not measured). |
| S-6 | **"Kimi off" depends on one `.env` line**; the code default is *on*. | OP-KIMI-01, SV-PROV-08 | If that line is lost, Kimi comes back on silently. |
| S-7 | **Deploying asks no one**: any session can run `deploy.sh`. | OP-DEP-04 | Breaks "deploy only on the owner's word". |
| S-8 | **"CI green before merge" can't be enforced** on this GitHub plan. | OP-CI-02 | A red PR can be merged. |
| S-9 | **The Alibaba trial is still on main** (seed, models, screens, guide) and the live DB still has the provider row. | SV-PROV-07, UI-MOD-16, UI-SET-14 | **Fixed in PR 179, which is waiting for your merge word.** |

### Core product gaps (features the spec calls the heart of v2)
| # | Gap | Rows |
|---|---|---|
| P-1 | No live CLI terminals: every cloud answer is copied and pasted by hand. | UI-WS-03/27/29/30/32 |
| P-2 | Recipes can't run, even in the sandbox, yet a ★ still unlocks Publish. Published recipes never show in New chat → Recipe. | UI-REC-08/09/10, UI-WS-17, SV-REC-06/07 |
| P-3 | Home "Needs you" is read-only: there is no approve / decline / later. | UI-HOME-29/30/31 |
| P-4 | Loading a model has no Confirm step (a spec MUST). | UI-MACH-03 |
| P-5 | No model download flow (a spec MUST and an owner rule). | SV-MODEL-12, UI-MOD-08 |
| P-6 | Debates, published APIs, providers, batches and the queue exist only in `/classic`, so v1 can't be retired yet. | UI-MRG-01..06 |
| P-7 | There is no 419c scheduler, and jobs don't check bookings (OP-1, due the week of 2 Nov). | SV-MACH-10 |
| P-8 | Promote doesn't check role locks or YUGA. | SV-MODEL-08 |
| P-9 | ⌘K is missing, but the Settings guide tells you to use it. | UI-SHELL-11 |
| P-10 | The content/video service is listed as available with no real engine behind it, so CineForge jobs would wait forever. | SV-SVC-17 |

### Medium / low
Listed in each appendix's "Gaps" section. They include:
- The status sentence is missing on 6 pages.
- The Products page is stale and has no Requests.
- Gemini's status disagrees between pages.
- Toolbelt has no Guide.
- Raw ids are shown instead of plain words.
- The admin token is stored in plain text, though the spec says hashed.
- 28 endpoints have no test.
- `seat.coordinator` still names Kimi as main.
- SIT isolation is enforced only by `sit.sh`.
- Quiet-hour windows differ between scripts.

---

## 4. Waiting on the owner
- **Merge PR 178 and PR 179.** Both pass all checks on the combined build. Merging 179 also removes the Alibaba provider row from the live DB at startup.
- **Approve a fix batch for S-1 … S-8.** These are small, testable safety fixes; doing them as one PR is recommended.
- **Open design decisions, carried over:**
  - Workspace live terminals.
  - Recipe test runs on real models and on the Claude subscription.
  - Claude drafting recipes.
  - The Publish lock.
  - Products: the extra row and a Revoke key button.
  - Service key: show it once, or never show it.
  - Home's free-memory calculation for 419c, and work-item links.
  - 419c temperature and power over SSH.
  - CI runner status shown via GitHub.
  - A field recording where each download came from.
  - Whether to retire the demo templates.

---

# Appendix A — Screens (Studio v2 UI)

# RTM — Studio v2 user interface (what the owner sees and does)

Checked 23 Nov 2026 against main + PR 178 (branch `home-mac-memory-lanes`, unmerged) + PR 179 (commit 9f8518d, unmerged). Line numbers are from the PR 178 branch. Items marked "fixed in PR 178 / 179 (unmerged)" are not on main yet. Read-only review: nothing was run.

**How to read the Test column**
- Server tests in `tests/*.test.ts` run in CI through `scripts/check.sh`.
- `e2e-journeys` (`scripts/e2e-journeys.ts`) plays each page's "? Guide" against SIT. `e2e-clicks` (`scripts/e2e-clicks.mjs`) clicks every control on 7 pages, but not `/toolbelt`. Both are **manual scripts**: they are not wired into `check.sh` or CI.
- No React component tests exist. Visual items (spacing, colours, label placement) have no test.

**Source keys**
- `spec` = docs/superpowers/specs/2026-11-18-nexushub-studio-v2-design.md
- `plan` = docs/superpowers/plans/2026-11-19-studio-v2-sit-and-shell.md
- `SD` = docs/STUDIO-DESIGN.md
- `AUD` = docs/UI-AUDIT-2026-11.md
- `MRG` = docs/UI-MERGE-PLAN.md
- `UC` = docs/USE-CASES.md
- `owner-20Nov` = the later owner asks in the brief

Build paths are relative to `web/src/studio2/` unless they start with another folder.

**Endpoint check:** every API path that studio2 calls (direct `req(...)` and the `api.*` helpers in `web/src/lib/api.ts`) has a matching route in `server/routes/*.ts`, `server/auth.ts` or `server/index.ts`. **No UI call to a missing endpoint was found.**

## 1. Matrix

| ID | Requirement (plain English, one line) | Source | Build | Test | Status | Gap note |
|---|---|---|---|---|---|---|
| UI-SHELL-01 | H2 "Holo Glass Noir" look: navy, glass panels, cyan/magenta, Chakra Petch / JetBrains Mono / Unbounded | spec:24-27 | studio2.css:3,6,9; studio2-app.css:3 | none (visual) | BUILT-UNTESTED | CSS is generated from the mockups (scripts/studio2-css.py) |
| UI-SHELL-02 | O2 Synapse Edges: a spark circles a panel while it works, on every page | spec:29 | pages/Home.tsx:399,405 only | none | PARTIAL | Only Home's Running and Needs-you panels have it; no other page does |
| UI-SHELL-03 | One colour per tool everywhere (Claude orange, Alibaba amber, Gemini blue, Kimi teal, Mac ice-blue, 419c green) | spec:32 | Home.tsx:19; ws/shared.ts:22-31; Recipes.tsx:16; Models.tsx:11 | none | PARTIAL | Tool colours match. Product colours differ on 3 pages (Home.tsx:20, Workspace.tsx:20, Products.tsx:14-19) and reuse tool colours: Products shows CineForge in Claude orange and SIDESHOW in 419c green |
| UI-SHELL-04 | Plain words; technical ids only on hover | spec:34; AUD:19,46 | Models.tsx:68-69,129; Products.tsx:109-110 | none | PARTIAL | Use-case keys such as `manifold.supervisor` are the main visible label in the Models map, model detail and Products use cases |
| UI-SHELL-05 | Colour is always paired with a word or icon | spec:35; SD:37 | Home.tsx:342,419; Launcher.tsx:66 | none | BUILT-UNTESTED | — |
| UI-SHELL-06 | A "reduce motion" switch | spec:36; plan:472 | StudioV2App.tsx:52; studio2-app.css:13,17; Settings.tsx:100-107 | settings.test | BUILT | — |
| UI-SHELL-07 | Every page opens with a status sentence | spec:37; SD:31; plan:475 | Home ticker Home.tsx:325 only | none | PARTIAL | Workspace, Products, Models, Machines, Recipes and Settings open with a bare title and no status sentence |
| UI-SHELL-08 | Slim icon rail with hover labels; icons distinct in shape, name on hover | spec:40; owner-20Nov | nav.ts:5-13; StudioV2App.tsx:54-61; studio2-app.css:6-10 | e2e-clicks; journeys `r-*` steps | BUILT | Shapes differ. All icons are the same size (22 px), so "distinct in size" is not met if that was meant literally |
| UI-SHELL-09 | Dock of live tool windows at the bottom; D toggles it; hidden on Home | spec:41 | none | none | MISSING | Piece 3 (CLI windows) is not started |
| UI-SHELL-10 | Inbox drawer slides in from the right on any page, key I | spec:42 | Home.tsx:180-188,428-432 | journeys home `inbox`, `dr-close` | PARTIAL | Works on Home only. Other pages have no drawer and no I key |
| UI-SHELL-11 | ⌘K jumps anywhere (keyboard only) | spec:43,130,339 | none; Settings.tsx:148 says "⌘K … comes with Home" | none | MISSING | The Settings guide step 21 tells the owner ⌘K exists (guide/guides/settings.ts:27) |
| UI-SHELL-12 | Esc closes panels | spec:43 | GuidePlayer.tsx:33; Home.tsx:184 | none | PARTIAL | Overlays on Models, Machines, Products, Recipes, Settings and Workspace do not close on Esc |
| UI-SHELL-13 | 10 old pages become 6 (+ Recipes in the rail) | spec:45-53,348 | nav.ts:5-13; StudioV2App.tsx:65-74 | static.test W7 | BUILT | — |
| UI-SHELL-14 | `/legacy` is removed (owner approved) | spec:55 | web/src/main.tsx:37 still routes `/legacy/*` | static.test:52 asserts it is still there | CONTRADICTS | The old Control Room is still reachable |
| UI-SHELL-15 | v2 at `/`, v1 kept at `/classic` until UAT sign-off | plan:552-562,725 | main.tsx:14,34,39 | static.test:50-58 | BUILT | — |
| UI-SHELL-16 | SIT banner when the server is the SIT copy | plan:526-527 | StudioV2App.tsx:63 | sit.test (env) | BUILT | — |
| UI-SHELL-17 | Honest "not found" / placeholder page, never fake data | plan:475-486 | pages/Placeholder.tsx; StudioV2App.tsx:74 | none | BUILT-UNTESTED | — |
| UI-SHELL-18 | Appearance (motion, density) applies on every page | spec:342 | StudioV2App.tsx:40-52 | settings.test | BUILT | — |
| UI-SHELL-19 | Every view has a real URL (reload, back, share all work) | SD:34 | chats `/chats/c/:id`, `/products/:id`, `/toolbelt/:tab` | none | PARTIAL | The Models view (Wall or Map), the Settings section and the selected recipe are page state and are lost on reload |
| UI-SHELL-20 | New UI built only from shared `components/ui` and `words.ts` | spec:378; MRG:7,77 | studio2 imports neither (mockup CSS instead, plan:736) | none | CONTRADICTS | Deliberate in plan 2 (SIT must match the mockups). The spec line was not updated |
| UI-SHELL-21 | Light theme by default | SD:38 | dark H2 only | none | CONTRADICTS | Superseded by the locked v2 style (spec:23). No action needed; recorded for completeness |
| UI-SHELL-22 | Accessible: keyboard, roles, body text ≥ 14 px | SD:37 | studio2.css:6 (13 px body); many `<span className="btn" onClick>` | none | PARTIAL | Clickable spans cannot be reached by keyboard; body text is 13 px |
| UI-SHELL-23 | Dates in UAE format | AUD:30,46 | en-GB everywhere; Home clock Asia/Dubai (Home.tsx:31) | none | PARTIAL | Products.tsx:56, Models.tsx:19 and the Recipes run history use the browser's time zone, not UAE |
| UI-SHELL-24 | Fast first paint: split bundles, light loading screen | AUD:29 | StudioV2App.tsx:12-19; main.tsx:9-13,23-30 | static.test D2 | BUILT | — |
| UI-SHELL-25 | Mobile layout (the compact dial is the mobile pattern; mobile comes last) | spec:92,400; MRG:71 | no `@media` width rules in studio2 | none | MISSING | Planned for last |
| UI-SHELL-26 | A usage meter for every tool; unmeasured values show "—" | spec:14 | Home.tsx:411-417 | none | PARTIAL | Claude window and Alibaba limit read "—". Gemini is "not set up". No meter outside Home |
| UI-SHELL-27 | Unmeasured values show "—" or "not measured", never invented numbers | owner-20Nov; spec:14,318; SD:32 | widespread `?? '—'`; Home.tsx:313-314; Models.tsx:181 | static.test C2 (server only) | PARTIAL | No random or sample numbers found. Hardcoded states and full bars are listed in §4 |
| UI-INBOX-01 | Inbox (piece 2): one place for every item waiting on the owner | spec:17; spec:296,304 | Home drawer (needs-you only) Home.tsx:428-432; Settings.tsx:76 NotBuilt | today.test | PARTIAL | Scout and Lab items do not reach it; it exists only on Home |
| UI-GUIDE-01 | Every page has a "? Guide" button | spec:286; owner-20Nov | frame.tsx:7-16; guide/registry.ts:11-14 | e2e-journeys | PARTIAL | `/toolbelt` has no guide, so its button is disabled. All 7 rail pages have one |
| UI-GUIDE-02 | Guide format: "📍 you are here" map, one step per screen, pink outline, YOU DO / THEN YOU SEE, ◀ ▶ and arrow keys | spec:287-292 | GuidePlayer.tsx:31-32,49-53,66-68; studio2-app.css:12 | e2e-journeys | BUILT | — |
| UI-GUIDE-03 | Built from real controls; a step whose button is missing is flagged as a bug | spec:293 | GuidePlayer.tsx:18-27,55 | e2e-journeys (checks every target) | BUILT | — |
| UI-GUIDE-04 | POC pass / fail and a note per step, saved on the server | spec:382,390; plan:574-697 | GuidePlayer.tsx:39-64 | poc-tests.test | BUILT | — |
| UI-GUIDE-05 | Step counts: Models 18, Machines 17, Recipes 24, Settings 21 | spec:386-389; plan:608 | guide/guides/*.ts | e2e-journeys | BUILT | Home 12, Workspace 15 and Products 12 steps were added too |
| UI-GUIDE-06 | Guide text matches the page as it really is | spec:293 | guides/settings.ts:14 ("Cloud trials", `sw-trials`), :27 ("⌘K anywhere"); guides/recipes.ts:17 ("runs in a sandbox") | e2e-journeys | CONTRADICTS | The trials step is fixed in PR 179 (unmerged). ⌘K and the sandbox still describe things that are not built |
| UI-GUIDE-07 | Replay any page's guide from Settings, with POC results | spec:342 | Settings.tsx:58,96-99; StudioV2App.tsx:36-38 | journeys `gd-models` | BUILT | — |
| UI-GUIDE-08 | Guides for Home, Workspace and Products (plan 6) | plan:15 | guides/home.ts, workspace.ts, products.ts | e2e-journeys | BUILT | — |
| UI-HOME-01 | Living Core, upper half: cloud subscriptions Claude, Kimi, Gemini, Alibaba | spec:58-59 | Home.tsx:212-217,380-396 | journeys `core` | BUILT | — |
| UI-HOME-02 | Lower half: local models per machine (Mac, then 419c), each model a sub-branch | spec:60 | Home.tsx:218-230 | journeys `core` | BUILT | At most 4 models per machine are drawn (Home.tsx:223) |
| UI-HOME-03 | S3 branch status: running ▶ spark, idle ‖, waiting ⧗, off ○, failed ✕, needs you ! | spec:61-70 | Home.tsx:105-108,207,383-388 | none | PARTIAL | Cloud branches can only be running, idle or off. "Needs you" is never produced for any branch |
| UI-HOME-04 | Busy count at the centre of the core | spec:71 | Home.tsx:394-395 | journeys `core` | BUILT | — |
| UI-HOME-05 | Click a branch to open that tool or machine | spec:72 | Home.tsx:384 | e2e-clicks | BUILT | Cloud branches open Models; there are no tool windows to open yet |
| UI-HOME-06 | Branch labels on two lines: name, then state word + one number; details on hover | spec:100-103 | Home.tsx:213-228,384 | none | BUILT-UNTESTED | — |
| UI-HOME-07 | Labels place themselves (32 spots, measured after fonts load, dark halo) | spec:104-108 | Home.tsx:115-148,235-239 | none | BUILT-UNTESTED | — |
| UI-HOME-08 | Left column: "Products today" for Manifold, CineForge, Greyspace, SIDESHOW | spec:74 | Home.tsx:20,254-258,341-342 | none | BUILT-UNTESTED | — |
| UI-HOME-09 | Products-today text on one line, short, full text on hover | owner-20Nov | Home.tsx:256-257,342; home.css:12 | none | BUILT-UNTESTED | Commit d266e4d |
| UI-HOME-10 | Day dial: one face, inner ring AM, outer ring PM; thick planned lane, thin unplanned lane | spec:75-77 | Home.tsx:250,349-358 | journeys `dial` | BUILT | — |
| UI-HOME-11 | Arc colours: done cyan, running green, failed red, needs you magenta, coming up violet, quiet hours grey dotted | spec:78-87 | Home.tsx:16,355-357 | none | BUILT-UNTESTED | — |
| UI-HOME-12 | "Now" hand, with the time at the centre | spec:88 | Home.tsx:359-368 | none | BUILT-UNTESTED | — |
| UI-HOME-13 | The clock hand is an arrow reaching the AM (inner) or PM (outer) ring | owner-20Nov | Home.tsx:359-365 | none | BUILT-UNTESTED | Fixed in PR 178 (unmerged; commit 394f1aa) |
| UI-HOME-14 | Hover tooltip (what, who, when, planned or not, result) linked to a scrollable activity list | spec:89 | Home.tsx:248-249,358,373-376 | none | BUILT-UNTESTED | — |
| UI-HOME-15 | The count row doubles as a filter | spec:90 | Home.tsx:370-372 | journeys `lane-done` | BUILT | — |
| UI-HOME-16 | Wheel or ◀ ▶ moves through yesterday, today, tomorrow; tomorrow shows planned items only | spec:91 | Home.tsx:86,174-179,345-347 | journeys `day-prev`, `day-next` | BUILT | — |
| UI-HOME-17 | Right column order: Running now, Needs you (max 3, "see all"), Memory, Plan usage, Health | spec:93-98 | Home.tsx:398-425 | journeys `running`, `memory`, `health` | BUILT | — |
| UI-HOME-18 | Memory gauges for Mac and 419c: free memory, floor tick at 24 GB on 419c, red below the floor | spec:96 | Home.tsx:201-205,306-315,409-410 | journeys `memory`; lms-sizes.test (PR 178) | BUILT | Mac free-memory reading fixed in PR 178 (unmerged) |
| UI-HOME-19 | Memory gauge caption spaced clear of the arc | owner-20Nov | Home.tsx:313-314 (caption at y=92, arc at y=70) | none | BUILT-UNTESTED | Commit d266e4d |
| UI-HOME-20 | Plan usage against limits | spec:97 | Home.tsx:411-417 | none | PARTIAL | No limit is measured: Claude window "—", Alibaba limit "—". The Local bar is drawn full |
| UI-HOME-21 | Kimi and Gemini on separate usage rows | owner-20Nov | Home.tsx:415-416 | none | BUILT-UNTESTED | — |
| UI-HOME-22 | Alibaba is the Token Plan only: no trial row, no trial "needs you" item | owner-20Nov | Home.tsx:192,263,413 | today.test (on main it still expects the trial in needs-you) | BUILT | On main the UI hides the trial. PR 179 removes the trial at the source and drops these UI filters |
| UI-HOME-23 | Health chips: Mac awake, 419c memory, tunnel, gate, backup | spec:98 | Home.tsx:268-271,418-424 | journeys `health` | BUILT | — |
| UI-HOME-24 | Status ticker instead of "All systems up": scrolls right → left, pauses on hover | spec:109-110 | Home.tsx:288-301,325; mockup-css/home-final.css:78-79 | journeys `ticker` | BUILT | — |
| UI-HOME-25 | Ticker tags: overall, needs you (count + oldest), running (pulsing, elapsed or progress), waiting (Alibaba paste), done (last 3), failed, next | spec:111-121 | Home.tsx:293-301 | none | PARTIAL | "Waiting" shows queued machine work. Alibaba paste waits from Workspace chats never appear |
| UI-HOME-26 | Ticker updates live: finished jobs move from running to done | spec:122 | Home.tsx:162 (15 s poll) | none | BUILT-UNTESTED | — |
| UI-HOME-27 | Clock beside the ticker | spec:123 | Home.tsx:326 | none | BUILT-UNTESTED | — |
| UI-HOME-28 | "N need you" badge with a hover table: select, what, from, waiting, action | spec:124-125 | Home.tsx:327-336 | journeys `inbox` | BUILT | — |
| UI-HOME-29 | Quick yes / no items (approve, decline, later) handled right in the table | spec:126; AUD:45 | Home.tsx:41-53,275-283 | today.test (mark seen) | PARTIAL | Only "Seen" and "go to page" exist. No approve, decline or later |
| UI-HOME-30 | Work items (↗ Rate, ↗ Fix, Answer) open in the Workspace | spec:127 | Home.tsx:48,51 (NotBuilt) | journeys `n-go` | PARTIAL | "Answer ↗" is not built, so a debate question cannot be answered anywhere in v2 |
| UI-HOME-31 | Tick several, then "Work on N selected in Workspace →" | spec:128 | Home.tsx:331,336 (button disabled, NotBuilt) | none | PLACEHOLDER | — |
| UI-HOME-32 | Clicking the badge or pressing I opens the full Inbox drawer | spec:129 | Home.tsx:180-188,328,406 | journeys `inbox`, `dr-close` | BUILT | — |
| UI-HOME-33 | Both side columns end level, filling the page height | spec:131 | home-final.css (.col flex, #rightCol last panel flex:1, #dialPanel .list) | none | BUILT-UNTESTED | — |
| UI-HOME-34 | Wider left and right lanes; trimmed centre | owner-20Nov | studio2-app.css:28-29 | none | BUILT-UNTESTED | Fixed in PR 178 (unmerged) |
| UI-HOME-35 | No dock on Home | spec:99 | no dock exists anywhere | none | BUILT-UNTESTED | True only because there is no dock at all |
| UI-HOME-36 | Gemini state reflects reality (Gemini CLI installed 19 Nov, Google login) | spec:10 | Home.tsx:215,416 hardcoded "not set up" | none | CONTRADICTS | Models (Models.tsx:11) and Workspace offer Gemini, so the pages disagree |
| UI-WS-01 | Three workspace types: Chat, Project, Product | spec:134-137 | Workspace.tsx:27,270-275; Products page | workspace.test | BUILT | — |
| UI-WS-02 | Moving up: chat → project (new or existing); chat or project → product; a chat in a product lands in a project | spec:138-140 | Workspace.tsx:87-101,215-243 | workspace.test (move) | BUILT | — |
| UI-WS-03 | Every tool window is a live terminal (Claude Code, Qwen Code, Gemini CLI, Kimi Code) with a Terminal ↔ Clean switch | spec:141 | ws/ChatView.tsx:58,64,110,118 (NotBuilt) | none | MISSING | Cloud AIs are copy, run in your own terminal, paste back |
| UI-WS-04 | Local models get a chat panel instead | spec:142 | ws/ChatView.tsx:48-49; Workspace.tsx:47-74 | models-try.test; workspace.test | BUILT | The runner lives in the browser tab: closing the tab mid-run leaves answers pending (▶ Run restarts them) |
| UI-WS-05 | One side-rail tree on every Chat, Project and Product screen: Chats (last 5 + See more), Projects (open to tasks), Products (projects, then tasks) | spec:146-149 | Workspace.tsx:165-208 | e2e-clicks | PARTIAL | The Products page uses its own plain list (Products.tsx:272-278), not this tree |
| UI-WS-06 | "+ New chat", "+ New project" and search at the top; ▶ marks anything running | spec:150 | Workspace.tsx:167-171,153,179 | journeys `ws-new`, `ws-newproj` | BUILT | ▶ shows only runs driven by this browser tab |
| UI-WS-07 | A new chat is always standalone | spec:153 | Launcher.tsx:122,133 | workspace.test | BUILT | — |
| UI-WS-08 | L3 Mondrian launcher: cloud blocks on top, local below; a picked block fills with its colour and shows its role | spec:154-156 | Launcher.tsx:55-92 | journeys `lc-ai` | BUILT | — |
| UI-WS-09 | Unavailable AIs greyed out, with the reason | spec:157 | Launcher.tsx:63-66; ws/shared.ts:25,31 | e2e-clicks | BUILT | A machine missing from fleet data is assumed to be answering (§4) |
| UI-WS-10 | White centre block shows the run type; click it to change | spec:158 | Launcher.tsx:81-90 | journeys `lc-type`, `tm-duel` | BUILT | — |
| UI-WS-11 | YUGA models are never offered | spec:159 | ws/shared.ts:18,28; server/routes/workspace.ts:35-39 | workspace.test | BUILT | — |
| UI-WS-12 | R2a step rail: current tile grows, the others shrink to a one-line summary (3 steps) | spec:160-163 | Launcher.tsx:125,159-161 | e2e-clicks | BUILT | — |
| UI-WS-13 | Roles & extras: For / Against / Judge with swap; judge is you or an AI; rounds | spec:162 | Launcher.tsx:106-114 | workspace.test (debate spots) | BUILT | — |
| UI-WS-14 | Save a setup as a template | spec:162 | Launcher.tsx:116 (NotBuilt) | none | PLACEHOLDER | — |
| UI-WS-15 | "Skip to ask" always available | spec:164 | Launcher.tsx:170 | journeys `lc-skip` | BUILT | — |
| UI-WS-16 | Run types Single 1, Duel 2, Debate 2–3 + judge, Ask all 3–5, Recipe 2–4; types that don't fit are greyed with the reason | spec:165-175 | ws/shared.ts:6-12; Launcher.tsx:24,71,88,94 | e2e-clicks | BUILT | — |
| UI-WS-17 | The Recipe run type runs a published recipe | spec:173,351 | ws/shared.ts:13 (fixed Draft/Review/Check/Polish); Recipes.tsx:399,449 NotBuilt | none | MISSING | Published recipes never reach New chat |
| UI-WS-18 | Any slot cloud ☁ or local ⌂; quick picks: Cloud vs local, Local only, Cloud only, All available | spec:176 | Launcher.tsx:96-103 | e2e-clicks | BUILT | — |
| UI-WS-19 | "You'll run" line: type, roles, rounds, tools, cloud tokens + Alibaba asks (sample estimate), 419c memory + quiet-hours check, warnings | spec:177-182 | Launcher.tsx:139-151 | none | PARTIAL | Tokens show "—" with no estimate. No quiet-hours check. Tools are not listed |
| UI-WS-20 | Chat toolbelt is fixed: reading files and search | spec:183 | Launcher.tsx:115 (NotBuilt) | none | PLACEHOLDER | — |
| UI-WS-21 | M1: "↗ Move to…" in the chat header; "◆ Add to product…" in the project header | spec:186 | ws/ChatView.tsx:141; ws/Projects.tsx:183 | journeys `ch-move` | BUILT | The project button is worded "↗ Move to product…" |
| UI-WS-22 | M2: drag in the side rail; pink outline on valid spots; "new project" drop zone; a project only onto a product | spec:187-189 | Workspace.tsx:132-142,188; studio2-app.css:25-26 | none (drag not scripted) | BUILT-UNTESTED | — |
| UI-WS-23 | One dialog (New project / Existing project / Product) with "what you'll get", "what changes" and a pink "will land here" line | spec:190-192 | Workspace.tsx:123-131,211-265 | journeys `mv-go` | BUILT | — |
| UI-WS-24 | A product's rules must be ticked before moving into it | spec:193 | Workspace.tsx:217-220,242-243; server/routes/workspace.ts:142 | workspace.test | BUILT | The product's own rules list is NotBuilt (Workspace.tsx:219) |
| UI-WS-25 | After a move: "moved" tag, Undo banner for 10 minutes, nothing deleted | spec:194-197 | Workspace.tsx:105-112,144-150; server/routes/workspace.ts:27,172 | workspace.test | BUILT | — |
| UI-WS-26 | Run panel: E2 growing cards that shrink to the E4 slim strip | spec:200 | ws/ChatView.tsx:106-120 | e2e-clicks | BUILT | — |
| UI-WS-27 | "Change this run" hover window (large Mondrian + Compose / Roles / Apply) | spec:201 | none | none | MISSING | — |
| UI-WS-28 | View per run type: Single → Notebook (★ kept), Duel → Lanes, Debate / Ask all → Mondrian, Recipe → stages | spec:202-206 | ws/ChatView.tsx:70-92 | journeys `ch-keep` | BUILT | — |
| UI-WS-29 | Terminal placement for paste-only AIs, per run type | spec:207-211 | none | none | MISSING | Blocked by UI-WS-03 |
| UI-WS-30 | One session per paste-only AI per chat; older entries keep the answer and a "⌨ turn N" link | spec:213 | ws/ChatView.tsx:64 (text only) | none | MISSING | — |
| UI-WS-31 | Paste flow 1–2: NexusHub builds the prompt (question + run-type rules + other AIs' answers) and shows it in the AI's spot | spec:215-216 | ws/shared.ts:58-73; ws/ChatView.tsx:50-56 | workspace.test | BUILT | — |
| UI-WS-32 | Paste flow 3–5: "⤓ Paste" types into Qwen Code (not sent), owner presses Enter, answer captured, terminal folds | spec:217-219 | ws/ChatView.tsx:58 (NotBuilt) | none | MISSING | — |
| UI-WS-33 | Editing: ✎ Edit (this turn) + ↺ Reset; ↺ re-paste; ✎ Fix capture; ↻ Redo | spec:220-223 | ws/ChatView.tsx:33-34,40-41,52-53,59 | e2e-clicks | PARTIAL | No re-paste (there is no terminal) |
| UI-WS-34 | Fallback "⧉ Copy" for the owner's own terminal | spec:224 | ws/ChatView.tsx:60-63 | e2e-clicks | BUILT | — |
| UI-WS-35 | New project opens from "＋" by PROJECTS, from Home, or from "Move to… → New project" | spec:227 | Workspace.tsx:169,186,223-227 | journeys `ws-newproj` | PARTIAL | No entry point on Home |
| UI-WS-36 | P2 linked board: 5 blocks, arrows, Next ▸ / ◂, any block clickable, current block grows, white / cyan / amber colours | spec:228-230 | ws/Projects.tsx:11-35,51-52,105-128 | e2e-clicks | BUILT | — |
| UI-WS-37 | Brief: name *, goal *, done looks like, deadline; sent to every chat as background | spec:231 | ws/Projects.tsx:74-79; ws/shared.ts:54,61 | workspace.test | BUILT | — |
| UI-WS-38 | Team: default AIs, run type, machines (floor, quiet hours); each chat can override | spec:232 | ws/Projects.tsx:80-84; Launcher.tsx:22-26 | workspace.test | BUILT | — |
| UI-WS-39 | Toolbelt in two modes: "Everything on, called when needed" (default) or "Pick for this project" | spec:233-235 | ws/Projects.tsx:85-91 | workspace.test | PARTIAL | The mode is saved, but no Library items exist to pick (NotBuilt :90) |
| UI-WS-40 | Space & rules: folder *, starting files, always-on rules (locked), project rules | spec:236 | ws/Projects.tsx:92-98 | workspace.test | PARTIAL | Starting files NotBuilt (:94). The locked rules are typed by hand (§4) |
| UI-WS-41 | Start: review, then "Create project ▸" opens thread 1 with the launcher filled in | spec:237 | ws/Projects.tsx:99-103; Workspace.tsx:274 | workspace.test | BUILT | — |
| UI-WS-42 | Planning session (thread 0), on by default: proposes thread cards to keep / edit / drop; "↻ Re-plan" | spec:248 | ws/Projects.tsx:101,163 (NotBuilt) | none | PLACEHOLDER | — |
| UI-WS-43 | Project home: 5 blocks (Progress · Threads · History · Workspace · Toolbelt & rules); click one and it grows | spec:241 | ws/Projects.tsx:159-187 | journeys `pj-b1`, `pj-b2` | BUILT | — |
| UI-WS-44 | A thread shows the path "◂ Project › Thread", sends the brief, and has a 📁 button that slides in the workspace window | spec:242-245 | ws/ChatView.tsx:111,121-126,133 | journeys `ch-ws` (not verified) | PARTIAL | The window opens empty: folder files and terminals are NotBuilt |
| UI-WS-45 | History: every run, ◆ decision, file change, tool call and skill use; filterable; linked back; ★ decisions tick Progress | spec:246 | ws/Projects.tsx:143-150,160,164-166 | journeys `pj-b2` | PARTIAL | Files, tools and skills are NotBuilt (:165) |
| UI-WS-46 | "＋ New thread" for unplanned work | spec:249 | ws/Projects.tsx:162 | journeys `pj-newthread` | BUILT | — |
| UI-WS-47 | "⤴ Spin off" from any message, linked back to it | spec:250 | ws/ChatView.tsx:43 | none | PARTIAL | Only fills in a new question, keeps no link back, and appears only in project threads |
| UI-WS-48 | Planned threads in order with "needs" arrows; "▶ Start" on the next ready one | spec:252 | none | none | MISSING | — |
| UI-WS-49 | Only four places: side rail ⇄ setup board ⇄ project home ⇄ thread | spec:240 | Workspace.tsx:27,268-275 | none | BUILT-UNTESTED | — |
| UI-WS-50 | Answers come back through per-task folders | spec:13 | none | none | MISSING | — |
| UI-WS-51 | Workspace replaces Token Plan desk, Debates and Panels | spec:49 | separate workspace store (server/routes/workspace.ts) | none | PARTIAL | Old debates are not listed or answerable in v2. `/api/v1/desk` is unused |
| UI-PROD-01 | A product's control room shows what NexusHub serves it, how that is going, what it asked for, and the projects done for it | spec:255-259 | Products.tsx:104-139 | journeys `md-uses` | PARTIAL | "Asked for" and "projects" are NotBuilt (:117, :126) |
| UI-PROD-02 | Products: Manifold, Greyspace, CineForge, SIDESHOW; YUGA never shown | spec:260 | Products.tsx:14-19 | products.test | BUILT | — |
| UI-PROD-03 | Each product has its own template; a change affects only that product; old versions kept for undo | spec:261 | Products.tsx:98-99,210-222 | products.test | BUILT | — |
| UI-PROD-04 | The template includes the product's AIs, toolbelt, recipes and rules | spec:261 | Products.tsx:246-249 | none | PARTIAL | Toolbelt and recipes are NotBuilt |
| UI-PROD-05 | Core modules are in every product and can be moved, not removed | spec:262-268 | Products.tsx:53,238-239 | products.test | BUILT | — |
| UI-PROD-06 | Optional modules: Exams, Requests, Code, Machines & tenancy, Service keys, Pipeline, Gallery, Recipes | spec:269 | Products.tsx:37-52,122-136 | journeys `pal-exams` | PARTIAL | Requests, Pipeline, Gallery and Recipes show "—" (NotBuilt). Tenancy is NotBuilt |
| UI-PROD-07 | New modules can come from the Creator Lab | spec:269 | none | none | MISSING | — |
| UI-PROD-08 | PT2 free grid: drag onto 12 columns, snap to lines, resize from the corner | spec:270 | Products.tsx:54,168-260 | products.test; journeys `edit`, `x-rec`, `save`, `undo` | BUILT | — |
| UI-PROD-09 | The owner places each use case as its own tile (or groups them) | spec:271 | Products.tsx:108-112 (one table) | none | MISSING | — |
| UI-PROD-10 | No automatic layout; Claude does not draft it | spec:272 | Products.tsx:21-28 (starts from the approved mockup layout) | none | BUILT-UNTESTED | — |
| UI-PROD-11 | Clicking a module grows it; the others shrink to a side column | spec:273 | Products.tsx:143-156 | journeys `md-uses` | BUILT | — |
| UI-PROD-12 | Code is never changed from NexusHub; the Code module opens the product's own session | spec:274 | Products.tsx:127 (dimmed, NotBuilt) | none | PARTIAL | Nothing edits code (good), but the session cannot be opened |
| UI-PROD-13 | Service keys minted by the owner, stored hashed, never shown | spec:275 | Products.tsx:130-133,292-312 | services.test (keys); journeys `mint` | OWNER-DECISION | The plain key is shown once right after minting (SD:36 allows that; spec:275 says never). The owner should pick one rule |
| UI-PROD-14 | Making a product in linked steps (name, use cases, template, toolbelt, keys) | spec:276-281 | Products.tsx:314-318 (dimmed list, NotBuilt) | journeys `p-new` | PLACEHOLDER | — |
| UI-PROD-15 | "Formalize as product" on a project; that project becomes the product's first project | spec:282-283 | none in ws/Projects.tsx | none | MISSING | — |
| UI-PROD-16 | The Projects module lists the projects filed under that product | spec:259,265 | Products.tsx:117 says projects "arrive with Workspace" | none | CONTRADICTS | Workspace already files projects under products (Workspace.tsx:194-205); Products never reads them |
| UI-PROD-17 | Products replaces Services and APIs (pause, rotate key, contract tests, publish a debate as an API) | spec:50; SD:74-76; MRG:21-23 | none in studio2 | none | MISSING | Only in `/classic` |
| UI-PROD-18 | Live calls & health from the call log, "—" until measured | spec:265 | Products.tsx:113-116 | live-metrics.test (server) | BUILT | — |
| UI-PROD-19 | Exam scores per use case, each with its source | spec:269 | Products.tsx:122-125 | none | BUILT-UNTESTED | — |
| UI-MOD-01 | Two views at the top: ▦ Wall and ⊞ Use-case map | spec:314 | Models.tsx:154-155 | journeys `v-wall`, `v-map` | BUILT | — |
| UI-MOD-02 | Wall: cloud on top, local below; click a model to see what it serves, scores with source, speed and actions | spec:315 | Models.tsx:65-116 | journeys `t-ornith`, `src` | BUILT | — |
| UI-MOD-03 | Use-case map: use cases × models, main and backup, live; change in place with Confirm | spec:316,320 | Models.tsx:119-148,187-198 | frontend-ready.test (promote); journeys `cell`, `c-ok` | BUILT | — |
| UI-MOD-04 | ↶ Undo after a map change | spec:340 | Models.tsx:167,193 | frontend-ready.test (rollback) | BUILT | — |
| UI-MOD-05 | Candidate → live gates as buttons in the model's detail | spec:317 | Models.tsx:107-109,207-213,312-329 | journeys `g-ok` | BUILT | — |
| UI-MOD-06 | YUGA models hidden and locked, never offered | spec:318,320 | Models.tsx:13,48,53,112-113 | models-try.test; journeys `yuga` | BUILT | — |
| UI-MOD-07 | Every score shows its source; "—" if unmeasured | spec:320 | Models.tsx:18,73,177-183 | journeys `src` | BUILT | — |
| UI-MOD-08 | Downloading a model asks per model | spec:320 | Models.tsx:200-206 (button disabled) | journeys `dl-ok` | PARTIAL | No model has a download source, so nothing can be downloaded |
| UI-MOD-09 | ▶ Run exams on a model | spec:320 | Models.tsx:256-286 | exams.test; journeys `ex-start` | BUILT | — |
| UI-MOD-10 | Promote / retire with the owner's OK at each gate | spec:320 | Models.tsx:207-225 | journeys `g-ok`, `a-retire`, `r-cancel` | BUILT | Retire is refused while the model is a main |
| UI-MOD-11 | In-Studio alert when a main model is down and its backup takes over | spec:320 | Models.tsx:56-57,159-164 | journeys `al-see` (SIT pretend) | BUILT | "Down" means its machine is offline; a hung model is not detected |
| UI-MOD-12 | 💬 Try in a chat | spec:321 | Models.tsx:232-254 | models-try.test; journeys `a-chat` | BUILT | "Open as full chat" is NotBuilt (:251) |
| UI-MOD-13 | ⇄ Compare two models | spec:321 | Models.tsx:288-309 | journeys `a-cmp` | BUILT | — |
| UI-MOD-14 | Speed per model, measured live | spec:321 | Models.tsx:60,74 | journeys `t-ornith` | BUILT | — |
| UI-MOD-15 | LATER: cost / benefit notes per cloud trial | spec:322 | none | none | MISSING | LATER; moot once the trial is gone (PR 179) |
| UI-MOD-16 | Alibaba is Token Plan only: no "cloud trials" tile or note | owner-20Nov | Models.tsx:14,84-85,93-94,146 | none | CONTRADICTS | Fixed in PR 179 (unmerged) |
| UI-MOD-17 | The plain table (MO1) and lifecycle lanes (MO4) are dropped | spec:317 | not built | none | BUILT-UNTESTED | — |
| UI-MACH-01 | One card per machine with a memory bar (loaded, free, hatched 24 GB floor) | spec:327,332 | Machines.tsx:69-97 | lms-sizes.test; journeys | BUILT | — |
| UI-MACH-02 | Card actions: Load / unload, Book a window, Why slow? | spec:327 | Machines.tsx:92-95,169 | journeys `ld-e`, `why-e`, `book` | BUILT | — |
| UI-MACH-03 | Load with Confirm, refused below the floor | spec:332 | Machines.tsx:197-199 (Load fires immediately) | machines.test (floor refusal) | CONTRADICTS | The server refuses correctly, but the UI never asks for Confirm before loading |
| UI-MACH-04 | Unload with Confirm | spec:332 | Machines.tsx:193,203-207 | machines.test; journeys `ul-gemma`, `c-ok` | BUILT | — |
| UI-MACH-05 | Online / offline status, plus a phone alert after 15 minutes | spec:332 | Machines.tsx:86,146-152,238-242 | phone-alert.test; journeys `al-open` | BUILT | "Since" always reads "—" |
| UI-MACH-06 | Live console (calls/min, queue, swaps, response times, errors, CI runner), switch 419c / Mac, "—" until measured | spec:329,332 | Machines.tsx:130-154 | journeys `lc-m`, `ci` | PARTIAL | No calls-per-minute or queue figure. Errors are for all machines together. CI runner is NotBuilt |
| UI-MACH-07 | Shared 24 h schedule for both machines: quiet hours, scouts, Lab, bookings, now-line | spec:328,332 | Machines.tsx:99-124,166-172 | journeys `book` | PARTIAL | No scout or Lab rows (none exist). Quiet hours are typed into the UI by hand |
| UI-MACH-08 | Book a window: checks quiet hours, floor and clashes, then Confirm | spec:330,332 | Machines.tsx:247-288 | machines.test; journeys `bk-next`, `bk-ok` | BUILT | — |
| UI-MACH-09 | "Why slow?" in plain words | spec:333 | Machines.tsx:208-214 | journeys `why-e` | BUILT | — |
| UI-MACH-10 | Ping / refresh / speed test | spec:333 | Machines.tsx:216-227 | sit.test; journeys `ping` | BUILT | — |
| UI-MACH-11 | Free GPU memory, with Confirm | spec:333 | Machines.tsx:225,228-232 | sit.test; journeys `purge`, `c-ok2` | BUILT | — |
| UI-MACH-12 | CI runner status | spec:333 | Machines.tsx:142 (NotBuilt) | journeys `ci` | PLACEHOLDER | — |
| UI-MACH-13 | Last backup time | spec:333 | Machines.tsx:143 | journeys `ci` | BUILT | — |
| UI-MACH-14 | Temperature and power (419c via nvidia-smi + thermal; Mac shows "—") | spec:333 | Machines.tsx:88-90,233-237 (NotBuilt) | journeys `temp` | PLACEHOLDER | — |
| UI-MACH-15 | LATER: add a new machine | spec:334 | none | none | MISSING | LATER |
| UI-MACH-16 | In SIT, fleet-changing actions are dry runs and say so | plan:7,415 | Machines.tsx:199,206,218 (show the server's message) | sit.test | BUILT | — |
| UI-REC-01 | ⧉ Recipes in the side rail; the recipe list has "＋ New" | spec:348 | nav.ts:11; Recipes.tsx:415 | journeys `new` | BUILT | — |
| UI-REC-02 | Build it one way (Describe / Stages / Canvas); same recipe underneath; chips switch views | spec:349 | Recipes.tsx:224-228,432 | journeys `st-describe`, `m-canvas` | BUILT | — |
| UI-REC-03 | ✦ Describe: Claude drafts the recipe | spec:349 | Recipes.tsx:230-233 (fixed rules, NotBuilt) | journeys `draft-go` | PARTIAL | The draft comes from fixed rules, not from Claude |
| UI-REC-04 | Chat view section with Claude's terminal-placement suggestion | spec:350,362 | Recipes.tsx:254,393-397 | journeys `chatview` | PARTIAL | The suggestion comes from a rule; "Claude's own suggestion" is NotBuilt |
| UI-REC-05 | The Chat view section must be filled before Save | spec:212 | Recipes.tsx:254 ("Required before Publish") | recipes.test (check flags it) | PARTIAL | Enforced at Publish, not at Save |
| UI-REC-06 | Save draft, edit, versions (old runs keep theirs) | spec:362 | Recipes.tsx:79-81,436 | recipes.test | BUILT | — |
| UI-REC-07 | ✓ Check (structure, guardrails, AIs, memory; ✗ must be fixed, ⚠ is info; "fix ▸" jumps to the spot) | spec:351 | Recipes.tsx:389-391,434 | recipes.test; journeys `check`, `fix` | BUILT | — |
| UI-REC-08 | ▶ Test run in a sandbox (no product data, paper money, pauses for paste steps) | spec:351,362 | Recipes.tsx:260-275 (NotBuilt) | journeys `test`, `paste-terminal` | PLACEHOLDER | — |
| UI-REC-09 | ★ rating at the Decide stage unlocks Publish | spec:351,362 | Recipes.tsx:163-172,263 | recipes.test (publish needs ★) | PARTIAL | ★ can be given with no test run at all, so the Publish gate checks nothing real |
| UI-REC-10 | Publish with Confirm; the recipe shows in New chat → Recipe; old runs keep their version | spec:351,362 | Recipes.tsx:173-180,398-405 | recipes.test; journeys `pub`, `publish-go` | PARTIAL | Never shows in New chat (NotBuilt :399) |
| UI-REC-11 | Loops need a max number of rounds, then go on anyway | spec:354,362 | Recipes.tsx:132,288-293,332 | recipes.test | BUILT | — |
| UI-REC-12 | "⚠ needs re-check" badge when a model or tool the recipe uses changes | spec:351,362 | Recipes.tsx:420 | recipes.test; journeys `badge` | BUILT | — |
| UI-REC-13 | Canvas palette: AI step, You (judge), Side by side, Merge, Decision, Tool step, Note | spec:353 | Recipes.tsx:15 | journeys `pal-ai` | BUILT | — |
| UI-REC-14 | Typed arrows (hands on, challenges, agrees in part, merges, send back) | spec:354 | shared/recipes.ts:16; Recipes.tsx:325-333 | journeys `pop` | BUILT | — |
| UI-REC-15 | Decision rules in plain words; Claude checks they are clear | spec:355 | Recipes.tsx:217 (NotBuilt) | none | PARTIAL | — |
| UI-REC-16 | Click a block to edit it on the right (AI, role, gets, hands on, tools, time limit) | spec:356 | Recipes.tsx:205-218,376-380 | journeys `n-c` | BUILT | — |
| UI-REC-17 | Live red dots with a one-click fix | spec:357 | Recipes.tsx:336-342 | journeys `dot` | BUILT | — |
| UI-REC-18 | ▶ Preview path shows run order without calling any AI | spec:357,363 | Recipes.tsx:346,368 | journeys `tb-prev` | BUILT | — |
| UI-REC-19 | Canvas extras: tidy, zoom / fit, mini-map, undo / redo, duplicate | spec:358,363 | Recipes.tsx:343-346,372-373,379 | e2e-clicks | BUILT | — |
| UI-REC-20 | ✦ Ask Claude makes a change you keep or undo | spec:358 | Recipes.tsx:355 (NotBuilt) | journeys `tb-ask` | PLACEHOLDER | — |
| UI-REC-21 | Canvas is view-only on a phone | spec:358 | none | none | MISSING | — |
| UI-REC-22 | Stages view shows side-by-side blocks, a fork block and "↺ back to N, max R" | spec:359 | Recipes.tsx:220,240-250 | none | BUILT-UNTESTED | Loops seen in code; fork and side-by-side rendering not verified |
| UI-REC-23 | Run history per recipe (cost "—" until measured) | spec:363 | Recipes.tsx:422,446-449 | none | BUILT-UNTESTED | No runs can exist yet (no Recipe runs from New chat) |
| UI-REC-24 | Copy a recipe as a starting point | spec:363 | Recipes.tsx:181-184,423 | none | BUILT-UNTESTED | — |
| UI-REC-25 | Retire to Trash | spec:363 | Recipes.tsx:185-188,424,450-452 | recipes.test | BUILT | — |
| UI-REC-26 | LATER: export / share | spec:364 | none | none | MISSING | LATER |
| UI-SET-01 | SE1: list on the left, panel on the right, Guardrails first | spec:338 | Settings.tsx:13,136-145 | journeys `r-settings` | BUILT | — |
| UI-SET-02 | 🔒 Guardrails shown, never switchable here, with where enforced + the test | spec:338,342,369 | Settings.tsx:62,117-121,128-129 | guardrails.test; journeys `gr-1` | BUILT | — |
| UI-SET-03 | Appearance style switch: search on/off (type, then jump; also ⌘K), rows or Mondrian | spec:339 | Settings.tsx:100-107,126-130,138,146-148 | settings.test; journeys `ap-mon`, `ap-srch`, `sr-1` | PARTIAL | ⌘K missing (UI-SHELL-11) |
| UI-SET-04 | Every change goes into the change log, with Undo | spec:340,342 | Settings.tsx:46-53,150-157 | settings.test; journeys `log`, `undo` | BUILT | The panel text says "Every change asks you to Confirm", but Appearance saves on click (§4) |
| UI-SET-05 | 🔑 Keys: file exists / readable / last changed; values never shown; no paste box | spec:342 | Settings.tsx:64-69,122-125 | settings.test; journeys `k-how` | BUILT | — |
| UI-SET-06 | 🎛 Owner switches shown | spec:342 | Settings.tsx:81-85 | journeys `s-5` | BUILT | Includes a "Cloud trials" row (UI-SET-14) |
| UI-SET-07 | SHOULD: flip an owner switch with Confirm and a log entry | spec:343 | Settings.tsx:158-161 (NotBuilt) | journeys `c-ok` | PLACEHOLDER | — |
| UI-SET-08 | 👤 Access: admin token stored hashed | spec:342 | Settings.tsx:86-90 | journeys `s-6` | BUILT | Changing the token is NotBuilt |
| UI-SET-09 | 🎨 Appearance: motion and density too | spec:342 | Settings.tsx:100-107; shared/settings.ts | settings.test | BUILT | — |
| UI-SET-10 | 🔔 Notifications: Inbox and phone, alert quiet hours, phone address hidden like a key | spec:342 | Settings.tsx:75-80 | journeys `s-4`, `nt-qh` | PARTIAL | Inbox is NotBuilt. Changing alert quiet hours is a toast stub |
| UI-SET-11 | SHOULD: 🗑 Trash & backups (view, restore, last backup) | spec:343 | Settings.tsx:91-95 | settings.test (trash listed); journeys `tr-restore` | PARTIAL | Restore is a toast stub |
| UI-SET-12 | SHOULD: ⏱ Schedules (same data as Machines) | spec:343 | Settings.tsx:70-74 | journeys `s-3` | BUILT | The quiet-hours text is hardcoded (§4) |
| UI-SET-13 | SHOULD: 🧰 Toolbelt Library settings | spec:343 | Settings.tsx:63 | journeys `s-1` | PARTIAL | Scouts are NotBuilt |
| UI-SET-14 | No "Cloud trials" switch (Alibaba is Token Plan only) | owner-20Nov | Settings.tsx:83,159 | none | CONTRADICTS | Fixed in PR 179 (unmerged) |
| UI-SET-15 | SHOULD: reminder for keys 90+ days old | spec:343 | Settings.tsx:66 | journeys `k-how` | BUILT | — |
| UI-SET-16 | SHOULD: ℹ About | spec:343 | Settings.tsx:108-112 | none | PARTIAL | "Changes" is NotBuilt; "Last checks" reads "not recorded yet" |
| UI-SET-17 | LATER: export / import settings | spec:344 | none | none | MISSING | LATER |
| UI-SET-18 | One list per kind for owner switches, Settings panels, Toolbelt tools, recipe blocks, Models/Machines actions; screens read that list | spec:368-370 | shared/guardrails.ts, shared/settings.ts ✓; Settings.tsx:13,81-85, Toolbelt.tsx:14-20, Recipes.tsx:15 typed in place | guardrails.test | PARTIAL | Only guardrails and appearance settings come from a list |
| UI-SET-19 | A new guardrail appears automatically in Settings, the change log and the ? Guide / POC checklist | spec:375 | Settings.tsx:62 | guardrails.test | PARTIAL | Shows up in Settings only |
| UI-TB-01 | Toolbelt Library lives in Settings → Toolbelt Library with 4 screens: Library · Inbox · Scouting · Creator Lab | spec:296 | Toolbelt.tsx:12,116; Settings.tsx:63 | none (`/toolbelt` is not in e2e-clicks' pages) | BUILT-UNTESTED | The structure exists; the content is placeholder |
| UI-TB-02 | Scouting on a schedule (Claude weekly, Gemini weekly, Alibaba monthly, Kimi off) + local dedupe + monthly deep sweep | spec:297-301 | Toolbelt.tsx:14-20,55-65 | none | PLACEHOLDER | The plan is shown as text; nothing runs |
| UI-TB-03 | Trusted sources per provider (trusted / known tags); owner edits; adding a source needs the owner's OK | spec:302 | Toolbelt.tsx:67-74 (hardcoded; "add" dimmed) | none | PLACEHOLDER | — |
| UI-TB-04 | Scout level E2: finds installed and tested in a sandbox, then wait in the Inbox | spec:303 | Toolbelt.tsx:105 (chip only) | none | PLACEHOLDER | — |
| UI-TB-05 | Library Inbox: Approve / Decline / Later / To Lab; "Ask me" → Auto; retire with the owner's OK | spec:304 | Toolbelt.tsx:37-54 | none | PLACEHOLDER | — |
| UI-TB-06 | Creator Lab: 4 experiment types, 5 stages, roles, idea sources, versioned skills | spec:305-310 | Toolbelt.tsx:77-99 | none | PLACEHOLDER | — |
| UI-TB-07 | Guards that never switch off, shown | spec:311 | Toolbelt.tsx:34 | none | BUILT-UNTESTED | Text only; nothing to enforce yet |
| UI-TB-08 | Toolbelt has its own ? Guide | spec:286 | guide/registry.ts:11-12 (none) | none | MISSING | — |
| UI-AUD-01 | H1: show what 419c is doing right now | AUD:9,44 | Home.tsx:57-67,398-404 | today.test H1 | BUILT | — |
| UI-AUD-02 | H2: one machine count; switched-off Kimi never shown as "down" | AUD:10 | Home.tsx:214; Models.tsx:90 | today.test H2 | BUILT | — |
| UI-AUD-03 | H4: failures explained; low success rates warned | AUD:12 | Home.tsx:47 | today.test | PARTIAL | No warning for a low success rate on Products |
| UI-AUD-04 | Redesign: models scoreboard with the best model per job highlighted | AUD:21,48 | Models.tsx:119-148 (main / backup only) | none | PARTIAL | The best-by-score model is not highlighted |
| UI-AUD-05 | A1: buttons for run exam, swap, load/unload, book 419c, approve deploy, compare answers | AUD:37 | Models + Machines pages | exams.test, machines.test | PARTIAL | No "approve deploy" |
| UI-AUD-06 | A2 / redesign: Workbench (Prompts, Projects, Flows) | AUD:38,49 | Workspace + Recipes | workspace.test | PARTIAL | No prompt library |
| UI-AUD-07 | D1: one app | AUD:28,42 | main.tsx:37-39 | static.test | PARTIAL | `/classic` and `/legacy` are both still live (see UI-SHELL-14) |
| UI-AUD-08 | D4: Home is an overview | AUD:31,43 | pages/Home.tsx | journeys home | BUILT | — |
| UI-MRG-01 | Request queue / dispatch and batches have a screen | MRG:36-37 | none in studio2 | none | MISSING | `/classic` only |
| UI-MRG-02 | Debate: pause, delete, analytics, export report, copy an argument | MRG:38-44 | none in studio2 | none | MISSING | `/classic` only |
| UI-MRG-03 | APIs: delete, publish, examples in curl / Python / JS | MRG:40,43 | none in studio2 | none | MISSING | Same gap as UI-PROD-17 |
| UI-MRG-04 | Machine ping / benchmark / free GPU / unload, through Confirm | MRG:45-46 | Machines.tsx:203-232 | sit.test | BUILT | — |
| UI-MRG-05 | System (fleet-wide) benchmark button | MRG:47 | none (per-machine speed test only) | none | MISSING | — |
| UI-MRG-06 | Provider add / edit / test / delete | MRG:49 | none in studio2 | none | MISSING | `/classic` only |
| UI-MRG-07 | Training & versions screen; Calendar | MRG:54-55 | calendar shown in Machines; no training screen | frontend-ready.test (training API) | PARTIAL | — |
| UI-MRG-08 | Destructive actions go through Confirm | MRG:78; SD:35 | Models.tsx:187-225; Machines.tsx:203-232; Recipes.tsx:450-452 | journeys | BUILT | — |
| UI-UC-01 | Use case → primary + fallback model, visible and changeable | UC:62-74,81 | Models.tsx:119-148; Products.tsx:108-110 | frontend-ready.test | BUILT | — |
| UI-UC-02 | Promotion is explicit: shadow → canary → live, each owner-approved with its evaluation report | UC:83 | Models.tsx:207-213 (backup → main only) | none | PARTIAL | No shadow or canary step and no report link |
| UI-UC-03 | Retire or rebuild the 4 demo templates | UC:88 | recipe list shows the old templates (recipes.test) | recipes.test | OWNER-DECISION | Waiting on the owner |

## 2. Gaps (everything not BUILT), ranked

### High
1. **Live CLI terminals, Paste, sessions, terminal placement, "Change this run"** (UI-WS-03, -27, -29, -30, -32, UI-SHELL-09). This is the core of "NexusHub becomes the main workspace". Today every cloud answer is copied and pasted by hand.
2. **Recipe test runs are not built, yet a ★ still unlocks Publish** (UI-REC-08, -09). A recipe can be published without ever having run.
3. **Published recipes never reach New chat → Recipe** (UI-WS-17, UI-REC-10). Recipes cannot actually be used; the launcher's "Recipe" is a fixed 4-step chain.
4. **v1 features with no v2 home** (UI-MRG-01/02/03/05/06, UI-PROD-17, UI-WS-51, UI-HOME-30). Debate questions cannot be answered from v2; published APIs, providers, batches and the queue exist only in `/classic`. `/classic` cannot be retired until these land.
5. **The Alibaba trial still shows in Models, Settings and the Settings guide** (UI-MOD-16, UI-SET-14, UI-GUIDE-06). It contradicts the 20 Nov ask. It is fixed in PR 179, which needs merging.
6. **Needs-you is read-only** (UI-HOME-29, -30, -31). There is no approve / decline / later and no "Work on N selected"; the Home inbox cannot act.
7. **Load has no Confirm** (UI-MACH-03). The spec lists this as a MUST.
8. **⌘K is missing, but the Settings guide tells the owner to use it** (UI-SHELL-11, UI-GUIDE-06). That POC step will fail.

### Medium
9. Status sentence missing on 6 pages (UI-SHELL-07). The owner has to read the page to know whether all is well.
10. Products page: projects module is stale, no Requests, no per-use-case tiles, "Make a product" / "Formalize as product" missing (UI-PROD-16, -01, -09, -14, -15, -04, -06, -07, -12). The control room cannot show work done for a product.
11. Gemini shows "not set up" on Home while Models and Workspace offer it (UI-HOME-36). The pages disagree.
12. Project planning session and planned threads (UI-WS-42, -48). Projects can't be planned the agreed way.
13. Toolbelt Library is all placeholder and has no guide (UI-TB-02..06, -08). It can't be POC-tested.
14. "You'll run" line has no quiet-hours check and no token estimate (UI-WS-19). The owner could start a run at a blocked time without warning.
15. Inbox drawer and Esc work on Home only (UI-SHELL-10, -12, UI-INBOX-01). Behaviour is inconsistent between pages.
16. Models: download disabled; no shadow / canary promotion (UI-MOD-08, UI-UC-02). New models can't be brought in from the UI.
17. Machines console gaps, CI runner, temperature, scout / Lab rows on the schedule (UI-MACH-06, -07, -12, -14).
18. Settings stubs: owner-switch flip, Trash restore, Inbox notifications, About (UI-SET-07, -10, -11, -13, -16, -03).
19. Recipe AI help: Describe uses fixed rules; Claude's suggestion, rule check and Ask Claude are not built (UI-REC-03, -04, -15, -20); Chat view is enforced at Publish, not Save (UI-REC-05).
20. Workspace partials: thread workspace window empty, history lacks files / tools / skills, Spin off not linked, no re-paste, no new-project entry on Home, product screen lacks the shared tree, toolbelt items and starting files missing (UI-WS-05, -33, -35, -39, -40, -44, -45, -47, -14, -20, -50).
21. `/legacy` still routed (UI-SHELL-14, UI-AUD-07). The old app is still reachable.
22. Raw ids shown instead of plain words (UI-SHELL-04). Too technical, the same complaint as audit T1.
23. One-list rule only partly followed (UI-SET-18, -19). New rules and actions need hand edits on several screens.
24. Home ticker "waiting" item, S3 states, plan usage limits, usage meter (UI-HOME-03, -20, -25, UI-SHELL-26, -27).
25. Synapse edges on Home only (UI-SHELL-02).

### Low
26. Mobile layout and phone canvas (UI-SHELL-25, UI-REC-21). Planned for last.
27. Dates use the browser's time zone outside Home (UI-SHELL-23).
28. Product colours differ on 3 pages and reuse tool colours (UI-SHELL-03).
29. 13 px body text and non-focusable clickable spans (UI-SHELL-22).
30. Views not in the URL: Models view, Settings section, selected recipe (UI-SHELL-19).
31. Not built from `components/ui` / `words.ts` (UI-SHELL-20). The spec should be updated to match plan 2.
32. Light theme rule superseded (UI-SHELL-21). No action.
33. Audit partials: success-rate warning, best-model highlight, approve deploy, prompt library, training screen (UI-AUD-03..06, UI-MRG-07).
34. LATER items: UI-MOD-15, UI-MACH-15, UI-REC-26, UI-SET-17.
35. Owner decisions: service key shown once vs never (UI-PROD-13); retire the demo templates (UI-UC-03).
36. Not verified as rendered: REC-22, -23, -24; TB-01, -07; and the visual items (HOME-06..14, -19, -21, -26, -27, -33..35, SHELL-01, -05, -17, WS-22, -49, PROD-10, -19, MOD-17). Code exists, nothing tests it.

## 3. Orphans (built with no requirement behind it)
- Launcher "Templates" quick picks: Quick duel, Debate, Ask everyone, Draft → review (ws/Launcher.tsx:99-103).
- Fixed Recipe roles Draft / Review / Check / Polish (ws/shared.ts:13). They stand in for real recipes.
- "✎ Rename" a chat (ws/ChatView.tsx:140).
- SIT-only "pretend a main model / 419c is down" buttons (Models.tsx:156, Machines.tsx:160). Backed by the plan 2 note, not the spec.
- Retire "↶ Bring back" restore (Models.tsx:221). Reasonable, but not specified.
- Toolbelt page's left "SETTINGS" mini-menu (Toolbelt.tsx:100-114). Copied from the mockup.
- Backup and recurring-job items drawn on the Home day dial (Home.tsx:80-85,96).
- Pre-filled booking job text "Stage 2 training" (Machines.tsx:253).
- Deep sweep "1st Saturday" (Toolbelt.tsx:65). The spec only says monthly.
- Settings › About "Last checks" row (Settings.tsx:110).

## 4. Data honesty (hardcoded or assumed values shown as if real)
No `Math.random`, sample fixtures or invented numbers were found in `web/src/studio2`. These places show states or visuals that are not measured:
1. **Gemini "not set up"** is hardcoded on the Home branch and usage row (Home.tsx:215,416). It reads nothing, and the spec says Gemini CLI is installed.
2. **Kimi branch** is always drawn "off" (Home.tsx:214). Only the label reads the local-only flag.
3. **Local usage bar is always 100% full** whenever a call count exists (Home.tsx:417, `fill = 1`). It looks like "at the limit".
4. **"All systems up"** shows when no health chip is ✗, even if chips are "—" (not measured) (Home.tsx:294).
5. **"Test run rated ★"** ticks ✓ in the Publish checklist although no test run exists (Recipes.tsx:255,263-266,400-402).
6. **"Always-on rules 🔒"** lists rules such as "Paper money only" and "Downloads need your OK" (ws/shared.ts:16, shown at ws/Projects.tsx:95, Workspace.tsx:218, Projects.tsx:170). shared/guardrails.ts:3-4 says some of these are not yet enforced.
7. **Unknown machines count as online.** A machine missing from fleet data is treated as answering (`?? true` at ws/shared.ts:27, Models.tsx:54), so the launcher can say "✓ all can run" without a measurement.
8. **Quiet hours typed into the UI three times** (Home.tsx:15, Machines.tsx:14, Settings.tsx:57), copying server/routes/machines.ts:15. Correct today, but they can drift apart.
9. **Static descriptions shown as facts:** machine notes (Machines.tsx:14-15, e.g. "up to 3 models loaded · CI runner"), cloud tile lines (Models.tsx:11), Claude / Gemini key rows (Settings.tsx:65), Products descriptions (Products.tsx:14-19).
10. **Scout cadence and trusted sources** are hardcoded in the page (Toolbelt.tsx:14-20,65-74). They are labelled "agreed plan" and "not running yet", which is honest, but "1st Saturday" is invented.
11. **"Every change asks you to Confirm"** on the Settings panel (Settings.tsx:143), but Appearance changes save on one click without a Confirm.
12. **PR 179 note:** on main, Home hides the Alibaba trial with UI filters (Home.tsx:192,263) while the data still holds it, and Models still shows a "☁ ALIBABA CLOUD TRIALS" tile (Models.tsx:93-94). PR 179 removes the trial at the source.

---

# Appendix B — Server / platform

# NexusHub RTM: server and platform behaviour

Scope: `server/**`, `config/model-registry.json`, `tests/*.test.ts`. Reviewed on main (ff07ca2) + PR 178 (`home-mac-memory-lanes`, 394f1aa). The main checkout is now plain main, so anything PR 178 adds is marked "fixed in PR 178 (unmerged)".
**PR 179 note:** read at commit 9f8518d (`git diff main...9f8518d`), the same commit the corrected `remove-alibaba-trial` branch now points at. "Fixed in PR 179 (unmerged)" means that commit.
**Test run (offline, isolated temp DB and stand-in models):** `npx tsx --test tests/*.test.ts` gave 218 pass, 0 fail, 0 skipped, in 16 s. Three Unity compile cases ran but skip their compile step internally because Unity is not installed here.
**Live DB check (read-only):** `data/nexushub.db` still holds provider `alibaba-intl` (disabled, offline) and an unnamed `prov-05e68a78…` (disabled). No provider row stores an `apiKey` today.

Status words: BUILT (code + test) · BUILT-UNTESTED · PARTIAL · MISSING · STUB · CONTRADICTS · OWNER-DECISION.

Source key: SPEC = `docs/superpowers/specs/2026-11-18-nexushub-studio-v2-design.md`, PLAN = `docs/superpowers/plans/2026-11-19-studio-v2-sit-and-shell.md`, FE = `docs/FRONTEND-API.md`, SVC = `docs/SERVICES.md`, MP = `docs/MODEL-PLATFORM.md`, ML = `docs/MODEL-LIFECYCLE.md`, PF = `docs/MODEL-PORTFOLIO.md`, RM = `docs/ROADMAP-2026-11.md`, UC = `docs/USE-CASES.md`, TPD = `docs/TOKEN-PLAN-DESK.md`, CCB = `docs/CLAUDE-CODE-BRIDGE.md`, GR = `shared/guardrails.ts`, OWNER = owner rules in the brief.

## 1. Traceability table

### System, security, persistence

| ID | Requirement | Source | Build | Test | Status | Gap note |
|---|---|---|---|---|---|---|
| SV-SYS-01 | Health endpoint is public and holds no secrets; it reports version, commit, busy, draining, persistence, localOnly, env, brain, referee | FE:124, PLAN:158 | server/index.ts:108-123 | security O4, sit, local-only, persistence | BUILT | The 503 "degraded" path when persistence fails has no test |
| SV-SYS-02 | `/api` needs the admin token; the server refuses to start on a network interface without one | FE:21,123 | index.ts:49-55,126; auth.ts:60-72 | security S1 (13-49) | BUILT | |
| SV-SYS-03 | Admin token stored hashed | SPEC:342 | auth.ts:60-72 compares against the plaintext env token; auth.ts:90-93 puts the raw token in the cookie | none | CONTRADICTS | The token sits in plain text in `.env` and in the cookie |
| SV-SYS-04 | Unknown `/api` and `/v1` paths get a JSON 404; errors come back as JSON, never a stack trace | - | index.ts:170-187 | security O4 | BUILT | |
| SV-SYS-05 | Drain before deploy: new service calls get 503 + Retry-After | SVC:179 (NH-4) | index.ts:152-156; routes/services.ts:511-515 | round2 NH-4 | BUILT | Caller: scripts/deploy.sh:50 |
| SV-SYS-06 | SIT copy: fleet-changing actions are dry runs; health says `env: sit` | PLAN:51-171 | server/sit.ts:5; tailscale.ts:213,277,342,445; machines.ts:98 | sit.test | BUILT | The dry run for **load** (machines.ts:98) is not in sit.test |
| SV-SYS-07 | POC test sheet: pass/fail + note per guide step, validated, survives restart | PLAN:177-275 | routes/pocTests.ts:18-20 | poc-tests.test | BUILT | |
| SV-SYS-08 | One guardrails list; each rule names its enforcing file and test | SPEC:368-373, PLAN:279-345 | shared/guardrails.ts:8-13 | guardrails.test | PARTIAL | Only 6 rules. Deletes-to-Trash, downloads-ask, quiet hours and no-remote-installs are left out (GR:3 ponytail). `cloud-kept-out` still says "cloud trials" (PR 179 rewords it) |
| SV-SYS-09 | Live metrics are measured only: failures by outcome, percentiles, null when nothing answered; Prometheus text | GR:12 | services/liveMetrics.ts:40-48,94-120; index.ts:163-166 | live-metrics.test | BUILT | |
| SV-SYS-10 | Unmeasured values return null, never invented numbers | OWNER; SVC:58 | routes/system.ts:52-53,65 hard-code `avgGpuPercent: 0`, `avgCpuPercent: 0`, `meshVramPercent: 0`; providers.ts:151-162 and providerService.ts:200-208 fill missing resources with 0 | security (redaction only) | CONTRADICTS | `/system/monitor` and `POST /providers/:id/test` (`vramUsedMb ?? 0`) report 0 for unmeasured values |
| SV-SYS-11 | A debate cut off by a restart resumes once, then fails honestly; slot counters reset | - | index.ts:213-233; engine/requests.ts (resumeAfterRestart) | persistence R1, D2 | BUILT | |
| SV-SYS-12 | No invented numbers: `Math.random` is not used in server code | - | - | static.test C2 | BUILT | |
| SV-SYS-13 | Long model answers are not cut by Node's hidden 5-minute timeout | - | net.ts:123-125; index.ts:70 | http-client.test | BUILT | |
| SV-PER-01 | All platform state lives in SQLite with dirty-row snapshots; a corrupt row is survived; history is capped | - | store.ts:43-84; db.ts | persistence D1, D2, X1, D3 | BUILT | |
| SV-PER-02 | Owner overrides and small stores are atomic JSON files (deployments, model status, bookings, workspace, products, settings, POC) | ML:33-34 | modelRegistry.ts:229 (writeJsonAtomic) | all redirected to temp files by tests/helpers.ts:46-77 | BUILT | |
| SV-PER-03 | Legacy plaintext gateway keys are hashed in place; keys from the public seed are revoked | - | index.ts:189-209 | persistence D2, security S3 | BUILT | |
| SV-PER-04 | A database seeded before 20 Nov drops the removed Alibaba provider and its overrides | OWNER | main: missing. PR 179: state.ts (REMOVED_PROVIDER block), modelRegistry.ts `dropProviderFromOverrides` | PR 179: persistence.test (new case) | PARTIAL | Fixed in PR 179 (unmerged). The live DB still has `alibaba-intl` |

### Model platform and registry

| ID | Requirement | Source | Build | Test | Status | Gap note |
|---|---|---|---|---|---|---|
| SV-MODEL-01 | One registry of models, use cases, deployments, hosts and services, re-read when the file changes | MP:99-100, UC:81 | modelRegistry.ts:109-120; config/model-registry.json | registry.test | BUILT | |
| SV-MODEL-02 | Role locks: koinon serves only `yuga.manas.signal`, checked on every call path | MP:88,111; GR:8 | modelRegistry.ts:128-140; executor.ts:182; services.ts:272; localChat.ts:106; runner.ts:103; machines.ts:84; modelsTry.ts:17; modelLifecycle.ts:19 | registry.test 9-15,70; models-try; machines | BUILT | |
| SV-MODEL-03 | A deployment uses its primary, else the first usable fallback with the reason named; nothing usable is a loud error | SVC:27,58; UC:66 | modelRegistry.ts:321-356 | registry.test 25-49 | BUILT | |
| SV-MODEL-04 | A pinned model never falls back | SVC:24 | modelRegistry.ts:361-385 | services.test 196 | BUILT | |
| SV-MODEL-05 | Every debate seat survives 419c going offline | PF:67 | registry `seat.*` fallbacks | registry.test 40 | BUILT | `manifold.validator` has no fallback; UC:71 allows that |
| SV-MODEL-06 | Panels name roles (deployments), not fixed models; broken demo seats are rebuilt | UC:21,82 | modelRegistry.ts:389+; state.ts (assignSeatDeployments) | registry.test 55 | BUILT | |
| SV-MODEL-07 | Promote: the new version becomes primary and the old primary moves to `fallbacks[0]`; rollback undoes it in one step; a cloud model never enters `manifold.*` | ML:28-34; FE:108 | modelRegistry.ts:250-264,293-297; training.ts:110-133 | frontend-ready 56-77; alibaba-trial (a) | BUILT | |
| SV-MODEL-08 | Promote refuses YUGA and role-locked models ("YUGA hidden and locked") | SPEC:318,320 | training.ts:110-125 checks local-only only. The backup route does check (modelLifecycle.ts:13,19) | none | PARTIAL | koinon could be promoted into any deployment. The call-time lock then makes that service fail loudly |
| SV-MODEL-09 | Add or remove a backup; a cloud model never backs up a Manifold job; YUGA is refused | SPEC:320; PLAN:742 | modelLifecycle.ts:10-24 | model-lifecycle 12-25 | BUILT | |
| SV-MODEL-10 | Retire is refused while the model is a main; restore brings it back | SPEC:320 | modelLifecycle.ts:26-44 | model-lifecycle 26 | BUILT | |
| SV-MODEL-11 | A retired model cannot sit exams | - | runner.ts:105 | none | BUILT-UNTESTED | |
| SV-MODEL-12 | Downloading a model asks per model | SPEC:320; RM:90 | none; catalog.ts:51 gives only an install command | none | MISSING | PLAN:742 says "not built yet" |
| SV-MODEL-13 | Model register with scores and their source | FE:103 | routes/exams.ts:75 | exams 118, model-lifecycle | BUILT | |
| SV-MODEL-14 | Model platform view: use cases, what serves each now, role locks, trained layers | FE:106 | modelPlatform.ts:132-154 | model-lifecycle, alibaba-trial | BUILT | |
| SV-MODEL-15 | Fleet load: loaded models per machine, measured or null; `loadedGb` null unless every size is known | FE:117; OWNER | modelPlatform.ts:57-78,112-130 | converge (fleet/load) | BUILT | |
| SV-MODEL-16 | Mac free memory measured through `lms ps --json` (LM Studio sizes); a missing tool gives null, not 0 | OWNER | modelPlatform.ts:44-54,65-72 | lms-sizes.test (PR 178) | MISSING | Fixed in PR 178 (unmerged); on main, LM Studio model sizes are always null. Uses size on disk as a stand-in for memory. The server returns no free-memory number; Home subtracts loaded from 128 GB. Laya and the Mac's Ollama memory are not in `lms` |
| SV-MODEL-17 | Try in a chat: local models only, YUGA refused, time measured, tokens null when unknown | PLAN:740 | modelsTry.ts:9-29 | models-try.test | BUILT | |
| SV-MODEL-18 | Catalog of models you could add, with fit per machine; unknown capacity gives null | FE:106 | catalog.ts:51-62 | none | BUILT-UNTESTED | |
| SV-MODEL-19 | Alert in the Studio when a main model is down and its backup takes over | SPEC:320 | `serving.usedFallback/reason` in modelPlatform.ts:140; phone alert | none for this | PARTIAL | No server event or Inbox item. The UI works it out from machine status |
| SV-MODEL-20 | Speed per model, measured live | SPEC:321 | modelPlatform.ts:85-107 (median and p90 over 24 h) | not verified that any test checks these numbers | BUILT-UNTESTED | |
| SV-MODEL-21 | Kolibri-1 download (79 GB) to 419c for evaluation | MP:141 | registry `kolibri-1` status candidate | - | OWNER-DECISION | |
| SV-MODEL-22 | Prompt modes written in each model's own syntax | - | modelRegistry.ts:193-205 | registry.test 98 | BUILT | |
| SV-MODEL-23 | Qwen called in raw chat mode, which avoids Ollama's tool-call crash (QW-1) | PF:74 | registry `promptFormat: chatml-raw` (lines 39,128,137) | converge 207; registry 92,114 | BUILT | |
| SV-MODEL-24 | YUGA's night window detected; exams avoid it | MP:93 | modelRegistry.ts:90-101; runner.ts:174-179 | registry.test 80 | BUILT | The owner relaxed the window on 8 Oct (registry hosts notes) |
| SV-MODEL-25 | Shadow referee candidates are recorded beside the live one and never decide | ML:43 | trainer/shadow.json; training.ts:98; services/layaReferee.ts | referee-check 54; frontend-ready 43 | BUILT | |
| SV-MODEL-26 | Every trained version listed: data size, held-out result, tuned line | FE:107 | training.ts:94 | frontend-ready 34 | BUILT | |
| SV-MODEL-27 | Kimi off: no deployment depends on Kimi | OWNER; GR:11 | registry `seat.coordinator` primary = `kimi-cloud`, falling back to Gemma | registry tests (seat survival) | PARTIAL | Works at run time through the fallback, but the map still names Kimi as main |

### Providers, cloud and keys

| ID | Requirement | Source | Build | Test | Status | Gap note |
|---|---|---|---|---|---|---|
| SV-PROV-01 | Providers: list, add, edit, test, remove, check all | FE:113 | routes/providers.ts:22-178 | security, many others | BUILT | DELETE is a hard delete (providers.ts:169-178), not Trash |
| SV-PROV-02 | Provider URLs limited to loopback, tailnet, the Kimi host or `ALLOWED_PROVIDER_HOSTS` | - | net.ts:67-74 | security S4 | BUILT | |
| SV-PROV-03 | A PUT cannot overwrite server-owned fields | - | providers.ts:10-13,72 | security S5 | BUILT | |
| SV-PROV-04 | Watchdog re-checks every provider every 30 s | - | index.ts:234; services/providerService.ts | not verified | BUILT-UNTESTED | |
| SV-PROV-05 | Cloud detection fails closed: flagged, Kimi or Gemini type, cloud route, or a host off the owner's machines | GR:10 | modelRegistry.ts:155-166 | alibaba-trial 59 (cloud-guard.test in PR 179) | BUILT | |
| SV-PROV-06 | A cloud provider stops at its daily token cap; usage ledger holds counts only | GR:10 | cloudSpend.ts:40-72; providers.ts:27-29 | alibaba-trial (d) | BUILT | After PR 179 no cloud provider uses it; the code is kept as a guard |
| SV-PROV-07 | Alibaba = Token Plan, paste only; NexusHub has no Alibaba provider or route | OWNER; TPD:12-17; SPEC:11 | main: seed.ts:123-140 (`alibaba-intl`); 18 `alibaba-intl` references and 3 trial models in model-registry.json; Coding Plan code in providerService.ts:99-100,125-130 | alibaba-trial.test | CONTRADICTS | Fixed in PR 179 (unmerged): seed, registry, `allowExams` and Coding Plan code removed; test renamed cloud-guard.test |
| SV-PROV-08 | Kimi off: never probed, brain jobs on a local model, a Kimi seat runs on the local brain | OWNER; GR:11 | providerService.ts:147-149; brain.ts:152-156; executor.ts:186; `.env NEXUSHUB_LOCAL_ONLY=true` | local-only.test; today H2 | BUILT | The code default is off (config.ts:69), so the rule depends on `.env` |
| SV-PROV-09 | No paid cloud API without the owner's scope | OWNER; MP:90; RM:88 | net.ts:67-74 (a new cloud host needs an `.env` allowlist entry) | security S4 | BUILT | A legacy Gemini SDK path is still in executor.ts:318-336 (would run if a gemini provider and key were added) |
| SV-PROV-10 | Deletes go to Trash | RM:91 | only recipe retire (recipes.ts:146-156). Providers, workflows, templates, APIs, nodes, batches and service keys are hard-deleted | recipes 68 only | PARTIAL | Other reviewer owns the rule; recorded here as server behaviour |
| SV-KEY-01 | Provider keys never returned (list, create, update, monitor, refresh) | GR:9; FE:33 | providerService.ts:103-106 (redactProvider); providers.ts:23,61,101,166; system.ts:70 | security S2 | BUILT | |
| SV-KEY-02 | Keys live in files only | OWNER; RM:89 | providerService.ts:111-131 reads `apiKeyFile`, **but** `apiKey` is editable (providers.ts:11) and POST stores `payload.apiKey` (providers.ts:140), which persists to the SQLite `providers` table | none | CONTRADICTS | Any caller of POST/PUT `/providers` can put a key into the database |
| SV-KEY-03 | The env Kimi key is sent only to the Kimi host | - | providerService.ts keyFor (Kimi origin check) | security S2 (106) | BUILT | |
| SV-KEY-04 | Service keys stored hashed and "never shown" | SPEC:275 vs FE:33,86; CCB:19-23 | services.ts:694-712 (hash stored, key returned once) | services 57; rotate-key | OWNER-DECISION | The spec says never shown; the FE contract and the bridge say shown once (piped straight into a file). Pick one rule |
| SV-KEY-05 | Published API keys: strong, hashed, shown once, rotation kills the old key, repeated bad keys throttled | FE:64,95 | publishedApis.ts:72-82,133-145; apiGateway.ts:48-93 | security S3 | BUILT | |
| SV-KEY-06 | Settings › Keys: file exists, readable, last changed; never a value | SPEC:342 | settings.ts:58-59 | settings 37 | PARTIAL | Lists `data/provider-keys` only; `data/service-keys/*.key` is not shown |
| SV-KEY-07 | Keys never logged | OWNER | timing log has no text (services.ts:426); no key in console lines (index.ts:205 names the slug only) | static S3; local-chat 181 | BUILT | |
| SV-KEY-08 | Service key rotation writes an owner-only file and never prints the key | CCB:25 | scripts/rotate-service-key.py | rotate-key.test | BUILT | |
| SV-KEY-09 | The desk never reads `~/.qwen` or key folders | TPD:15,25 | services/desk.ts:52,95 | token-plan-desk 123,156 | BUILT | |

### Local chat, the Claude Code bridge, tools

| ID | Requirement | Source | Build | Test | Status | Gap note |
|---|---|---|---|---|---|---|
| SV-CHAT-01 | `local.chat` OpenAI-style door for Qwen Code (Laguna, Ornith, Qwen; streaming; 2 at once; 600 s) | SVC:21 | localChat.ts:73-211; index.ts:75 | local-chat 114-160 | BUILT | |
| SV-CHAT-02 | `local.chat` never reaches a cloud provider, even when the registry lists one | SVC:21 | localChat.ts:106-112; registry `localOnlyUseCases` | local-chat 162 | BUILT | |
| SV-CHAT-03 | `local.chat` call text never kept; one timing line per call | SVC:21 | localChat.ts | local-chat 181 | BUILT | |
| SV-CHAT-04 | `/v1/models`: a `local.chat` key sees exactly its models, OpenAI-style | - | gateway.ts:231-; localChat.ts:42 | local-chat 169 | BUILT | |
| SV-CHAT-05 | Qwen Code usage per UAE day and model, numbers only | TPD:43-45 | localChat.ts:226; services/qwenUsage.ts:62 | local-chat 206; token-plan-desk 139 | BUILT | |
| SV-CHAT-06 | `claude.assist` + MCP bridge (`nexushub_ask`, `nexushub_status`): local only, 1 at a time, 600 s, text kept 30 days | CCB:3-12; RM:27 | registry `claude.assist`; scripts/mcp/nexushub-mcp.ts | mcp-bridge.test | BUILT | |
| SV-CHAT-07 | A usage meter for every tool; unmeasured shows "—" | SPEC:14 | Qwen Code only (qwenUsage.ts) | as above | PARTIAL | No meter for Claude Code, Gemini CLI or Kimi |
| SV-CHAT-08 | Every tool window is a live terminal; terminal routes are loopback only | SPEC:141-143 | none | - | MISSING | Build piece 3, not started |
| SV-CHAT-09 | Paste flow: NexusHub builds the prompt, types it in, the owner presses Enter, the answer is captured | SPEC:213-224 | workspace.ts:103-128 stores `paste` answers and their prompt | workspace.test | PARTIAL | No terminal type-in or capture; the answer is pasted back by hand |

### Workspace, products, recipes

| ID | Requirement | Source | Build | Test | Status | Gap note |
|---|---|---|---|---|---|---|
| SV-WS-01 | Chats saved with run types and AI counts (single 1, duel 2, debate with a judge, ask all 3-5, recipe 2-4) | SPEC:155-175 | workspace.ts:81-90 (debate `[2,2]` + optional judge, line 83) | workspace 16,35 | BUILT | "Debate 2-3 with a judge" is read as 2 debaters + judge |
| SV-WS-02 | The workspace store never calls a model; local answers come through `/models/try` | - | workspace.ts:2-4 | workspace.test | BUILT | |
| SV-WS-03 | YUGA never offered; Kimi refused while off | SPEC:159 | workspace.ts:35-41 | workspace 41 | BUILT | |
| SV-WS-04 | One question gives an answer spot per AI per round, plus the judge | SPEC:202-208 | workspace.ts:103-112 | workspace 35 | BUILT | |
| SV-WS-05 | Move a chat to a new or existing project or a product, or a project into a product; product rules ticked first | SPEC:185-194 | workspace.ts:139-168 | workspace 51,68 | BUILT | "Rules" is a yes/no tick: no product rules are stored. The product name is free text, not checked against `products.ts:10` |
| SV-WS-06 | Undo a move for 10 minutes; nothing is deleted | SPEC:196-197 | workspace.ts:27,170-185 | workspace 51 | BUILT | |
| SV-WS-07 | New project: brief, team, machines, toolbelt mode, folder, rules | SPEC:226-237 | workspace.ts:46-56,132-137 | workspace 68 | BUILT | |
| SV-WS-08 | Project history: every run, decision, file change, tool call | SPEC:246 | none | - | MISSING | |
| SV-WS-09 | Planning session (thread 0), planned threads with "needs", spin off | SPEC:247-252 | none | - | MISSING | |
| SV-WS-10 | Workspace window: project folder files and terminals | SPEC:245 | none | - | MISSING | |
| SV-WS-11 | Toolbelt Library (Library, Inbox, Scouting, Creator Lab) with sandbox guards | SPEC:295-311 | none | - | MISSING | |
| SV-WS-12 | Inbox (build piece 2) | SPEC:17,42 | none | - | MISSING | |
| SV-WS-13 | "You'll run" line: tokens and Alibaba asks (estimate), 419c memory and quiet-hours check | SPEC:177-182 | quiet check only, via `POST /bookings {dryRun}` (machines.ts:45-72) | machines 39 | PARTIAL | No estimate endpoint |
| SV-PROD-01 | Products: Manifold, Greyspace, CineForge, SIDESHOW; YUGA is never a product | SPEC:260 | products.ts:10 | products 35 | BUILT | |
| SV-PROD-02 | Template per product on a 12-column grid; core modules can't be removed; versions kept; undo | SPEC:261-272 | products.ts:24-73 | products 17,35 | BUILT | Grid fixed at 7 rows |
| SV-PROD-03 | Making a product (name, use cases written to the registry, template, toolbelt, keys) | SPEC:276-283 | none (product list hard-coded) | - | MISSING | |
| SV-PROD-04 | Each product's AIs, toolbelt, recipes and rules stored and inherited by its projects | SPEC:261,280 | none | - | MISSING | |
| SV-PROD-05 | Service keys module per product | SPEC:269,275 | keys exist per service (services.ts:694), not per product | services.test | PARTIAL | |
| SV-REC-01 | Old panels listed as recipes; YUGA never offered | SPEC:346 | recipes.ts:24-50,68-72 | recipes 20 | BUILT | |
| SV-REC-02 | Save draft makes a version; a loop needs max rounds | SPEC:362 | recipes.ts:57-66,82-110 | recipes 28 | BUILT | |
| SV-REC-03 | Check flags missing tools, paid APIs, chat view; guardrail lines always shown | SPEC:351 | shared/recipes.ts (checkRecipe); recipes.ts:111 | recipes 40 | BUILT | |
| SV-REC-04 | Publish needs a clean check and a ★; a model change shows "needs re-check" | SPEC:351,362 | recipes.ts:52-54,118-145 | recipes 51 | BUILT | |
| SV-REC-05 | Retire to Trash | SPEC:363 | recipes.ts:146-156 | recipes 68 | BUILT | No restore endpoint (Settings › Trash is list only, settings.ts:61) |
| SV-REC-06 | Test run in a sandbox (no product data, paper money, pauses for paste steps) | SPEC:351,362 | none. `/rating` only records the owner's ★ (recipes.ts:118-128) | - | MISSING | |
| SV-REC-07 | Run a recipe (the Recipe run type) | SPEC:163 | none (workspace stores recipe chats; nothing runs the stages) | - | MISSING | |
| SV-REC-08 | Run history per recipe; cost "—" until measured | SPEC:363 | `tests[]` on the recipe | recipes 51 | PARTIAL | |
| SV-REC-09 | ✦ Describe / generate from a prompt, using real fleet seats | SPEC:363 | templates.ts:117 | validation-fixes N9 | BUILT | |

### Debates, published APIs, gateway

| ID | Requirement | Source | Build | Test | Status | Gap note |
|---|---|---|---|---|---|---|
| SV-DEB-01 | Debates: create, start, pause, cancel, respond, rate, delete, stream named events | FE:52-63,129 | workflows.ts:37-318 | engine C3, C9; converge | BUILT | pause and cancel have no test |
| SV-DEB-02 | Converge stop rules; the Laya referee must confirm sign-off | UC:43 | engine/converge.ts | converge.test; referee-check | BUILT | |
| SV-DEB-03 | Every score shows its source (laya, judge_llm, dry_run, unavailable) | FE:32 | engine/orchestrator.ts:411,483 | converge, today 135 | BUILT | |
| SV-DEB-04 | Ask the panel: instantiate a panel into a debate | FE:47,74 | templates.ts:320 | none | BUILT-UNTESTED | |
| SV-DEB-05 | Save a debate as a panel | FE:65 | workflows.ts:319 | none | BUILT-UNTESTED | |
| SV-DEB-06 | Advisor (design, refine, testgen, publish-review, sessions, accept/reject) on local models | FE:76-80 | routes/advisor.ts:21-170; advisorService.ts:27-30 | none | BUILT-UNTESTED | |
| SV-DEB-07 | Batches with dependencies; a cycle ends the batch | FE:55 | routes/batches.ts:13-160; engine/batches.ts | engine C10 | BUILT | pause, reset and delete have no test |
| SV-API-01 | Publish a debate panel as an API; key shown once | FE:64,93 | publishedApis.ts:47-100 | security; validation N4 | BUILT | |
| SV-API-02 | Calls on/off; rate and concurrency limits 1..10000 | FE:94 | publishedApis.ts:103-131; apiGateway.ts:27-46,118 | validation N4 | BUILT | |
| SV-API-03 | Rotate key, delete | FE:95-96 | publishedApis.ts:133-156 | security S3 | BUILT | |
| SV-API-04 | `POST /v1/run/<slug>` (async or wait) and poll the result | FE:98 | gateway.ts:61-117 | engine, persistence, security | BUILT | The poll route `requests/:id` has no test |
| SV-API-05 | Anthropic-style `/v1/messages`: refuses `stream: true`; hanging up stops the run | - | gateway.ts:119-228 | engine C11, C15 | BUILT | |
| SV-API-06 | Queue: list, dispatch, cancel (stops the in-flight model call) | FE:54 | publishedApis.ts:158-222 | engine C7, C11 | BUILT | |
| SV-API-07 | Contract tests: accepted advisor cases run as dry runs, judged by the brain | FE:97 | contractTestService.ts; publishedApis.ts:224-252 | none | BUILT-UNTESTED | |
| SV-API-08 | OpenAPI doc per API | FE:98 | publishedApis.ts:254 | none | BUILT-UNTESTED | |
| SV-API-09 | CORS on `/v1` only; webhooks to private addresses refused; redirects not followed | - | index.ts:86-95; net.ts:76-110 | security S1, S4; validation N11, NH-01 | BUILT | |

### Model services

| ID | Requirement | Source | Build | Test | Status | Gap note |
|---|---|---|---|---|---|---|
| SV-SVC-01 | Standard envelope: status, result, confidence, provenance (model, provider, fallback + reason, latency, queue); numbers measured or null | SVC:44-58 | services.ts:127-165,238-355 | services 57,100 | BUILT | |
| SV-SVC-02 | Public read-only `GET /v1/services` and `/v1/calendar` with no secrets; every POST needs a key | SVC:38 | services.ts:500-509,61-77 | services 58,281; converge 259 | BUILT | |
| SV-SVC-03 | A key per caller; revoke | SVC:64 | services.ts:694-712 | services 57 | BUILT | |
| SV-SVC-04 | Concurrency per card (2 at once) | SVC:18-19 | services.ts:218-236 (waits for a free slot) | services 252 | BUILT | SVC:18,177 still say 429 when busy; the code waits instead. Doc is stale |
| SV-SVC-05 | Each card's time limit gives `failed: deadline` / 504 | SVC:67,177 | services.ts runModel (outcome `timeout`) | not verified | BUILT-UNTESTED | |
| SV-SVC-06 | Options: pin, maxTokens cap, json, schema override, unsupported schema keywords refused, thinking on/off | SVC:24-28,225-229 | services.ts:238-355 | services 196,267,327; round2 NH-7 | BUILT | |
| SV-SVC-07 | Maker-checker: an APPROVE with a failing check is refused | SVC:19 | services.ts:334 (`inconsistent`) | exams 340; services | BUILT | |
| SV-SVC-08 | Feedback levels VERIFIED → BACKTESTED → PAPER_HELD → GRADUATED; only up; only the caller's own calls | SVC:181-188 | retention.ts:36-63; services.ts:593-625 | services 125; retention 27 | BUILT | |
| SV-SVC-09 | Call text kept 30 days; unverified calls purged hourly; checker negatives kept | SVC:6,181 | services.ts:359-371,690; retention.ts:65 | retention 15,52 | BUILT | |
| SV-SVC-10 | Training export by level, verified calls only | SVC:188 | services.ts:682; retention.ts:71 | services 125; retention 38 | BUILT | |
| SV-SVC-11 | `manifold.learning`: its own service and key, never used for training | SVC:190-193 | registry services | services 179 | BUILT | |
| SV-SVC-12 | Every `manifold.*` use is local only: a hard rule in code, with a test | RM:50; MP:90 | modelRegistry.ts:168-181,321-356 | alibaba-trial 70,106 (cloud-guard in PR 179) | BUILT | |
| SV-SVC-13 | Timing log of every call, no call text; rotates at 50 MB | SVC:58 | services.ts:401-436 | services 290; live-metrics 23 | BUILT | |
| SV-SVC-14 | `nexushub.decide` (Think Tank) as a workflow service | SVC:12 | services.ts:167-206 | converge 242 | BUILT | |
| SV-SVC-15 | `greyspace.check`: house-rule lint + compile | - | services.ts:96-125 | services 235 (compile skipped without Unity) | BUILT | |
| SV-SVC-16 | `nexushub.screenplay` (CineForge E1) | - | registry service | services 327 | BUILT | |
| SV-SVC-17 | CineForge content/video jobs: uploads, 202 jobs, cancel, licence gate | RM:34 | content.ts; services.ts:438-492,555-592 | content.test (fake engine) | STUB | No real engine is registered (content.ts:213 registers only the test stand-in). `/v1/services` still reports it available (services.ts:80) |
| SV-SVC-18 | Services overview and per-service call stats | FE:85 | services.ts:626-680 | stats: services, local-chat. Overview: none | BUILT | Overview has no test |
| SV-SVC-19 | Referee decisions are internal only, never served to products | SVC:79-80 | services/layaReferee.ts | referee-check | BUILT | |

### Machines, 419c, Today, desk, exams

| ID | Requirement | Source | Build | Test | Status | Gap note |
|---|---|---|---|---|---|---|
| SV-MACH-01 | Book a window: checks quiet hours (419c 04:30-07:45 and 18:10-18:45 UAE) and clashes, offers the next free slot, saves only on Confirm | SPEC:328,332 | machines.ts:13-76 | machines 39-59 | BUILT | The 24 GB floor check is put off to "when the job starts" (machines.ts:60), and nothing checks it then |
| SV-MACH-02 | Load refused if the machine would drop under the 24 GB floor or past its model limit; YUGA refused | SPEC:332 | machines.ts:78-106 | machines 65-78 | PARTIAL | Counts only Ollama's `/api/ps` (machines.ts:94). On the Mac, LM Studio's Laguna (~71 GB) and Laya are ignored, so the floor check is wrong there. Ollama machines only |
| SV-MACH-03 | YUGA is never touched (unload, free GPU memory) | GR:8 | tailscale.ts:445-505 (no `model` means unload all); purge-vram 277-340 | machines 83; sit | CONTRADICTS | Unload-all and purge on the Mac also unload YUGA's koinon; there is no YUGA guard (load has one) |
| SV-MACH-04 | Calendar: bookings, recurring slots, who is up now | FE:118 | services.ts:379-397; training.ts:102 | services 281; frontend-ready 50 | BUILT | |
| SV-MACH-05 | Phone alert after 15 min down, one when back, held in quiet hours; backup-failure notice | SPEC:332 | phoneAlert.ts:14,23-110 | phone-alert.test | BUILT | The phone address is never exposed (status has no URL, phoneAlert.ts:54) |
| SV-MACH-06 | Tailscale nodes: list, add (literal IP), refresh, ping, remove | FE:114 | tailscale.ts:81-183 | security S4 (add, list) | BUILT-UNTESTED | refresh, ping and delete have no test. Refresh names what it can't measure but leaves zeros (tailscale.ts:197) |
| SV-MACH-07 | Benchmark (real tokens/s) and free GPU memory | FE:115-116 | tailscale.ts:213-275,277-340,342-444 | sit (dry run only) | BUILT-UNTESTED | The real path has no test |
| SV-MACH-08 | Live console: calls/min, queue, swaps, response times, errors, CI runner; "—" until measured | SPEC:329,332 | liveMetrics.ts | live-metrics | PARTIAL | No queue, swaps or CI runner |
| SV-MACH-09 | "Why slow?", CI runner status, temperature and power | SPEC:333 | none | - | MISSING | SHOULD items |
| SV-MACH-10 | 419c scheduler: one priority queue, booked swap slots, auto reload after reboot, jobs check bookings | RM:17-20,31; GAP OP-1 | none. Exams check only the YUGA window (runner.ts:174) | - | MISSING | W5 |
| SV-MACH-11 | Status call for Manifold: resident models, Gemma state, lead marker | RM:46 | `/v1/calendar` `now` gives availability only (services.ts:390-391) | services 281 | PARTIAL | |
| SV-MACH-12 | Last backup time | SPEC:333 | liveMetrics.ts:57 | not verified | BUILT-UNTESTED | |
| SV-MACH-13 | Today: machines now, needs you, recent results; mark as seen | FE:44-45 | routes/today.ts:42-80; services/today.ts:67-170 | today.test | BUILT | |
| SV-MACH-14 | One machine count everywhere; Kimi switched off is not counted | FE:46 | shared/machines.ts; today route | today H2 | BUILT | |
| SV-MACH-15 | In-flight calls tracked with their machine and model | - | services/activeWork.ts:16-24 | today H1 | BUILT | |
| SV-MACH-16 | Reserved Manifold factory block 05:30-07:00, or an explicit "unavailable" | RM:47 | not verified (config/bookings.json has Manifold entries) | - | OWNER-DECISION | RM:37 says the owner decides |
| SV-DESK-01 | Hand-off desk: task folder with TASK.md, copy command, handed-off, abandon, RESULT.md collected, limits, symlink ignored | TPD:22-65 | routes/desk.ts:24-85; services/desk.ts | token-plan-desk 32-139 | BUILT | |
| SV-DESK-02 | NexusHub never calls the Token Plan, never starts `qwen` or `qwen -p`, no "run all" | TPD:12-17 | static scan in the test | token-plan-desk 156 | BUILT | On main the test exempts the "W6 trial seed"; PR 179 tightens it |
| SV-DESK-03 | Kimi CLI lane | TPD:73-78 | desk lanes are config (desk.ts:39) | - | OWNER-DECISION | Waits for Kimi to come back on |
| SV-EXAM-01 | Exam board; run an exam per use case (model, laya, laya-head, service); read a run | FE:104 | routes/exams.ts:47-73; exams/runner.ts | exams.test | BUILT | |
| SV-EXAM-02 | An unreachable model gives a failed run, not a 0% score | GAP §process | runner.ts | exams 174 | BUILT | |
| SV-EXAM-03 | Exams respect role locks; `manifold.*` exams never run on cloud | MP:88 | runner.ts:103-104 | alibaba-trial | BUILT | PR 179 drops the `allowExams` exception |
| SV-EXAM-04 | Exams on different model servers run in parallel | - | runner.ts | exams 313 | BUILT | |
| SV-EXAM-05 | Exams wait outside the YUGA window unless the owner overrides | MP:93 | runner.ts:174-179 | not verified | BUILT-UNTESTED | |

**Counts (158 rows, main):** BUILT 105 · BUILT-UNTESTED 14 · PARTIAL 15 · MISSING 14 · STUB 1 · CONTRADICTS 5 · OWNER-DECISION 4. With PR 178 merged, SV-MODEL-16 becomes BUILT. With PR 179 merged, SV-PROV-07 and SV-PER-04 close.

## 2. Gaps, ranked

**High**
1. **SV-KEY-02:** POST/PUT `/providers` accept `apiKey` and save it in SQLite. This breaks "keys live in files only"; a key typed into a form ends up in the database and its backups.
2. **SV-MACH-03:** unload-all and free GPU memory on the Mac also unload YUGA's koinon, so a Studio click can break YUGA's live signal.
3. **SV-PROV-07 / SV-PER-04:** main still carries the Alibaba trial (seed provider, 3 cloud models, Coding Plan code) and the live DB holds `alibaba-intl`. Fixed only in PR 179, which is unmerged.
4. **SV-MACH-02:** the 24 GB floor check on the Mac ignores LM Studio's memory (~71 GB for Laguna), so a load can push the Mac under the floor.

**Medium**
5. **SV-SYS-10:** `/system/monitor`, new providers and node refresh report 0 for GPU, CPU and temperature they never measured. This breaks "unmeasured = null".
6. **SV-SYS-03:** the admin token is plain text in `.env` and the cookie; the spec says it is stored hashed.
7. **SV-MACH-10 / OP-1:** there is no 419c scheduler, and jobs don't check bookings. OP-1 was due the week of 2 Nov; batch work can still starve live products.
8. **SV-MODEL-08:** promote doesn't check role locks or YUGA. A wrong promote breaks a live service; it is only caught when the service is called.
9. **SV-SVC-17:** the content/video service has no real engine but is listed as available, so CineForge jobs would wait forever.
10. **SV-MODEL-12:** no download flow exists (a spec MUST and an owner rule).
11. **SV-REC-06/07:** recipes can't run, including in the sandbox. Publish is gated by a ★ the owner gives without a real test run.
12. **SV-MODEL-27:** `seat.coordinator` still names Kimi as main. It only works because Kimi is reported offline.
13. **Advisor, contract tests, instantiate, promote-to-template:** these work with no test at all (14 BUILT-UNTESTED rows).

**Low**
14. **SV-KEY-06:** Settings › Keys does not list `data/service-keys`.
15. **SV-SVC-04:** SERVICES.md still promises 429 when busy; the code queues instead.
16. **SV-KEY-04:** "never shown" (spec) vs "shown once" (FE contract) for service keys needs one owner rule.
17. **SV-WS-05:** product rules are a yes/no tick and the product name isn't checked against the product list.
18. **SV-CHAT-07:** usage meters exist for Qwen Code only.
19. **SV-PROV-08:** Kimi-off depends on `.env`; the code default is on.
20. **SV-PROV-10:** deletes are permanent except recipe retire. The other reviewer owns this rule.

## 3. GAP-REGISTER status (docs/GAP-REGISTER.md)

| ID | Register says | Now | Evidence |
|---|---|---|---|
| OP-1 | scheduled, week of 2 Nov | **open, overdue** | Bookings exist (machines.ts:45, config/bookings.json) but are advisory. No job checks them; exams check only the YUGA window (runner.ts:174). W5 scheduler not built |
| SG-1 | scheduled, week of 26 Oct | **open, overdue** | No code or exam change found for `manifold.validator` re-cut |
| SG-2 | open | **open** | Candidates still in shadow (trainer/shadow.json); no head promoted |
| ST-1 | exam rebuilt; rescore pending | **open in register, probably closable** | Exam rebuilt (#90). The live DB has 38 `manifold.strategy_generation` exam runs, the latest on 15 Nov, so the rescore seems done; the register was not updated |
| TR-1 | (a) done; (b) week of 26 Oct | **(a) closed, (b) open** | (a) trainer/score_candidates.py:33 + trainer/test_score_tune.py; (b) no evidence of judging the shadow raw p |
| GS-1 | closed | still holds | exams.test 479 (tests briefs scored 4/2/0) |
| LG-4 | closed | holds, but the register contradicts itself | Closed at GAP:46, yet the standing table (GAP:66) still says "LG-4 open". Per-call schema available (services.ts) |
| SV-1 | closed | not verifiable here | `OLLAMA_FLASH_ATTENTION=0` lives on 419c, not in the repo |
| GM-1 | closed | holds | runner.ts:277 (`timeoutMs: 600_000`) |
| LG-5 | closed | holds | services.ts:334 (`inconsistent` refusal); exams 340 |
| LG-6 | closed | Manifold side | not checkable in NexusHub |
| LG-3 | closed | holds | exams/scoring.ts:411 (READ_ONLY_TOOLS) |
| LG-2 | closed | holds | exams/scoring.ts:470-472 (leftover placeholder flagged) |
| LG-1 | closed | holds | exams/scoring.ts:376 (`parseToolCall`) |
| LG-0 | closed | Manifold side | not checkable |
| QW-1 | closed | holds | registry `promptFormat: chatml-raw` (lines 39,128,137); converge 207 |

The standing table (GAP:61-66) matches the registry: `manifold.supervisor` is Qwen3.8 with Laguna as backup.

## 4. Orphans

**Routes with no caller found** (text search of web/src, scripts, web/prototypes; may miss built-up URLs):
- Batches: `POST /orchestrator/batches/:id/start|pause|reset` and `DELETE /orchestrator/batches/:id`. FE:55 lists a Batches tab; no UI calls them.
- `POST /orchestrator/dispatch` and `POST /orchestrator/requests/:id/cancel`: no UI.
- `POST /workflows/:id/pause` and `POST /workflows/:id/promote-to-template`.
- `GET /published-apis/:id/contract-tests`: only `/run` is called.
- `GET /advisor/sessions/:id`, `GET /exams/runs/:id`, `GET /desk/tasks/:id`, `GET /desk/tasks/:id/result`.
- `POST /system/benchmark`, `DELETE /tailscale/nodes/:id`.
- `GET /services/:id/calls/stats` and `/training-export`: owner tooling.
- `GET /api/v1/metrics`: Prometheus, external only.
- `GET /api/v1/openapi.json`: registered in tailscale.ts:506, an odd home.

**External callers only (not orphans):** `/v1/run/:slug/requests/:id`, `/v1/services/:id/feedback`, `/v1/files*` and `/v1/services/:id/jobs*` (Manifold, CineForge).

**Code with no current requirement:**
- `GET /system/monitor` (system.ts): legacy, hard-coded zeros, replaced by `/fleet/load` and `/metrics/live`.
- Gemini SDK path in executor.ts:318-336: a prototype leftover.
- `services/kimiCli.ts` and the Kimi branches: dead while local-only is on.
- `cloudSpend.ts`: after PR 179 there is no cloud provider left to cap (kept as a guard).
- Content-video job framework: no engine.
- Live DB rows `alibaba-intl` and `prov-05e68a78…`: disabled data, no requirement.

## 5. Untested endpoints (28)

- `GET /api/v1/auth/status`
- `POST /api/v1/auth/logout`
- `GET /v1/run/:slug/requests/:requestId`
- `POST /api/v1/orchestrator/batches/:id/pause`
- `POST /api/v1/orchestrator/batches/:id/reset`
- `DELETE /api/v1/orchestrator/batches/:id`
- `POST /api/v1/tailscale/nodes/:id/ping`
- `POST /api/v1/tailscale/nodes/:id/refresh`
- `DELETE /api/v1/tailscale/nodes/:id`
- `POST /api/v1/workflows/:id/pause`
- `POST /api/v1/workflows/:id/cancel`
- `POST /api/v1/workflows/:id/promote-to-template`
- `POST /api/v1/templates/:id/instantiate`
- `GET /api/v1/published-apis/:id/contract-tests`
- `POST /api/v1/published-apis/:id/contract-tests/run`
- `GET /api/v1/published-apis/:id/openapi.json`
- `GET /api/v1/openapi.json`
- `GET /api/v1/catalog/models`
- `GET /api/v1/services/overview`
- Advisor, all 9: `GET /advisor/sessions`, `GET /advisor/sessions/:id`, `POST /advisor/design`, `/refine`, `/refine-template`, `/testgen`, `/publish-review`, `/sessions/:id/suggestions/:sid/accept`, `/reject`

**Only the SIT dry run is tested:** the real paths of `POST /tailscale/nodes/:id/benchmark`, `/purge-vram` and `POST /system/benchmark`, plus the SIT dry run of `POST /system/providers/:id/load`.

Method: route list from `app.<verb>('…')` in server/ (145 routes, plus 2 advisor routes written over several lines), matched against `/v1` and `/api/v1` paths in tests/*.ts (template values and path constants filled in).

---

# Appendix C — Operations & safety rules

# RTM: Operations, safety and standing owner rules (NexusHub)

Reviewed 23 Nov 2026, read-only. Repo: `/Users/apurv2793/Claude only/NexusHub` (checkout on branch `home-mac-memory-lanes` @394f1aa; `main` @ff07ca2; live :3200 reports commit `ce360af`, env `prod`, localOnly true; SIT :3400 reports 394f1aa, env `sit`).

Status key: **ENFORCED** = code, config, test or script blocks the violation. **PARTIAL** = some paths blocked, others open. **HABIT-ONLY** = depends on the agent or owner following it. **VIOLATED** = evidence of a breach. **N/A** = nothing in this repo to enforce.

## 1. Traceability table

| ID | Rule / requirement (plain English) | Source | Enforcement (file:line) | Test | Status | Gap note |
|---|---|---|---|---|---|---|
| OP-SIT-01 | The test copy (SIT) runs at 127.0.0.1:3400 from its own worktree (`~/NexusHub-SIT`) | docs/SIT.md:3; plan 2026-11-19 §Arch | scripts/sit.sh:9,16-17,31 (`PORT=3400 HOST=127.0.0.1`); .claude/launch.json:3 | none | ENFORCED (script) | The server does not check its own port. Only sit.sh sets 3400. |
| OP-SIT-02 | SIT uses a separate data folder `~/.nexushub-sit`, and nothing done in SIT reaches live data | docs/SIT.md:4-5 | scripts/sit.sh:10,21-26,32-36 (every `NEXUSHUB_*` file is pointed at `$DATA`) | none | PARTIAL | (a) If `NEXUSHUB_SIT=true` is set without `NEXUSHUB_DB`, the server falls back to the live DB (server/config.ts:40). Nothing refuses that. (b) sit.sh does not set `NEXUSHUB_TRASH_DIR`, so SIT deletes go to the real `~/.nexushub-trash` (server/routes/recipes.ts:14). The real Trash already holds `sit-e2e-*` files. |
| OP-SIT-03 | SIT never changes what a machine has loaded (load, unload, free GPU, benchmarks are dry runs) | docs/SIT.md:6-7; shared/guardrails.ts:13 | server/sit.ts:5-9; routes/tailscale.ts:214,278,343,446; routes/machines.ts:98 | tests/sit.test.ts:28-43 | ENFORCED | The machines "load model" dry run (machines.ts:98) has no test. sit.test covers only the tailscale routes. |
| OP-SIT-04 | SIT copies no phone alerts and no provider keys | docs/SIT.md:7 | scripts/sit.sh:32 (`ALERTS_FILE=/nonexistent`), :34 (`PROVIDER_KEYS_DIR=$DATA/keys`, empty) | none | ENFORCED (script) | Script only, no test. |
| OP-SIT-05 | A SIT build never touches the live `web/dist` | plan 2026-11-19; check.sh:21 comment | scripts/sit.sh:16-19,29 (builds inside the worktree) | none | ENFORCED (script) | none |
| OP-DEP-01 | The live app runs on port 3200 and serves `web/dist` | owner rule | `.env` PORT=3200 (gitignored, not in repo); server/index.ts:254-257; LaunchAgent `com.nexushub.server` (WorkingDirectory = main checkout) | none | PARTIAL | The port lives only in the untracked `.env`. The code default is 3000 (config.ts:27), and the plist sets no PORT. |
| OP-DEP-02 | Only `main` builds `web/dist` | CLAUDE.md "Before every commit"; check.sh:21-22 | scripts/check.sh:21-26 (a branch builds into a throwaway temp folder) | none | **VIOLATED** (residual) | `npm run build` (package.json:12, web/package.json `build`) has no guard. Every file in `web/dist/assets` is dated **19 Nov 17:28 +04**. The reflog shows the checkout was then on branch `build-studio-v2-shell` (commits 17:25 to 17:30). No main build has replaced it since: the deploy of ce360af (20 Nov 02:10) did not rebuild dist. So the live Studio is very likely still serving that branch build. |
| OP-DEP-03 | The live server runs only main's code | deploy.sh header; owner 12 Oct | scripts/deploy.sh:15 (refuses off main) | none | PARTIAL | The live server is launchd `KeepAlive=true` from the shared working tree, which is now on branch `home-mac-memory-lanes`. A crash or reboot would restart the live app on branch code. The server never checks which branch it booted from (index.ts:102 only records the commit). |
| OP-DEP-04 | Deploy only when the owner explicitly says so | owner rule | none (deploy.sh asks nobody) | none | HABIT-ONLY | Any session can run `bash scripts/deploy.sh` or `launchctl kickstart`. Neither `~/.claude/settings.json` nor the project has any deny or ask permission rules. |
| OP-DEP-05 | Deploy waits out freeze windows and drains calls first | AUDIT-HANDOFF C3; deploy.sh:19-24 | scripts/deploy.sh:21-35 (freeze and quiet wait), :44-52 (drain) | none | PARTIAL | `--force` skips all of it. Its window is 05:05–07:30 UAE, not the owner's 419c quiet hours of 04:30–07:45. No test. |
| OP-DEP-06 | Deploy re-runs the full checks before any restart | CLAUDE.md | scripts/deploy.sh:41 | none | ENFORCED | none |
| OP-CI-01 | CI uses zero GitHub-hosted minutes; it runs only on the self-hosted runner on 419c | CLAUDE.md; ci.yml:2-5 | .github/workflows/ci.yml:13 `runs-on: [self-hosted, linux, 419c]`. Runner `419c-nexushub` is online (labels self-hosted, Linux, ARM64, 419c) | none | PARTIAL | Repo Actions permission is `allowed_actions: all`. A new workflow using `ubuntu-latest` would spend hosted minutes, and no test or lint checks `runs-on`. |
| OP-CI-02 | Work goes branch → PR → CI green before merge | CLAUDE.md "Ground rules" | none in repo. Branch protection and rulesets return HTTP 403 ("Upgrade to GitHub Pro or make this repository public") | none | HABIT-ONLY | In practice it has been followed: the last 42 first-parent commits on main all came through PRs, and the last 15 merged PRs were SUCCESS or docs-only (#167-169, #171). Nothing technically blocks a red merge or a direct push. deploy.sh does not check CI status. |
| OP-CI-03 | Docs-only changes skip CI and the local checks | ci.yml:7; .githooks/pre-push:2 | ci.yml:7 `paths-ignore`; .githooks/pre-push:4-5 | none | ENFORCED | By design. |
| OP-CI-04 | Local checks run before every push | CLAUDE.md; check.sh:3 | .githooks/pre-push:6; `core.hooksPath=.githooks` set in this clone | none | PARTIAL | Each clone must opt in, and `--no-verify` bypasses it. On a branch with no upstream, the hook only diffs `HEAD~1` (pre-push:4), so a docs-only last commit skips checks for earlier code commits. CI is the backstop. |
| OP-CI-05 | The pre-push hook needs node on PATH (`~/.hermes/node/bin`) | owner rule | scripts/check.sh:5; deploy.sh:13; sit.sh:7; plist PATH | indirect (every hook run) | ENFORCED | none |
| OP-CI-06 | Only one check run at a time (shared test ports) | check.sh:6-7 | scripts/check.sh:8-16 (mkdir lock, 15-minute stale lock) | none | ENFORCED | none |
| OP-CI-07 | CI pauses during 419c freezes and GPU windows | ci.yml:3-4 comment | not in repo (runner-side, Manifold's D1) | none | HABIT-ONLY (from the repo) | Can't be checked from here. The stated freeze, 05:05–07:30, differs from the owner's 04:30–07:45 quiet hours. |
| OP-TEST-01 | Tests run offline: no real model, Laya or Kimi calls | CLAUDE.md; tests/helpers.ts:8-13 | tests/helpers.ts:60-66 (Kimi CLI `/nonexistent`, Kimi, Laya and heads at `127.0.0.1:1`), :53 (LMS `/nonexistent`), :49 (alerts `/nonexistent`), :71 `LOCAL_ONLY=false`, :80 `ALLOWED_PROVIDER_HOSTS=''` | all suites via testServer | ENFORCED (config) | There is no network block. A new env var or default path that isn't pinned in helpers.ts would quietly reach real services. |
| OP-TEST-02 | Tests never touch the owner's real `data/`, Trash, keys or calendar | tests/helpers.ts comments | tests/helpers.ts:48-78 | frontend-ready.test.ts:63-64 | ENFORCED | Not pinned: `NEXUSHUB_MODEL_REGISTRY`, `NEXUSHUB_TRAINER_DIR`, `NEXUSHUB_DESK_LANES`. These are read-mostly repo files. |
| OP-HON-01 | Never make up numbers; anything not measured shows "—" or "not measured" | CLAUDE.md; README honesty contract; shared/guardrails.ts:12 | server/services/liveMetrics.ts; Studio `Measured` component (CLAUDE.md "Studio rules") | tests/live-metrics.test.ts | PARTIAL | The test covers live metrics only. Nothing checks every screen or score. The rule is upheld screen by screen through review. |
| OP-SEC-01 | Keys are never returned by any endpoint | CLAUDE.md; guardrails.ts:9 | server/services/providerService.ts; routes/services.ts:702 (shown once, only at creation) | tests/security.test.ts:81-118, 182-202; scripts/smoke.sh `t_providers`/`t_apis` | ENFORCED | none |
| OP-SEC-02 | Keys are stored hashed, or not at all | CLAUDE.md | routes/services.ts:699 (`keyHash: sha256`); auth.ts:10-30 | security.test.ts:182 | ENFORCED | none |
| OP-SEC-03 | Keys live only in files readable by the owner alone | owner rule | scripts/rotate-service-key.py:39-42 (0600, atomic); data/service-keys/* and data/provider-keys/* are all mode 600 | tests/rotate-key.test.ts:23 | ENFORCED | none |
| OP-SEC-04 | Keys never appear in logs | owner rule | rotate-service-key.py (never prints a key); hub-gate.py:52-53 (no headers logged) | rotate-key.test.ts:24 | PARTIAL | No general log scrubbing and no log test. Today's scan found 0 key-like strings in data/*.log and ~/.nexushub-sit/*.log. |
| OP-SEC-05 | Keys never appear in chat | owner rule | none | none | HABIT-ONLY | none |
| OP-SEC-06 | Retired keys go to `~/.nexushub-retired-keys` | owner rule | none (no script) | none | HABIT-ONLY (followed) | The folder exists with one retired key (alibaba, 20 Nov), mode 600. Nothing moves keys there automatically. |
| OP-SEC-07 | Key, env and data files never get committed | CLAUDE.md | .gitignore:7-9 (`.env*`, `!.env.example`, `data/`) | none | ENFORCED | git history shows no `.env`, `*.key`, `*.token` or `data/` file ever added. |
| OP-SEC-08 | The admin API is open only on loopback; any network bind needs a token | AUDIT-HANDOFF S1 | server/auth.ts:60-71; config.ts:34; index.ts boot refusal | security.test.ts:13-60 | ENFORCED | none |
| OP-SEC-09 | Over the 419c tunnel, only Manifold's two service calls and health get through | hub-gate.py:2-8 (owner 17 Nov) | scripts/hub-gate.py:21-27 | `python3 scripts/hub-gate.py check` (self-check) | PARTIAL | The self-check is not part of check.sh or CI. |
| OP-DATA-01 | Deletes go to Trash or `~/.nexushub-trash`, never hard-deleted | owner rule; settings.ts:60 | routes/recipes.ts:14,151-153 (recipe → trash file); routes/settings.ts:60-61 (Trash viewer) | none for the trash move | PARTIAL | Only recipes (and workspace moves, workspace.ts:11) follow it. shared/guardrails.ts:3 says outright that this rule is "not yet enforced". |
| OP-DATA-02 | (same rule): other delete paths | owner rule | Hard deletes (removed from state, then DB `DELETE`, db.ts:63,77): routes/workflows.ts:272-279, providers.ts:169-177, templates.ts:99, batches.ts:152, publishedApis.ts:146, tailscale.ts:172. Timed sweeps: services/content.ts:194-203 (30-day `fs.rmSync`), retention purge (services/retention.ts) | tests/retention.test.ts:15 (asserts that deleting happens) | **VIOLATED** (in code) | Six legacy Control Room delete routes erase for good. The retention and content sweeps may be owner-approved exceptions (retention.ts cites owner 2026-10-09/13), but no written rule carves them out. |
| OP-KIMI-01 | Kimi is off and every "brain" job runs locally | CLAUDE.md "Current owner setting"; guardrails.ts:11 | config.ts:69 (opt-in env); .env `NEXUSHUB_LOCAL_ONLY=true`; services/brain.ts:154; engine/executor.ts:186 (reroutes Kimi seats); providerService.ts:147 | tests/local-only.test.ts:32-72 | PARTIAL | The default is **off** (`=== 'true'`). It is on only because of the untracked `.env`, and the plist doesn't set it. executor.ts:266 still calls `kimiComplete` directly, protected only by the check at :186. |
| OP-COST-01 | No paid APIs without scope; cloud models locked to their jobs under a daily cap | guardrails.ts:10; AUDIT-HANDOFF W6 | server/cloudSpend.ts:48-50; modelRegistry.ts:174 `assertLocalOnly`; executor.ts:201-203; exams/runner.ts:104; localChat.ts:111 | tests/alibaba-trial.test.ts (incl. :232 Coding Plan key → provider off) | ENFORCED | none |
| OP-TRADE-01 | Paper money only, no real trading | owner rule | No broker or order code in NexusHub. "Paper" appears only as feedback labels (routes/services.ts:605-614) | n/a | N/A | Trading lives in Manifold. |
| OP-YUGA-01 | Never touch YUGA data or models (qwen3-koinon-t1, qwen3:30b-a3b) | owner rule; guardrails.ts:8 | modelRegistry.ts role locks (:122); routes/modelLifecycle.ts:7,13,29; recipes.ts:15,29; workspace.ts:35-50; services.ts:272; exams/runner.ts:103 | tests/registry.test.ts; exams.test.ts:119; alibaba-trial.test.ts:97 | ENFORCED (server) | The guards match on `koinon` and `yuga.` locks. `qwen3:30b-a3b` is a mapped seat (modelRegistry.ts:378), protected only if the registry role-locks it. Scripts and trainer have no guard. |
| OP-YUGA-02 | Leave YUGA's night window alone | guardrails.ts:8 | exams/runner.ts:174-187 `inYugaWindow` | exams tests | ENFORCED (exams) | Only exams check it. Batches, training and Kolibri do not. |
| OP-MODEL-01 | Each model download needs the owner's OK for that model | owner rule | The server has no download path; catalog.ts:103 only shows an `ollama pull` command | none | PARTIAL | scripts/419c/download-cineforge-models.sh:17, setup-kandinsky6.sh:31 (`hf_hub_download`) and trainer `from_pretrained(a.model)` (ettin_head.py:63-64) download with no gate. The owner's OK is recorded only in comments (download-cineforge-models.sh:2). guardrails.ts:3 says it is "not yet enforced". |
| OP-419-01 | All training runs on 419c | owner rule | trainer/train_on_419c.sh; saturday-training.sh:8 | none | PARTIAL | trainer/ettin_head.py:62 and laya_heads.py fall back to CPU or Apple GPU (MPS), so they would train on the Mac without complaint. |
| OP-419-02 | 419c keeps 24 GB of memory free | owner 16-17 Nov | routes/machines.ts:13,86 (model load refused); scripts/419c/render/agent.py:52,257-263; compare/stage1.py:222 | tests/machines.test.ts:65; scripts/419c/render/test_agent.py:24 (run by check.sh:26) | PARTIAL | trainer/train_on_419c.sh only writes the GPU-window marker (:24). It never checks free memory. |
| OP-419-03 | 419c quiet hours: 04:30–07:45 and 18:10–18:45 UAE | owner rule | routes/machines.ts:14-15,57 (bookings); scripts/compare/stage1.py:48,173 | tests/machines.test.ts:39 | PARTIAL | train_on_419c.sh has no time check. deploy.sh:21-23, kolibri-window.sh:46 and the CI comment use the older 05:05–07:30 window, so 04:30–05:05 and 07:30–07:45 are unguarded for those jobs. |
| OP-419-04 | The agent never installs software, uses sudo or changes systemd on 419c | owner rule | scripts/419c/render/install.sh:2,10 (needs root, labelled "ONE-TIME owner step") | none | HABIT-ONLY | Nothing technical stops an agent `ssh 419c sudo …`, since there are no permission deny rules. setup-kandinsky6.sh:22-26 and download-cineforge-models.sh:37 run `uv pip install` on 419c as the user, which is a remote install. |
| OP-PROD-01 | A product's code changes only in that product's own session | owner rule | none. Server code writes to no other product's repo (grep of homedir and absolute paths) | none | HABIT-ONLY | none |
| OP-UI-01 | Every page has a "? Guide" | Studio v2 spec; guide/types.ts:1 | web/src/studio2/frame.tsx:6-13; guide/registry.ts:10-13 | tests/poc-tests.test.ts (stores results only) | PARTIAL | `/toolbelt` (StudioV2App.tsx:69) has no guide, so its button is disabled (registry.ts:13). `/legacy` has none. No test checks that every route has a guide. |
| OP-GOV-01 | Each guardrail lists its plain words, the file that enforces it and the test that proves it | guardrails.ts:1-2 (owner 19 Nov) | shared/guardrails.ts:7-14 | tests/guardrails.test.ts:11-24 | ENFORCED | The test only checks that the files exist, not that they enforce or prove the rule. The register holds 6 rules; 4 owner rules are admitted missing (guardrails.ts:3). |
| OP-CONT-01 | The render stack on 419c stays offline, inventoried and egress-blocked (layers L1-L6) | CONTENT-SECURITY-TEST-PLAN.md; RENDER-SETUP-CHECKLIST.md | scripts/419c/render/agent.py, render.nft, install.sh, t3-check.sh | test_agent.py (in check.sh:26); T-series manual | PARTIAL | L3/L4 depend on the owner's one-time install. The acceptance tests are manual. |

**Counts (46 rows):** ENFORCED 19 · PARTIAL 17 · HABIT-ONLY 7 · VIOLATED 2 · N/A 1.

## 2. Gaps, ranked

### High
1. **The live front-end is not main's build (OP-DEP-02/03).** `web/dist` dates from a branch build (19 Nov 17:28, `build-studio-v2-shell`). The shared checkout that launchd keeps alive is on a feature branch, so a crash would restart live on branch code. *Guard:* run live from a dedicated main-only worktree, or have the server refuse to boot (or flag it on health) in prod when `git branch --show-current` ≠ main or dist's build commit ≠ the running commit. Make `npm run build` refuse on a non-main branch. Then do a proper `deploy.sh`, with the owner's OK.
2. **Deploying needs the owner's word, but nothing asks for it (OP-DEP-04).** *Guard:* add a Claude Code `ask` permission rule for `bash scripts/deploy.sh*` and `launchctl kickstart*`, and/or a typed confirmation in deploy.sh.
3. **Hard deletes still exist (OP-DATA-02).** Six legacy delete routes erase for good. *Guard:* one shared trash helper (write a JSON copy to `~/.nexushub-trash`, then remove), a test per route, and written owner exceptions for the retention and content sweeps.
4. **"Kimi off" rests on one untracked `.env` line (OP-KIMI-01).** *Guard:* make local-only the default (opt out with `NEXUSHUB_LOCAL_ONLY=false`), or set it in the LaunchAgent plist. Add a test that a missing env means local-only.
5. **"CI green before merge" can't be enforced on this GitHub plan (OP-CI-02).** *Guard:* a small `merge-pr` script that refuses unless `gh pr checks` is green, plus a deploy.sh check that the main commit has a green run.

### Medium
6. **SIT isolation lives only in sit.sh (OP-SIT-02).** The server should refuse `NEXUSHUB_SIT=true` when the DB path is the live `data/nexushub.db`, and sit.sh should also set `NEXUSHUB_TRASH_DIR` (and `NEXUSHUB_LMS_BIN`, `NEXUSHUB_QWEN_DIR`).
7. **Quiet hours and memory floor are uneven (OP-419-02/03).** Bookings and renders check them; `train_on_419c.sh`, `deploy.sh`, `kolibri-window.sh` and the CI hold use 05:05–07:30 or nothing. Put the windows in one shared file and test it.
8. **Model downloads in scripts are ungated (OP-MODEL-01).** Require an allow-list file of owner-approved models that the download scripts and trainer check first.
9. **Remote installs and sudo on 419c (OP-419-04).** Add `ask` or `deny` permission rules for `ssh 419c* sudo*` and `ssh 419c* *install*`.
10. **A new workflow could spend hosted minutes (OP-CI-01).** Add a test that every `.github/workflows/*.yml` job has `runs-on` containing `self-hosted`, or limit Actions to the self-hosted runner group.

### Low
11. `/toolbelt` has no "? Guide" (OP-UI-01). Add a test that every Studio route has a guide.
12. The pre-push fallback to `HEAD~1` on new branches (OP-CI-04) can skip checks.
13. The `hub-gate.py check` self-test isn't run by check.sh or CI (OP-SEC-09).
14. No log scrubbing or log test for key patterns (OP-SEC-04).
15. The sit.test doesn't cover the machines "load model" dry run (OP-SIT-03).

## 3. Hygiene

**Stray or untracked files**
- `config/model-registry.json.bak-20261107-105224` (28 KB, untracked since 7 Nov; no key-like strings). Move it to `~/.nexushub-trash`.
- `docs/improvement/2026-11.md` is untracked (since 7 Nov). Commit it or trash it.
- `.claude/worktrees/` (5 agent worktrees) is **not gitignored**, so a careless `git add -A` would pick it up. Add `.claude/worktrees/` to .gitignore.
- `git worktree list` shows 17 *prunable* worktrees under the session scratchpad plus `~/NexusHub-SIT`. `git worktree prune` would clean the records (owner's call).
- `data/rescore-2026-10-19.sh` is an executable one-off script sitting in data/ (gitignored).

**Secret scan (tracked files, no values shown)**
- `sk-…` pattern: tests/alibaba-trial.test.ts:15 (obviously fake test value) and :232-233 (a test writing a placeholder Coding Plan key to a temp file).
- `nx_live_…` pattern: server/index.ts:190 (deny-list of the old public seed keys, which are dead by design and tested in security.test.ts:175); tests/persistence.test.ts:47,69,77 (legacy-row fixture); tests/security.test.ts:176 (the same dead seed keys).
- No GitHub, AWS, HF, Google, Slack, JWT or private-key patterns.
- History: no `.env`, `*.key`, `*.token` or `data/` file ever added. No commit adds a key-like string of 24+ characters.
- Runtime: every file in `data/service-keys` and `data/provider-keys` is mode 600. `.env` holds only PORT, HOST, LOCAL_ONLY and brain settings, no keys. Zero key-like strings in `data/*.log` and `~/.nexushub-sit/*.log`.

**CI status (NexusHub-Claude)**
- The last 12 runs (19-20 Nov) all completed **success** on `pull_request`.
- Open PRs #179 (`remove-alibaba-trial`) and #178 (`home-mac-memory-lanes`) are both green, not merged.
- Runner `419c-nexushub` is online. The repo is private; branch protection is unavailable on this plan.
- Still open from AUDIT-HANDOFF: T-FLAKY (first `npm test` after a fresh install sometimes fails 4-7 tests).

**Side note (outside this scope):** the tail of live `data/server.log` shows repeated `[phone-alert] not delivered: fetch failed / timeout`. The owner's phone alerts are currently not arriving.
