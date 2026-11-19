# Studio v2 — Plan 1: SIT environment, v2 shell, guide engine

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the owner a safe test copy of NexusHub (SIT) that runs the new Studio v2 frame, with the "? Guide" player that records POC pass/fail, so page-by-page building and testing can start.

**Architecture:** SIT = a second NexusHub server on port 3400, run from its own git worktree (`~/NexusHub-SIT`) with its own data folder (`~/.nexushub-sit`, a snapshot of the live database). A `NEXUSHUB_SIT=true` flag turns the four fleet-changing actions (unload, free GPU memory, two benchmarks) into dry runs, so SIT can never change what 419c or the Mac have loaded. Studio v2 lives in `web/src/studio2/` and takes over `/`; Studio v1 moves to `/classic` as a fallback during UAT. The guide player reads guide steps from data files and stores results through a small `/api/v1/poc-tests` endpoint.

**Tech stack:** Node 22 + tsx server (`server/`), node:test integration tests on a real server (`tests/helpers.ts`), React 19 + react-router + Tailwind/shadcn (`web/`), bash.

**Spec:** `docs/superpowers/specs/2026-11-18-nexushub-studio-v2-design.md` (Style, Frame, Pages, Instruction guide, Manual testing, Adding new rules).

**This is plan 1 of 6.** Later plans, each its own file, each ending in an owner SIT check:
2. Models page + its guide. 3. Machines page + guide. 4. Settings page + guide (reads `shared/guardrails.ts` from Task 3).
5. Recipe studio (Describe/Stages first, Canvas second). 6. Home, Workspace (chats, projects, side rail), Products, Toolbelt.

**Before every commit:** `export PATH=~/.hermes/node/bin:$PATH` then `bash scripts/check.sh` (lint, web lint, build, tests). Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

## File map

| File | Status | Responsibility |
|---|---|---|
| `server/config.ts` | modify | add `sit` flag |
| `server/sit.ts` | create | `sitDryRun()` guard used by fleet-changing routes |
| `server/routes/tailscale.ts` | modify | call the guard in 4 routes |
| `server/index.ts` | modify | health reports `env`; register POC routes |
| `server/routes/pocTests.ts` | create | GET/PUT POC test results (JSON file) |
| `shared/guardrails.ts` | create | the one guardrails list (spec: "one list per kind") |
| `tests/helpers.ts` | modify | pin `NEXUSHUB_SIT`, isolate the POC file |
| `tests/sit.test.ts` | create | SIT dry-run + health env |
| `tests/poc-tests.test.ts` | create | POC results API |
| `tests/guardrails.test.ts` | create | "no rule without a guard" |
| `scripts/sit.sh` | create | build + run SIT on :3400 from the worktree |
| `.claude/launch.json` | create | `nexushub-sit` preview entry |
| `docs/SIT.md` | create | what SIT is, how to start it, what is blocked |
| `web/src/main.tsx` | modify | v2 at `/`, v1 at `/classic` |
| `web/src/studio2/StudioV2App.tsx` | create | frame: rail, top bar, routes, SIT banner |
| `web/src/studio2/studio2.css` | create | H2 tokens + frame styles, scoped to `html.studio2` |
| `web/src/studio2/nav.ts` | create | the rail list (one list per kind) |
| `web/src/studio2/pages/Placeholder.tsx` | create | honest "being built" page with status sentence |
| `web/src/studio2/guide/types.ts` | create | `Guide`, `GuideStep` |
| `web/src/studio2/guide/GuidePlayer.tsx` | create | the "? Guide" player + POC test row |
| `web/src/studio2/guide/registry.ts` | create | page → guide lookup |
| `web/src/studio2/guide/guides/models.ts` … `settings.ts` | create | step text from the four guide mockups |
| `web/src/lib/api.ts` | modify | `env` on Health; POC test calls |

---

### Task 1: SIT dry-run guard

**Files:** modify `server/config.ts`, create `server/sit.ts`, modify `server/routes/tailscale.ts`, modify `server/index.ts` (health), modify `tests/helpers.ts`, create `tests/sit.test.ts`.

- [ ] **Step 1: Pin the flag in the test harness** — in `tests/helpers.ts`, next to `NEXUSHUB_LOCAL_ONLY: 'false',` add:

```ts
          NEXUSHUB_SIT: 'false', // a developer's .env must not switch tests into SIT mode
          NEXUSHUB_POC_FILE: `${db}.poc-tests.json`, // POC results never touch the real data/
```

- [ ] **Step 2: Write the failing test** `tests/sit.test.ts`:

```ts
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';

// SIT (owner, 19 Nov): the test copy may read the fleet but must never change what is loaded on it.
const srv = testServer(3981);
let hits = 0;
let fake: http.Server;

before(async () => {
  // A fake Ollama that counts every request; SIT must not send it a single one for fleet-changing actions.
  fake = http.createServer((_req, res) => { hits++; res.setHeader('Content-Type', 'application/json'); res.end('{"models":[{"name":"m:1","size_vram":1}]}'); });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
  await srv.start({ NEXUSHUB_SIT: 'true' });
  const origin = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: origin })).status, 200);
  hits = 0;
});
after(async () => { await srv.stop(); fake.close(); });

test('SIT: health says env sit', async () => {
  const h = await (await fetch(srv.base + '/api/v1/system/health')).json();
  assert.equal(h.env, 'sit');
});

test('SIT: unload is a dry run and never reaches the model server', async () => {
  const r = await call(srv.base, 'POST', '/api/v1/system/providers/ollama-macbook/unload');
  assert.equal(r.status, 200);
  assert.equal(r.body.dryRun, true);
  assert.match(r.body.message, /SIT/);
  assert.equal(hits, 0);
});

test('SIT: free GPU memory and benchmarks are dry runs too', async () => {
  for (const p of ['/api/v1/tailscale/nodes/ts-macbook/purge-vram', '/api/v1/tailscale/nodes/ts-macbook/benchmark', '/api/v1/system/benchmark']) {
    const r = await call(srv.base, 'POST', p);
    assert.equal(r.status, 200, p);
    assert.equal(r.body.dryRun, true, p);
  }
  assert.equal(hits, 0);
});
```

- [ ] **Step 3: Run it, expect FAIL**

Run: `export PATH=~/.hermes/node/bin:$PATH && npx tsx --test tests/sit.test.ts`
Expected: FAIL (`h.env` is undefined; unload reaches the fake server).

- [ ] **Step 4: Add the flag** — in `server/config.ts`, after the `localOnly` line add:

```ts
  /**
   * SIT (owner, 19 Nov 2026): this server is the test copy. It may read the fleet and call models, but actions
   * that change what a machine has loaded (unload, free GPU memory, benchmarks) are dry runs. See docs/SIT.md.
   */
  sit: process.env.NEXUSHUB_SIT === 'true',
```

- [ ] **Step 5: Create `server/sit.ts`:**

```ts
import type { Response } from './http.ts';
import { config } from './config.ts';

/** In SIT, answer a fleet-changing action with a dry run and return true (the caller stops). Prod: false. */
export function sitDryRun(res: Response, action: string): boolean {
  if (!config.sit) return false;
  res.json({ success: true, dryRun: true, message: `SIT test copy: "${action}" was not done. It only runs on the live NexusHub.` });
  return true;
}
```

- [ ] **Step 6: Guard the four routes** — in `server/routes/tailscale.ts` add `import { sitDryRun } from '../sit.ts';` at the top, then make each of these handlers start with the guard (first line inside the handler body):

```ts
app.post('/api/v1/tailscale/nodes/:id/benchmark', async (req: Request, res: Response) => {
  if (sitDryRun(res, 'speed test')) return;
```
```ts
app.post('/api/v1/tailscale/nodes/:id/purge-vram', async (req: Request, res: Response) => {
  if (sitDryRun(res, 'free GPU memory')) return;
```
```ts
app.post('/api/v1/system/benchmark', async (req: Request, res: Response) => {
  if (sitDryRun(res, 'fleet benchmark')) return;
```
```ts
app.post('/api/v1/system/providers/:id/unload', async (req: Request, res: Response) => {
  if (sitDryRun(res, 'unload models')) return;
```

- [ ] **Step 7: Health reports the environment** — in `server/index.ts`, in the `/api/v1/system/health` JSON, after `localOnly: config.localOnly,` add:

```ts
    env: config.sit ? 'sit' : 'prod',
```

- [ ] **Step 8: Run the test, expect PASS**

Run: `npx tsx --test tests/sit.test.ts` → 3 passing.

- [ ] **Step 9: Commit**

```bash
git add server/config.ts server/sit.ts server/routes/tailscale.ts server/index.ts tests/helpers.ts tests/sit.test.ts
git commit -m "feat(sit): NEXUSHUB_SIT makes fleet-changing actions dry runs; health reports env"
```

---

### Task 2: POC test results API

**Files:** create `server/routes/pocTests.ts`, modify `server/index.ts`, create `tests/poc-tests.test.ts`.

- [ ] **Step 1: Write the failing test** `tests/poc-tests.test.ts`:

```ts
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';

// POC testing (owner rule): each "? Guide" step is marked pass / fail with a note; results survive a restart.
const srv = testServer(3982);
before(() => srv.start());
after(() => srv.stop());

test('POC: empty at first', async () => {
  const r = await call(srv.base, 'GET', '/api/v1/poc-tests');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.pages, {});
});

test('POC: a step result is saved with its note and time', async () => {
  const put = await call(srv.base, 'PUT', '/api/v1/poc-tests/models/3', { result: 'fail', note: 'source link missing' });
  assert.equal(put.status, 200);
  const got = (await call(srv.base, 'GET', '/api/v1/poc-tests')).body.pages.models['3'];
  assert.equal(got.result, 'fail');
  assert.equal(got.note, 'source link missing');
  assert.match(got.at, /^\d{4}-\d{2}-\d{2}T/);
});

test('POC: clearing a step removes it', async () => {
  await call(srv.base, 'PUT', '/api/v1/poc-tests/models/4', { result: 'pass' });
  await call(srv.base, 'PUT', '/api/v1/poc-tests/models/4', { result: null });
  assert.equal((await call(srv.base, 'GET', '/api/v1/poc-tests')).body.pages.models['4'], undefined);
});

test('POC: bad input is refused', async () => {
  assert.equal((await call(srv.base, 'PUT', '/api/v1/poc-tests/Models!/1', { result: 'pass' })).status, 400);
  assert.equal((await call(srv.base, 'PUT', '/api/v1/poc-tests/models/0', { result: 'pass' })).status, 400);
  assert.equal((await call(srv.base, 'PUT', '/api/v1/poc-tests/models/1', { result: 'maybe' })).status, 400);
  assert.equal((await call(srv.base, 'PUT', '/api/v1/poc-tests/models/1', { result: 'pass', note: 'x'.repeat(501) })).status, 400);
});

test('POC: results survive a restart', async () => {
  await call(srv.base, 'PUT', '/api/v1/poc-tests/settings/2', { result: 'pass' });
  await srv.stop();
  await srv.start();
  assert.equal((await call(srv.base, 'GET', '/api/v1/poc-tests')).body.pages.settings['2'].result, 'pass');
});
```

- [ ] **Step 2: Run it, expect FAIL** — `npx tsx --test tests/poc-tests.test.ts` → 404s.

- [ ] **Step 3: Create `server/routes/pocTests.ts`:**

```ts
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from '../http.ts';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';

// POC test sheet (owner rule, 19 Nov): one pass / fail + note per "? Guide" step, per page.
// ponytail: a JSON file, not a table — a few hundred rows at most; move to SQLite if it ever grows.
type Row = { result: 'pass' | 'fail'; note: string; at: string };
type Sheet = { pages: Record<string, Record<string, Row>> };
const FILE = () => process.env.NEXUSHUB_POC_FILE || path.join(ROOT_DIR, 'data', 'poc-tests.json');

function read(): Sheet {
  try { return JSON.parse(fs.readFileSync(FILE(), 'utf8')) as Sheet; } catch { return { pages: {} }; }
}

export function registerPocTestRoutes(app: Express) {
  app.get('/api/v1/poc-tests', (_req: Request, res: Response) => { res.json(read()); });

  app.put('/api/v1/poc-tests/:page/:step', (req: Request, res: Response) => {
    const { page } = req.params;
    const step = Number(req.params.step);
    const { result, note = '' } = (req.body ?? {}) as { result?: unknown; note?: unknown };
    if (!/^[a-z][a-z0-9-]{0,30}$/.test(page)) return void res.status(400).json({ error: 'page must be a short lowercase name' });
    if (!Number.isInteger(step) || step < 1 || step > 200) return void res.status(400).json({ error: 'step must be 1–200' });
    if (result !== null && result !== 'pass' && result !== 'fail') return void res.status(400).json({ error: 'result must be pass, fail or null' });
    if (typeof note !== 'string' || note.length > 500) return void res.status(400).json({ error: 'note must be text up to 500 characters' });
    const sheet = read();
    const rows = (sheet.pages[page] ??= {});
    if (result === null) delete rows[String(step)];
    else rows[String(step)] = { result, note, at: new Date().toISOString() };
    writeJsonAtomic(FILE(), sheet);
    res.json({ page, step, row: rows[String(step)] ?? null });
  });
}
```

- [ ] **Step 4: Register it** — in `server/index.ts` add `import { registerPocTestRoutes } from './routes/pocTests.ts';` beside the other route imports and `registerPocTestRoutes(app);` on the line after `registerSystemRoutes(app);`.

- [ ] **Step 5: Run, expect PASS** — `npx tsx --test tests/poc-tests.test.ts` → 5 passing.

- [ ] **Step 6: Commit** — `git add server/routes/pocTests.ts server/index.ts tests/poc-tests.test.ts && git commit -m "feat(poc): POC test sheet API for ? Guide pass/fail"`

---

### Task 3: The guardrails list (no rule without a guard)

**Files:** create `shared/guardrails.ts`, create `tests/guardrails.test.ts`.

- [ ] **Step 1: Write the failing test** `tests/guardrails.test.ts`:

```ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { GUARDRAILS } from '../shared/guardrails.ts';

// Owner, 19 Nov: a guardrail is one entry with its plain words, where the code enforces it and the test that
// proves it. CI fails if an entry points at a file that does not exist.
const ROOT = path.resolve(import.meta.dirname, '..');

test('every guardrail names an enforcing file and a test file that exist', () => {
  assert.ok(GUARDRAILS.length >= 8);
  for (const g of GUARDRAILS) {
    assert.match(g.id, /^[a-z][a-z0-9-]+$/, g.id);
    assert.ok(g.words.length > 5, g.id);
    assert.ok(fs.existsSync(path.join(ROOT, g.enforcedIn)), `${g.id}: missing ${g.enforcedIn}`);
    assert.ok(fs.existsSync(path.join(ROOT, g.provenBy)), `${g.id}: missing ${g.provenBy}`);
  }
});

test('guardrail ids are unique', () => {
  const ids = GUARDRAILS.map((g) => g.id);
  assert.equal(new Set(ids).size, ids.length);
});
```

- [ ] **Step 2: Run, expect FAIL** — module not found.

- [ ] **Step 3: Find the real enforcing file and test for each rule.** For each entry below, confirm the file paths with `grep -rln "<term>" server tests` and replace any path that does not hold the check. Do not invent a test: if a rule has no test yet, write the smallest one that fails without the check, in the named test file, before adding the entry.

| id | words | grep term to locate |
|---|---|---|
| `paper-money` | Paper money only | `paper` in server/, tests/ |
| `no-paid-api` | No paid APIs without your scope | `paid` / `scope` |
| `keys-in-files` | Keys stay in files, never shown | `redactProvider` / `KEYS_DIR`; test `security.test.ts` |
| `yuga-untouched` | YUGA models and data are never touched | `yuga` |
| `downloads-ask` | Downloads need your OK, per model | (no download code yet: enforcedIn `server/routes/catalog.ts`, test added in plan 2) |
| `deletes-to-trash` | Deletes go to Trash | `nexushub-trash` / `trash` |
| `no-remote-installs` | No installs or admin commands on 419c from NexusHub | `sitDryRun`/none — test: `tests/sit.test.ts` for SIT, plan 3 adds prod check |
| `quiet-hours` | 419c quiet hours respected | `quiet` |
| `sit-no-fleet-change` | The SIT test copy never changes what a machine has loaded | `server/sit.ts`, `tests/sit.test.ts` |

Any rule whose test only arrives in a later plan is left OUT of the list until that plan adds it (the test above would fail otherwise). Record those in the plan-2/3 task lists.

- [ ] **Step 4: Create `shared/guardrails.ts`** with the confirmed entries, in this shape:

```ts
// The one guardrails list (owner, 19 Nov 2026). Settings › Guardrails shows it; tests/guardrails.test.ts fails if an
// entry's enforcing file or test is missing. Adding or weakening a rule: only on the owner's word, through a PR.
export interface Guardrail { id: string; words: string; enforcedIn: string; provenBy: string }

export const GUARDRAILS: Guardrail[] = [
  { id: 'sit-no-fleet-change', words: 'The SIT test copy never changes what a machine has loaded', enforcedIn: 'server/sit.ts', provenBy: 'tests/sit.test.ts' },
  // …one line per confirmed rule from Step 3
];
```

- [ ] **Step 5: Run, expect PASS** — `npx tsx --test tests/guardrails.test.ts`.

- [ ] **Step 6: Commit** — `git add shared/guardrails.ts tests/guardrails.test.ts && git commit -m "feat(guardrails): one list, each rule tied to its check and test"`

---

### Task 4: SIT runner

**Files:** create `scripts/sit.sh`, `.claude/launch.json`, `docs/SIT.md`.

- [ ] **Step 1: Create `scripts/sit.sh`:**

```bash
#!/usr/bin/env bash
# SIT: the owner's test copy of NexusHub (19 Nov 2026). Runs a branch from its own worktree on :3400 with its
# own data folder, so building or testing here never changes the live app on :3200 or its data.
#   bash scripts/sit.sh [branch] [--fresh]   (default branch: the one checked out here; --fresh re-copies live data)
# Fleet-changing actions are dry runs (NEXUSHUB_SIT=true). Phone alerts and provider keys are not copied.
set -euo pipefail
export PATH="$HOME/.hermes/node/bin:$PATH"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
WT="${SIT_WORKTREE:-$HOME/NexusHub-SIT}"
DATA="${SIT_DATA:-$HOME/.nexushub-sit}"
BRANCH="${1:-$(git -C "$REPO" branch --show-current)}"
[ "${1:-}" = --fresh ] && BRANCH="$(git -C "$REPO" branch --show-current)"
FRESH=false; for a in "$@"; do [ "$a" = --fresh ] && FRESH=true; done

if [ ! -d "$WT" ]; then git -C "$REPO" worktree add --detach "$WT" "$BRANCH"; fi
git -C "$WT" checkout -q --detach "$BRANCH"
# Share installed packages with the main checkout (same lockfiles); the build output stays inside the worktree.
[ -e "$WT/node_modules" ] || ln -s "$REPO/node_modules" "$WT/node_modules"
[ -e "$WT/web/node_modules" ] || ln -s "$REPO/web/node_modules" "$WT/web/node_modules"

mkdir -p "$DATA"
if $FRESH || [ ! -f "$DATA/nexushub.db" ]; then
  sqlite3 "$REPO/data/nexushub.db" ".backup '$DATA/nexushub.db'"
  [ -f "$REPO/data/deployment-overrides.json" ] && cp "$REPO/data/deployment-overrides.json" "$DATA/" || true
  echo "SIT data copied from live at $(date '+%d %b %H:%M')" > "$DATA/COPIED_AT"
fi

npm --prefix "$WT/web" run build >/dev/null
cd "$WT"
exec env PORT=3400 HOST=127.0.0.1 NEXUSHUB_SIT=true NEXUSHUB_LOCAL_ONLY=true NEXUSHUB_ADMIN_TOKEN= \
  NEXUSHUB_DB="$DATA/nexushub.db" \
  NEXUSHUB_ALERTS_FILE=/nonexistent/alerts.json NEXUSHUB_ALERT_STATE_FILE="$DATA/alert-state.json" \
  NEXUSHUB_BACKUP_LOG="$DATA/backup.log" NEXUSHUB_DEPLOYMENT_OVERRIDES="$DATA/deployment-overrides.json" \
  NEXUSHUB_PROVIDER_KEYS_DIR="$DATA/keys" NEXUSHUB_CLOUD_USAGE="$DATA/cloud-usage.json" \
  NEXUSHUB_DESK_DIR="$DATA/desk" NEXUSHUB_POC_FILE="$DATA/poc-tests.json" \
  npx tsx server/index.ts
```

Then `chmod +x scripts/sit.sh`.

- [ ] **Step 2: Create `.claude/launch.json`:**

```json
{
  "version": "0.0.1",
  "configurations": [
    { "name": "nexushub-sit", "runtimeExecutable": "bash", "runtimeArgs": ["scripts/sit.sh"], "port": 3400 }
  ]
}
```

- [ ] **Step 3: Create `docs/SIT.md`** (plain words, for the owner):

```markdown
# SIT — the test copy of NexusHub

- **What:** a second NexusHub at http://127.0.0.1:3400, built from the branch being tested. The live one stays on :3200.
- **Data:** a copy of the live database taken when SIT was first started (`~/.nexushub-sit/COPIED_AT` says when).
  Nothing done in SIT reaches the live data. `bash scripts/sit.sh --fresh` takes a new copy.
- **Models:** SIT can chat with and test the real models, but it can never load, unload, free GPU memory or run
  benchmarks — those answer "SIT test copy: not done". Phone alerts and provider keys are not copied.
- **Start:** `bash scripts/sit.sh` (or the `nexushub-sit` preview in Claude Code). Stop: Ctrl-C.
- **POC results** from each page's "? Guide" are saved in `~/.nexushub-sit/poc-tests.json`.
```

- [ ] **Step 4: Smoke-run** — start the `nexushub-sit` preview; then `curl -s 127.0.0.1:3400/api/v1/system/health | python3 -c "import json,sys;print(json.load(sys.stdin)['env'])"` → `sit`. `curl -s -XPOST 127.0.0.1:3400/api/v1/system/benchmark` → `"dryRun": true`. Stop the preview.

- [ ] **Step 5: Commit** — `git add scripts/sit.sh .claude/launch.json docs/SIT.md && git commit -m "feat(sit): SIT runner on :3400 from its own worktree and data copy"`

---

### Task 5: Studio v2 frame

**Files:** modify `web/src/main.tsx`, modify `web/src/lib/api.ts`, create `web/src/studio2/{StudioV2App.tsx,studio2.css,nav.ts,pages/Placeholder.tsx}`.

- [ ] **Step 1: `env` on the Health type** — in `web/src/lib/api.ts`, inside `interface Health` add `env?: 'sit' | 'prod';`.

- [ ] **Step 2: Create `web/src/studio2/nav.ts`** (the rail list; order and icons from the spec mockups):

```ts
// Studio v2 side rail (spec: Frame L2, Pages). One list; the rail and ⌘K both read it.
export interface NavItem { to: string; icon: string; label: string; guide: string }
export const NAV: NavItem[] = [
  { to: '/', icon: '⌂', label: 'Home', guide: 'r-home' },
  { to: '/chats', icon: '✦', label: 'Workspace', guide: 'r-workspace' },
  { to: '/products', icon: '▣', label: 'Products', guide: 'r-products' },
  { to: '/models', icon: '◈', label: 'Models', guide: 'r-models' },
  { to: '/machines', icon: '▦', label: 'Machines', guide: 'r-machines' },
  { to: '/recipes', icon: '⧉', label: 'Recipes', guide: 'r-recipes' },
  { to: '/settings', icon: '⚙', label: 'Settings', guide: 'r-settings' },
];
```

- [ ] **Step 3: Create `web/src/studio2/studio2.css`** — tokens copied from the final mockups (`docs/superpowers/specs/mockups/*.html` `:root` block) and scoped:

```css
@import url('https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@400;500;600&family=JetBrains+Mono:wght@400;600&family=Unbounded:wght@300;500&display=swap');
/* Studio v2 — H2 Holo Glass Noir (spec: Style, locked). Scoped so Studio v1 at /v1 keeps its own look. */
html.studio2 { --cy:#00fff0; --mg:#ff3df2; --tx:#dffcff; --dim:#7fa9b2; --ln:rgba(0,255,240,.18); --am:#ffd15a;
  --claude:#ff9a5a; --alibaba:#ffd15a; --gemini:#6fb6ff; --kimi:#3fe0d0; --local:#5affc0; }
html.studio2 body { margin:0; background:#03050a; color:var(--tx); font-family:"Chakra Petch",system-ui,sans-serif; font-size:13px; }
html.studio2 .mono { font-family:"JetBrains Mono",monospace; }
html.studio2 h1, html.studio2 h2 { font-family:Unbounded,sans-serif; font-weight:300; color:var(--cy); }
.s2-app { display:grid; grid-template-columns:56px minmax(0,1fr); height:100vh; }
.s2-rail { display:flex; flex-direction:column; align-items:center; gap:14px; padding:12px 0; border-right:1px solid var(--ln); background:rgba(0,16,22,.6); }
.s2-rail .lg { font-family:Unbounded; color:var(--cy); font-weight:500; }
.s2-rail a { color:var(--dim); text-decoration:none; font-size:18px; width:40px; text-align:center; }
.s2-rail a.active { color:var(--cy); }
.s2-main { display:grid; grid-template-rows:auto 44px minmax(0,1fr); min-width:0; }
.s2-top { display:flex; align-items:center; gap:10px; padding:0 14px; border-bottom:1px solid var(--ln); background:rgba(0,20,26,.5); }
.s2-chip { border:1px solid var(--ln); padding:3px 8px; font-size:12px; background:none; color:var(--tx); cursor:pointer; font-family:inherit; }
.s2-guide { margin-left:auto; border-color:var(--mg); color:#ff9cf7; }
.s2-sit { background:#ffd15a; color:#000; font-weight:600; padding:4px 14px; font-size:12px; }
.s2-body { overflow:auto; min-height:0; padding:18px 22px; }
.s2-status { color:var(--dim); margin:6px 0 16px; }
.guide-target { outline:2px solid var(--mg) !important; box-shadow:0 0 14px rgba(255,61,242,.6); }
@media (prefers-reduced-motion: reduce) { html.studio2 * { animation:none !important; transition:none !important; } }
```

- [ ] **Step 4: Create `web/src/studio2/pages/Placeholder.tsx`:**

```tsx
// Honest stand-in until the page's own plan lands: it says what is coming, never fakes data.
export function Placeholder({ title, status }: { title: string; status: string }) {
  return (
    <section>
      <h1>{title}</h1>
      <p className="s2-status">{status}</p>
    </section>
  );
}
```

- [ ] **Step 5: Create `web/src/studio2/StudioV2App.tsx`:**

```tsx
import { useEffect, useState } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router';
import { api, req, type Health } from '@/lib/api';
import { NAV } from './nav';
import { Placeholder } from './pages/Placeholder';
import { GuidePlayer } from './guide/GuidePlayer';
import { guideFor } from './guide/registry';
import './studio2.css';

/** NexusHub Studio v2 (spec 2026-11-18). Pages arrive one plan at a time; until then each shows a placeholder. */
export default function StudioV2App() {
  useEffect(() => {
    const h = document.documentElement;
    h.classList.remove('studio', 'dark');
    h.classList.add('studio2');
    return () => h.classList.remove('studio2');
  }, []);
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => { req<Health>('/api/v1/system/health').then(setHealth).catch(() => setHealth(null)); }, []);
  const [guideOpen, setGuideOpen] = useState(false);
  const { pathname } = useLocation();
  const guide = guideFor(pathname);
  void api; // the shared client; pages import what they need

  return (
    <div className="s2-app">
      <nav className="s2-rail" aria-label="Main">
        <span className="lg">N</span>
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === '/'} title={n.label} aria-label={n.label} data-guide={n.guide}
            className={({ isActive }) => (isActive ? 'active' : '')}>{n.icon}</NavLink>
        ))}
      </nav>
      <div className="s2-main">
        {health?.env === 'sit'
          ? <div className="s2-sit" role="status">SIT test copy · changes here never reach the live NexusHub · loading or unloading models is switched off</div>
          : <div />}
        <header className="s2-top">
          <b>{NAV.find((n) => (n.to === '/' ? pathname === '/' : pathname.startsWith(n.to)))?.label ?? 'NexusHub'}</b>
          <button className="s2-chip s2-guide" onClick={() => setGuideOpen(true)} disabled={!guide} title={guide ? 'Step-by-step guide' : 'No guide for this page yet'}>? Guide</button>
        </header>
        <main className="s2-body">
          <Routes>
            <Route index element={<Placeholder title="Home" status="Home arrives in plan 6. Use the rail to reach the pages being tested." />} />
            <Route path="chats/*" element={<Placeholder title="Workspace" status="Chats and projects arrive in plan 6." />} />
            <Route path="products/*" element={<Placeholder title="Products" status="Products arrive in plan 6." />} />
            <Route path="models/*" element={<Placeholder title="Models" status="Models arrives in plan 2." />} />
            <Route path="machines/*" element={<Placeholder title="Machines" status="Machines arrives in plan 3." />} />
            <Route path="recipes/*" element={<Placeholder title="Recipe studio" status="Recipe studio arrives in plan 5." />} />
            <Route path="settings/*" element={<Placeholder title="Settings" status="Settings arrives in plan 4." />} />
            <Route path="*" element={<Placeholder title="Not found" status="This address is not a NexusHub page." />} />
          </Routes>
        </main>
      </div>
      {guideOpen && guide && <GuidePlayer guide={guide} onClose={() => setGuideOpen(false)} />}
    </div>
  );
}
```

- [ ] **Step 6: Route v2 at `/`, v1 at `/classic`** — in `web/src/main.tsx`: add `const StudioV2App = lazy(() => import('./studio2/StudioV2App.tsx'))` and replace the routes block with:

```tsx
        <Routes>
          <Route path="/legacy/*" element={<LegacyApp />} />
          <Route path="/studio/*" element={<OldStudioLink />} />
          {/* UAT (owner, 19 Nov): v1 stays reachable at /classic until v2 is signed off */}
          <Route path="/classic/*" element={<StudioApp />} />
          <Route path="*" element={<StudioV2App />} />
        </Routes>
```

Then in `web/src/studio/StudioApp.tsx` wrap its `<Routes>` in a basename-aware parent: change every `NAV` `to` value and every internal `Link`/`navigate` target that starts with `/` to start with `/v1` (grep: `grep -rn "to=\"/\|to: '/\|navigate('/" web/src/studio`). Run the app and click every v1 nav item to confirm none 404s.

- [ ] **Step 7: Server serves `/classic` paths to the app** — check `tests/static.test.ts` and the static fallback in `server/index.ts` (`grep -n "index.html" server/index.ts`). If the fallback only covers known prefixes, add `/classic`. Add a test line to `tests/static.test.ts`: `GET /classic/models` returns the app's `index.html` (status 200, contains `id="root"`).

- [ ] **Step 8: Build + lint** — `npm run lint && npm --prefix web run lint && npm run build`. Expected: clean.

- [ ] **Step 9: Commit** — `git add web/src server tests && git commit -m "feat(studio2): v2 frame at /, v1 kept at /classic, SIT banner"`

---

### Task 6: "? Guide" player with POC test sheet

**Files:** create `web/src/studio2/guide/{types.ts,registry.ts,GuidePlayer.tsx,guides/models.ts,guides/machines.ts,guides/recipes.ts,guides/settings.ts}`, modify `web/src/lib/api.ts`.

- [ ] **Step 1: API calls** — in `web/src/lib/api.ts` add to `api`:

```ts
  pocTests: () => req<{ pages: Record<string, Record<string, { result: 'pass' | 'fail'; note: string; at: string }>> }>('/api/v1/poc-tests'),
  setPocTest: (page: string, step: number, result: 'pass' | 'fail' | null, note = '') =>
    req(`/api/v1/poc-tests/${page}/${step}`, { method: 'PUT', body: JSON.stringify({ result, note }) }),
```

- [ ] **Step 2: `web/src/studio2/guide/types.ts`:**

```ts
/** One "? Guide" step (spec: Instruction guide on every page). `target` is a data-guide value on the page. */
export interface GuideStep { area: number; title: string; youDo: string; youSee: string; target: string; test: string }
export interface Guide { page: string; areas: string[]; steps: GuideStep[] }
```

- [ ] **Step 3: Guide data files** — create `guides/models.ts`, `guides/machines.ts`, `guides/recipes.ts`, `guides/settings.ts`. Copy every step's title, YOU DO, THEN YOU SEE, target and POC test text verbatim from the arrays `G`, `G2`, `G3`, `G4` in `docs/superpowers/specs/mockups/{models,machines,recipe-studio,settings}-guide.html` (`area` = the first number; replace `<b>x</b>` with `**x**`; targets that were CSS selectors in the recipe mockup become data-guide names: `.go`→`draft-go` or `publish-go`, `.stg2>div:nth-child(3)`→`stage-3`, `.need`→`chatview`, `.term`→`paste-terminal`). Shape:

```ts
import type { Guide } from '../types';
export const modelsGuide: Guide = {
  page: 'models',
  areas: ['Wall', 'Model detail', 'Use-case map', 'Alerts', 'Candidates', 'Locked'],
  steps: [
    { area: 0, title: 'Open Models', youDo: 'Click **◈** in the side rail.', youSee: 'The Wall: cloud tools on top, your local models in the middle, candidates, utility, retired and 🔒 YUGA at the bottom.', target: 'r-models', test: 'Wall opens; every live model shows where it runs.' },
    // …all 18 steps
  ],
};
```

Check with: `node -e` is not needed — the build in Step 7 type-checks the files; count steps: models 18, machines 17, recipes 24, settings 21.

- [ ] **Step 4: `web/src/studio2/guide/registry.ts`:**

```ts
import type { Guide } from './types';
import { modelsGuide } from './guides/models';
import { machinesGuide } from './guides/machines';
import { recipesGuide } from './guides/recipes';
import { settingsGuide } from './guides/settings';

const BY_PREFIX: [string, Guide][] = [['/models', modelsGuide], ['/machines', machinesGuide], ['/recipes', recipesGuide], ['/settings', settingsGuide]];
/** The guide for the page at this path, or null (the ? Guide button is then disabled). */
export const guideFor = (path: string): Guide | null => BY_PREFIX.find(([p]) => path.startsWith(p))?.[1] ?? null;
```

- [ ] **Step 5: `web/src/studio2/guide/GuidePlayer.tsx`:**

```tsx
import { Fragment, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { Guide } from './types';

type Row = { result: 'pass' | 'fail'; note: string };
/** **bold** → <strong>; the only markup guide text uses. */
const rich = (s: string) => s.split('**').map((p, i) => (i % 2 ? <strong key={i}>{p}</strong> : <Fragment key={i}>{p}</Fragment>));

/** The "? Guide" player: one step at a time, pink outline on the click, POC pass / fail saved to the server. */
export function GuidePlayer({ guide, onClose }: { guide: Guide; onClose: () => void }) {
  const [i, setI] = useState(0);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [missing, setMissing] = useState(false);
  const step = guide.steps[i];
  const go = (n: number) => setI(Math.max(0, Math.min(guide.steps.length - 1, n)));

  useEffect(() => { api.pocTests().then((s) => setRows(s.pages[guide.page] ?? {})).catch(() => setRows({})); }, [guide.page]);
  useEffect(() => {
    const el = document.querySelector(`[data-guide="${step.target}"]`);
    setMissing(!el);
    el?.classList.add('guide-target');
    el?.scrollIntoView({ block: 'nearest' });
    return () => el?.classList.remove('guide-target');
  }, [step.target]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 'ArrowRight') go(i + 1);
      if (e.key === 'ArrowLeft') go(i - 1);
      if (e.key === 'Escape') onClose();
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  });

  const mark = async (result: 'pass' | 'fail' | null, note = rows[i + 1]?.note ?? '') => {
    await api.setPocTest(guide.page, i + 1, result, note);
    setRows((r) => { const n = { ...r }; if (result) n[i + 1] = { result, note }; else delete n[i + 1]; return n; });
  };
  const vals = Object.values(rows);
  const pass = vals.filter((r) => r.result === 'pass').length, fail = vals.filter((r) => r.result === 'fail').length;
  const cur = rows[i + 1];

  return (
    <aside className="s2-guidebox" role="dialog" aria-label={`${guide.page} guide`}>
      <div className="map">{guide.areas.map((a, n) => <span key={a} className={n === step.area ? 'on' : ''}>{n === step.area ? '📍 ' : ''}{a}</span>)}</div>
      <div className="cap">
        <div className="no">{i + 1}<small>of {guide.steps.length} · {step.title}</small></div>
        <div><b className="lb">YOU DO</b>{rich(step.youDo)}</div>
        <div><b className="lb">THEN YOU SEE</b>{rich(step.youSee)}</div>
      </div>
      {missing && <p className="warn">⚠ This step's button is not on the page. That is a bug: mark this step ✗ Fail.</p>}
      <div className="tst">
        <b>POC TEST · STEP {i + 1}</b><span>{step.test}</span>
        <span>
          <button className={cur?.result === 'pass' ? 'ok on' : 'ok'} onClick={() => mark(cur?.result === 'pass' ? null : 'pass')}>✓ Pass</button>{' '}
          <button className={cur?.result === 'fail' ? 'no on' : 'no'} onClick={() => mark(cur?.result === 'fail' ? null : 'fail')}>✗ Fail</button>{' '}
          <input placeholder="note" defaultValue={cur?.note ?? ''} key={i} onBlur={(e) => cur && mark(cur.result, e.target.value)} />{' '}
          <span className="dim">Pass {pass} · Fail {fail} · Not yet {guide.steps.length - pass - fail}</span>
        </span>
      </div>
      <div className="nv">
        <button onClick={() => go(i - 1)}>◀ Back</button>
        <button onClick={() => go(i + 1)}>Next ▶</button>
        <span className="dots">{guide.steps.map((_, n) => <span key={n} onClick={() => go(n)} className={n === i ? 'on' : rows[n + 1]?.result === 'pass' ? 'pf' : rows[n + 1]?.result === 'fail' ? 'ff' : ''} />)}</span>
        <button onClick={onClose} style={{ marginLeft: 'auto' }}>Close (Esc)</button>
      </div>
    </aside>
  );
}
```

- [ ] **Step 6: Player styles** — append to `studio2.css` (copied from the mockups' `.map/.cap/.tst/.nv/.dots` rules, prefixed):

```css
.s2-guidebox { position:fixed; left:72px; right:16px; bottom:16px; z-index:50; background:#06141b; border:1px solid var(--mg); padding:12px 16px; box-shadow:0 0 30px rgba(255,61,242,.25); }
.s2-guidebox .map { display:flex; gap:8px; margin-bottom:8px; } .s2-guidebox .map span { border:1px solid var(--ln); padding:4px 10px; font-size:12px; color:var(--dim); } .s2-guidebox .map span.on { border-color:var(--cy); color:var(--cy); }
.s2-guidebox .cap { display:grid; grid-template-columns:150px 1fr 1fr; gap:16px; font-size:15px; line-height:1.5; }
.s2-guidebox .cap .no { font-family:Unbounded; font-size:26px; color:#ff9cf7; } .s2-guidebox .cap .no small { display:block; font-size:11px; color:var(--dim); font-family:"Chakra Petch"; }
.s2-guidebox .lb { display:block; color:#ff9cf7; font-size:11px; letter-spacing:.12em; font-weight:500; }
.s2-guidebox .tst { display:grid; grid-template-columns:150px 1fr auto; gap:16px; align-items:center; border:1px solid var(--local); padding:8px 12px; margin:8px 0; } .s2-guidebox .tst>b { color:var(--local); font-size:11px; letter-spacing:.12em; }
.s2-guidebox button { background:none; border:1px solid var(--ln); color:var(--tx); padding:5px 12px; font-family:inherit; cursor:pointer; }
.s2-guidebox .ok.on { background:var(--local); color:#000; } .s2-guidebox .no.on { background:#ff5a7a; color:#000; }
.s2-guidebox input { background:#03050a; border:1px solid var(--ln); color:var(--tx); padding:5px 8px; width:200px; font-family:inherit; }
.s2-guidebox .nv { display:flex; gap:8px; align-items:center; } .s2-guidebox .dots { display:flex; gap:4px; margin-left:10px; }
.s2-guidebox .dots span { width:18px; height:6px; background:#1b3340; cursor:pointer; } .s2-guidebox .dots span.on { background:var(--mg); } .s2-guidebox .dots span.pf { background:var(--local); } .s2-guidebox .dots span.ff { background:#ff5a7a; }
.s2-guidebox .warn { color:#ffd15a; margin:4px 0; } .s2-guidebox .dim { color:var(--dim); }
```

- [ ] **Step 7: Build + lint + full tests** — `bash scripts/check.sh` → all four pass.

- [ ] **Step 8: SIT check (verification at the checkpoint)** — start the `nexushub-sit` preview, open `/models`, click "? Guide": the player shows step 1 of 18 and the ⚠ "button is not on the page" note for page-only targets (expected until plan 2), but step 1's `r-models` rail icon gets the pink outline. Mark step 1 ✓ Pass, reload, reopen: still ✓. Check `/classic` loads Studio v1. Screenshot for the owner.

- [ ] **Step 9: Commit** — `git add web/src && git commit -m "feat(studio2): ? Guide player with POC pass/fail saved per step"`

---

## Notes from execution (19 Nov)
- `/v1` is the API gateway's (Anthropic-style `/v1/models`, `/v1/messages`), so Studio v1 lives at `/classic`, run under its own router basename — no v1 link had to change.
- SIT port is 3400 (3300 is CineForge's).
- `scripts/check.sh` builds into a throwaway folder on any branch: the live app serves `web/dist` from disk.
- Guardrails list holds the 6 rules that already have a check and a test; the rest join with the plan that adds their check.

## Self-review (done)
- Spec coverage for this plan's scope: SIT (owner request), frame/rail/style tokens, status sentence (Placeholder), reduce-motion (CSS media query; the in-app switch comes with Settings, plan 4), ? Guide on every page (button in the frame), POC pass/fail (Task 2 + 6), "one list per kind" (nav.ts, guardrails.ts), CI rule for guardrails (Task 3). Inbox drawer, dock, ⌘K, organism animations: plan 6 (Home/Workspace).
- No placeholders in code steps; Task 3 Step 3 is a lookup task with exact grep terms because the enforcing files must be confirmed, not guessed.
- Names consistent: `sitDryRun`, `registerPocTestRoutes`, `GUARDRAILS`, `guideFor`, `GuidePlayer`, `api.pocTests/setPocTest`, `data-guide`.

## Plan 2 (Models) — executed 19 Nov, lean (owner: SIT must match the agreed designs)
- `web/src/studio2/studio2.css` is now generated from the approved mockups' own CSS, scoped under `.s2`; pages reuse the
  mockups' markup and class names, and each page is checked against its mockup screenshot before the owner sees it.
- Models page (`web/src/studio2/pages/Models.tsx`): Wall + Use-case map from `/api/v1/model-register`, `/model-platform`,
  `/fleet/load`, `/exams`; score source popover (exam run id, date, scorer); Try in a chat via new
  `POST /api/v1/models/try` (local only, YUGA refused; `tests/models-try.test.ts`); Run exams; Compare; map change with
  Confirm → promote, ↶ Undo → rollback; takeover alert from machine status (+ SIT-only "pretend a main model is down").
- Said in place as "not built yet": download, promote as backup, retire, open as full chat. These join a later step.
