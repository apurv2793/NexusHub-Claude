import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { call, openAiStub, testServer, type Stub } from './helpers.ts';
import { ciStatus, clearReadingCaches, gpu419c, NO_ACCESS, parseNvidiaSmi, read419cGpu, type Exec } from '../server/services/machineReadings.ts';
process.env.NEXUSHUB_419C_SSH = ''; // tests never reach the real 419c

// Machines › 419c temperature/power and the CI runner tile; Models › Try in a chat (Send through the machine's line,
// Open as full chat) and Retire's ↶ Undo. Offline: gh and 419c are never called (commands are injected stubs).
beforeEach(() => clearReadingCaches());

test('gpu: nvidia-smi lines are read; "[N/A]" stays unknown, never 0', () => {
  assert.deepEqual(parseNvidiaSmi('61, 45.20\n'), { tempC: 61, watts: 45.2 });
  assert.deepEqual(parseNvidiaSmi('[N/A], [N/A]'), { tempC: null, watts: null });
  assert.deepEqual(parseNvidiaSmi(''), { tempC: null, watts: null });
});

test('gpu: one read-only ssh command (owner OK 29 Nov); none when no login is set', async () => {
  const seen: string[][] = [];
  process.env.NEXUSHUB_419C_SSH = '419c';
  const r = await read419cGpu(async (bin, args) => { seen.push([bin, ...args]); return '39, 4.72\n'; });
  process.env.NEXUSHUB_419C_SSH = '';
  assert.deepEqual(r, { tempC: 39, watts: 4.72 });
  assert.deepEqual(seen[0], ['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', '419c', 'nvidia-smi --query-gpu=temperature.gpu,power.draw --format=csv,noheader,nounits']);
  assert.equal(await read419cGpu(async () => { throw new Error('must not run'); }), null, 'no login set: nothing runs');
});

test('gpu: with no ssh login set, both numbers are unknown and say why', async () => {
  const g = await gpu419c();
  assert.deepEqual([g.tempC, g.watts, g.at], [null, null, null]);
  assert.equal(g.why, NO_ACCESS);
});

test('gpu: a reading carries its time and is reused for 5 minutes', async () => {
  let reads = 0;
  const read = async () => { reads += 1; return { tempC: 58, watts: 40 }; };
  const t0 = Date.parse('2026-11-28T10:00:00Z');
  const a = await gpu419c(read, t0);
  assert.equal(a.at, '2026-11-28T10:00:00.000Z');
  assert.equal((await gpu419c(read, t0 + 4 * 60_000)).tempC, 58);
  assert.equal(reads, 1);
  await gpu419c(read, t0 + 5 * 60_000 + 1);
  assert.equal(reads, 2);
  clearReadingCaches();
  const bad = await gpu419c(async () => { throw new Error('timeout'); }, t0);
  assert.equal(bad.tempC, null);
  assert.match(bad.why ?? '', /did not answer: timeout/);
});

const ghStub = (runners: unknown, runs: unknown, seen: string[][] = []): Exec => async (_bin, args) => {
  seen.push(args);
  const out = args[1].includes('/runners') ? runners : runs;
  if (out instanceof Error) throw out;
  return JSON.stringify(out);
};

test('ci: runner online and busy, last run passed; cached two minutes', async () => {
  const seen: string[][] = [];
  const exec = ghStub({ runners: [{ name: 'edgexpert-419c', status: 'online', busy: true, labels: [{ name: 'self-hosted' }] }] },
    { workflow_runs: [{ name: 'CI', status: 'completed', conclusion: 'success', created_at: '2026-11-28T09:00:00Z', head_branch: 'main' }] }, seen);
  const t0 = Date.now();
  const c = await ciStatus(exec, t0);
  assert.deepEqual(c.runner, { name: 'edgexpert-419c', online: true, busy: true });
  assert.equal(c.lastRun?.conclusion, 'success');
  assert.equal(c.runnerWhy, null);
  assert.deepEqual(seen.map((a) => a[1]), ['repos/apurv2793/NexusHub-Claude/actions/runners', 'repos/apurv2793/NexusHub-Claude/actions/runs?per_page=1']);
  await ciStatus(exec, t0 + 60_000);
  assert.equal(seen.length, 2, 'second read within 2 minutes comes from the cache');
  await ciStatus(exec, t0 + 121_000);
  assert.equal(seen.length, 4);
});

test('ci: a failing gh shows "—" with the reason; each part on its own', async () => {
  const c = await ciStatus(ghStub(new Error('HTTP 403: Resource not accessible'), { workflow_runs: [] }));
  assert.equal(c.runner, null);
  assert.match(c.runnerWhy ?? '', /403/);
  assert.equal(c.lastRun, null);
  assert.match(c.runWhy ?? '', /No CI run/);
});

// ---- the real server (offline): readings route, Try through the machine's line, full chat, retire undo
const srv = testServer(3962);
let mac: Stub, quiet: Stub, cold: Stub;
before(async () => {
  mac = await openAiStub({ reply: 'side answer', ps: [{ name: 'stub-model', size_vram: 1e9 }] });
  quiet = await openAiStub({ reply: 'must not run', ps: [{ name: 'stub-model', size_vram: 1e9 }] });
  cold = await openAiStub({ reply: 'must not run' }); // stub-model not loaded, size unknown: the floor can't be checked
  await srv.start({ NEXUSHUB_QUIET: JSON.stringify({ 'ollama-419c': [['00:00', '12:00'], ['12:00', '24:00']] }) });
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: mac.origin })).status, 200);
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-419c', { baseUrl: quiet.origin })).status, 200);
});
after(async () => { await srv.stop(); mac.close(); quiet.close(); cold.close(); });

test('readings route: unknown GPU and CI show null with a reason (gh is never really called in tests)', async () => {
  const r = await call(srv.base, 'GET', '/api/v1/system/machines/readings');
  assert.equal(r.status, 200);
  assert.equal(r.body.gpu.tempC, null);
  assert.ok(r.body.gpu.why);
  assert.equal(r.body.ci.runner, null);
  assert.match(r.body.ci.runnerWhy, /gh/);
});

test('try: Send asks the model once through its machine line', async () => {
  const before = mac.calls();
  const r = await call(srv.base, 'POST', '/api/v1/models/try', { provider: 'ollama-macbook', model: 'stub-model', message: 'hi' });
  assert.equal(r.status, 200);
  assert.match(r.body.answer, /side answer/);
  assert.equal(mac.calls(), before + 1);
});

test('try: refused in quiet hours, before any call', async () => {
  const r = await call(srv.base, 'POST', '/api/v1/models/try', { provider: 'ollama-419c', model: 'stub-model', message: 'hi' });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /quiet hours/);
  assert.equal(quiet.calls(), 0);
});

test('try: refused when the 24 GB memory floor cannot be checked', async () => {
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: cold.origin })).status, 200);
  const r = await call(srv.base, 'POST', '/api/v1/models/try', { provider: 'ollama-macbook', model: 'stub-model', message: 'hi' });
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: mac.origin })).status, 200);
  assert.equal(r.status, 409);
  assert.match(r.body.error, /memory/);
  assert.equal(cold.calls(), 0);
});

test('open as full chat: a Single chat with that model carries the side question and answer', async () => {
  const W = '/api/v1/workspace';
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: 'Try Stub: hi', mode: 'single', slots: [{ role: 'AI', key: 'local:ollama-macbook/stub-model', label: 'Stub', kind: 'local' }] })).body.chat;
  assert.equal((await call(srv.base, 'POST', `${W}/chats/${c.id}/entries`, { q: 'hi' })).status, 201);
  assert.equal((await call(srv.base, 'PUT', `${W}/chats/${c.id}/entries/0/answers/0`, { state: 'done', text: 'side answer', by: 'model', machine: 'MacBook', ms: 1200, tokens: 3 })).status, 200);
  const got = (await call(srv.base, 'GET', `${W}/chats/${c.id}`)).body.chat;
  assert.equal(got.mode, 'single');
  assert.deepEqual([got.entries[0].q, got.entries[0].answers[0].state, got.entries[0].answers[0].text], ['hi', 'done', 'side answer']);
});

test('retire: still refused while a main; ↶ Undo (restore) brings a retired model back, nothing deleted', async () => {
  assert.equal((await call(srv.base, 'POST', `/api/v1/models/${encodeURIComponent('qwen3.8:27b')}/retire`)).status, 409);
  const id = encodeURIComponent('nomic-embed-text:latest');
  assert.equal((await call(srv.base, 'POST', `/api/v1/models/${id}/retire`)).status, 200);
  assert.equal((await call(srv.base, 'POST', `/api/v1/models/${id}/restore`)).status, 200);
  const m = (await call(srv.base, 'GET', '/api/v1/model-register')).body.models.find((x: any) => x.id === 'nomic-embed-text:latest');
  assert.ok(m && m.status !== 'retired');
});
