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
  assert.match(read(c.id, 'seats', 's2', 'q1-r1-b-claude.answer.md'), /answer from -p --output-format stream-json --verbose --model sonnet Hello B/);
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
