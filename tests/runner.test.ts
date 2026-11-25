import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, openAiStub, sleep, testServer, type Stub } from './helpers.ts';

// Phase 3a (owner-approved design 26 Nov 2026): chat turns run on the server. No browser call drives them; a restart
// marks in-flight turns as interrupted and never re-runs them; Stop wins over a late reply; deploys can see them.
const srv = testServer(3905);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-runner-'));
const runs = path.join(dir, 'runs'), wsFile = path.join(dir, 'workspace.json');
const claude = path.join(dir, 'claude');
fs.writeFileSync(claude, `#!/bin/sh
if [ "$1" = "--version" ]; then echo "fake 1.0"; exit 0; fi
echo '{"type":"result","subtype":"success","is_error":false,"result":"Claude says ship.","usage":{"input_tokens":10,"output_tokens":4}}'
`, { mode: 0o755 });
// A turn left "running" by a previous process (a restart mid-turn).
const OLD = 'chat-interrupted';
fs.writeFileSync(wsFile, JSON.stringify({ chats: [{ id: OLD, title: 'Old', mode: 'single', slots: [{ role: 'AI', key: 'local:ollama-macbook/stub-model', label: 'Stub', kind: 'local' }], rounds: 1, judge: null, projectId: null, movedAt: null, createdAt: '2026-11-26T00:00:00.000Z', updatedAt: '2026-11-26T00:00:00.000Z',
  entries: [{ q: 'Q?', at: '2026-11-26T00:00:00.000Z', answers: [{ seat: 's1', role: 'AI', round: 1, key: 'local:ollama-macbook/stub-model', label: 'Stub', kind: 'local', state: 'running', prompt: null, text: null, by: null, ms: null, machine: null, error: null, kept: false }] }] }], projects: [], undo: null }));
const W = '/api/v1/workspace';
let stub: Stub;
const local = (role = 'AI') => ({ role, key: 'local:ollama-macbook/stub-model', label: `Stub ${role}`, kind: 'local' });

before(async () => {
  stub = await openAiStub({ ps: [{ name: 'stub-model', size_vram: 1e9 }], reply: (b) => (b.includes('Against') ? 'Against: risky.' : 'For: ship it.') });
  await srv.start({ NEXUSHUB_RUNS_DIR: runs, NEXUSHUB_WORKSPACE_FILE: wsFile, NEXUSHUB_CLI_TASKS_DIR: path.join(dir, 'tasks'), NEXUSHUB_CLAUDE_BIN: claude, NEXUSHUB_KIMI_BIN: claude, NEXUSHUB_CLI_HOME: dir, NEXUSHUB_QWEN_DIR: path.join(dir, 'qwen'), NEXUSHUB_TERMINAL_SHELL: '/bin/sh' });
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: stub.origin })).status, 200);
});
after(async () => { await srv.stop(); stub.close(); });

const chatOf = async (id: string) => (await call(srv.base, 'GET', `${W}/chats/${id}`)).body.chat;
async function until(id: string, ok: (c: any) => boolean, ms = 8000) {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(150)) { const c = await chatOf(id); if (ok(c)) return c; }
  throw new Error(`condition not met for ${id}: ${JSON.stringify((await chatOf(id)).entries.at(-1)?.answers.map((a: any) => a.state))}`);
}
const make = async (body: Record<string, unknown>) => (await call(srv.base, 'POST', `${W}/chats`, { title: 't', ...body })).body.chat;
const ask = async (id: string, q = 'Ship weekly?') => (await call(srv.base, 'POST', `${W}/chats/${id}/entries`, { q })).body.chat;

test('a turn left running by a restart is marked interrupted and never re-run', async () => {
  const a = (await chatOf(OLD)).entries[0].answers[0];
  assert.equal(a.state, 'error');
  assert.match(a.error, /Interrupted by a NexusHub restart/);
  await sleep(600);
  assert.equal((await chatOf(OLD)).entries[0].answers[0].state, 'error', 'nothing re-runs by itself');
});

test('a local turn runs on the server with no browser driving it; tokens measured', async () => {
  const c = await make({ mode: 'single', slots: [local()] });
  await ask(c.id);
  assert.equal((await call(srv.base, 'POST', `${W}/chats/${c.id}/run`, { n: 0 })).status, 200);
  const done = await until(c.id, (x) => x.entries[0].answers[0].state === 'done');
  const a = done.entries[0].answers[0];
  assert.equal(a.text, 'For: ship it.');
  assert.equal(a.tokenSource, 'measured');
});

test('a debate runs in order on the server; the second speaker sees the first', async () => {
  const c = await make({ mode: 'debate', rounds: 1, slots: [local('For'), local('Against')] });
  await ask(c.id);
  await call(srv.base, 'POST', `${W}/chats/${c.id}/run`, { n: 0 });
  const done = await until(c.id, (x) => x.entries[0].answers.every((a: any) => a.state === 'done'));
  assert.deepEqual(done.entries[0].answers.map((a: any) => a.text), ['For: ship it.', 'Against: risky.']);
});

test('review first: a Claude turn waits until ▶ Send; auto-send waits for Start', async () => {
  const cl = { role: 'AI', key: 'cloud:claude', label: 'Claude', kind: 'cloud', model: 'opus' };
  const c = await make({ mode: 'single', slots: [cl] });
  await ask(c.id);
  const ran = (await call(srv.base, 'POST', `${W}/chats/${c.id}/run`, { n: 0 })).body.chat;
  assert.ok(ran.entries[0].answers[0].prompt, 'the reply already shows the prompt the runner built');
  const waiting = await until(c.id, (x) => !!x.entries[0].answers[0].prompt);
  assert.equal(waiting.entries[0].answers[0].state, 'paste', 'waits for review');
  await call(srv.base, 'POST', `${W}/chats/${c.id}/entries/0/answers/0/send`);
  const done = await until(c.id, (x) => x.entries[0].answers[0].state === 'done');
  assert.equal(done.entries[0].answers[0].text, 'Claude says ship.');
  assert.deepEqual([done.entries[0].answers[0].tokens, done.entries[0].answers[0].tokenSource], [4, 'measured']);
  const auto = await make({ mode: 'single', autoSend: true, slots: [cl] });
  await ask(auto.id);
  await call(srv.base, 'POST', `${W}/chats/${auto.id}/run`, { n: 0 });
  await sleep(800);
  assert.equal((await chatOf(auto.id)).entries[0].answers[0].state, 'paste', 'auto-send still waits for the Ready check');
  await call(srv.base, 'POST', `${W}/chats/${auto.id}/start`, { n: 0 });
  await until(auto.id, (x) => x.entries[0].answers[0].state === 'done');
});

test('Stop wins over a late reply; deploys see the running turn', async () => {
  const slow = await openAiStub({ ps: [{ name: 'stub-model', size_vram: 1e9 }], delayMs: 2500, reply: 'late reply' });
  await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: slow.origin });
  try {
    const c = await make({ mode: 'single', slots: [local()] });
    await ask(c.id);
    await call(srv.base, 'POST', `${W}/chats/${c.id}/run`, { n: 0 });
    await until(c.id, (x) => x.entries[0].answers[0].state === 'running');
    assert.equal((await call(srv.base, 'GET', '/api/v1/system/health')).body.busy.chatTurns, 1);
    const stopped = (await call(srv.base, 'POST', `${W}/chats/${c.id}/entries/0/answers/0/stop`)).body.chat;
    assert.equal(stopped.entries[0].answers[0].error, 'stopped by you');
    await sleep(3000);
    const a = (await chatOf(c.id)).entries[0].answers[0];
    assert.deepEqual([a.state, a.error], ['error', 'stopped by you'], 'the late reply is ignored');
    assert.equal((await call(srv.base, 'GET', '/api/v1/system/health')).body.busy.chatTurns, 0);
  } finally {
    await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: stub.origin });
    slow.close();
  }
});

test('an owner-driven answer is picked up by the server from the seat folder; a stopped one ignores a late file', async () => {
  const q = { role: 'AI', key: 'cloud:alibaba', label: 'Qwen', kind: 'cloud' };
  const c = await make({ mode: 'single', slots: [q] });
  await ask(c.id);
  await call(srv.base, 'POST', `${W}/chats/${c.id}/run`, { n: 0 });
  await until(c.id, (x) => !!x.entries[0].answers[0].prompt);
  await call(srv.base, 'PUT', `${W}/chats/${c.id}/entries/0/answers/0`, { sentAt: new Date().toISOString() });
  fs.mkdirSync(path.join(runs, c.id, 'seats', 's1'), { recursive: true });
  fs.writeFileSync(path.join(runs, c.id, 'seats', 's1', 'q1-r1-ai-qwen.answer.md'), 'Qwen: weekly.\n');
  const done = await until(c.id, (x) => x.entries[0].answers[0].state === 'done');
  assert.equal(done.entries[0].answers[0].text, 'Qwen: weekly.');
  assert.equal(done.entries[0].answers[0].sentAt, null);
  const d = await make({ mode: 'single', slots: [q] });
  await ask(d.id);
  await call(srv.base, 'POST', `${W}/chats/${d.id}/run`, { n: 0 });
  await until(d.id, (x) => !!x.entries[0].answers[0].prompt);
  await call(srv.base, 'PUT', `${W}/chats/${d.id}/entries/0/answers/0`, { sentAt: new Date().toISOString() });
  await call(srv.base, 'POST', `${W}/chats/${d.id}/entries/0/answers/0/stop`);
  fs.mkdirSync(path.join(runs, d.id, 'seats', 's1'), { recursive: true });
  fs.writeFileSync(path.join(runs, d.id, 'seats', 's1', 'q1-r1-ai-qwen.answer.md'), 'too late\n');
  await sleep(5000);
  const a = (await chatOf(d.id)).entries[0].answers[0];
  assert.equal(a.state, 'error');
  assert.match(a.error, /late answer is ignored/);
});
