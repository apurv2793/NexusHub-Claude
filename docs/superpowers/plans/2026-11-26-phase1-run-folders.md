# Phase 1: Run folders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** every chat gets a run folder (`data/runs/<chat>/`) with `run.json`, questions, and one folder per **seat**
holding that seat's prompts, answers and `meta.json`; CLI runs and terminals work inside their seat folder, so two
seats of the same tool never share files; old chats are migrated without deleting anything.

**Architecture:** a new `server/services/runs.ts` is the only writer of run folders. In this phase `workspace.json`
stays the live index: after every chat change the workspace routes call `writeRun()`, which mirrors the chat into
plain files (idempotent; prompts and answers written by tools are never overwritten). Answers gain a `seat` id
(`s1…sN`, `judge`). The CLI and terminal routes take an optional `seat` and use `seatFolder()` as the working folder
(no seat = the old `data/cli-tasks/<chat>/`, kept for old turns). At start-up older chats are migrated once.

**Design deviation (recorded):** the design's §4 sketch put seat folders under each question (`q01/seats/…`). A terminal
lives across questions and rounds (one session per seat, D-5), so seat folders sit at the run level
(`seats/s2/q1-r1-against-qwen.*`) and each question folder holds `question.md` (digests and verdicts join it in later
phases). File names already carry question and round.

**Tech Stack:** Node + Express + TypeScript (`server/`), React (`web/src/studio2`), `node:test` + `tests/helpers.ts`.

**Repo:** `/Users/apurv2793/Claude only/NexusHub` (remote `claude`). Work in a worktree, never in the main checkout.

**Out of scope (later phases):** the hand-off desk folding into run folders (A-10; own tests, separate small PR after
this phase), the 📁 Run folder panel on the chat page (phase 5 uses the endpoint added here), digests, verdict files.

---

## Layout produced

```
data/runs/<chat-id>/
  run.json                    {schema:1, chatId, title, mode, tier, kimiOn, rounds, seats[{id,role,key,label,kind,model}], questions, createdAt, updatedAt, migratedFrom?}
  brief.md                    project name, goal, done-looks-like, rules (only when the chat is in a project)
  kept.md                     ★ answers
  q01/question.md
  seats/s1/q1-r1-for-claude.prompt.md   .answer.md   .meta.json   (.answer.original.md when you fixed a capture)
  seats/s2/…   seats/judge/…
  legacy-cli-tasks/           copy of the old data/cli-tasks/<chat>/ (migrated chats only)
```

`meta.json`: `{schema, seat, key, label, role, round, question, state, by, ms, tokens, machine, error, kept}`;
`tokens: null` = not measured ("—").

## Files

| File | Change |
|---|---|
| `server/services/runs.ts` (new) | Run folder writer/reader, seat ids, migration, plain-name file list |
| `server/routes/workspace.ts` | `seat` on answers; `save(s, ...chats)` mirrors; start-up migration; `GET /chats/:id/files` |
| `server/services/cliTools.ts` | `startRun(…, seat?)` works in the seat folder |
| `server/services/terminals.ts` | `openTerminal(chatId, tool, seat?)`: one terminal per chat × seat |
| `server/routes/cli.ts` | Runs and terminals accept `seat` |
| `web/src/studio2/api/workspace.ts` | `Answer.seat`; `seatSlot()`; `cli.start` / `openTerminal` pass `seat` |
| `web/src/studio2/pages/Workspace.tsx` | `askCli` passes the seat and its model |
| `web/src/studio2/pages/ws/ChatView.tsx` | Terminals keyed by seat |
| `tests/runs.test.ts` (new) | Layout, two same-tool seats, damaged `run.json`, migration, seat terminals, CLI in seat folder |

---

### Task 0: Worktree

- [ ] **Step 1**

```bash
cd "/Users/apurv2793/Claude only/NexusHub"
git fetch -q claude
WT=/private/tmp/claude-501/-Users-apurv2793-Claude-only/d8be79d1-15cc-482f-989a-9a62afd26539/scratchpad/runs-wt
git worktree add -q -b run-folders "$WT" claude/main
ln -s "$PWD/node_modules" "$WT/node_modules"; ln -s "$PWD/web/node_modules" "$WT/web/node_modules"
cp -R web/dist "$WT/web/dist"   # the UI-fallback test needs built screens; branch builds go to a throwaway folder
```

Expected: worktree on `run-folders` at main's head.

---

### Task 1: Failing tests for the run folders

**Files:** Create `tests/runs.test.ts`

- [ ] **Step 1: Write the tests**

```ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, sleep, testServer } from './helpers.ts';

// Phase 1 (owner-approved design 26 Nov 2026, §4): every chat has a run folder with one folder per seat.
const srv = testServer(3903);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-runs-'));
const runs = path.join(dir, 'runs'), tasks = path.join(dir, 'tasks'), wsFile = path.join(dir, 'workspace.json');
const fake = path.join(dir, 'fake-cli');
fs.writeFileSync(fake, '#!/bin/sh\nif [ "$1" = "--version" ]; then echo "fake 1.0"; exit 0; fi\nprintf "answer from %s\\n" "$*"\n', { mode: 0o755 });
// An older chat (before run folders): no seat on its answers, files in data/cli-tasks/<chat>/.
const OLD = 'chat-old-1';
fs.writeFileSync(wsFile, JSON.stringify({ chats: [{ id: OLD, title: 'Old', mode: 'single', slots: [{ role: 'AI', key: 'cloud:claude', label: 'Claude', kind: 'cloud', model: 'opus' }], rounds: 1, judge: null, projectId: null, movedAt: null, createdAt: '2026-11-20T10:00:00.000Z', updatedAt: '2026-11-20T10:00:00.000Z',
  entries: [{ q: 'Old question?', at: '2026-11-20T10:00:00.000Z', answers: [{ role: 'AI', round: 1, key: 'cloud:claude', label: 'Claude', kind: 'cloud', state: 'done', prompt: 'Old prompt', text: 'Old answer', by: 'model', ms: 900, machine: 'Claude Code · opus', error: null, kept: true }] }] }], projects: [], undo: null }));
fs.mkdirSync(path.join(tasks, OLD), { recursive: true });
fs.writeFileSync(path.join(tasks, OLD, 'q1-r1-ai-claude.answer.md'), 'Old answer');
const W = '/api/v1/workspace';
const read = (...p: string[]) => fs.readFileSync(path.join(runs, ...p), 'utf8');

before(() => srv.start({ NEXUSHUB_RUNS_DIR: runs, NEXUSHUB_CLI_TASKS_DIR: tasks, NEXUSHUB_WORKSPACE_FILE: wsFile, NEXUSHUB_CLAUDE_BIN: fake, NEXUSHUB_KIMI_BIN: fake, NEXUSHUB_CLI_HOME: dir, NEXUSHUB_TERMINAL_SHELL: '/bin/sh' }));
after(() => srv.stop());

const claude = (role: string, model: string) => ({ role, key: 'cloud:claude', label: `Claude · ${model}`, kind: 'cloud', model });

test('a chat gets a run folder; two seats of the same tool get their own folders and meta', async () => {
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: 'Opus vs Sonnet', mode: 'duel', slots: [claude('A', 'opus'), claude('B', 'sonnet')] })).body.chat;
  const m = JSON.parse(read(c.id, 'run.json'));
  assert.equal(m.schema, 1);
  assert.equal(m.tier, 'cloud-allowed');
  assert.deepEqual(m.seats.map((s: any) => [s.id, s.model]), [['s1', 'opus'], ['s2', 'sonnet']]);
  const e = (await call(srv.base, 'POST', `${W}/chats/${c.id}/entries`, { q: 'Ship weekly?' })).body.chat;
  assert.deepEqual(e.entries[0].answers.map((a: any) => a.seat), ['s1', 's2']);
  assert.equal(read(c.id, 'q01', 'question.md'), 'Ship weekly?\n');
  await call(srv.base, 'PUT', `${W}/chats/${c.id}/entries/0/answers/1`, { prompt: 'Prompt for B' });
  await call(srv.base, 'PUT', `${W}/chats/${c.id}/entries/0/answers/1`, { state: 'done', text: 'Sonnet says no.', by: 'model', kept: true });
  assert.equal(read(c.id, 'seats', 's2', 'q1-r1-b-claude.answer.md'), 'Sonnet says no.');
  assert.equal(read(c.id, 'seats', 's2', 'q1-r1-b-claude.prompt.md'), 'Prompt for B');
  const meta = JSON.parse(read(c.id, 'seats', 's2', 'q1-r1-b-claude.meta.json'));
  assert.equal(meta.seat, 's2');
  assert.equal(meta.tokens, null, 'not measured = null');
  assert.ok(!fs.readdirSync(path.join(runs, c.id, 'seats', 's1')).some((f) => f.includes('-b-')), "seat 1's folder holds no seat 2 files");
  assert.match(read(c.id, 'kept.md'), /Sonnet says no\./);
  // a fixed capture keeps the original beside it
  await call(srv.base, 'PUT', `${W}/chats/${c.id}/entries/0/answers/1`, { text: 'Sonnet says: not yet.' });
  assert.equal(read(c.id, 'seats', 's2', 'q1-r1-b-claude.answer.md'), 'Sonnet says: not yet.');
  assert.equal(read(c.id, 'seats', 's2', 'q1-r1-b-claude.answer.original.md'), 'Sonnet says no.');
  const files = (await call(srv.base, 'GET', `${W}/chats/${c.id}/files`)).body.files;
  assert.ok(files.some((f: any) => f.name === 'Question 1 · round 1 · b · answer'), 'plain names');
});

test('a CLI run and a terminal work inside their seat folder', async () => {
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: 'seat cli', mode: 'duel', slots: [claude('A', 'opus'), claude('B', 'sonnet')] })).body.chat;
  const r = (await call(srv.base, 'POST', '/api/v1/cli/runs', { chatId: c.id, tool: 'claude', model: 'sonnet', prompt: 'Hello B', label: 'q1-r1-b', seat: 's2' })).body.run;
  for (let i = 0; i < 50 && (await call(srv.base, 'GET', `/api/v1/cli/runs/${r.id}`)).body.run.state === 'running'; i++) await sleep(100);
  assert.equal(read(c.id, 'seats', 's2', 'q1-r1-b-claude.prompt.md'), 'Hello B');
  assert.match(read(c.id, 'seats', 's2', 'q1-r1-b-claude.answer.md'), /answer from -p --model sonnet Hello B/);
  assert.equal((await call(srv.base, 'POST', '/api/v1/cli/runs', { chatId: c.id, tool: 'claude', model: 'opus', prompt: 'x', seat: '../s1' })).status, 400);
  const q = { role: 'AI', key: 'cloud:alibaba', label: 'Qwen', kind: 'cloud' };
  const d = (await call(srv.base, 'POST', `${W}/chats`, { title: 'two qwen', mode: 'duel', slots: [q, { ...q, role: 'B' }] })).body.chat;
  const t1 = (await call(srv.base, 'POST', '/api/v1/cli/terminals', { chatId: d.id, tool: 'qwen', seat: 's1' })).body.terminal;
  const t2 = (await call(srv.base, 'POST', '/api/v1/cli/terminals', { chatId: d.id, tool: 'qwen', seat: 's2' })).body.terminal;
  assert.notEqual(t1.id, t2.id, 'one terminal per seat');
  const turn = (await call(srv.base, 'POST', `/api/v1/cli/terminals/${t2.id}/turn`, { label: 'q1-r1-b', prompt: 'P' })).body;
  assert.ok(fs.existsSync(path.join(runs, d.id, 'seats', 's2', turn.promptFile)), 'prompt file in seat 2');
  await call(srv.base, 'POST', `/api/v1/cli/terminals/${t1.id}/close`);
  await call(srv.base, 'POST', `/api/v1/cli/terminals/${t2.id}/close`);
});

test('a damaged run.json is refused with a clear message, rewritten on the next change, and kept beside it', async () => {
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: 'damage', mode: 'single', slots: [claude('AI', 'opus')] })).body.chat;
  fs.writeFileSync(path.join(runs, c.id, 'run.json'), '{ not json');
  const r = await call(srv.base, 'GET', `${W}/chats/${c.id}/files`);
  assert.equal(r.status, 409);
  assert.match(r.body.error, /damaged/);
  await call(srv.base, 'PATCH', `${W}/chats/${c.id}`, { title: 'damage fixed' });
  assert.equal(JSON.parse(read(c.id, 'run.json')).title, 'damage fixed');
  assert.ok(fs.readdirSync(path.join(runs, c.id)).some((f) => f.startsWith('run.json.damaged-')), 'damaged copy kept');
});

test('older chats are migrated once: run folder written, seats added, old CLI files copied (never moved)', async () => {
  const m = JSON.parse(read(OLD, 'run.json'));
  assert.equal(m.migratedFrom, 'workspace.json + data/cli-tasks');
  assert.equal(read(OLD, 'seats', 's1', 'q1-r1-ai-claude.answer.md'), 'Old answer');
  assert.equal(read(OLD, 'legacy-cli-tasks', 'q1-r1-ai-claude.answer.md'), 'Old answer');
  assert.ok(fs.existsSync(path.join(tasks, OLD, 'q1-r1-ai-claude.answer.md')), 'old folder left where it was');
  const chat = (await call(srv.base, 'GET', `${W}/chats/${OLD}`)).body.chat;
  assert.equal(chat.entries[0].answers[0].seat, 's1');
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npx tsx --test tests/runs.test.ts`
Expected: FAIL (no `data/runs` folder is written; `/files` answers 404).

---

### Task 2: `server/services/runs.ts`

**Files:** Create `server/services/runs.ts`

- [ ] **Step 1: Write the module**

```ts
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';

// Phase 1 (owner-approved design, 26 Nov 2026, §4): every chat has a run folder. workspace.json stays the live index in
// this phase; this module is the only writer of data/runs/<chat>/ and mirrors a chat into plain files after every
// change. Seat folders (s1…sN, judge) are also where CLI runs and terminals work, so two seats of one tool never share
// files. Files written by a tool (prompt, answer) are never overwritten; a fixed capture keeps the original beside it.
export const RUNS_DIR = () => process.env.NEXUSHUB_RUNS_DIR || path.join(ROOT_DIR, 'data', 'runs');
export const RUN_SCHEMA = 1;
const safe = (s: string) => s.replace(/[^\w.-]/g, '_').slice(0, 80);

export type RunSlot = { role: string; key: string; label: string; kind: 'cloud' | 'local'; model?: string };
export type RunAnswer = { seat?: string; role: string; round: number; key: string; label: string; state: string; prompt: string | null; text: string | null; by: string | null; ms: number | null; machine: string | null; error: string | null; kept: boolean; tokens?: number | null };
export type RunChat = { id: string; title: string; mode: string; kimiOn?: boolean; slots: RunSlot[]; rounds: number; judge: RunSlot | null; createdAt: string; updatedAt: string; entries: Array<{ q: string; answers: RunAnswer[] }> };
export type RunProject = { name: string; goal: string; done: string; rules: string[] } | null;
export type RunManifest = { schema: 1; chatId: string; title: string; mode: string; tier: 'stays-inside' | 'cloud-allowed'; kimiOn: boolean; rounds: number;
  seats: Array<{ id: string; role: string; key: string; label: string; kind: string; model: string | null }>; questions: number; createdAt: string; updatedAt: string; migratedFrom?: string };
export class RunError extends Error { constructor(msg: string, public status: number) { super(msg); } }

const SEAT = /^(s\d{1,2}|judge)$/;
export const isSeat = (v: unknown): v is string => typeof v === 'string' && SEAT.test(v);
/** Seat ids: s1…sN for the chat's slots, "judge" for a debate judge. */
export const seatsOf = (c: RunChat) => [...c.slots.map((s, i) => ({ id: `s${i + 1}`, s })), ...(c.judge ? [{ id: 'judge', s: c.judge }] : [])];
/** The seat an answer belongs to: its own `seat`, else (older chats) the slot with the same key and role. */
export function seatOf(c: RunChat, a: Pick<RunAnswer, 'seat' | 'key' | 'role'>): string {
  if (a.seat) return a.seat;
  if (c.judge && a.role === 'Judge' && c.judge.key === a.key) return 'judge';
  const i = c.slots.findIndex((s) => s.key === a.key && s.role === a.role), j = i >= 0 ? i : c.slots.findIndex((s) => s.key === a.key);
  return j >= 0 ? `s${j + 1}` : 'judge';
}
const TAG: Record<string, string> = { 'cloud:claude': 'claude', 'cloud:alibaba': 'qwen', 'cloud:gemini': 'agy', 'cloud:kimi': 'kimi' };
/** The tool part of a file name (same as the CLI and terminal files): claude, qwen, agy, kimi or local. */
export const toolTag = (key: string) => TAG[key] ?? (key.startsWith('local:') ? 'local' : 'cloud');
/** Same formula as the screen's turnLabel (web/src/studio2/api/workspace.ts): q<n>-r<round>-<role>. */
export const turnLabel = (a: { round: number; role: string }, n: number) => `q${n + 1}-r${a.round}-${a.role.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
export const runFolder = (chatId: string) => path.join(RUNS_DIR(), safe(chatId));
const RUN_FILE = (chatId: string) => path.join(runFolder(chatId), 'run.json');
/** A seat's working folder (created on first use). */
export function seatFolder(chatId: string, seat: string): string {
  if (!isSeat(seat)) throw new RunError('A seat is s1…s99 or judge.', 400);
  const f = path.join(runFolder(chatId), 'seats', seat);
  fs.mkdirSync(f, { recursive: true });
  return f;
}

const put = (f: string, s: string) => { try { if (fs.readFileSync(f, 'utf8') === s) return; } catch { /* new file */ } fs.writeFileSync(f, s); };
const putOnce = (f: string, s: string) => { if (!fs.existsSync(f)) fs.writeFileSync(f, s); };
/** The answer as NexusHub holds it; a different text already on disk (the tool's own, or an older fix) is kept once as .original. */
function putAnswer(f: string, text: string) {
  let cur: string | null = null;
  try { cur = fs.readFileSync(f, 'utf8'); } catch { /* new file */ }
  if (cur !== null && cur.trim() === text.trim()) return;
  const orig = f.replace(/\.answer\.md$/, '.answer.original.md');
  if (cur !== null && !fs.existsSync(orig)) fs.writeFileSync(orig, cur);
  fs.writeFileSync(f, text);
}

/** run.json, refused when missing (404) or damaged (409) with a plain reason. */
export function readRun(chatId: string): RunManifest {
  let raw: string;
  try { raw = fs.readFileSync(RUN_FILE(chatId), 'utf8'); } catch { throw new RunError('This chat has no run folder yet.', 404); }
  let v: unknown;
  try { v = JSON.parse(raw); } catch { throw new RunError("This chat's run.json is damaged (not valid JSON). NexusHub will not use it; the next change to the chat rewrites it and keeps the damaged copy beside it.", 409); }
  const schema = (v as { schema?: unknown } | null)?.schema;
  if (schema !== RUN_SCHEMA) throw new RunError(`This chat's run.json is damaged or from another version (schema ${String(schema)}); NexusHub reads schema ${RUN_SCHEMA}.`, 409);
  return v as RunManifest;
}

/** Mirror one chat into its run folder. Idempotent; never deletes anything. */
export function writeRun(c: RunChat, project: RunProject, staysInside: boolean, extra: Partial<RunManifest> = {}) {
  const dir = runFolder(c.id);
  fs.mkdirSync(dir, { recursive: true });
  let prev: Partial<RunManifest> = {};
  if (fs.existsSync(RUN_FILE(c.id))) {
    try { prev = readRun(c.id); } catch { fs.renameSync(RUN_FILE(c.id), `${RUN_FILE(c.id)}.damaged-${Date.now()}`); }
  }
  const m: RunManifest = {
    schema: 1, chatId: c.id, title: c.title, mode: c.mode, tier: staysInside ? 'stays-inside' : 'cloud-allowed', kimiOn: !!c.kimiOn, rounds: c.rounds,
    seats: seatsOf(c).map(({ id, s }) => ({ id, role: s.role, key: s.key, label: s.label, kind: s.kind, model: s.model ?? null })),
    questions: c.entries.length, createdAt: c.createdAt, updatedAt: c.updatedAt, ...(prev.migratedFrom ? { migratedFrom: prev.migratedFrom } : {}), ...extra,
  };
  writeJsonAtomic(RUN_FILE(c.id), m);
  if (project) put(path.join(dir, 'brief.md'), `# ${project.name}\n\nGoal: ${project.goal}\n${project.done ? `Done looks like: ${project.done}\n` : ''}${project.rules.length ? `Rules: ${project.rules.join(' · ')}\n` : ''}`);
  c.entries.forEach((e, n) => {
    const q = path.join(dir, `q${String(n + 1).padStart(2, '0')}`);
    fs.mkdirSync(q, { recursive: true });
    put(path.join(q, 'question.md'), `${e.q}\n`);
    for (const a of e.answers) {
      const seat = seatOf(c, a), base = path.join(seatFolder(c.id, seat), `${safe(turnLabel(a, n))}-${toolTag(a.key)}`);
      if (a.prompt) putOnce(`${base}.prompt.md`, a.prompt);
      if (a.text) putAnswer(`${base}.answer.md`, a.text);
      put(`${base}.meta.json`, `${JSON.stringify({ schema: 1, seat, key: a.key, label: a.label, role: a.role, round: a.round, question: n + 1, state: a.state, by: a.by, ms: a.ms, tokens: a.tokens ?? null, machine: a.machine, error: a.error, kept: !!a.kept }, null, 2)}\n`);
    }
  });
  const kept = c.entries.flatMap((e, n) => e.answers.filter((a) => a.kept && a.text).map((a) => `## Question ${n + 1} · ${a.label} · ${a.role}\n\n${a.text}\n`));
  put(path.join(dir, 'kept.md'), kept.join('\n'));
}

/** Older chats (before run folders): write their run folder once and copy their old CLI task folder into
 *  legacy-cli-tasks/ (copied, never moved or deleted). True when it migrated something. */
export function migrateChat(c: RunChat, project: RunProject, staysInside: boolean, tasksDir: string): boolean {
  if (fs.existsSync(RUN_FILE(c.id))) return false;
  const old = path.join(tasksDir, safe(c.id)), had = fs.existsSync(old);
  writeRun(c, project, staysInside, { migratedFrom: had ? 'workspace.json + data/cli-tasks' : 'workspace.json' });
  if (had) fs.cpSync(old, path.join(runFolder(c.id), 'legacy-cli-tasks'), { recursive: true });
  return true;
}

const plain = (rel: string) => {
  const m = /^seats\/(?:s\d+|judge)\/q(\d+)-r(\d+)-(.+)-[a-z]+\.(prompt|answer|meta)\.(?:md|json)$/.exec(rel);
  if (m) return `Question ${m[1]} · round ${m[2]} · ${m[3]} · ${m[4]}`;
  const q = /^q(\d+)\/question\.md$/.exec(rel);
  return q ? `Question ${Number(q[1])} · question` : rel;
};
/** Every file in a chat's run folder with a plain name (the 📁 Run folder panel, phase 5). */
export function runFiles(chatId: string): Array<{ path: string; name: string; bytes: number }> {
  readRun(chatId);
  const dir = runFolder(chatId), out: Array<{ path: string; name: string; bytes: number }> = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else { const rel = path.relative(dir, p).split(path.sep).join('/'); out.push({ path: rel, name: plain(rel), bytes: fs.statSync(p).size }); }
    }
  };
  walk(dir);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}
```

- [ ] **Step 2: Type-check**

Run: `npm run lint`
Expected: no errors (the module is not used yet).

---

### Task 3: Workspace routes: seats, mirroring, migration, files endpoint

**Files:** Modify `server/routes/workspace.ts`

- [ ] **Step 1: Imports**

After `import { uid } from '../util.ts';` add:

```ts
import { TASKS_DIR } from '../services/cliTools.ts';
import { migrateChat, RunError, runFiles, writeRun } from '../services/runs.ts';
```

- [ ] **Step 2: `seat` on answers**

In `type Answer = { role: string; …`, insert `seat?: string; ` right after `{ ` so it begins `type Answer = { seat?: string; role: string; …`.

- [ ] **Step 3: `save` mirrors the chats it is given**

Replace:

```ts
const save = (s: Store) => writeJsonAtomic(FILE(), s);
```

with:

```ts
/** Save the store, then mirror the changed chats into their run folders (phase 1). A mirror error never loses the save. */
const save = (s: Store, ...touched: Chat[]) => {
  writeJsonAtomic(FILE(), s);
  for (const c of touched) mirror(s, c);
};
```

and right after the line `const localOnlyProject = (p: Project | undefined | null) => …;` add:

```ts
const mirror = (s: Store, c: Chat) => {
  try { const p = s.projects.find((x) => x.id === c.projectId) ?? null; writeRun(c, p, localOnlyProject(p)); } catch (e) { console.error('[runs]', e); }
};
```

- [ ] **Step 4: Pass the chat to every save that changes one**

- `POST /chats`: `save(s);` → `save(s, c);`
- `PATCH /chats/:id`: `save(s);` → `save(s, c);`
- `POST /chats/:id/entries`: `save(s);` → `save(s, c);`
- `PUT …/answers/:a`: `save(s);` → `save(s, c);`
- `POST /move` and `POST /undo`: `save(s);` → `save(s, ...s.chats);` (a move can change several chats' project and tier)
- `POST /projects`: unchanged.

- [ ] **Step 5: Seats when a question is asked**

Replace the two lines starting `const spot = (sl: Slot, round: number, role = sl.role): Answer =>` and `const answers = c.mode === 'debate' ?` with:

```ts
    const spot = (sl: Slot, seat: string, round: number, role = sl.role): Answer => ({ seat, role, round, key: sl.key, label: sl.label, kind: sl.kind, state: sl.kind === 'cloud' ? 'paste' : 'pending', prompt: null, text: null, by: null, ms: null, machine: null, error: null, kept: false });
    const answers = c.mode === 'debate'
      ? Array.from({ length: c.rounds }, (_, r) => c.slots.map((sl, i) => spot(sl, `s${i + 1}`, r + 1))).flat().concat(c.judge ? [spot(c.judge, 'judge', c.rounds, 'Judge')] : [])
      : c.slots.map((sl, i) => spot(sl, `s${i + 1}`, 1));
```

- [ ] **Step 6: Files endpoint**

After the `app.get('/api/v1/workspace/chats/:id', …)` line add:

```ts
  // Phase 1: the chat's run folder, file by file with plain names (the 📁 panel arrives in phase 5).
  app.get('/api/v1/workspace/chats/:id/files', route((req, s) => {
    const c = findChat(s, req.params.id);
    try { return { files: runFiles(c.id) }; } catch (e) { if (e instanceof RunError) throw new Bad(e.message, e.status); throw e; }
  }));
```

- [ ] **Step 7: Migration at start-up**

As the first lines inside `export function registerWorkspaceRoutes(app: Express) {` add:

```ts
  // Phase 1: older chats get their run folder once; answers without a seat get one (by slot order).
  try {
    const s0 = read();
    let changed = false;
    for (const c of s0.chats) {
      c.entries.forEach((e) => e.answers.forEach((a) => {
        if (a.seat) return;
        const i = c.slots.findIndex((x) => x.key === a.key && x.role === a.role), j = i >= 0 ? i : c.slots.findIndex((x) => x.key === a.key);
        a.seat = a.role === 'Judge' && c.judge?.key === a.key ? 'judge' : j >= 0 ? `s${j + 1}` : 'judge';
        changed = true;
      }));
      const p = s0.projects.find((x) => x.id === c.projectId) ?? null;
      migrateChat(c, p, localOnlyProject(p), TASKS_DIR());
    }
    if (changed) writeJsonAtomic(FILE(), s0);
  } catch (e) { console.error('[runs] migration', e); }
```

- [ ] **Step 8: Run the workspace and run-folder tests**

Run: `npx tsx --test tests/workspace.test.ts tests/runs.test.ts`
Expected: workspace tests PASS; in `runs.test.ts` the layout, damaged and migration tests PASS; the CLI/terminal test still FAILS (Task 4).

- [ ] **Step 9: Commit**

```bash
git add server/services/runs.ts server/routes/workspace.ts tests/runs.test.ts
git commit -m "Run folders: data/runs/<chat>/ with run.json, questions, seat folders and meta; migration

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: CLI runs and terminals in the seat folder

**Files:** Modify `server/services/cliTools.ts`, `server/services/terminals.ts`, `server/routes/cli.ts`

- [ ] **Step 1: `startRun` takes a seat**

In `server/services/cliTools.ts` add the import after `import { uid } from '../util.ts';`:

```ts
import { seatFolder } from './runs.ts';
```

Replace:

```ts
export function startRun(tool: CliTool, model: string, prompt: string, chatId: string, label: string): CliRun {
  const folder = path.join(TASKS_DIR(), safe(chatId));
  fs.mkdirSync(folder, { recursive: true });
```

with:

```ts
export function startRun(tool: CliTool, model: string, prompt: string, chatId: string, label: string, seat?: string): CliRun {
  // Phase 1: a seat's own run folder; no seat = the old shared task folder (turns started before phase 1).
  const folder = seat ? seatFolder(chatId, seat) : path.join(TASKS_DIR(), safe(chatId));
  fs.mkdirSync(folder, { recursive: true });
```

- [ ] **Step 2: Terminals per chat × seat**

In `server/services/terminals.ts` add after `import { TASKS_DIR } from './cliTools.ts';`:

```ts
import { seatFolder } from './runs.ts';
```

In `type Term = { id: string; chatId: string; tool: TermTool; folder: string; …`, insert `seat: string | null; ` after `tool: TermTool; `.

Replace the start of `openTerminal`:

```ts
/** One terminal per chat and tool (spec: one session per paste-only AI per chat, kept across rounds). */
export function openTerminal(chatId: string, tool: TermTool = 'qwen'): Term {
  const live = [...terms.values()].find((t) => t.chatId === chatId && t.tool === tool && !t.ended);
  if (live) return live;
  const folder = path.join(TASKS_DIR(), safe(chatId));
```

with:

```ts
/** One terminal per chat and seat, kept across rounds (phase 1); without a seat, one per chat and tool (older turns). */
export function openTerminal(chatId: string, tool: TermTool = 'qwen', seat: string | null = null): Term {
  const live = [...terms.values()].find((t) => t.chatId === chatId && t.tool === tool && t.seat === seat && !t.ended);
  if (live) return live;
  const folder = seat ? seatFolder(chatId, seat) : path.join(TASKS_DIR(), safe(chatId));
```

In the same function, in `const t: Term = { id: uid('term'), chatId, tool, folder, …`, insert `seat, ` after `tool, `.

Change `terminalInfo`:

```ts
export const terminalInfo = (t: Term) => ({ id: t.id, chatId: t.chatId, tool: t.tool, seat: t.seat, ended: t.ended, startedAt: t.startedAt });
```

- [ ] **Step 3: Routes accept `seat`**

In `server/routes/cli.ts` add to the imports from `'../services/runs.ts'` (new import line):

```ts
import { isSeat } from '../services/runs.ts';
```

In `POST /api/v1/cli/runs`: change the destructuring line to

```ts
    const { chatId, tool, model, prompt, label, seat } = (req.body ?? {}) as Record<string, unknown>;
```

add right after it:

```ts
    if (seat !== undefined && !isSeat(seat)) return void res.status(400).json({ error: 'A seat is s1…s99 or judge.' });
```

and replace `const r = startRun(tool as CliTool, model, prompt, chat.id, typeof label === 'string' && label ? label : 'turn');` with

```ts
    const r = startRun(tool as CliTool, model, prompt, chat.id, typeof label === 'string' && label ? label : 'turn', isSeat(seat) ? seat : undefined);
```

In `POST /api/v1/cli/terminals`: after the Kimi switch line add

```ts
    const seat = req.body?.seat;
    if (seat !== undefined && !isSeat(seat)) return void res.status(400).json({ error: 'A seat is s1…s99 or judge.' });
```

and replace `res.status(201).json({ terminal: terminalInfo(openTerminal(chat.id, tool)) });` with

```ts
    res.status(201).json({ terminal: terminalInfo(openTerminal(chat.id, tool, isSeat(seat) ? seat : null)) });
```

- [ ] **Step 4: Run all CLI and run-folder tests**

Run: `npx tsx --test tests/cli.test.ts tests/runs.test.ts tests/workspace.test.ts`
Expected: all PASS (old CLI tests use no seat → old task folder, unchanged).

- [ ] **Step 5: Type-check and commit**

```bash
npm run lint
git add server/services/cliTools.ts server/services/terminals.ts server/routes/cli.ts
git commit -m "CLI runs and terminals work in their seat folder; one terminal per chat x seat

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Web passes the seat

**Files:** Modify `web/src/studio2/api/workspace.ts`, `web/src/studio2/pages/Workspace.tsx`, `web/src/studio2/pages/ws/ChatView.tsx`

- [ ] **Step 1: API types and helper (`workspace.ts`)**

In `export interface Answer extends Slot { round: number; …`, insert `seat?: string; ` after `{ `.

In `cli`, change `start` and `openTerminal`:

```ts
  start: (b: { chatId: string; tool: CliToolName; model: string; prompt: string; label: string; seat?: string }) => req<{ run: CliRun }>(`${C}/runs`, json('POST', b)),
```
```ts
  openTerminal: (chatId: string, tool: TermToolName, seat?: string) => req<{ terminal: { id: string; ended: boolean } }>(`${C}/terminals`, json('POST', { chatId, tool, seat })),
```

After `export const isTerm = …` add:

```ts
/** The slot an answer belongs to: by its seat (s1…sN, judge); older answers by key. */
export const seatSlot = (c: Chat, a: Answer): Slot | undefined =>
  a.seat === 'judge' ? c.judge ?? undefined : a.seat ? c.slots[Number(a.seat.slice(1)) - 1] : [...c.slots, ...(c.judge ? [c.judge] : [])].find((s) => s.key === a.key);
```

- [ ] **Step 2: `askCli` (`Workspace.tsx`)**

Add `seatSlot` to the import from `'../api/workspace'`. Replace the `const model = …` line in `askCli` and the `cli.start` call:

```ts
    const model = seatSlot(c, a)?.model ?? d.tools?.find((t) => t.tool === tool)?.models[0] ?? '';
    try {
      let r = (await cli.start({ chatId: c.id, tool, model, prompt: a.prompt ?? '', label: turnLabel(a, n), seat: a.seat })).run;
```

- [ ] **Step 3: Terminals keyed by seat (`ChatView.tsx`)**

Add `seatSlot` to the import from `'../../api/workspace'`.

Line 26: replace

```ts
  const [terms, setTerms] = useState<Partial<Record<TermToolName, string>>>({}); // this chat's Qwen Code / Antigravity terminals
```

with

```ts
  const [terms, setTerms] = useState<Record<string, { id: string; tool: TermToolName }>>({}); // this chat's terminals, one per seat
```

In `typeTurn`, replace the three lines from `const id = terms[tt] ??` to `const model = …` with:

```ts
      const sk = a.seat ?? tt, id = terms[sk]?.id ?? (await cli.openTerminal(chat.id, tt, a.seat)).terminal.id;
      if (!terms[sk]) setTerms((x) => ({ ...x, [sk]: { id, tool: tt } }));
      const model = seatSlot(chat, a)?.model;
```

Line 88: replace `term = tt ? terms[tt] : undefined;` with `term = tt ? terms[a.seat ?? tt]?.id : undefined;`

Lines 183 and 191: replace each `Object.keys(terms).map((t) => TERM[t as TermToolName].name)` with
`Object.values(terms).map((t) => TERM[t.tool].name)` (keep `Object.keys(terms).length` as is).

- [ ] **Step 4: Lint**

Run: `npm --prefix web run lint && npm run lint`
Expected: zero findings.

- [ ] **Step 5: Commit**

```bash
git add web/src/studio2/api/workspace.ts web/src/studio2/pages/Workspace.tsx web/src/studio2/pages/ws/ChatView.tsx
git commit -m "Web: CLI runs and terminals pass the answer's seat; terminals keyed by seat

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Full check, SIT, PR

- [ ] **Step 1:** `export PATH=~/.hermes/node/bin:$PATH && bash scripts/check.sh` → `checks passed`, 0 failures.
- [ ] **Step 2: SIT with paste stand-ins:** add a launch config `nexushub-sit-runs` (copy of `nexushub-sit-kimi`
  with last argument `run-folders`) and start it. In SIT: create a Duel with **two Qwen seats** (same tool twice;
  through `POST /api/v1/workspace/chats`, because the launcher's "＋ Add a seat" arrives in phase 5), open it and
  ask a question; ⤓ Type it in + Enter for each seat; both answers picked up. Check
  `~/NexusHub-SIT/data/runs/<chat>/` has `run.json`, `q01/question.md`, `seats/s1` and `seats/s2`, each with its own
  prompt, answer and meta; an older chat has `migratedFrom`; `GET /api/v1/workspace/chats/<id>/files` lists plain names.
- [ ] **Step 3: Push and PR** (`gh pr create -R apurv2793/NexusHub-Claude --base main --head run-folders`), body:
  what changed, layout, migration (copies, never moves), the design deviation above, checks; ends with
  `🤖 Generated with [Claude Code](https://claude.com/claude-code)`. Merge and deploy only on the owner's word.

---

## Self-review

- **Design coverage (§4, solution-plan step 2):** run.json schema v1 + tier + seats (Task 2–3), question folders, seat
  folders, meta with `tokens: null` (Task 2), per-seat working folder and terminal (Task 4–5), migration copying old
  CLI files (Task 3), damaged run.json refused with a clear message (Task 2–3), `workspace.json` as index (kept live in
  this phase). Desk fold: explicitly deferred (separate PR).
- **Placeholders:** none.
- **Names:** `RUNS_DIR`, `writeRun`, `readRun`, `migrateChat`, `runFiles`, `seatFolder`, `isSeat`, `seatOf`,
  `seatsOf`, `toolTag`, `turnLabel`, `RunError` (server); `seatSlot`, `Answer.seat`, `cli.start({seat})`,
  `cli.openTerminal(chatId, tool, seat)` (web).
