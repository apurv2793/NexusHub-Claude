import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, openAiStub, sleep, testServer, type Stub } from './helpers.ts';

// Phase 3b (owner rule MC-2, 25 Nov): one chat turn at a time per machine, the rest in a first-come line with "Move to
// front"; quiet hours, reserved windows, an offline machine or the 24 GB memory floor park the head of the line.
const srv = testServer(3906);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-queue-'));
const wsFile = path.join(dir, 'workspace.json');
// A local turn left waiting in a machine's line by a previous process.
fs.writeFileSync(wsFile, JSON.stringify({ chats: [{ id: 'chat-queued-old', title: 'Old', mode: 'single', slots: [{ role: 'AI', key: 'local:ollama-macbook/stub-model', label: 'Stub', kind: 'local' }], rounds: 1, judge: null, projectId: null, movedAt: null, createdAt: '2026-11-26T00:00:00.000Z', updatedAt: '2026-11-26T00:00:00.000Z',
  entries: [{ q: 'Q?', at: '2026-11-26T00:00:00.000Z', answers: [{ seat: 's1', role: 'AI', round: 1, key: 'local:ollama-macbook/stub-model', label: 'Stub', kind: 'local', state: 'pending', queuedAt: '2026-11-26T00:00:01.000Z', prompt: null, text: null, by: null, ms: null, machine: null, error: null, kept: false }] }] }], projects: [], undo: null }));
const W = '/api/v1/workspace';
const order: string[] = [];
let mac: Stub, quiet: Stub;

before(async () => {
  // The Mac stub answers slowly and records the order it answered in (each prompt carries its question).
  mac = await openAiStub({ ps: [{ name: 'stub-model', size_vram: 1e9 }], delayMs: 700, reply: (b) => { const m = /Q(\d)/.exec(b); order.push(m ? m[0] : '?'); return `answer ${m?.[0] ?? ''}`; } });
  quiet = await openAiStub({ ps: [{ name: 'stub-model', size_vram: 1e9 }], reply: 'should not run in quiet hours' });
  await srv.start({ NEXUSHUB_WORKSPACE_FILE: wsFile, NEXUSHUB_RUNS_DIR: path.join(dir, 'runs'), NEXUSHUB_QUIET: JSON.stringify({ 'ollama-419c': [['00:00', '12:00'], ['12:00', '24:00']] }) });
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: mac.origin })).status, 200);
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-419c', { baseUrl: quiet.origin })).status, 200);
});
after(async () => { await srv.stop(); mac.close(); quiet.close(); });

const chatOf = async (id: string) => (await call(srv.base, 'GET', `${W}/chats/${id}`)).body.chat;
const answerOf = async (id: string) => (await chatOf(id)).entries[0].answers[0];
async function until(ok: () => Promise<boolean>, ms = 10_000) {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(100)) if (await ok()) return;
  throw new Error('condition not met');
}
const lanes = async () => (await call(srv.base, 'GET', '/api/v1/system/lineup')).body.lanes as any[];
async function turn(provider: string, q: string) {
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: q, mode: 'single', slots: [{ role: 'AI', key: `local:${provider}/stub-model`, label: 'Stub', kind: 'local' }] })).body.chat;
  await call(srv.base, 'POST', `${W}/chats/${c.id}/entries`, { q });
  await call(srv.base, 'POST', `${W}/chats/${c.id}/run`, { n: 0 });
  return c.id as string;
}

test('a turn left waiting in a line by a restart is marked interrupted', async () => {
  const a = await answerOf('chat-queued-old');
  assert.equal(a.state, 'error');
  assert.match(a.error, /waiting in the machine's line/);
});

test('one chat turn at a time per machine; the next waits in line and then runs', async () => {
  const a = await turn('ollama-macbook', 'Q1 first'), b = await turn('ollama-macbook', 'Q2 second');
  await until(async () => (await answerOf(b)).queuedAt && (await answerOf(a)).state === 'running');
  const lane = (await lanes()).find((l) => l.lane === 'macbook');
  assert.equal(lane.running.chatId, a);
  assert.deepEqual(lane.waiting.map((w: any) => w.chatId), [b]);
  await until(async () => (await answerOf(b)).state === 'done');
  assert.equal(mac.maxConcurrent(), 1, 'never two at once on one machine');
});

test('Move to front: a waiting turn goes next; the running one is not interrupted', async () => {
  order.length = 0;
  const a = await turn('ollama-macbook', 'Q3 running'), b = await turn('ollama-macbook', 'Q4 waits'), c = await turn('ollama-macbook', 'Q5 jumps');
  await until(async () => (await lanes()).find((l) => l.lane === 'macbook')?.waiting.length === 2);
  const third = (await lanes()).find((l) => l.lane === 'macbook').waiting.find((w: any) => w.chatId === c);
  assert.equal((await call(srv.base, 'POST', `/api/v1/system/lineup/${third.id}/front`)).status, 200);
  await until(async () => (await answerOf(b)).state === 'done' && (await answerOf(c)).state === 'done');
  assert.deepEqual(order, ['Q3', 'Q5', 'Q4']);
  assert.equal((await answerOf(a)).state, 'done');
});

test('quiet hours park the line: the turn waits with the reason and holds no deploy', async () => {
  const id = await turn('ollama-419c', 'Q6 quiet');
  await until(async () => !!(await lanes()).find((l) => l.lane === 'ollama-419c')?.parked);
  const lane = (await lanes()).find((l) => l.lane === 'ollama-419c');
  assert.match(lane.parked.reason, /quiet hours/);
  assert.equal((await answerOf(id)).state, 'pending');
  assert.equal(quiet.calls(), 0);
  assert.equal((await call(srv.base, 'GET', '/api/v1/system/health')).body.busy.chatTurns, 0);
  // Stop takes a waiting turn out of the line.
  const stopped = (await call(srv.base, 'POST', `${W}/chats/${id}/entries/0/answers/0/stop`)).body.chat.entries[0].answers[0];
  assert.deepEqual([stopped.state, stopped.error], ['error', 'stopped by you']);
  await until(async () => ((await lanes()).find((l) => l.lane === 'ollama-419c')?.waiting.length ?? 0) === 0);
});

test('memory floor fails closed: a model that is not loaded and whose size is unknown waits', async () => {
  const cold = await openAiStub({ reply: 'should not run' }); // reports nothing loaded, no model sizes
  await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: cold.origin });
  try {
    const id = await turn('ollama-macbook', 'Q7 cold');
    await until(async () => !!(await lanes()).find((l) => l.lane === 'macbook')?.parked);
    assert.match((await lanes()).find((l) => l.lane === 'macbook').parked.reason, /memory/);
    assert.equal(cold.calls(), 0);
    await call(srv.base, 'POST', `${W}/chats/${id}/entries/0/answers/0/stop`);
  } finally {
    await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: mac.origin });
    cold.close();
  }
});
