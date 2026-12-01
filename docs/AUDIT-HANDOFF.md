# Audit handoff — branch `audit/remaining-fixes`

**For:** Kimi (validation + integration) · **Base:** `f3a2be5` (main) · **Date:** 2026-10-02

This branch closes the items that were still open after audit Waves 1–3. It is
**not merged**. Validate it, then integrate.

## Validate in three commands

```bash
npm install --legacy-peer-deps && npm install --legacy-peer-deps --prefix web
npm run lint && npm run build      # strict type-check (server, shared, scripts, tests) + Control Room build
npm test                           # 37 tests, ~40s, boots its own server on a temp DB, fully offline
```

Then, against a running stack (`./scripts/start.sh`): `./scripts/smoke.sh` (14 checks; 13 without an admin token).

### What was verified here, and what was not

| Verified | How |
|---|---|
| Type-check (strict), app build | `npm run lint`, `npm run build` — all clean (legacy UI archived 2026-10-10, no build) |
| 37 automated tests | `npm test` — all pass |
| Smoke script | Run live against a temp server with and without a token (14/14, 13/13); exits non-zero with the backend down |
| Production mode serves the Control Room | Booted with `NODE_ENV=production`, fetched `/` and a deep link |
| Publish screen: key shown once, Rotate, Pause/Resume | Clicked through in a browser against a temp server |

**Not verified — please check before merging:**

1. **No real fleet run.** Tests are offline by design (simulator + local stubs). Run one real workflow (e.g. Think Tank) end-to-end with Ollama / LM Studio / Kimi CLI / Laya.
2. **Admin-token login prompt in the browser** (`window.prompt` on first 401) — the server side is tested, the prompt itself was not clicked through.
3. **Legacy UI (`src/`, :3000)** — only type-checked and built; not exercised in a browser.
4. **`scripts/start.sh`** — syntax-checked only (`bash -n`); not run end-to-end.
5. **Template "Evolve" flow** — `PUT /templates/:id` now ignores `isBuiltIn`, `stats`, `version`, `parentVersionId`. Confirm nothing relied on setting those through PUT.
6. **CI workflow** — written, never executed on GitHub.

## Behaviour changes to know before integrating

| # | Change | Who is affected |
|---|---|---|
| 1 | Server listens on `127.0.0.1` by default (was `0.0.0.0`). Set `HOST` to expose it; a non-loopback `HOST` **requires** `NEXUSHUB_ADMIN_TOKEN` or the server exits. | Anything reaching :3000 from another machine |
| 2 | With a token set, every `/api/*` call needs `Authorization: Bearer <token>` (or the login cookie). `/api/v1/system/health` and `/api/v1/auth/*` stay public. | Scripts, launcher app, external tools calling `/api` |
| 3 | No CORS headers on `/api/*` any more (still `*` on `/v1/*`). | Browser pages on other origins |
| 4 | Published-API keys are stored as SHA-256 (`apiKeyHash`, `apiKeyPrefix`). List/get never return a key. `POST /published-apis` and the new `POST /published-apis/:id/rotate-key` return `{ api, apiKey }` — the only time the key is visible. | UI, smoke script, anything that read `apis[].apiKey` |
| 5 | Existing plaintext keys are hashed at boot and keep working. The two keys that were in public seed data (`nx_live_948f…`, `nx_live_83b1…`) are **revoked**: those APIs reject callers until a key is rotated. | Callers of the two seeded demo APIs |
| 6 | Provider responses carry `hasApiKey` instead of `apiKey`. `POST /providers` ignores client `id` and `resources`; `PUT` accepts only name/type/baseUrl/apiKey/enabled/defaultModel/availableModels/tailscaleNodeId/networkRoute. Empty `apiKey` on PUT = keep the stored key. | Provider forms |
| 7 | Provider `baseUrl` must be loopback, tailnet (`100.64.0.0/10`), the Kimi host, or in `ALLOWED_PROVIDER_HOSTS`. Node `tailscaleIp` must be a literal IP. Webhook URLs to private/loopback addresses are refused unless allowlisted. | **A provider on a LAN address (192.168.x / 10.x) now needs `ALLOWED_PROVIDER_HOSTS`** |
| 8 | The env `KIMI_API_KEY` is only sent to `KIMI_BASE_URL`'s host. | Kimi cloud fallback with a re-pointed provider |
| 9 | Batches: every task needs a real `apiId` (400 otherwise); `dependsOnTaskId` must reference another task's client `id` or 1-based position (400 otherwise) and is remapped to the server id. Starting a batch whose loop is still alive → 409 (was 400). | Batch creators (legacy UI now sends task ids) |
| 10 | No more "fall back to the first API / workflow": dispatch and batch tasks fail explicitly when their target is gone. | — |
| 11 | `/v1/run`: invalid `priority` → 400. `/v1/messages`: `stream: true` → 400; a client hang-up cancels the run. `/v1/models` with a wrong key → 401 (was a 200 public view). 10 failed auths/min per IP → 429. | Gateway clients |
| 12 | `POST /orchestrator/requests/:id/cancel` aborts the live run; cancelling a finished request → 409. | — |
| 13 | Unknown `/api/*` and `/v1/*` paths → JSON 404 (was the SPA page with 200). Malformed JSON → JSON 400. | Scripts that relied on a 200 |
| 14 | `npm run build` builds `web/`; production serves `web/dist`. Legacy build is `npm run build:legacy`. | Deploy/launcher scripts |
| 15 | Types moved to `shared/types.ts` (`src/types/index.ts` re-exports). Root `server.ts`, `bun.lock`, `web/src/pages/Home.tsx`, `web/src/App.css`, `web/template-info.md` deleted. | Imports, lockfile users |
| 16 | Workflow `maxRounds` clamped to 1–10 and `consensusThreshold` to 5–100 on create. | — |
| 17 | The legacy UI on :3000 has no login prompt: with an admin token set, use the Control Room. | Legacy UI users |

## Item-by-item

Status: ✅ fixed + tested · 🟡 partly done · 🟢 fixed, checked by hand/type-check only · ⏸ deferred (needs a decision) · ➖ not done

### Security

| ID | Status | What changed | Proof |
|---|---|---|---|
| S1 no login / open network | ✅ | `server/auth.ts` (admin gate, cookie login, constant-time compare); `server/index.ts` (loopback default, boot refusal, CORS only on `/v1`); `server/config.ts` | `tests/security.test.ts` — 5× `S1:` |
| S2 provider + Kimi key exposure | ✅ | `redactProvider`, `keyFor` in `services/providerService.ts`; applied in `routes/providers.ts`, `routes/system.ts`, `routes/tailscale.ts` | 2× `S2:` (stub server asserts what is on the wire) |
| S3 weak / exposed gateway keys | ✅ | `generateApiKey` (24 random bytes), hash storage, boot migration + revocation of leaked seed keys, rotate endpoint, per-IP failed-auth throttle; seed keys removed | 3× `S3:` + migration assertions in `tests/persistence.test.ts` + `static: S3` |
| S4 server fetches any URL | ✅ | `server/net.ts`; enforced in provider create/update, node create, workflow create, webhook send (also 10s timeout) | 3× `S4:` |
| S5 mass assignment | ✅ | `pick()` in `server/util.ts`; whitelists on API, provider, template PUT and on advisor-applied changes | `S5:` |

### Correctness

| ID | Status | What changed | Proof |
|---|---|---|---|
| C1 systemPrompt | ✅ (Wave 1) | — | `C1:` — stub provider asserts the prompt arrives |
| C2 fabricated telemetry | ✅ (Wave 2, server) | — | `static: C2` (no `Math.random` in server code). Hardcoded strings remain in legacy `src/` |
| C3 Control Room stream | ✅ (Wave 1) | — | `C3:` (server emits named events) + `static: C3` |
| C4 legacy stream double-wrap | 🟢 | `src/services/apiClient.ts` passes engine events through | type-check only |
| C5 legacy UI cannot answer clarifications | ✅ | Legacy UI archived 2026-10-10; Studio and the Control Room answer clarifications | — |
| C6 wrong stats field | ✅ (Wave 1) | — | `static: C6` |
| C7 slot leak / crash | ✅ | `unhandledRejection` handler, Express error handler, `.catch` on fire-and-forget dispatch/batch, priority validated at the gateway | 2× `C7:`, `O4: malformed JSON` |
| C8 stale busy counter | ✅ | Wave 2 reset + API PUT now mutates in place | restart assertion in `D2 + C8 + S3` |
| C9 double run | ✅ | Workflows (Wave 2) + batch in-flight guard; sequential resume skips finished tasks | `C9:`, 409 assertion in `C10: a valid dependent batch` |
| C10 batch engine | ✅ | Creation-time validation, deadlock guard, explicit failure instead of first-item fallbacks | 3× `C10:` |
| C11 cancel | ✅ | Request cancel aborts the run; `/v1/messages` hang-up aborts | 2× `C11:` (slow stub; call count must not grow) |
| C12 placeholder as success | ✅ (Wave 1/2) | `/v1/messages` already returns 502 for placeholder/extraction-fallback reports | covered by existing gateway code; no new test |
| C13 legacy copy-curl | 🟢 | Points at `/v1/run/<slug>` with a `YOUR_KEY` placeholder | type-check only |
| C14 hidden errors (Control Room) | 🟢 | `Promise.allSettled` + queued refresh + hidden-tab pause (`App.tsx`); Run view recovers from a failed poll, resets on switch, surfaces respond/cancel errors; Build and advisor errors shown | browser check of Publish; rest by type-check |
| C14 hidden errors (legacy `src/`) | ➖ | Not done | — |
| C15 small items | ✅ / ➖ | Done: `stream:true` → 400, dead Gemini import removed, retention also trims on completion, numeric clamps. **Open:** `max_tokens` ignored on `/v1/messages`; "generate-from-prompt" is keyword matching labelled "AI Synthesized" | `C15:`, `D3:` |

### Data

| ID | Status | Proof |
|---|---|---|
| D1 duplicate ids | ✅ (Wave 3) + provider ids now server-assigned | `D1:` — 40 concurrent dispatches, all unique, all in SQLite |
| D2 seed wipe / corrupt row | ✅ (Wave 3) | `D2 + C8 + S3` — restart with older seed version + corrupt row |
| D3 unbounded growth | ✅ (Wave 3) + trims on completion (a burst used to stay over the cap) | `D3:` — 550 dispatches → ≤ 500 requests, ≤ 100 clones |

### Operations

| ID | Status | What changed |
|---|---|---|
| O1 dead `server.ts` | ✅ | Deleted (`static: O1`) |
| O2 two front-ends | 🟡 partial | Done: shared types moved out of `src/`, `npm run build` builds the Control Room, production serves it (`static: O2`, checked live). **Deferred ⏸:** deleting `src/` — see decisions |
| O3 unused UI kit + libraries | ✅ decided | **Owner decision 2026-10-07: keep.** Now used by Studio (`/studio`, see `docs/STUDIO-DESIGN.md`). Found and fixed: the components were written for Tailwind v4 while the project uses v3, so several (sidebar, popovers, menus, calendar) would have rendered broken; converted, with a static test guarding it |
| O4 false-passing smoke test | ✅ | Real `/api/v1/system/health` (public, 503 when persistence fails); smoke script rewritten: own throwaway API, exact 401s, no skips, cleans up (`O4:` tests + live runs) |
| O5 `start.sh` | 🟢 | Port checks, `.env`/`PORT` honoured, trap before launch + process-group kill, exits when either process dies, Laya reachability note, `strictPort`. Syntax-checked only |
| O6 docs / project basics | 🟡 | README + `.env.example` rewritten to match reality; CI workflow added. **Open:** no LICENSE (repo is private by choice), no Dockerfile, tailnet IPs still hardcoded in `server/seed.ts` |
| O7 TypeScript | ✅ | `strict: true` (passes with zero errors), AI-Studio leftovers removed, server no longer imports from `src/` (`static: O7`). **Open:** one shared tsconfig still applies DOM libs to server code; ~36 `any` in server |
| O8 accessibility / validation | 🟡 | Done: keyboard focus ring for all controls, labels on agent inputs and ✕ buttons, delete confirmation, `aria-current`, server-side numeric clamps. **Open:** canvas nodes are mouse-only, 9–11px text, fixed rails on phones, no URL routes (view lost on reload) |
| O9 fleet (2026-10-08) | ✅ / ⏸ | Nemotron deleted from 419c, Gemma 4 31B in its place (seats, fallbacks, trainer). One Qwen3.8 name (`qwen3.8:27b`; `-fixed` retired, same weights). Qwen called in Ollama raw mode (Ollama's Qwen tool-call reader 500s with `EOF`) — **corrected 15 Nov (study 2):** until then only brain, service and exam calls were raw; debate turns still went through `/api/chat`. S2-2 moved them to raw mode, so every Qwen path is now raw; tests guard both. Done 2026-10-08: 419c keep-alive -1 + 32k context (v1.3 paused 2 m 43 s + 26 s; 0 reloads after); supervisor = Qwen3.8 with Laguna backup. See `docs/MODEL-PORTFOLIO.md` §4 |

## Decisions needed from the owner

1. ✅ **Decided 2026-10-10 (owner): archived** to `archive/legacy-prototype/` (tag `legacy-prototype-final`); every feature it had is carried into the merged app (docs/UI-MERGE-PLAN.md §1a, endpoints in docs/FRONTEND-API.md). Original question: **Retire the legacy UI (`src/`)?** It is still the only place to manage providers, batches, fleet nodes, analytics and report export. Options: port those screens to the Control Room first (recommended), or keep both. Until then `src/` stays and dev mode still serves it on :3000.
2. ~~shadcn components~~ — decided 2026-10-07: keep; used by Studio.

## Known limits left in place (marked `ponytail:` in code)

- **Login UI is `window.prompt`** (`web/src/lib/api.ts`) — replace with a dialog when per-person tokens land.
- **URL guard checks literal hosts only** (`server/net.ts`) — a hostname that resolves to a private address is not caught. Upgrade: resolve and re-check before each fetch.
- **IPv6 literals are refused** for webhooks unless allowlisted.

## Other open items

- `web` ESLint reports 10 errors (`no-explicit-any`, two unused args) that pre-date this branch — not part of CI yet.
- `--legacy-peer-deps` is still required to install (root install fails with ERESOLVE without it).
- Kimi CLI prompt is passed as a command-line argument (`server/services/kimiCli.ts:92`) — very large prompts can hit the OS argument-size limit; stdin would avoid it.
- Persistence is still "whole table rewrite every 3s" (Stage 1 work).
- Team-lite (named tokens, owner/member roles, audit log) is not started; `server/auth.ts` is the place to extend.

## Model platform — branch `feature/model-platform` (2026-10-07)

Built: deployment map + role locks, role-based panels, Laya head training pipeline (data gates → 419c → exam → shadow), Fleet "Memory & load", use-case services (`/v1/services`: Think Tank workflow service, `manifold.strategy_generation` model service, per-caller keys, caller feedback, 30-day retention, training export), Studio Models + Services pages. Plans: `docs/MODEL-PLATFORM.md`, `docs/OPERATING-MODEL.md`, `docs/SERVICES.md`, `docs/USE-CASES.md`, `docs/GREYSPACE-ORCHESTRATION.md`.

Open:
- ✅ **Manifold switch** (`strategy_backend`) flipped to `nexushub` by the owner (2026-10-07). The Manifold Claude edition runs as a paper-trading service (:3310); strategy calls only on request, no unattended model loops.
- **Queues / priority classes** (OPERATING-MODEL §4) not built; P0 definition parked by the owner.
- **419c GPU temperature and power** (Machines card): the reader and its once-a-minute cache are built (`server/services/machineReadings.ts`), but NexusHub has no read-only way to run `nvidia-smi` on 419c (no ssh, no agent; it only talks to the model apps), so `read419cGpu` returns null and the card shows "—" with that reason. Needs the owner's OK on an access method.
- **419c**: night unload at 01:55 UAE — **skipped** (owner, 2026-10-07): a read-only survey found no LLM training by YUGA (last LLM training folder 2026-07-03; only light CPU jobs 02:00–05:00, weekly CPU retrains on Sundays; peak memory 34% last night). **Update 2026-10-08:** the owner **relaxed the 02:00–05:00 UAE rule** (no AI training found in it; most nightly YUGA jobs on 419c are standby no-ops). Enforcement removed from NexusHub (registry `reservedWindows` empty, exam runner, trainer, Kolibri window script); the mechanism stays for **booked windows** in the phase-2 scheduler. Manifold's own blackout (`localModelEngine.ts` 22:00–01:00 UTC) is Manifold's to remove. Untracked direct callers of 419c's Ollama: the Mac graphify daily batch (`com.claude-tooling.graphify-daily-batch`, via `direct_query.py`) was **removed** by the owner 2026-10-07 (stuck since 2026-09-21, ran at 04:00 inside YUGA's window, its graph is read by no running system; plist kept in `local-model-ops/removed-2026-10-07/`). 419c `~/glm_batch` not yet reviewed. 419c is on Wi-Fi (50-min dropout 2026-10-07).
- **Referee head** (`nexushub.referee.endorse`) is in shadow; promotion needs more real hidden-blocker cases (catch rate 3/10 on held-out).
- **Retention extras** suggested by the Think Tank run (auto-extend retention if verification lags, disk alert, low verified-rate alert) — not built; `calls/stats` exposes the numbers.
- ✅ `service_calls` and `service_keys` (and every other table) now save row by row (X1, 2026-11-04).
- Workflow-service time limit (abort past `deadlineSeconds`) has no automated test.
- `trainer/` (Python) is outside CI; its checks run by hand.
- The panel seat is still *named* "Kimi" while Gemma 4 (gemma4:31b on 419c) serves it (local-only mode; checked 4 Nov).

## Independent validation 2026-10-09 (N1–N13), remediated 2026-10-10

Source: `/Users/apurv2793/Claude only/independent-validation-2026-10-09.md` §1. Guards: `tests/validation-fixes.test.ts`.

| # | Fix | Status |
|---|---|---|
| N1 | Debate turns strip `<think>…</think>` (shared `stripThinking` from brain.ts) | ✅ tested |
| N2 | Resuming a paused round skips agents who already spoke in it | ✅ (no offline test: needs a live round) |
| N3 | Batch tasks go through the same `admit()` (status, concurrency, rate) as every gateway call; sequential waits up to 2 min, concurrent retries next tick | ✅ |
| N4 | `rateLimitPerMinute` / `concurrencyLimit` must be whole numbers 1..10000 on create and edit | ✅ tested |
| N5 | `uncaughtException` flushes state then exits; `unhandledRejection` flushes and keeps running. Row-level upserts landed with X1 (2026-11-04) | ✅ |
| N6 | Kimi CLI has no stdin mode (`--help`), so prompts stay an argument; prompts over 512 KB now fail clearly. Kimi is off (local-only) | ➖ blocked by the CLI |
| N7 | Referee / trained-heads / judge outages counted, logged (first of a streak and every 20th), shown on `/api/v1/system/health` → `referee` | ✅ tested |
| N8 | Debate create validates protocol and each agent (name, known provider, model, temperature); live stream sends `: ping` every 20 s | ✅ tested |
| N9 | Quick generate kept (owner: keep every feature) but seats come from the deployment map and the preview no longer invents "89% alignment" | ✅ tested |
| N10 | `/v1/services` and `/v1/calendar` stay public by design (no secrets, callers plan before holding a key); documented in code and SERVICES.md | ✅ documented |
| N11 | Webhooks resolve DNS before each send and refuse private addresses (`assertWebhookTarget`) | ✅ tested |
| N12 | Ollama debate turns capped at `num_predict` 4096 (LM Studio keeps 2048) | ✅ |
| N13 | Agents see two full rounds of the panel (≥ 6 turns), overridable per debate with `contextTurns` | ✅ |

Still open from the report (§5.1, later): `/metrics` counters, provider outage streak → degraded → fallback, exam-based promotion gate.

## 2026-10-12 gap check (owner: "see if there are any further gaps apart from Ornith's crashes")

| # | Gap | Status |
|---|---|---|
| G1 | Shadow report compared candidates only with the live referee; AMEND replies (minor or blocking) make that misleading | Closed: `/training/shadow` now splits live and candidate answers by the reviewer's own vote (`byVote`); owner labels disagreements |
| G2 | Debate seats on 419c had backups only on 419c; one 419c blip killed a debate | Closed: every `seat.*` has Laguna (Mac) as last resort; test enforces a second machine |
| G3 | No database backup (Time Machine destination failing) | Closed: `scripts/backup-db.py`, launchd `com.nexushub.backup` 04:00 to the Extreme SSD, 14 days kept |
| G4 | Live Laya referee runs from an old Kimi task folder (`~/Documents/kimi/tasks/2026-09-28/…`) | Closed 2026-10-13: rebuilt at `~/nexushub-services/laya` (same pinned packages, `requirements.lock`; answers identical side by side), launchd `com.nexushub.laya` repointed; old folder kept as fallback, old plist at `~/nexushub-services/laya/com.nexushub.laya.plist.old` |
| G5 | Stale provider "419c vLLM — Kolibri-1 (evaluation)" always offline | Closed 2026-10-12: provider removed (was http://100.96.87.0:8100, model kolibri-1; nothing referenced it) |
| G6 | Ornith (qwen35moe) on 419c hits Ollama's GB10 CUDA fault (ollama#17596/#17434) on long turns | Closed 2026-10-12: `OLLAMA_FLASH_ATTENTION=0` set on 419c (systemd drop-in); 7 probes incl. 4 cold loads in the faulty band pass; Ornith back in its seat |
| G7 | Merging to main did not update the running app; nothing proved live = main | Closed: `scripts/deploy.sh` (pull from `claude`, lint, test, build, restart, check `/system/health.commit` equals main) |
| G8 | No dependency/security update checks | Closed: `.github/dependabot.yml` (weekly npm root + web, monthly Actions); `npm audit fix` — shipped dependencies 0 findings; build-only tools have advisories with no upstream fix yet |
| G9 | Strategy key leaked into session output on 2026-10-09 | Closed 2026-10-13: owner ran `scripts/rotate-service-key.py`; new key `skey-6e2006c1…` in the key file (0600), leaked key `skey-cd5435ab…` revoked |
| G10 | Major dependency updates (Dependabot) | Closed 2026-10-13: Express 4 → 5 with migration (#32), better-sqlite3 13 + dotenv 18, unused `motion` removed (#33); small updates merged (#17, #18, #20) |
| G11 | Daily latency report was a tracked file, leaving main dirty every morning | Closed: local-only (#31) |

## 2026-10-14 external audit ("Antigravity", routed by the Manifold session; checked against this code)

| # | Finding | Verdict | Status |
|---|---|---|---|
| X1 | `server/db.ts` `replaceCollection` rewrote a whole table when its hash changed (3 s loop) | ✅ **Done 2026-11-04**: `store.ts` keeps a hash per row and writes only changed rows (`writeRows`), deleting only rows that went away; boot still writes each table whole once. Test `X1:` in `tests/persistence.test.ts`. `nexushub.screenplay` now keeps call text indefinitely (`keepForever`, owner 25 Oct) |
| X2 | `refereeCheck`: a Laya timeout scored p = 0 and could veto a unanimous round | **True — bug** | Closed 2026-10-14: unanswered replies are asked once more, then left out (`refereeUnchecked`), never counted as "no"; test `tests/referee-check.test.ts` fails on the old code |
| X3 | `trainer/head_server.py` serves one request at a time (global lock) | True, deliberate (ponytail note): referee traffic is a few calls per round | Open (watch): revisit if L2 point support goes live (one call per point) |
| X4 | 419c on Wi-Fi; Kolibri loads evict serving models | Wiring is the owner's; eviction is handled by the Kolibri window (419c connection off, live callers fall back) | Wiring: owner. Scheduling: OP-1 (open) |

## 2026-10-15 owner decisions (composite plan with Manifold)

| # | Decision | NexusHub status |
|---|---|---|
| S1 | **419c service standby first** (owner confirmed in this session, 15 Oct; full dual mind only if the standby proves too narrow): when the Mac copy is unreachable, a NexusHub copy on 419c serves only the model services (strategy_generation, supervisor, supervisor_check, learning, laya), records calls locally and ships them back to the Mac by requestId; debates, exams, Studio and training stay on the Mac | Late Nov, after X1; aligned with Manifold stage D4 (hub.json with two addresses, retries reuse callerRef) |
| C2 | Backup into an encrypted container | Done: `<SSD>/nexushub-backups.sparsebundle`, keychain password, locked again after each run; plaintext backups removed |
| C3 | Deploy freezes 05:05–07:30 UAE and 09:10–09:45 New York (US open; 18:10–18:45 UAE in winter), updated 2026-11-03 | Done (`scripts/deploy.sh`) |
| C4 | No Kolibri window during those freezes | Done (`scripts/kolibri-window.sh`) |

## Independent validation round 2 (2026-10-20) — NH-1 … NH-9

| # | Status | What changed |
|---|---|---|
| NH-1 | fixed (adapted) | CI runs only when started by hand until the 419c runner exists (no forever-queued checks); `scripts/check.sh` (lint, web lint, build, tests) runs on every push via `.githooks/pre-push` (`git config core.hooksPath .githooks`) and in `deploy.sh` |
| NH-2 | fixed | promotions/rollbacks go to `data/deployment-overrides.json` (temp file + rename), read on top of the git-tracked map; unknown providers refused |
| NH-3 | fixed (adapted) | timing log append is async; rotation not added: ~0.4 MB per 10 days (≈16 MB/year), revisit at 50 MB |
| NH-4 | fixed | `POST /api/v1/system/drain` (admin, lapses by itself): new `/v1/services` calls get 503 + Retry-After 15 s; `deploy.sh` drains, lets in-flight finish, restarts |
| NH-5 | fixed | phone alert watches every primary provider in the deployment map (Kimi skipped while local-only) plus the Laya referee; outage state in `data/phone-alert-state.json` |
| NH-6 | fixed | recurring slots read from `config/bookings.json` |
| NH-7 | fixed | `unsupportedSchemaKeywords`: the recipe exam refuses a schema using keywords `schemaOk` does not check |
| NH-8 | fixed | `rotate-service-key.py` checks the listing call's status first |
| NH-9 | fixed (adapted) | per-model `turnMaxTokens` in the registry; none set yet (turns aren't recorded per model) — default stays 16,384 |

## Owner decisions on the low-priority items (2026-10-25)

| # | Item | Decision | Where it stands |
|---|---|---|---|
| L1 | Per-model debate-turn caps | Do now | Done: turns already record `modelId`; caps from 324 real turns — Qwen 3.8 / Qwen 3.8-fixed / Gemma 4: 6,144 (≈ 2× longest), Ornith keeps 16,384 (reasoning; longest 7,740) — `config/model-registry.json` `turnMaxTokens` |
| L2 | Timing-log rotation | Provision so it can't be missed | Done: automatic at 50 MB (`rotateTimingLog`, checked every 200 writes); live metrics, `scripts/model-latency.py` and the backup read every `service-timings*.jsonl` |
| L3 | Metrics / live dashboard | Do, and propose to Manifold | Done: Studio **Live** screen (`/studio/live`, refresh 15 s) + Prometheus text at `GET /api/v1/metrics`; proposed to the Manifold session |
| R1 | Debates resume after a restart (instead of "failed") | ✅ **Done 2026-11-04**: at boot a running debate resumes where it stopped (N2 skips agents who already spoke); a gateway/Think Tank request settles normally (`resumeAfterRestart` in `server/engine/requests.ts`). Cut off a second time it is marked failed (no crash loop). Not re-armed: the service time limit timer. Test `R1:` |

## CineForge content services (owner 25 Oct; contracts agreed with the CineForge session)

| # | Item | State |
|---|---|---|
| E1 | `nexushub.screenplay` (Ornith→Qwen→Laguna, think off by default). **Retention (owner 25 Oct, option a): 30 days until X1 lands, then no expiry** (CineForge's Mac copy is the system of record). 5-rung ladder Idea → Acts → Scenes → Scene script → Shots, one schema per rung | waiting for CineForge's JSON schemas |
| E2 | Async content jobs: 202 + statusUrl, queued / waiting_window / running / done / failed / cancelled, idempotent by callerRef, cancel, persisted (`content_jobs`), running → failed on restart | **done** (`server/services/content.ts`) |
| E3 | Files: `POST /v1/files` (raw bytes, content-addressed, caller-scoped, 50 MB), result files `GET …/jobs/<id>/files/<name>` + sha256, 30-day sweep | **done** |
| E4 | `nexushub.content_image` (FLUX schnell, mini-windows) | planned |
| E5 | `nexushub.content_video` — agreed with CineForge 25 Oct: options.quality draft (Lite-distill) \| final (Pro-distill NVFP4), purpose draft\|publish, engine auto → kandinsky, H3 only with explicit engine h3 + purpose draft; provenance includes measured `renderSeconds` per clip (CineForge replaces its 25 Oct estimates with real history). Engines: Kandinsky 6.0 (publish; option A: NVFP4 Pro-distill + Lite-distill, separate ComfyUI v0.42.5 in ~/ai-video-k6) and MiniMax H3 (draft-only; publish refused) | service card + licence gate live; engines not wired |
| E6 | Content-window scheduler + 419c content agent (owner installs) — **Manifold's conditions (25 Oct):** every window ends and Qwen + Ornith are reloaded before 05:05 UAE; no window 05:05–07:30 UAE; Qwen/Ornith-pinned asks answered "unavailable" at once during a window (never trigger an Ollama reload) — incl. Manifold's heartbeat council (manifold.supervisor pinned to qwen3.8 every ~15 min, paired with Laguna): answer "unavailable", do NOT route to Gemma (Manifold records it as a skipped check; to confirm before go-live); MemAvailable ≥ 8 GB at every point; no window starts while `/var/tmp/manifold-419c-leading` exists (D3 drills) — **superseded 17 Nov (owner): windows allowed while Manifold leads under the 5-condition rule; agent default markers = gpu-job only, memory guard 24 GB**; GET /v1/calendar lists windows; message Manifold only for windows inside 05:05–07:30 or overrunning | planned |
| E7 | `nexushub.consistency_check` (Gemma 4 vision) | planned |

**Licence correction (25 Oct, CineForge session finding; not legal advice):** Kandinsky's required HunyuanVideo VAE is under the Tencent Hunyuan Community Licence (territory excludes EU/UK/South Korea; may cover output) and its MMAudio v1-44 audio VAE is CC BY-NC 4.0 (non-commercial). Kandinsky output is therefore `caveats`, not cleared; E5 provenance carries `licence: {status: cleared|caveats|draft_only, reasons, components}` from a per-engine component list; `options.audio:false` renders silent (no MMAudio). VSR upscaler not installed until its licence is found.

**Render-stack security rules for E6 (CineForge session's source review, 25 Oct; nothing run):**
- LTX-2.5 runs through ComfyUI's own (core) LTX nodes and our own API graphs only. Do **not** install Lightricks'
  `ComfyUI-LTXVideo` custom node pack: its `GemmaAPITextEncode` node posts prompts to `https://api.ltx.video/v1/prompt-embedding`
  and `pickle.load`s the HTTP reply (remote-code-execution risk); it sits in all 12 official example workflows behind a switch.
  If that pack is ever needed: strip `GemmaAPITextEncode` from every graph, use the local Gemma encoder (`local_files_only=True`).
- Launch every render ComfyUI with `--offline --disable-partner-nodes --disable-auto-launch --listen 127.0.0.1`, no `--enable-manager`,
  no `--front-end-version`; env `HF_HUB_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 DO_NOT_TRACK=1 HF_HUB_DISABLE_IMPLICIT_TOKEN=1`
  (TRANSFORMERS_OFFLINE no longer documented). `--disable-partner-nodes` turns off ComfyUI's cloud LTX/MiniMax API nodes.
- Kandinsky's node only downloads after an explicit POST `{"confirm": true}`; no startup network calls. ltx-core/ltx-pipelines
  inference has no network/licence-check/telemetry code; the watermark is opt-in.
- The per-user nftables block (render user) is the backstop; the offline proof render (e) must assert no attempt to reach
  `api.ltx.video` (or any other host) appears in the network report.

**Engine decision (owner, 27 Oct, after blind test-1 — 20 clips, `data/comparison/test-1/reveal.json`):** LTX-2.5 is the
main (only) video engine — overall 4.0/5 vs H3 2.1, Kandinsky Lite 1.6, Kandinsky Pro 1.4, Wan 2.2 5B 1.0; fastest (1:54
per 5 s clip), 45–46 GB peak. Owner: "we need to improve its quality and other aspects". Kandinsky Lite/Pro, Wan 2.2 and
MiniMax H3 (models, encoders, VAEs, LoRAs; ~123 GB) and all test outputs were removed (moved to a holding folder / Trash for
the owner to empty — permanent deletes are the owner's). Kept: LTX-2.5, FLUX.2-klein-4B, Kandinsky VSR + SeedVR2 (untested).
Next: LTX quality track (dev model, x2 spatial/temporal upscalers, Refine-Details IC-LoRA, prompt enhancer, speaker mapping —
each download needs owner OK) and an image QC loop (multiple candidates + Gemma-4 vision check for limbs/wardrobe/identity,
owner review of refs; try FLUX.2-klein base 4B). E5 engines: LTX only; no draft-only engine remains.

**Security pack approved (owner 25 Oct):** `docs/CONTENT-SECURITY-TEST-PLAN.md` (L1–L6, T1–T21) is approved and a living
document — reviewed monthly, on every render-stack change, and after any incident.

**CineForge long-film research (25 Oct; candidates only — each needs owner download approval and a licence check):**
Kandinsky-6.0-VSR upscaler is MIT (unblocks install once approved). Candidates: FLUX.2-klein-4B (Apache-2.0, multi-reference
images → character consistency for E4), Wan 2.2 + SVI (long-clip continuation), SeedVR2 (upscale/restore). Not usable:
PuLID, InstantID, IP-Adapter-FaceID (licence/face-ID data), HunyuanVideo-1.5 and FramePack (Tencent territory), HoloCine,
StoryMem, LongLive. LTX-2.5 in ComfyUI core offers T2V, I2V, FLF2V, DFR — no retake or extension template (Retake lives in
Lightricks' Python ltx-pipelines); extend by I2V from the last frame or FLF2V.

**Owner 25 Oct (relayed by CineForge: "go with your 4 recommendations") — downloads still confirmed with the owner
directly, one by one; each new file joins the L2 baseline and passes T13/T14 before use.** Sizes from the Hugging Face
listings (25 Oct); 419c has 2.7 TB free.
| Model | Use | Licence | Download | Runs |
|---|---|---|---|---|
| FLUX.2-klein-4B | E4 character sheets + keyframes (refFileIds return) | Apache-2.0 | ~16 GB (single-file 7.8 GB + text encoder 8.1 GB) | mini-window first; measure before any beside-residents use |
| Wan 2.2 TI2V-5B | comparison (SVI later, only if ready) | Apache-2.0 | ~34 GB | window |
| Kandinsky-6.0-VSR distilled 2-step | upscaler test | MIT (check its 7 GB VAE's origin — may be the Tencent Hunyuan VAE) | ~17.5 GB | window |
| SeedVR2-3B (7B is 67 GB; skip) | upscaler test | Apache-2.0 | ~14.6 GB — **downloaded 26 Oct, hash-verified** | window; kept but untested (27 Oct engine decision) |
CineForge adopts keyframe-first (FLUX keyframe → I2V clip) as standard. LTX-2.5: owner confirms no company/revenue → under
the US$10M threshold.

## Kimi study follow-ups (owner 5 Nov; validated by this session)

| # | Item | State |
|---|---|---|
| NH-01 | Webhook SSRF through redirects: a public receiver could answer 3xx and bounce the POST to a private address the guard refused | ✅ Done 5 Nov: `postWebhook` (`server/net.ts`) sends with `redirect: 'manual'`. Test `NH-01:` |
| NH-02 | Node version drift (CI/deploy on 22, Mac shell on 26) + runtime advisories body-parser (high) and qs (moderate) | ✅ Done 5 Nov: `engines.node 22.x` + `.nvmrc`; `npm audit fix` (lockfile only), `npm audit --omit=dev` = 0 |
| MR-02 | Kolibri strategy note said 10% without saying it was free-format | ✅ Done 5 Nov: note now says 10% free-format, 95% with the format forced (exam df299722, 7 Oct) |
| E-empty | A content job whose engine returned no file (or an empty one) was marked done | ✅ Done 5 Nov: failed with `error.type = "empty_result"`. Test in `content.test.ts` |
| NH-19 | 419c down → every Think Tank seat falls back to Laguna, so one model plays all seats (Manifold calls the same thing G4_SUBSTITUTION) | Open (found 5 Nov in the outage review): refuse or clearly label a debate when two seats resolve to the same model |

## Greyspace v2 switch (5 Nov; plan agreed with the Greyspace session)

| # | Item | State |
|---|---|---|
| GS-V2 | greyspace.check + exams point at v2 (`/Users/apurv2793/Manifest main/greyspace-v2`, Unity 6000.6.7f1); gate copy `~/greyspace-gate-v2` (Greyspace built it; 45/45 EditMode tests) | ✅ Done 5 Nov: config switched; Roslyn found in both editor layouts (6000.6 moved it); NUnit found under net40 or net472; old Unity APIs reported from the compiler (CS0618 → `compile.obsolete`); v1 house rules replaced by Greyspace's v2 list (physics allowed; scene-free seeded Core; no public Dictionary; disk writes via SaveFile; no UnityEditor in player scripts; no Physics *All); optional `path` per file + file-name clash check. v2 HEAD: 18 scripts, 0 rule hits, clean compile. v1 (`manifest-greyspace-clean`, tag v1-final) is frozen; the old v1 exam briefs no longer apply |
| N4 | Exam on v2 code (Tasks 3–7, start tags exam/t3…t7, gate reset to the tag per brief) | Open: needs per-brief base tag in the runner; runs with the Laguna-seat bakeoff |
| GS-INPUT | v2 rule (Greyspace AGENT-HANDBOOK): only `Assets/Scripts/Bases/Screens/InputBridge.cs` reads devices | ✅ Done 7 Nov: the raw-Input rule also catches Input System device reads (`Keyboard.current`, `Mouse.current`, `Gamepad.current` …) and exempts InputBridge. Test in `exams.test.ts` |
| GS-CLI-RULES | Play-check on the current Unity CLI (beta.17) + Greyspace per-folder house rules (Greyspace session 15 Nov) | ✅ Built 15 Nov (PR `greyspace-cli-rules`, not live-tested): `command` calls use Greyspace's names (`editor.playmode stop`, `script recompile`, `script recompile_status`) and always pass `--project-path <gate>`; tests run as `unity test <gate> --mode … [--filter …] --timeout 600 --output <xml>` and are counted from the NUnit report. `ponytail:` fallbacks — an unknown new name retries the old flat name once (logged, remembered); no test report retries the old in-editor `command run_tests` (logged). New lint rules: plain C# in Formats/Bots (Core also loses Physics/Instantiate), saved data uses List not Dictionary (`[SerializeField]` Dictionary in a `[Serializable]`/`*Save*` type), no Rigidbody in Screens/Ship, Shader.Find tolerated in Screens/Ship, no Instantiate/Destroy or `new Material` in Update/FixedUpdate/LateUpdate of TopDown/Horde, scenes only via `Editor/SceneBuilder.cs`. Not linted: asmdefs (lint sees .cs only), unique names (greyspace.check's clash check), C# 9 (compile gate `-langversion:9.0`), per-frame calls through helper methods. greyspace-v2 HEAD 7b2b0b0: 33 scripts, 0 hits. Open: one live gate run on beta.17 to confirm the names and that `unity test` accepts the open gate project, then delete the fallbacks |
| T-FLAKY | First `npm test` after a fresh `npm ci` failed 4–7 tests twice on 5 Nov; every rerun passed (137/138) | Open: likely cold-start timing; watch CI |

## Sideshow (owner 7 Nov)

| # | Item | State |
|---|---|---|
| LY-10 | Manifold's Laya (`manifold.laya`, :8005) PASSed every heartbeat and flipped its verdict when keys were reordered | Closed 12 Nov: two fine-tune rounds failed the strict bar (key-order flips 1.2%, then 2.2% / 5.3% on the fresh holdout2); owner removed Laya from Manifold. NexusHub's `manifold.laya` service, its `laya-manifold` endpoint and the `kind: laya` forwarder are gone; NexusHub's own referee Laya (:8010) is unchanged |
| NH-20 | Raw ChatML calls to `qwen3.8:27b` skip the template, so Qwen runs at "medium" effort (no xhigh sentence, no opened `<think>`); see docs/models/prompt-controls.md | Open (found 15 Nov): exam raw vs xhigh before changing anything; every Qwen route uses this path |
| QH-1 | Candidate `qwen3.8-heretic:27b` (owner 15 Nov): Qwen vs Qwen on all exams | Closed 15 Nov: rejected by owner (slower, no better; modes didn't help). Removed from 419c; registry status `rejected`, candidates removed. Results in the vault note. |
| SS-01 | New product SIDESHOW (Unity 6 game toolkit): maker-checker pair like Greyspace — `sideshow.unity_code` (Laguna S 2.1, Ornith fallback) and `sideshow.code_review` (Ornith, Laguna fallback; greyspace.code_review schema, APPROVE needs passing checks) | ✅ Registry entries 7 Nov (owner-written). Open: service keys for the Sideshow caller (owner mints) |
| W1 | Claude Code bridge (roadmap W1): `claude.assist` service (Laguna → Ornith → Qwen, local only, 1 at a time, 600 s, kept 30 days) + hand-written MCP server `scripts/mcp/nexushub-mcp.ts` (`nexushub_ask`, `nexushub_status`); model services now accept `options.maxTokens` (shorter only). docs/CLAUDE-CODE-BRIDGE.md | Open: PR; owner mints the key and registers the connector after deploy |
| W6 | ~~Alibaba Cloud Model Studio narrow trial~~ **Removed by the owner, 20 Nov** (Alibaba = the Qwen Code Token Plan only, docs/TOKEN-PLAN-DESK.md). Gone: provider `alibaba-intl` (a startup cleanup drops it and any deployment override naming it from existing databases), the trial models and candidates, the Coding Plan key refusal, the Settings "Cloud trials" switch and the Models trial box. Kept, as general rules: `assertLocalOnly` (every `manifold.*` use refuses a cloud provider), the daily token cap and ledger for any cloud provider (tests/cloud-guard.test.ts) | Closed (removed). NH-19 stays open on its own |
| W7-1 | UI redesign phase 1 (roadmap W7, docs/UI-AUDIT-2026-11.md items 1–3; fixes D1 D2 D3 D4 H1 H2 H3 H5, T1 on the touched pages): Studio is the app at `/` (old `/studio/*` links redirect, server and client), the old Control Room moved to `/legacy`; every page is its own download with a light loading screen and the right tab title; **Today** home page (machines now, needs you, recent results; `GET /api/v1/today`, `POST /api/v1/today/reviewed`); one machine count for Today, Fleet and Live (`shared/machines.ts`: Kimi in local-only mode is "switched off", never down); UAE dates; Services shows whether each named model is in memory now | Open: PR. Phase 2: delete `/legacy` (owner's yes), Models scoreboard (item 4), Workbench (item 5), restyle the remaining pages, T2–T4, H4, A1 |
| QC-1 | Qwen Code ⇄ NexusHub (owner 15 Nov): service `local.chat` and an OpenAI-compatible door, `POST /v1/chat/completions` (body passed through unchanged apart from `model`, tools and SSE streaming included, 10 MB requests; LM Studio and Ollama `<baseUrl>/v1/chat/completions`), `GET /v1/models` lists the three models for a `local.chat` key (other callers unchanged). Local only in code (`isCloudProvider` + `assertLocalOnly`, `local.chat` in `localOnlyUseCases`), role locks, 2 at once, 600 s. One timing-log line per call with `usage` tokens, never the text. Read-only `GET /api/v1/usage/qwen-code` from `~/.qwen/projects/*/<session>.jsonl` (`NEXUSHUB_QWEN_DIR`). docs/QWEN-CODE.md, tests/local-chat.test.ts | Open: PR. Owner mints `data/service-keys/local.chat.key`, exports it for Qwen Code and adds the `providers.nexushub` block. Known: Ollama's Qwen tool-call reader can answer HTTP 500 on `<tool_call>` replies through this door (no raw-mode fix here), so agent work goes to Laguna or Ornith |
| TP-1 | Token Plan desk (owner 15 Nov): Studio page `/studio/token-plan` and admin API `/api/v1/desk/*` that prepare a task folder `data/token-plan/<id>/` (TASK.md + input files), give the owner a zsh-safe command (`cd '<folder>' && qwen -m token-plan/<model> -i "$(cat TASK.md)"`) and collect `RESULT.md` (256 KB cap, symlinks ignored) on list/get. Collection `desk_tasks`; `lane` field (`token-plan`; `kimi-cli` later); models in `config/desk-lanes.json`. NexusHub never calls the Token Plan, never starts `qwen`, never opens `~/.qwen/settings.json`; copying files from settings or key folders is refused. Usage panel from `GET /api/v1/usage/qwen-code?days=31`; credits not estimated. docs/TOKEN-PLAN-DESK.md, tests/token-plan-desk.test.ts | Open: PR. Owner: confirm the Token Plan provider id in Qwen Code is `token-plan` and the model ids in `config/desk-lanes.json` match the Token Plan's list; run one task end to end |
| GCS-1 | Game-code shadow (PR 209; plan and corrections in docs/superpowers/plans/2026-11-25-game-code-shadow.md): Inkling answers real Ashbound engine requests after Laguna has, in its own `shadow_calls` table, stopped by any live work | Open: PR 209, merge and deploy on the owner's word. The Ashbound-repo rule (own PR, owner's OK first). The Ashbound exam v1.2 scores (7/8, 6/8) came from instructions written after seeing those questions: fresh questions needed before they count as an improvement |

## External study 2 follow-ups (15 Nov; read-only review of main at edc0236, fixed in PR `study2-fixes`)

| # | Item | State |
|---|---|---|
| S2-1 | Converge: the coordinator redrafted after the final review round (and after a stagnation stop), so the report showed points nobody reviewed, and a point the referee could not confirm lost its caveat (`unconfirmedPoints` matches by exact text). A fixed-point stop also swapped in a re-cased copy of the reviewed text | ✅ Done 15 Nov: no redraft after a review round that ends the debate (round limit or stagnation; `converge.stagnation`), and an unchanged draft keeps the exact words the panel checked. The answer is the draft the panel voted on; report status (partial / impasse) unchanged. Tests in `converge.test.ts` (last round, fixed point, DRIFT) |
| S2-2 | Qwen debate turns went through Ollama `/api/chat`, ignoring `promptFormat: chatml-raw` (tool-call reader crash risk, and unlike every other Qwen path) | ✅ Done 15 Nov: the executor sends a raw-mode model's turn as `chatmlPrompt` + `/api/generate` `raw: true`, keeping the seat's temperature, `turnMaxTokens`, token count and load time; an unclosed think block is reported as "whole budget spent reasoning". Test `executor: a Qwen seat…` |
| S2-3 | Issue freezing never fired: the review format asks for `I1: <choice> — <reason>`, the parser only counted `I1: OBJECT` straight after the colon | ✅ Done 15 Nov: the parser reads the choice (OBJECT / OBJECTION / DISAGREE, with bullets, bold, a label or a dash separator; a passing "no objection" in the reason does not count) and the format says to write OBJECT as the choice to reject every option. Test in `referee-check.test.ts` |
| S2-4 | `think: false` was ignored in raw mode | ✅ Done 15 Nov: the raw prompt then ends with the vendor's empty think block (`<\|im_start\|>assistant\n<think>\n\n</think>\n\n`); unset keeps today's behaviour. Tests in `registry.test.ts`, `services.test.ts` |
| S2-5 | Literal `<\|im_start\|>` / `<\|im_end\|>` in caller text could open or close turns in a raw prompt | ✅ Done 15 Nov: defused to `<im_start>` / `<im_end>` in system and user text. Test in `registry.test.ts` |
| S2-6 | Studio RunDetail: after a stream error the live view never reconnected (`es` not cleared) | ✅ Done 15 Nov: one line, `es = null` in `onerror`, so the next refresh reopens it while the run is live. No web test harness exists, so no test |
| S2-7 | Content result file names went into the result path unchecked (`../` could write outside the job folder) | ✅ Done 15 Nov: `path.basename`; an empty, `.`, `..` or duplicate name fails the job (`error.type = "bad_result_name"`). Test in `content.test.ts`. The LTX render engine is still not wired (see E5) |
| S2-8 | Old engine names (Kandinsky, MiniMax H3) in the content licence gate and the `nexushub.content_video` notes | ✅ Done 15 Nov: the publish refusal now points to LTX-2.5 (engine unset or `auto`); `h3` stays refused for publish. Test in `content.test.ts` |

Still open after study 2:
- **TR-1(b) Ettin referee promotion:** not promoted. Judge the shadow week's raw p on real debates first (docs/GAP-REGISTER.md TR-1).
- **CineForge E5 LTX executor:** not built. `nexushub.content_video` jobs keep waiting with the reason shown until it is.

## 419c Manifold → NexusHub route (owner 17 Nov: "Tunnel + admin lock", "separate keys")
- Since 419c leads Manifold, its asks failed (ENOENT: hub config pointed at the Mac's key files; nothing on 419c:3200).
- Now: launchd `com.nexushub.419c-tunnel` (Mac) keeps `ssh -N -R 127.0.0.1:3200:127.0.0.1:3201 419c`; launchd
  `com.nexushub.hub-gate` serves `scripts/hub-gate.py` on 127.0.0.1:3201. Only POST /v1/services/manifold.{strategy_generation,learning}
  and GET /api/v1/system/health pass; all else 403. Reason: tunnelled requests arrive as loopback, and NexusHub trusts loopback
  admin calls while NEXUSHUB_ADMIN_TOKEN is unset. The gate was chosen over setting the token because ~13 local scripts call /api without one.
- Keys: caller `manifold-419c` (skey-a2514bd2…, skey-5bfc2854…) in 419c `~/.config/nexushub-keys/` (700/600). Mac keys untouched.
- Limit: Manifold's asks from 419c stop while the Mac sleeps or the tunnel is down. Open: set the admin token later if NexusHub ever leaves loopback.
