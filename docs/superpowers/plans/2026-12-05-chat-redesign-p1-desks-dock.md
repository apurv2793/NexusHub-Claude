# Chat redesign Phase 1 — Desks, provider cards, per-AI queue

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One desk folder and one live terminal per provider (Qwen, Antigravity, Kimi, Claude Code, plus any added card), fed by a per-provider queue of turns; NexusHub writes `in.md`, types one line, the owner presses Enter, the answer file is filed into the run folder.

**Architecture:** `shared/dock.ts` holds the pure parts (provider cards, validation, the lines typed, grid rule). `server/services/dock.ts` owns desks, terminals, queues and the pick-up tick, reusing `openProgram` / `typeInto` / `stableAnswer` / `toolRunning` from `server/services/terminals.ts`. `server/routes/dock.ts` exposes it, loopback-only. Write-limit settings files for Qwen and Claude desks stay in `server/services/seatTools.ts` (the only server file allowed to write a tool settings file, see `tests/token-plan-desk.test.ts`).

**Tech Stack:** Node + TypeScript (tsx), node:test, the existing Express wrapper (`server/http.ts`), `scripts/pty-bridge.py` terminals.

Spec: `docs/superpowers/specs/2026-12-05-chat-redesign-design.md` §2, §4, §5.3 (parts 12, 13, 15). Roadmap: `2026-12-05-chat-redesign-roadmap.md` Phase 1.

---

## File structure

| File | Responsibility |
|---|---|
| Create `shared/dock.ts` | `ProviderCard` type, `DEFAULT_CARDS`, `checkCard`, `answerName`, `pointerLine`, `startLine`, `dockCols` |
| Modify `server/services/seatTools.ts` | add `prepareClaudeDesk(folder)` |
| Modify `server/services/terminals.ts` | terminals can belong to the dock: `tool: 'dock'` + `provider`; the old per-chat turn paths refuse dock terminals |
| Create `server/services/dock.ts` | cards file, desks, one terminal per provider, queue, tick, filing, status |
| Create `server/routes/dock.ts` | `GET /api/v1/dock`, `PUT /api/v1/dock/providers`, `POST /api/v1/dock/:id/open`, `POST /api/v1/dock/:id/turns`, `POST /api/v1/dock/:id/front` |
| Modify `server/index.ts` | register the dock routes |
| Create `tests/dock-cards.test.ts` | pure tests for `shared/dock.ts` |
| Create `tests/dock.test.ts` | server tests (port 3967) |

Worktree: `git worktree add -q -b dock-desks "$SP/dock-wt" claude/main` (`SP` = this session's scratchpad), symlink `node_modules` and `web/node_modules`, `cp -R web/dist`.

---

### Task 1: Provider cards and typed lines (pure)

**Files:**
- Create: `shared/dock.ts`
- Test: `tests/dock-cards.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/dock-cards.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerName, checkCard, DEFAULT_CARDS, dockCols, pointerLine, startLine } from '../shared/dock.ts';

test('default cards: Qwen, Antigravity, Kimi, Claude Code, all valid', () => {
  assert.deepEqual(DEFAULT_CARDS.map((c) => c.id), ['qwen', 'agy', 'kimi', 'claude-code']);
  for (const c of DEFAULT_CARDS) assert.equal(checkCard(c), null, c.id);
});

test('the lines NexusHub types: never a line end, the answer file named', () => {
  assert.equal(answerName('qwen'), 'qwen.answer.md');
  assert.equal(pointerLine('agy'), 'Read in.md in this folder and follow it. Save your full answer, and nothing else, to agy.answer.md in this folder.');
  const [q, a, k, c] = DEFAULT_CARDS;
  assert.equal(startLine(q, 'qwen'), `qwen -i "${pointerLine('qwen')}"`);
  assert.equal(startLine(a, 'agy'), `agy --mode=accept-edits -i "${pointerLine('agy')}"`);
  assert.equal(startLine(k, 'kimi'), 'kimi', 'Kimi: start command only; the pointer goes once it runs');
  assert.equal(startLine(c, 'claude'), `claude "${pointerLine('claude-code')}"`);
  for (const x of DEFAULT_CARDS) assert.doesNotMatch(startLine(x, x.bin), /[\r\n]/);
});

test('a card is checked before it is saved', () => {
  const ok = { id: 'gemini-cli', name: 'Gemini CLI', color: '#9b8cff', bin: 'gemini', start: '{bin} -i "{line}"' };
  assert.equal(checkCard(ok), null);
  assert.match(checkCard({ ...ok, id: 'Bad Id' }) ?? '', /id/);
  assert.match(checkCard({ ...ok, start: '{bin} -i' }) ?? '', /\{line\}/);
  assert.equal(checkCard({ ...ok, start: '{bin}', launchOnly: true }), null, 'launch-only tools need no {line}');
  assert.match(checkCard({ ...ok, start: '{bin} -i "{line}"; rm -rf ~' }) ?? '', /not allowed/);
  assert.match(checkCard({ ...ok, start: '{bin} $(whoami) "{line}"' }) ?? '', /not allowed/);
  assert.match(checkCard({ ...ok, bin: 'gem ini' }) ?? '', /program/);
  assert.match(checkCard({ ...ok, color: 'red' }) ?? '', /colour/);
  assert.match(checkCard({ ...ok, settings: 'other' }) ?? '', /settings/);
  assert.match(checkCard(null) ?? '', /card/);
});

test('grid: 1–4 side by side, 5–6 three columns, more than 6 tabs (0)', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 9].map(dockCols), [1, 2, 3, 4, 3, 3, 0, 0]);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `rtk proxy node_modules/.bin/tsx --test tests/dock-cards.test.ts`
Expected: FAIL, `Cannot find module '../shared/dock.ts'`.

- [ ] **Step 3: Write `shared/dock.ts`**

```ts
// shared/dock.ts
// Chat redesign phase 1 (owner, 5 Dec): the dock. One live terminal per AI provider, shared by every chat; each
// provider is one card. NexusHub writes desk/in.md and TYPES one line; the owner presses Enter, always.
export interface ProviderCard {
  id: string; // lowercase, also the desk folder and answer file name
  name: string;
  color: string; // #rrggbb
  bin: string; // the program (an env NEXUSHUB_<ID>_CMD may stand it in, e.g. scripts/paste-standin.sh on SIT)
  start: string; // what is typed when the tool is not running yet: {bin} and {line} are filled in
  launchOnly?: boolean; // the tool cannot take a prompt at start (Kimi): {bin} alone, the pointer once it runs
  settings?: 'qwen' | 'claude' | null; // write-limit settings file NexusHub puts in the desk (seatTools.ts)
}

export const DEFAULT_CARDS: ProviderCard[] = [
  { id: 'qwen', name: 'Qwen', color: '#ffd15a', bin: 'qwen', start: '{bin} -i "{line}"', settings: 'qwen' },
  { id: 'agy', name: 'Antigravity', color: '#6fb6ff', bin: 'agy', start: '{bin} --mode=accept-edits -i "{line}"', settings: null },
  { id: 'kimi', name: 'Kimi', color: '#3fe0d0', bin: 'kimi', start: '{bin}', launchOnly: true, settings: null },
  { id: 'claude-code', name: 'Claude', color: '#ff9a5a', bin: 'claude', start: '{bin} "{line}"', settings: 'claude' },
];

export const answerName = (id: string) => `${id}.answer.md`;
/** The one line typed when the tool already runs (and carried inside the start command when it doesn't). */
export const pointerLine = (id: string) => `Read in.md in this folder and follow it. Save your full answer, and nothing else, to ${answerName(id)} in this folder.`;
/** The start command for this card, with the program as given (already quoted by the caller if needed). */
export const startLine = (c: ProviderCard, bin: string) => c.start.replace('{bin}', bin).replace('{line}', pointerLine(c.id));

const ID = /^[a-z][a-z0-9-]{1,30}$/;
const BIN = /^[\w./-]+$/;
const FORBIDDEN = /[;&|`<>\\]|\$\(/;
/** null when the card is fine, else a plain sentence saying what is wrong. */
export function checkCard(c: unknown): string | null {
  if (!c || typeof c !== 'object') return 'Each provider is a card with id, name, colour, program and start command.';
  const x = c as Record<string, unknown>;
  if (typeof x.id !== 'string' || !ID.test(x.id)) return 'The id is 2–31 lowercase letters, digits or dashes, starting with a letter.';
  if (typeof x.name !== 'string' || !x.name.trim() || x.name.length > 40) return 'The name is 1–40 characters.';
  if (typeof x.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(x.color)) return 'The colour is #rrggbb.';
  if (typeof x.bin !== 'string' || !BIN.test(x.bin)) return 'The program is one word or path (letters, digits, . / - _).';
  if (typeof x.start !== 'string' || !x.start.includes('{bin}')) return 'The start command must contain {bin}.';
  if (FORBIDDEN.test(x.start)) return 'The start command may not chain or substitute commands (; & | ` < > \\ $( are not allowed).';
  if (!x.launchOnly && !x.start.includes('{line}')) return 'The start command must contain {line} (or mark the tool launch-only).';
  if (x.settings !== undefined && x.settings !== null && x.settings !== 'qwen' && x.settings !== 'claude') return 'settings is qwen, claude or empty.';
  return null;
}

/** Columns in the dock's "all" layout; 0 = too many, use tabs (spec part 12). */
export const dockCols = (n: number) => (n <= 4 ? Math.max(n, 1) : n <= 6 ? 3 : 0);
```

- [ ] **Step 4: Run it to see it pass**

Run: `rtk proxy node_modules/.bin/tsx --test tests/dock-cards.test.ts`
Expected: PASS, 4 tests.

- [ ] **Step 5: Commit**

```bash
git add shared/dock.ts tests/dock-cards.test.ts
git commit -m "feat(dock): provider cards and the lines typed into desks

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Claude desk write-limit file

**Files:**
- Modify: `server/services/seatTools.ts`

- [ ] **Step 1: Add to the end of `server/services/seatTools.ts`**

```ts
// Chat redesign phase 1 (owner, 5 Dec): Claude Code works in its own dock desk. Same rule as Qwen: it may save only
// *.answer.md files in that folder without asking; everything else still asks. Only this one file, only in the desk.
export const CLAUDE_DESK_FILE = path.join('.claude', 'settings.json');
export const CLAUDE_DESK_SETTINGS = { permissions: { allow: ['Edit(./*.answer.md)'] } };
/** Write the desk's Claude Code project settings (never anywhere else). */
export function prepareClaudeDesk(folder: string) {
  const f = path.join(folder, CLAUDE_DESK_FILE);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, `${JSON.stringify(CLAUDE_DESK_SETTINGS, null, 2)}\n`);
}
```

- [ ] **Step 2: Run the guard test**

Run: `rtk proxy node_modules/.bin/tsx --test tests/token-plan-desk.test.ts`
Expected: PASS (seatTools.ts still only writes; no `readFile` / `homedir`).

- [ ] **Step 3: Commit**

```bash
git add server/services/seatTools.ts
git commit -m "feat(dock): Claude desk may save only its answer file without asking

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Terminals can belong to the dock

**Files:**
- Modify: `server/services/terminals.ts`

- [ ] **Step 1: Widen the terminal type**

In `type Term = { … }` change `tool: TermTool | 'claude';` to:

```ts
tool: TermTool | 'claude' | 'dock'; /** Dock terminals (chat redesign phase 1): the provider card id. */ provider?: string;
```

In `openProgram`, change the parameter type and the object literal:

```ts
export function openProgram(x: { owner: string; tool: Term['tool']; provider?: string; seat?: string | null; folder: string; program?: string[]; env: NodeJS.ProcessEnv }): Term {
```

```ts
  const t: Term = { id: uid('term'), chatId: x.owner, tool: x.tool, provider: x.provider, seat: x.seat ?? null, folder: x.folder, child, buffer: '', listeners: new Set(), ended: false, bracketed: false, startedAt: new Date().toISOString(), lastAt: Date.now() };
```

`terminalInfo` adds the provider:

```ts
export const terminalInfo = (t: Term) => ({ id: t.id, chatId: t.chatId, tool: t.tool, provider: t.provider ?? null, seat: t.seat, ended: t.ended, startedAt: t.startedAt });
```

- [ ] **Step 2: The old per-chat turn paths refuse dock terminals**

```ts
/** Dock terminals take their turns from the dock's queue only (server/services/dock.ts). */
export const DOCK_ONLY = 'This terminal belongs to the dock: its turns come from the dock queue.';
```

In `launchAhead`: replace the first line with

```ts
  if (t.tool === 'dock') return false;
  const launch = t.tool === 'claude' ? undefined : LAUNCH[t.tool];
```

In `deliverTurn`, after the `claude` check:

```ts
  if (t.tool === 'dock') throw new Error(DOCK_ONLY);
```

In `answerFile`:

```ts
export const answerFile = (t: Term, label: string, now = Date.now()) => stableAnswer(path.join(t.folder, answerName(label, t.tool === 'claude' || t.tool === 'dock' ? undefined : t.tool)), now);
```

- [ ] **Step 3: Refuse dock terminals on the old `/answer` route**

In `server/routes/cli.ts`, `GET /api/v1/cli/terminals/:id/answer`, after the `claude` check:

```ts
    if (t.tool === 'dock') return void res.status(404).json({ error: DOCK_ONLY });
```

and add `DOCK_ONLY` to the import from `../services/terminals.ts`.

- [ ] **Step 4: Typecheck and run the terminal tests**

Run: `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json && rtk proxy node_modules/.bin/tsx --test tests/run-console.test.ts`
Expected: no type errors; PASS.

- [ ] **Step 5: Commit**

```bash
git add server/services/terminals.ts server/routes/cli.ts
git commit -m "feat(dock): terminals can belong to the dock

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Dock service — desks, queue, pick-up, filing

**Files:**
- Create: `server/services/dock.ts`
- Create: `server/routes/dock.ts`
- Modify: `server/index.ts`
- Test: `tests/dock.test.ts`

- [ ] **Step 1: Write the failing server test**

```ts
// tests/dock.test.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, projectFolder, sleep, testServer } from './helpers.ts';

// Chat redesign phase 1: one desk and one terminal per provider, a queue per provider, NexusHub types one line and
// never presses Enter, the answer file is filed into the run folder.
const srv = testServer(3967), dir = projectFolder(), runs = path.join(dir, 'runs'), desks = path.join(dir, 'desks'), D = '/api/v1/dock';
before(() => srv.start({ NEXUSHUB_RUNS_DIR: runs, NEXUSHUB_DESKS_DIR: desks, NEXUSHUB_DOCK_FILE: path.join(dir, 'dock.json'), NEXUSHUB_TERMINAL_SHELL: '/bin/sh', NEXUSHUB_DOCK_TICK_MS: '200' }));
after(() => srv.stop());
const post = (p: string, b: object = {}) => call(srv.base, 'POST', p, b);
const get = (p: string) => call(srv.base, 'GET', p);
async function screen(id: string, ms = 700): Promise<string> {
  const ac = new AbortController();
  const res = await fetch(`${srv.base}/api/v1/cli/terminals/${id}/stream`, { headers: { Authorization: 'Bearer test-admin-token' }, signal: ac.signal });
  let text = '';
  const reader = res.body!.getReader();
  const t = setTimeout(() => ac.abort(), ms);
  try { for (;;) { const { done, value } = await reader.read(); if (done) break; text += new TextDecoder().decode(value); } } catch { /* aborted */ }
  clearTimeout(t);
  return text.split('\n').filter((l) => l.startsWith('data: ')).map((l) => Buffer.from(l.slice(6), 'base64').toString('utf8')).join('');
}
const row = async (id: string) => (await get(D)).body.providers.find((p: { id: string }) => p.id === id);
async function until(f: () => Promise<boolean>, ms = 8000) { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return; await sleep(200); } throw new Error('timed out'); }

test('cards: four by default, a fifth can be added, a bad one is refused', async () => {
  const r = (await get(D)).body;
  assert.deepEqual(r.providers.map((p: { id: string }) => p.id), ['qwen', 'agy', 'kimi', 'claude-code']);
  assert.equal(r.cols, 4);
  const five = [...r.providers.map(({ id, name, color, bin, start, launchOnly, settings }: Record<string, unknown>) => ({ id, name, color, bin, start, launchOnly, settings })), { id: 'gemini-cli', name: 'Gemini CLI', color: '#9b8cff', bin: 'gemini', start: '{bin} -i "{line}"' }];
  assert.equal((await call(srv.base, 'PUT', `${D}/providers`, { providers: five })).status, 200);
  assert.equal((await get(D)).body.cols, 3);
  const bad = await call(srv.base, 'PUT', `${D}/providers`, { providers: [{ ...five[0], start: '{bin} -i "{line}"; rm -rf ~' }] });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /not allowed/);
  assert.equal((await call(srv.base, 'PUT', `${D}/providers`, { providers: five.slice(0, 4) })).status, 200, 'back to four');
});

test('a turn: in.md written, one line typed, never Enter; the answer is filed and the desk cleared', async () => {
  const j = await post(`${D}/qwen/turns`, { owner: 'run-a', label: '01-positions', input: 'Should we ship weekly?' });
  assert.equal(j.status, 201);
  const desk = path.join(desks, 'qwen');
  assert.equal(fs.readFileSync(path.join(desk, 'in.md'), 'utf8'), 'Should we ship weekly?');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(desk, '.qwen', 'settings.json'), 'utf8')).permissions.allow, ['Edit(./*.answer.md)']);
  const r = await row('qwen');
  assert.equal(r.current.label, '01-positions');
  await sleep(400);
  const sc = await screen(r.termId);
  assert.match(sc, /qwen -i "Read in\.md in this folder and follow it\. Save your full answer, and nothing else, to qwen\.answer\.md in this folder\."/);
  assert.doesNotMatch(sc, /not found/, 'typed, not run: nobody pressed Enter');
  fs.writeFileSync(path.join(desk, 'qwen.answer.md'), 'Weekly.');
  await until(async () => (await row('qwen')).lastFiled?.label === '01-positions');
  assert.equal(fs.readFileSync(path.join(runs, 'run-a', 'steps', '01-positions', 'qwen.md'), 'utf8'), 'Weekly.');
  assert.equal(fs.existsSync(path.join(desk, 'qwen.answer.md')), false);
  assert.equal(fs.existsSync(path.join(desk, 'in.md')), false);
  assert.equal((await row('qwen')).current, null);
});

test('queue: a second turn waits; "do this first" moves a waiting turn to the front', async () => {
  await post(`${D}/agy/turns`, { owner: 'run-b', label: '01-a', input: 'first' });
  await post(`${D}/agy/turns`, { owner: 'run-c', label: '01-b', input: 'second' });
  const third = (await post(`${D}/agy/turns`, { owner: 'run-d', label: '01-c', input: 'third' })).body.job;
  let r = await row('agy');
  assert.equal(r.current.label, '01-a');
  assert.deepEqual(r.queue.map((q: { label: string }) => q.label), ['01-b', '01-c']);
  assert.equal((await post(`${D}/agy/front`, { jobId: third.id })).body.moved, true);
  assert.deepEqual((await row('agy')).queue.map((q: { label: string }) => q.label), ['01-c', '01-b']);
  assert.equal((await post(`${D}/agy/front`, { jobId: 'nope' })).body.moved, false);
  await sleep(400);
  assert.match(await screen(r.termId), /agy --mode=accept-edits -i "Read in\.md/);
  fs.writeFileSync(path.join(desks, 'agy', 'agy.answer.md'), 'A');
  await until(async () => (await row('agy')).current?.label === '01-c');
  assert.equal(fs.readFileSync(path.join(desks, 'agy', 'in.md'), 'utf8'), 'third', 'the moved turn went next');
  r = await row('agy');
  assert.equal(r.lastFiled.owner, 'run-b');
});

test('Kimi: refused unless switched on; start command first, the pointer once it runs', async () => {
  assert.equal((await post(`${D}/kimi/turns`, { owner: 'run-k', label: '01-x', input: 'Q' })).status, 403);
  assert.equal((await post(`${D}/kimi/turns`, { owner: 'run-k', label: '01-x', input: 'Q', kimiOn: true })).status, 201);
  const r = await row('kimi');
  await sleep(400);
  let sc = await screen(r.termId);
  assert.match(sc, /kimi/);
  assert.doesNotMatch(sc, /Read in\.md/, 'not yet: Kimi has not been started');
  await post(`/api/v1/cli/terminals/${r.termId}/keys`, { data: '\u0015sleep 30\r' }); // the owner starts "Kimi" (a stand-in)
  await until(async () => /Read in\.md/.test(await screen(r.termId, 400)));
});

test('Claude: its desk may save only answer files; typed with the pointer; other providers unknown → 404', async () => {
  assert.equal((await post(`${D}/claude-code/turns`, { owner: 'run-c2', label: '01-y', input: 'Q' })).status, 201);
  const desk = path.join(desks, 'claude-code');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(desk, '.claude', 'settings.json'), 'utf8')), { permissions: { allow: ['Edit(./*.answer.md)'] } });
  await sleep(400);
  assert.match(await screen((await row('claude-code')).termId), /claude "Read in\.md in this folder and follow it\. Save your full answer, and nothing else, to claude-code\.answer\.md in this folder\."/);
  assert.equal((await post(`${D}/nobody/turns`, { owner: 'r', label: 'l', input: 'Q' })).status, 404);
  assert.equal((await post(`${D}/qwen/turns`, { owner: '../x', label: 'l', input: 'Q' })).status, 400, 'no paths in owner or label');
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `rtk proxy node_modules/.bin/tsx --test tests/dock.test.ts`
Expected: FAIL (404 on `/api/v1/dock`).

- [ ] **Step 3: Write `server/services/dock.ts`**

```ts
// server/services/dock.ts
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';
import { uid } from '../util.ts';
import { answerName, checkCard, DEFAULT_CARDS, pointerLine, startLine, type ProviderCard } from '../../shared/dock.ts';
import { runFolder } from './runs.ts';
import { prepareClaudeDesk, prepareQwenSeat } from './seatTools.ts';
import { getTerminal, openProgram, stableAnswer, toolRunning, typeInto } from './terminals.ts';

// Chat redesign phase 1 (owner, 5 Dec; spec §4): one desk and one live terminal per provider, shared by every chat.
// A turn: NexusHub writes desk/in.md and TYPES one line; the owner presses Enter; the answer file is filed into the
// run folder (steps/<label>/<provider>.md) and the desk is cleared. Turns queue per provider, one at a time.
// ponytail: queues live in memory; a restart drops waiting turns (phase 2's keeper and resume bring them back).
export const DESKS_DIR = () => process.env.NEXUSHUB_DESKS_DIR || path.join(ROOT_DIR, 'data', 'desks');
const CARDS_FILE = () => process.env.NEXUSHUB_DOCK_FILE || path.join(ROOT_DIR, 'data', 'dock-providers.json');
export class DockError extends Error { constructor(msg: string, public status: number) { super(msg); } }
export const NAME_RE = /^[\w.-]{1,80}$/;

export type DockJob = { id: string; owner: string; label: string; input: string; typed: string; queuedAt: string };
type Slot = { termId?: string; current?: DockJob; queue: DockJob[]; launched?: boolean; lastFiled?: { owner: string; label: string; at: string } };
const slots = new Map<string, Slot>();
const slot = (id: string) => { let s = slots.get(id); if (!s) slots.set(id, (s = { queue: [] })); return s; };
type Filed = (job: DockJob, provider: string, text: string) => void;
const hooks: Filed[] = [];
/** Called after an answer is filed (phase 3's engine listens here). */
export const onFiled = (h: Filed) => { hooks.push(h); };

export function cards(): ProviderCard[] {
  try {
    const c = JSON.parse(fs.readFileSync(CARDS_FILE(), 'utf8'));
    if (Array.isArray(c) && c.length && c.every((x) => checkCard(x) === null)) return c;
  } catch { /* none saved yet */ }
  return DEFAULT_CARDS;
}
/** null when saved, else what is wrong. */
export function saveCards(list: unknown): string | null {
  if (!Array.isArray(list) || !list.length) return 'Send at least one provider card.';
  for (const c of list) { const e = checkCard(c); if (e) return e; }
  if (new Set(list.map((c: ProviderCard) => c.id)).size !== list.length) return 'Each provider id appears once.';
  writeJsonAtomic(CARDS_FILE(), list);
  return null;
}
const cardOf = (id: string) => { const c = cards().find((x) => x.id === id); if (!c) throw new DockError('No such provider in the dock.', 404); return c; };
export const deskOf = (id: string) => path.join(DESKS_DIR(), id);
/** The program, or its SIT stand-in (NEXUSHUB_QWEN_CMD, NEXUSHUB_CLAUDE_CODE_CMD, …), quoted when it has spaces. */
const binOf = (c: ProviderCard) => {
  const b = process.env[`NEXUSHUB_${c.id.toUpperCase().replace(/-/g, '_')}_CMD`] || c.bin;
  return /\s/.test(b) ? `'${b.replace(/'/g, `'\\''`)}'` : b;
};

/** The provider's one terminal, opened (in its desk, with its write-limit file) when missing or ended. */
export function openDesk(id: string) {
  const c = cardOf(id), s = slot(id);
  const live = s.termId ? getTerminal(s.termId) : undefined;
  if (live && !live.ended) return live;
  const f = deskOf(id);
  fs.mkdirSync(f, { recursive: true });
  if (c.settings === 'qwen') prepareQwenSeat(f);
  if (c.settings === 'claude') prepareClaudeDesk(f);
  const t = openProgram({ owner: 'dock', tool: 'dock', provider: id, folder: f, env: process.env });
  s.termId = t.id;
  s.launched = false;
  return t;
}

export function enqueue(id: string, x: { owner: string; label: string; input: string }): DockJob {
  cardOf(id);
  if (!NAME_RE.test(x.owner) || !NAME_RE.test(x.label)) throw new DockError('owner and label are letters, digits, . - _ only.', 400);
  const job: DockJob = { id: uid('turn'), owner: x.owner, label: x.label, input: x.input, typed: '', queuedAt: new Date().toISOString() };
  slot(id).queue.push(job);
  pump(id);
  return job;
}

/** Deliver the next waiting turn when the provider is free. */
function pump(id: string) {
  const s = slot(id);
  if (s.current || !s.queue.length) return;
  const c = cardOf(id), job = s.queue.shift()!, t = openDesk(id), f = deskOf(id);
  fs.rmSync(path.join(f, answerName(id)), { force: true });
  fs.writeFileSync(path.join(f, 'in.md'), job.input);
  let line: string;
  if (toolRunning(t)) line = pointerLine(id);
  else if (c.launchOnly) { line = s.launched ? '' : startLine(c, binOf(c)); s.launched = true; }
  else line = startLine(c, binOf(c));
  job.typed = line;
  s.current = job;
  if (line) typeInto(t, line);
}

/** Front of the line ("do this first"); the turn already typed is never interrupted. */
export function front(id: string, jobId: string): boolean {
  const s = slot(id), i = s.queue.findIndex((j) => j.id === jobId);
  if (i < 0) return false;
  s.queue.unshift(...s.queue.splice(i, 1));
  return true;
}

export function tick() {
  for (const [id, s] of slots) {
    const job = s.current;
    if (!job) continue;
    let c: ProviderCard;
    try { c = cardOf(id); } catch { continue; } // card removed while a turn was out: leave it
    const t = s.termId ? getTerminal(s.termId) : undefined;
    // Kimi-style: started by the owner after its start command was typed; now the pointer goes (once).
    if (c.launchOnly && t && job.typed !== pointerLine(id) && toolRunning(t)) { typeInto(t, pointerLine(id)); job.typed = pointerLine(id); }
    const text = stableAnswer(path.join(deskOf(id), answerName(id)));
    if (!text) continue;
    const dir = path.join(runFolder(job.owner), 'steps', job.label);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${id}.md`), text);
    fs.rmSync(path.join(deskOf(id), answerName(id)), { force: true });
    fs.rmSync(path.join(deskOf(id), 'in.md'), { force: true });
    s.lastFiled = { owner: job.owner, label: job.label, at: new Date().toISOString() };
    s.current = undefined;
    for (const h of hooks) { try { h(job, id, text); } catch { /* a listener's error never stops the dock */ } }
    pump(id);
  }
}

let timer: NodeJS.Timeout | undefined;
export function startDock() {
  if (timer) return;
  timer = setInterval(tick, Number(process.env.NEXUSHUB_DOCK_TICK_MS) || 1000);
  timer.unref();
}

export function dockInfo() {
  return cards().map((c) => {
    const s = slot(c.id), t = s.termId ? getTerminal(s.termId) : undefined, open = t && !t.ended ? t : undefined;
    return {
      ...c,
      termId: open?.id ?? null,
      running: open ? toolRunning(open) : false,
      current: s.current ? { id: s.current.id, owner: s.current.owner, label: s.current.label, typed: s.current.typed } : null,
      queue: s.queue.map((j) => ({ id: j.id, owner: j.owner, label: j.label })),
      lastFiled: s.lastFiled ?? null,
    };
  });
}
```

- [ ] **Step 4: Write `server/routes/dock.ts`**

```ts
// server/routes/dock.ts
import type { Express, Request, Response } from '../http.ts';
import { dockCols } from '../../shared/dock.ts';
import { cards, DockError, dockInfo, enqueue, front, openDesk, saveCards, startDock } from '../services/dock.ts';
import { terminalInfo } from '../services/terminals.ts';
import { loopbackOnly } from './cli.ts';

// Chat redesign phase 1: the dock (one terminal per provider). Loopback only, like every terminal route.
const INPUT_MAX = 60_000;
const fail = (res: Response, e: unknown) => res.status(e instanceof DockError ? e.status : 400).json({ error: e instanceof Error ? e.message : String(e) });

export function registerDockRoutes(app: Express) {
  startDock();
  app.get('/api/v1/dock', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    res.json({ providers: dockInfo(), cols: dockCols(cards().length) });
  });
  app.put('/api/v1/dock/providers', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    const e = saveCards(req.body?.providers);
    if (e) return void res.status(400).json({ error: e });
    res.json({ providers: cards() });
  });
  app.post('/api/v1/dock/:id/open', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    try { res.json({ terminal: terminalInfo(openDesk(req.params.id)) }); } catch (e) { fail(res, e); }
  });
  app.post('/api/v1/dock/:id/turns', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    const { owner, label, input, kimiOn } = (req.body ?? {}) as Record<string, unknown>;
    if (typeof owner !== 'string' || typeof label !== 'string' || typeof input !== 'string' || !input.trim() || input.length > INPUT_MAX) return void res.status(400).json({ error: `Send { owner, label, input } (input up to ${INPUT_MAX} characters).` });
    // Owner rule: Kimi is off except when switched on for the chat.
    if (req.params.id === 'kimi' && kimiOn !== true) return void res.status(403).json({ error: 'Kimi is off. Switch it on for this chat first.' });
    try { res.status(201).json({ job: enqueue(req.params.id, { owner, label, input }) }); } catch (e) { fail(res, e); }
  });
  app.post('/api/v1/dock/:id/front', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    res.json({ moved: typeof req.body?.jobId === 'string' && front(req.params.id, req.body.jobId) });
  });
}
```

- [ ] **Step 5: Register the routes**

In `server/index.ts`, add with the other route imports:

```ts
import { registerDockRoutes } from './routes/dock.ts';
```

and directly after `registerCliRoutes(app);`:

```ts
registerDockRoutes(app);
```

- [ ] **Step 6: Run the tests to see them pass**

Run: `rtk proxy node_modules/.bin/tsx --test tests/dock.test.ts tests/dock-cards.test.ts tests/token-plan-desk.test.ts tests/run-console.test.ts`
Expected: PASS, all.

- [ ] **Step 7: Mutation proof**

1. In `pump`, change `typeInto(t, line)` to `typeInto(t, line + '\r')` → run `tests/dock.test.ts` → expect the "typed, not run" assertion to FAIL. Restore.
2. In `front`, return `true` without moving → expect the queue test to FAIL. Restore.
3. In the route, drop the Kimi check → expect the Kimi test to FAIL. Restore.

- [ ] **Step 8: Commit**

```bash
git add server/services/dock.ts server/routes/dock.ts server/index.ts tests/dock.test.ts
git commit -m "feat(dock): one desk and terminal per provider, queued turns, answers filed into the run folder

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: SIT check and PR

- [ ] **Step 1: Full checks**

Run: `export PATH=~/.hermes/node/bin:$PATH && bash scripts/check.sh`
Expected: green.

- [ ] **Step 2: SIT**

`git -C ~/NexusHub-SIT checkout -q --detach dock-desks`, web build, start `nexushub-sit-run-console` (stand-ins for Qwen / Antigravity / Kimi; add `NEXUSHUB_CLAUDE_CODE_CMD` = `scripts/paste-standin.sh` to that launch entry). With curl on `http://127.0.0.1:3400`:
- `GET /api/v1/dock` → 4 cards, `cols: 4`.
- `POST /api/v1/dock/qwen/turns` → open the terminal stream: the start line is typed, not run. Press Enter yourself in the SIT browser terminal (or `keys` with `\r` from curl, acting as the owner on SIT only) → the stand-in answers → `GET /api/v1/dock` shows `lastFiled`, and `data/runs/<owner>/steps/<label>/qwen.md` exists on SIT.
- Same for Antigravity, Kimi (launch, Enter, then pointer, Enter) and Claude.
- Two turns for one provider: queue + front.

- [ ] **Step 3: PR**

Push `dock-desks` to the `claude` remote, open the PR from a body file (background script as usual), bind it with `mcp__ccd_pr__bind_pr`. Merge + deploy only on the owner's word.

---

## Self-review

- Spec coverage for this phase: provider cards (part 12 modular), desk model (§4: in.md, answer-only writes for Qwen and Claude, filing, desk cleared, per-AI queue), "do this first" (part 15), Kimi off unless switched on, never Enter. Memory switch and restart survival are Phase 2; dock UI is Phase 4.
- No placeholders; names used across tasks: `DEFAULT_CARDS`, `checkCard`, `pointerLine`, `startLine`, `answerName`, `dockCols`, `prepareClaudeDesk`, `openDesk`, `enqueue`, `front`, `tick`, `startDock`, `dockInfo`, `onFiled`, `DOCK_ONLY`.
