# NexusHub in Rust — standalone, secure Mac app (design)

Date: 6 Dec 2026 · Status: draft for owner review · Synced against TypeScript main `b9c7ec8`

## In plain words (for the owner)

- We build a second NexusHub, in Rust, as a real Mac app (its own window, its own icon). The TypeScript NexusHub keeps
  running your real work until the Rust one has caught up on everything.
- The two are built side by side. The Rust app answers the **same questions in the same format** as the TypeScript
  app, so the tests we already have for TypeScript can be pointed at the Rust app too. A part counts as done only when
  those tests pass on both. That is how the two keep each other honest.
- The window has a switch: show the **current React screens** or the **new Rust screens**, both talking to the Rust
  engine, so you can compare them and pick.
- Security goal, honestly worded: no app is unhackable. We aim for **much harder to break, damage contained, any
  break noticed**. Keys live in the Mac's Keychain (the Mac's built-in locked safe), chats are stored encrypted with a
  key per chat, every important act is written to a log that shows if anyone edits it, risky acts need your
  fingerprint (Touch ID), and the app can only talk to a short list of places and start a short list of programs.
- It is completely separate: own address (127.0.0.1:4200), own data folder, test data only. It never touches the live
  app (3200), the test copy (2200) or anything on 3500/3501.
- Built in parts; each part works on its own: 0 safe foundation → 1 models and machines → 2 chats and recipes →
  3 product services → 4 exams, Wall, guides, the rest. Phone app comes later from the same code.

Open questions for you are at the end (section 12).

## 1. Goals and non-goals

Goals
- Same HTTP API as the TypeScript server (paths, methods, JSON shapes, status codes), so `tests/*.test.ts` run
  against either engine.
- A Tauri 2 desktop app: Rust engine + window, later iOS/Android from the same core.
- Security as a first-class feature (section 7), not a later hardening pass.
- Each part shippable and testable alone; the owner can try it after every part.

Non-goals (for now)
- Moving real data or real work off the TypeScript app. Only test data until the whole Rust app is ready.
- New features the TypeScript app does not have, except the security layer and the screen switch.
- Multi-user. One owner on one Mac; the design leaves room for paired devices (section 9).

## 2. Architecture

```
┌──────────────── NexusHub-Rust.app (Tauri 2, one process) ────────────────┐
│  Window (WKWebView)                                                     │
│   ├─ switch: [React screens]  ←→  [Rust screens (Leptos)]               │
│   └─ both load from http://127.0.0.1:4200 and call its /api            │
│                                                                         │
│  engine (Rust library, axum HTTP server on 127.0.0.1:4200)              │
│   ├─ api/        same routes + JSON as server/routes/*.ts                │
│   ├─ store/      SQLite (rusqlite, bundled) + per-record encryption     │
│   ├─ vault/      Keychain items, key hierarchy, Touch ID gate           │
│   ├─ audit/      hash-chained append-only log                           │
│   ├─ fence/      the only HTTP client + the only process launcher       │
│   └─ parts 1-4   models/machines, chats/recipes, products, exams…       │
└─────────────────────────────────────────────────────────────────────────┘
       ▲ loopback only                     │ outbound only via fence
 Manifold / Greyspace / tests        Mac Ollama · LM Studio · 419c (Tailscale) · owner-approved hosts
```

Cargo workspace under `rust/` (three crates, no more until a part needs one):

| Crate | What | Builds |
|---|---|---|
| `rust/engine` | everything that matters: API, store, vault, audit, fence, parts 1-4 | lib + headless bin `nexushub-engine` (used by tests and CI-free local runs) |
| `rust/app` | Tauri 2 shell: starts the engine in-process, opens the window, Touch ID prompts, menu/tray | `NexusHub-Rust.app` |
| `rust/ui` | Leptos screens, compiled to WebAssembly with `trunk` | static files served by the engine at `/r/` |

Why the engine is a plain HTTP server inside the app (not Tauri IPC): Manifold, Greyspace and the test suite already
speak HTTP to NexusHub; keeping HTTP is what makes cross-validation and Part 3 possible. The window uses the same API,
so the screens are tested by the same path the products use.

Key crates (small, widely used, pure Rust where possible): `axum` + `tokio` (server), `rusqlite` with `bundled` (SQLite
compiled in, no system library), `serde_json`, `reqwest` with rustls (HTTP client, no OpenSSL), `chacha20poly1305` +
`sha2` + `hkdf` (RustCrypto), `security-framework` (Keychain), `objc2-local-authentication` (Touch ID), `tauri` 2,
`leptos` (CSR). `Cargo.lock` committed; new crates are added only when a part needs them.

## 3. Screens: Leptos, beside React

Choice: **Leptos (client-side, built with `trunk`)**.
- Reason 1: its signals model (small reactive values that update only what changed) is close to how the React screens
  already think about state, so porting a page is mostly translation, not redesign.
- Reason 2: it builds with `trunk`, which is already owner-approved; Dioxus needs its own `dx` CLI (another install)
  and its web target is less mature than its desktop target.
- Reason 3: the output is plain static files, served by the engine exactly like `web/dist`, so the switch is just
  two URLs on the same server.

Alternatives checked (6 Dec, owner asked):

| Option | Kind | Fit here | Verdict |
|---|---|---|---|
| **Leptos 0.8** | web (WASM), fine-grained signals | runs in the same window as React, smallest bundles, mature, `trunk` already approved | **chosen** |
| Dioxus 0.7 | web + desktop + mobile, signals, hot-patching | good; but needs its own `dx` CLI (another install), and its own mobile path overlaps Tauri's | runner-up: revisit if we drop Tauri for mobile |
| Yew | web, React-like hooks | older model, slower releases | no |
| Sycamore | web, SolidJS-like | pre-1.0, small community | no |
| Slint / egui / Iced | native (draws its own window, not web) | cannot sit beside the React screens behind one switch, and would not be checked through the same HTTP path | no |

The switch: the engine serves the React build (`web/dist`, built from the TypeScript repo at the synced commit) at `/`
and the Leptos build at `/r/`. The window's menu (and a small corner toggle) flips between them and remembers the
choice. Both talk to the same Rust API, so the React screens also cross-check the Rust engine's journey end to end.

Screen porting follows parts: a part's Rust screens ship with that part. Part 0 ships only a home/status page,
the vault/audit/security page, and the switch.

## 4. Parts and components

Each part lists what is built, which existing TypeScript tests must pass against Rust, and what the owner can try.
Test lists are a first cut, confirmed in each part's plan.

### Part 0 — Safe foundation
- Tauri window, app icon, menu, the screen switch, ad-hoc signed `.app`. The window signs in with a one-time link
  (single use, 30 s) so the admin token never sits in the page.
- Engine skeleton: `/api/v1/system/health`, admin token auth (Bearer + HttpOnly cookie, same as `server/auth.ts`),
  login, static serving, Host/Origin checks, the `NEXUSHUB_*` environment settings the test helper sets.
- Vault (section 7.2), encrypted store (7.3), audit log (7.4), Touch ID gate (7.5), network fence (7.6), program
  allow-list (7.7).
- Parity target (by test name; the rest of those files needs Part 1 routes): `S1: /api rejects requests without the admin token`,
  `O4: health is public JSON…`, `O4: malformed JSON body…` (security), `Kimi stays off when NEXUSHUB_LOCAL_ONLY…` (safety).
  `sit`, `rotate-key` and the cookie-login test move to Part 1 (they need providers/service keys); `static` checks
  TypeScript source and stays TypeScript-only.
- Owner tries: open the app, see health, flip the switch, add a test key (Touch ID), see it in the audit log, see the
  app refuse a host that is not on the list.

### Part 1 — Models and machines
- Model registry (`config/model-registry.json` shape), providers for Ollama, LM Studio, 419c over Tailscale.
- Machine line: one turn per machine at a time; Mac Ollama + LM Studio share one lane; 24 GB memory floor; quiet hours
  (04:30–07:45, 18:10–18:45 UAE: no model loads); products before chats; `chatThink` / `chatUnload`.
- Parity target: `machines`, `machine-queue`, `machines-models-finishes`, `registry`, `model-lifecycle`,
  `think-levels`, `products-first`, `register-slow-machine`, `lms-sizes`, `trial`, `local-only`, `cloud-guard`.

### Part 2 — Chats and recipes
- Block engine (Ask, Ask many, Round, Check, Pause, Tally, Verdict), recipes, turns, the dock and desks, memory notes.
- Chat history encrypted, one key per chat (7.3).
- Parity target: `blocks*`, `recipe*`, `standoff`, `round*`, `local-chat`, `chat-views`, `dock*`, `memory`,
  `context`, `runs`, `workspace`, `converge`, `judging`.

### Part 3 — Product services
- The endpoints Manifold, Greyspace and Ashbound call (`/v1/*` gateway, published APIs, service keys, product
  requests, product truth), with the same contracts.
- Parity target: `services`, `product-*`, `products*`, `new-product`, `http-client`, `mcp-bridge`, `metering`.

### Part 4 — Exams, Wall, guides, the rest
- Exams and scoring, Today/Needs-you, guides and helper, settings pages, scout, toolbelt, planner, archive, trash.
- Parity target: every remaining HTTP test.

## 5. Data flow

1. A request reaches 127.0.0.1:4200 (window, product, or test). The engine checks Host/Origin (blocks web pages trying
   to reach localhost) and the admin token or service key.
2. The route handler reads/writes the store. Records are decrypted only in memory, only for the request.
3. If the act is risky (7.5) the handler asks the vault for owner presence; the app shows Touch ID; refused = 403.
4. Any outbound call (model, machine, webhook) goes through the fence, which checks the destination before connecting.
5. Every state-changing act appends an audit entry (who, what, target, outcome; never secrets or chat text).
6. Live updates go to the screens over SSE (server-sent events, one-way live stream), same as today.

## 6. Parity harness (cross-validation)

- `tests/helpers.ts` gets one switch: `NEXUSHUB_ENGINE=rust` starts `rust/target/debug/nexushub-engine` instead of
  `npx tsx server/index.ts`, with the same environment and port. Nothing else in the TypeScript tests changes. This is
  the only TypeScript file this work edits.
- The Rust engine honours the same `NEXUSHUB_*` settings the helper passes (DB path, per-feature file paths, stub
  URLs). In test mode every path it writes is under the paths it was given — never the real data folder.
- About 89 of 108 test files talk only over HTTP and can run against Rust. The 19 that import TypeScript internals
  stay TypeScript-only; the Rust side covers the same logic with its own `cargo test` unit tests.
- Commands (run locally, never on GitHub-hosted runners, never added to the existing CI job):
  - `cargo build -p nexushub-engine && NEXUSHUB_ENGINE=rust npx tsx --test tests/security.test.ts` (one part)
  - a `scripts/parity.sh` that runs a part's list and writes the pass/fail table into `rust/PARITY.md`.
  - the pre-push hook runs `cargo test` only when `rust/` changed.
- `rust/PARITY.md` records: last TypeScript main commit synced, per part which tests pass on Rust, known gaps.
- Keeping up: at the start of each work block, `git fetch claude main`, read the log since the last synced commit,
  CHANGELOG.md, and any PR "API change" section; port changes to parts already done; update PARITY.md.

## 7. Security model

### 7.1 Threats (what we defend against, and how far)

| # | Threat | Defence | Honest limit |
|---|---|---|---|
| T1 | A web page in your browser pokes `127.0.0.1:4200` (CSRF, DNS rebinding) | Host must be `127.0.0.1:4200`/`localhost:4200`; Origin checked; token required; no wildcard CORS | — |
| T2 | Another program on the Mac calls the API | admin token (in Keychain) or per-product service key; risky acts need Touch ID | malware running as you can still read what you can read |
| T3 | Stolen or lost Mac | FileVault (Mac disk lock) + data encrypted with Keychain keys that need your login | if the Mac is unlocked and taken, the app is open too |
| T4 | Copying the data folder (backup, Time Machine, cloud sync) | records encrypted; keys never in the folder | ids, timestamps and record counts are visible |
| T5 | Model output or a document tries to make the app act (prompt injection) | models cannot trigger risky acts; programs and hosts are allow-listed; Touch ID on risky acts | the model can still give bad advice in chat |
| T6 | Data sent somewhere it should not go | single outbound client with an allow-list; Tauri CSP blocks the screens from calling out | allowed hosts are trusted |
| T7 | Running a program it should not (shell injection) | one launcher, absolute paths from an allow-list, no shell, args as a list | an allowed program can still misbehave |
| T8 | Someone edits or trims the audit log to hide a change | hash chain + latest hash kept in Keychain; checked at start and on demand | an attacker with Keychain access could rewrite both — but not silently to you if you export the head |
| T9 | Secrets leaking into logs, errors, screens, prompts | a `Secret` type that cannot print; keys never returned by any endpoint; audit stores only key ids | — |
| T10 | A bad dependency (supply chain) | few crates, lockfile, review on each new crate | we trust Rust's main crates |
| T11 | Code injected into the running app | Hardened Runtime + signed app (blocks most debugger/dylib injection) | ad-hoc signing is weaker than Developer ID (Q1) |

Out of scope: someone with admin/root on the Mac, or a compromised macOS. We say so in the app's About page.

### 7.2 Vault (Keychain)

- Every secret (provider keys, service keys, the admin token, encryption keys) is a Keychain item in your login
  keychain: unlocked by your Mac login, not synced to iCloud, never written to a file. The stricter "this device only"
  data-protection keychain needs a team-signed app (Q1, Developer ID); we switch to it then.
- Key hierarchy: one **master key** (random 256-bit) in Keychain → per-purpose keys derived with HKDF (store key,
  audit key) → **one random key per chat**, stored wrapped (encrypted) by the master key next to the chat.
  Losing one chat key exposes one chat; rotating the master key re-wraps chat keys without re-encrypting chats.
- Test mode: a compile-time feature `test-vault` (only in the headless test build, never in the app) keeps keys in a
  file under the test DB folder so tests run without Keychain or Touch ID. The app binary is built without it and
  refuses to start if the feature is present (checked in a test).

### 7.3 Encrypted storage

- SQLite (bundled into the binary) with the same "one JSON document table per collection" layout as `server/db.ts`.
- Each record's JSON is encrypted with XChaCha20-Poly1305 (modern authenticated encryption: secret and tamper-proof)
  before it is written; the record id and table name are bound in, so rows cannot be swapped between tables.
- Chats: each chat's turns and files are encrypted with that chat's own key. Files on disk (run folders, desks) are
  encrypted the same way; only the dock's live desk files that outside tools must read stay plain, and are wiped when
  the chat closes (Part 2 detail).
- Why not SQLCipher (whole-database encryption): it needs a system crypto library or a vendored OpenSSL build; per-record
  encryption needs nothing installed and gives per-chat keys for free. Cost: table names, ids and timestamps are visible.

### 7.4 Tamper-evident audit log

- Append-only file of JSON lines. Each entry: time, actor (owner/window, product name, test), act, target id, outcome,
  `prev` = SHA-256 of the previous entry, `mac` = HMAC with the audit key.
- The latest hash is also kept in Keychain. At start and from the security page the engine re-walks the chain; a break,
  a missing tail or a wrong head shows a red "log was changed" banner and an audit entry of its own.
- Never logged: secrets, chat text, prompts. Rotation (later, when the file grows): monthly files, each starting with the
  previous file's last hash.

### 7.5 Touch ID for risky acts

- Risky = deploy, promote a model, delete anything, add or rotate a key (keys are never shown back), add an allowed host or program, and
  anything sent off the Mac (any outbound call to a host that is not the Mac itself or 419c's model ports).
- The engine asks the app for owner presence; the app shows macOS's own Touch ID sheet (falls back to your Mac
  password). Approval is for that one act, shown in the sheet in plain words. Refused or timed out = the act is not done.
- Calls from products (Part 3) never get a Touch ID prompt silently attached to them: risky acts they request wait in
  Needs-you for you to approve.
- In tests (`test-vault` build) presence is auto-approved and logged as `actor: test`.

### 7.6 Network fence

- One HTTP client for the whole engine. It refuses anything not on the list, after resolving the name (so a name
  pointing at a different address is caught at connect time, closing the gap noted in `server/net.ts`).
- Allowed: loopback; the Mac's Ollama (11434) and LM Studio (1234); 419c over Tailscale (100.64.0.0/10, named host);
  hosts you approve (each one Touch ID + audit). Everything else refused and logged.
- The window's Content Security Policy only allows `127.0.0.1:4200`, so the screens cannot call out either.
- The server listens on 127.0.0.1 only; there is no setting to open it to the network in Part 0.

### 7.7 Program allow-list

- One launcher. Programs are named by absolute path in an allow-list (e.g. `ollama`, `lms`, `git`, the dock's AI CLIs in
  Part 2). No shell, arguments passed as a list, environment cleaned, working folder checked.
- Owner-driven tools stay owner-driven (Qwen, Antigravity, Kimi): the app may open their terminal window as today, but
  never presses Enter or Ctrl-C for you and never runs `agy`.

### 7.8 Signing

- Until Q1 is answered: ad-hoc signed (`codesign -s -`) with Hardened Runtime. Side effect: after each rebuild macOS may
  ask once to let the new build use its Keychain items.

## 8. Separation from the live app

- Port 127.0.0.1:4200 only. Data: `~/Library/Application Support/NexusHub-Rust` (tests: temp folders). Keychain service
  name `NexusHub-Rust`, distinct from anything the TypeScript app uses.
- The engine refuses to start if its data folder is any TypeScript data folder, and never connects to 3200/2200/3500/3501
  (the fence blocks those loopback ports explicitly).
- Test data only, seeded from the same fixtures as the SIT copy.

## 9. Mobile later

- Tauri 2 builds iOS/Android from the same `engine` + `ui` crates. The phone app would mainly be a **paired client** of
  the Mac engine over Tailscale, not a second engine.
- Pairing: each device makes its own key pair (X25519) kept in its own secure storage; the Mac shows a pairing code;
  the device's public key is added after Touch ID.
- End-to-end chats across devices: a chat key is wrapped separately for each paired device's public key, so the Mac,
  the network and backups never see chat text in the clear in transit; removing a device stops new chat keys reaching it.
- Needs later: full Xcode (iOS builds) and an Apple Developer account to run on a real phone (Q1, Q4).

## 10. How we build (process)

- Branches `rust-*` → PR into `main` on `claude`. Owner merges.
- Each part: writing-plans skill → small loops → parity tests + `cargo test` → owner tries it → PR.
- `cargo build/test` run locally only; the 419c CI job is untouched; pre-push runs cargo only when `rust/` changed.
- Never edit TypeScript files except the one test-helper switch.

## 11. Risks

- **API drift**: the TypeScript app changes daily. Mitigation: sync at the start of each block, parity table, "API
  change" sections in PRs.
- **Size**: ~266 endpoints. Mitigation: parts; endpoints not yet ported answer the same JSON 404 as unknown paths, and
  PARITY.md lists what is missing.
- **Test timing assumptions**: some tests wait on timers tuned to Node; we match behaviour, and note any genuine
  difference in PARITY.md instead of bending tests.
- **Keychain prompts on rebuild** (ad-hoc signing) — minor annoyance until Q1.

## 12. Owner answers (6 Dec)

1. Apple Developer ID: buy later. Ad-hoc signing until then.
2. Leptos: proceed; alternatives checked (section 3), Leptos stays.
3. Touch ID list: OK as written (419c model calls do not ask).
4. Mobile is later. First goal is **vAlpha**: the whole Mac app (Parts 0–4). No full Xcode until mobile.
5. Allowed hosts at start: loopback, Mac Ollama/LM Studio, 419c over Tailscale. Nothing else.

### Original questions

1. **Apple Developer ID** (paid, about US$99/year): needed for a properly signed and notarized app and for the phone app
   on a real phone. Until then: ad-hoc signing, fine for this Mac only. Buy it now, later, or never?
2. **Rust screens library**: Leptos (recommended, reasons in section 3) — OK?
3. **Touch ID list** (section 7.5): deploy, promote, delete, key changes, new host/program, anything sent off the Mac. Add
   or remove anything? Note: "anything sent off the Mac" excludes 419c model calls (they are your own machine), or
   every chat turn on 419c would ask for your finger. OK?
4. **Full Xcode**: not needed for the Mac app (the command-line tools are enough); needed later for the phone app. Install
   only when we reach mobile — OK?
5. **Allowed hosts at start**: loopback, Mac Ollama/LM Studio, 419c over Tailscale — anything else from day one?
