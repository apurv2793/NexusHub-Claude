import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, openAiStub, sleep, testServer, type Stub } from './helpers.ts';

// Phase 5c (EC-1, EC-5, EC-6): the chat view setting, skipping a stopped turn, and restart marks.
const srv = testServer(3911);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-views-'));
const runs = path.join(dir, 'runs'), wsFile = path.join(dir, 'workspace.json');
const W = '/api/v1/workspace';
const qwen = { role: 'Draft', key: 'cloud:alibaba', label: 'Qwen', kind: 'cloud' };
const claude = { role: 'AI', key: 'cloud:claude', label: 'Claude', kind: 'cloud' };
const local = { role: 'Check', key: 'local:ollama-macbook/stub-model', label: 'Stub', kind: 'local' };
const at = '2026-11-26T00:00:00.000Z';
const ans = (x: typeof qwen, extra: Record<string, unknown>) => ({ ...x, seat: 's1', round: 1, prompt: 'P', text: null, by: null, ms: null, machine: null, error: null, kept: false, ...extra });
fs.writeFileSync(wsFile, JSON.stringify({ projects: [], undo: null, chats: [
  { id: 'chat-old-typed', title: 'Typed', mode: 'single', slots: [qwen], rounds: 1, judge: null, projectId: null, movedAt: null, createdAt: at, updatedAt: at, entries: [{ q: 'Q?', at, answers: [ans(qwen, { state: 'paste', sentAt: at })] }] },
  { id: 'chat-old-running', title: 'Running', mode: 'single', slots: [claude], rounds: 1, judge: null, projectId: null, movedAt: null, createdAt: at, updatedAt: at, entries: [{ q: 'Q?', at, answers: [ans(claude, { state: 'running', runId: 'r1' })] }] },
] }));
let stub: Stub;
before(async () => {
  stub = await openAiStub({ ps: [{ name: 'stub-model', size_vram: 1e9 }], reply: () => 'CHECKED' });
  await srv.start({ NEXUSHUB_RUNS_DIR: runs, NEXUSHUB_WORKSPACE_FILE: wsFile, NEXUSHUB_TERMINAL_SHELL: '/bin/sh' });
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: stub.origin })).status, 200);
});
after(async () => { await srv.stop(); stub.close(); });
const chatOf = async (id: string) => (await call(srv.base, 'GET', `${W}/chats/${id}`)).body.chat;

test('an unplanned restart marks the interrupted and the typed turns; typing again clears the mark', async () => {
  const typed = (await chatOf('chat-old-typed')).entries[0].answers[0], ran = (await chatOf('chat-old-running')).entries[0].answers[0];
  assert.ok(typed.restartAt && ran.restartAt, 'both marked');
  assert.equal(ran.state, 'error');
  const meta = fs.readdirSync(path.join(runs, 'chat-old-running', 'seats', 's1')).find((f) => f.endsWith('.meta.json')) as string;
  await call(srv.base, 'PUT', `${W}/chats/chat-old-running/entries/0/answers/0`, { kept: false }); // any save rewrites the run folder
  assert.ok(JSON.parse(fs.readFileSync(path.join(runs, 'chat-old-running', 'seats', 's1', meta), 'utf8')).restartAt);
  const again = (await call(srv.base, 'PUT', `${W}/chats/chat-old-typed/entries/0/answers/0`, { sentAt: new Date().toISOString() })).body.chat.entries[0].answers[0];
  assert.equal(again.restartAt, null);
  const redo = (await call(srv.base, 'PUT', `${W}/chats/chat-old-running/entries/0/answers/0`, { state: 'paste', error: '' })).body.chat.entries[0].answers[0];
  assert.equal(redo.restartAt, null);
});

test('a stopped turn can be skipped: the chain goes on and the next prompt does not quote it; Redo clears the skip', async () => {
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: 'skip', mode: 'recipe', slots: [qwen, local] })).body.chat;
  await call(srv.base, 'POST', `${W}/chats/${c.id}/entries`, { q: 'Write the plan' });
  await call(srv.base, 'POST', `${W}/chats/${c.id}/run`, { n: 0 });
  await call(srv.base, 'PUT', `${W}/chats/${c.id}/entries/0/answers/0`, { sentAt: new Date().toISOString() });
  assert.equal((await call(srv.base, 'POST', `${W}/chats/${c.id}/entries/0/answers/0/stop`)).body.chat.entries[0].answers[0].error, 'stopped by you · a late answer is ignored');
  assert.equal((await call(srv.base, 'PUT', `${W}/chats/${c.id}/entries/0/answers/1`, { skipped: true })).status, 400, 'only a stopped or failed turn is skipped');
  assert.equal((await call(srv.base, 'PUT', `${W}/chats/${c.id}/entries/0/answers/0`, { skipped: true })).body.chat.entries[0].answers[0].skipped, true);
  const from = stub.bodies.length;
  await call(srv.base, 'POST', `${W}/chats/${c.id}/run`, { n: 0 });
  for (let k = 0; k < 60 && (await chatOf(c.id)).entries[0].answers[1].state !== 'done'; k++) await sleep(100);
  assert.equal((await chatOf(c.id)).entries[0].answers[1].text, 'CHECKED');
  assert.ok(stub.bodies.slice(from).every((b) => !b.includes('stage wrote')), 'the skipped stage is not quoted');
  assert.equal((await call(srv.base, 'PUT', `${W}/chats/${c.id}/entries/0/answers/0`, { state: 'paste', error: '' })).body.chat.entries[0].answers[0].skipped, false);
});

test('the view setting is stored per chat; anything else is refused', async () => {
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: 'view', mode: 'single', slots: [local] })).body.chat;
  assert.equal((await call(srv.base, 'PATCH', `${W}/chats/${c.id}`, { view: 'sentences' })).body.chat.view, 'sentences');
  assert.equal((await call(srv.base, 'PATCH', `${W}/chats/${c.id}`, { view: 'grid' })).status, 400);
  assert.equal((await chatOf(c.id)).title, 'view');
});
