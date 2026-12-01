import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { readTimings, windowStats } from '../server/services/liveMetrics.ts';
import { call, openAiStub, testServer, type Stub, projectFolder } from './helpers.ts';

// Owner, 29 Nov: History and the call numbers say only what NexusHub knows. Who = "admin access" (one token), one call
// is one call even when a recipe fails first, waiting for a planner slot is not answer time, and plan approvals and
// rules changes are in History. Stub models only.
const srv = testServer(3951);
let stub: Stub, gateSays = 'yes';
const P = '/api/v1/products', UC = `${P}/cineforge/usecases/nexushub.screenplay`;
const DIR = () => path.dirname(srv.db);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
before(async () => {
  stub = await openAiStub({ ps: [{ name: 'poolside/laguna-s-2.1', size_vram: 1e9 }], reply: (b) => (b.includes('Decide by this rule') ? gateSays : 'an answer') });
  await srv.start();
  for (const p of ['ollama-419c', 'ollama-macbook', 'lmstudio-macbook']) await call(srv.base, 'PUT', `/api/v1/providers/${p}`, { baseUrl: stub.origin });
});
after(async () => { await srv.stop(); stub.close(); });
const history = async (id = 'cineforge') => (await call(srv.base, 'GET', `${P}/${id}/history`)).body;
const rows = () => fs.readFileSync(path.join(DIR(), 'service-timings.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const stage = (id: string, name: string, x: Record<string, unknown> = {}) => ({ id, kind: 'ai', name, ai: 'poolside/laguna-s-2.1', role: name, gets: 'the question', handsOn: 'an answer', tools: [], timeLimitMin: 10, x: 0, y: 0, ...x });
let rid = '', key = '';
const ask = () => fetch(`${srv.base}/v1/services/nexushub.screenplay`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key }, body: JSON.stringify({ input: { prompt: 'a scene' } }) });

test('old entries that said "you" without knowing show as not verified', async () => {
  fs.appendFileSync(`${srv.db}.product-history.jsonl`, `${JSON.stringify({ at: new Date().toISOString(), product: 'sideshow', what: 'old', why: null, by: 'you' })}\n`);
  assert.equal((await history('sideshow')).decisions[0].by, 'not verified');
});

test('a recipe that fails and the model that then answers are ONE answered call, in History, Pipeline and Live metrics', async () => {
  const r = (await call(srv.base, 'POST', '/api/v1/recipes', { title: 'Gated', stages: [stage('g', 'Gate', { kind: 'decision', rule: 'Good?' }), stage('p', 'Polish')], links: [{ from: 'g', to: 'p', kind: 'yes' }], chatView: { turn: 'one answer', view: 'Stages', result: 'the answer', terminal: 'none' } })).body.recipe;
  rid = r.id;
  await call(srv.base, 'POST', `/api/v1/recipes/${rid}/rating`, { rating: 'good' });
  assert.equal((await call(srv.base, 'POST', `/api/v1/recipes/${rid}/publish`)).status, 200);
  await call(srv.base, 'POST', `${P}/cineforge/recipes`, { recipeId: rid });
  const t = await call(srv.base, 'POST', `${UC}/try`, { recipeId: rid, question: 'sample' });
  assert.equal(t.status, 200, t.text);
  assert.equal((await call(srv.base, 'PUT', `${UC}/answerer`, { recipeId: rid, triedOk: true, confirm: true })).status, 200);
  const why = (await history()).decisions[0].why;
  assert.match(why, /^no exam: tried \d{4}-.* and confirmed$/, 'names the recorded try');
  key = (await call(srv.base, 'POST', '/api/v1/services/nexushub.screenplay/keys', { caller: 't' })).body.apiKey;
  gateSays = 'perhaps';
  assert.equal((await ask()).status, 200);
  await sleep(300);
  const [miss, ok] = rows().slice(-2);
  assert.deepEqual([miss.attempt, miss.outcome, ok.outcome, typeof ok.beforeMs], [true, 'error', 'ok', 'number']);
  const day = (await history()).callDays[0];
  assert.deepEqual([day.calls, day.errors, day.byRecipe], [1, 0, 0]);
  assert.equal(day.p50Ms, ok.latencyMs + ok.beforeMs, 'the product waited for both');
  const step = (await call(srv.base, 'GET', `${P}/cineforge/pipeline`)).body.steps.find((s: { useCase?: string }) => s.useCase === 'nexushub.screenplay');
  assert.deepEqual([step.today.calls, step.today.errors], [1, 0]);
  const w = windowStats(readTimings(new Date(Date.now() - 60_000).toISOString(), DIR()));
  assert.deepEqual([w.calls, w.failures], [1, {}]);
});

test('a bad schema is refused before the recipe runs (no try, no lost call)', async () => {
  const n = rows().length;
  const bad = await fetch(`${srv.base}/v1/services/nexushub.screenplay`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key }, body: JSON.stringify({ input: { prompt: 'x' }, options: { schema: 'nope' } }) });
  assert.equal(bad.status, 400);
  await sleep(200);
  assert.equal(rows().length, n);
});

test('a queued answer logs its answer time and its wait apart; a queued line is no failure in Live metrics', async () => {
  gateSays = 'yes';
  assert.equal((await call(srv.base, 'PUT', `${UC}/answerer`, { recipeId: rid, mode: 'queued', triedOk: true, confirm: true })).status, 200);
  const t = await (await ask()).json();
  for (let i = 0; i < 60; i++) { const s = await (await fetch(`${srv.base}${t.statusUrl}`, { headers: { 'x-api-key': key } })).json(); if (s.status === 'ok' || s.status === 'failed') break; await sleep(100); }
  await sleep(300);
  const last = rows().at(-1);
  assert.deepEqual([last.outcome, last.provider, typeof last.waitMs], ['ok', 'recipe', 'number']);
  const now = new Date().toISOString(), dir = fs.mkdtempSync(path.join(DIR(), 'm-'));
  fs.writeFileSync(path.join(dir, 'service-timings.jsonl'), [{ outcome: 'queued', latencyMs: 0 }, { outcome: 'ok', latencyMs: 20_000, waitMs: 3_600_000 }].map((x) => JSON.stringify({ at: now, service: 's', model: 'm', provider: 'p', ...x })).join('\n'));
  assert.deepEqual(windowStats(readTimings(new Date(Date.now() - 60_000).toISOString(), dir)), { calls: 1, ok: 1, failures: {}, p50Ms: 20_000, p95Ms: 20_000 });
  // The model standing in for a queued recipe: its real machine and its own time.
  gateSays = 'perhaps';
  const t2 = await (await ask()).json();
  for (let i = 0; i < 60; i++) { const s = await (await fetch(`${srv.base}${t2.statusUrl}`, { headers: { 'x-api-key': key } })).json(); if (s.status === 'ok' || s.status === 'failed') break; await sleep(100); }
  await sleep(300);
  const fb = rows().at(-1);
  assert.equal(fb.outcome, 'ok');
  assert.notEqual(fb.provider, 'model', 'a real machine, not a made-up one');
  assert.equal(typeof fb.beforeMs, 'number');
});

test('plan approvals and project rules are in the product\'s History', async () => {
  const j = await call(srv.base, 'POST', '/api/v1/planner/jobs', { kind: 'recipe', name: 'Nightly scenes', recipe: { recipeId: rid, question: 'q' }, pattern: { every: 'day', at: '20:30' } });
  assert.ok(j.status >= 200 && j.status < 300, j.text);
  const a = await call(srv.base, 'POST', '/api/v1/planner/days/tomorrow/approve', { jobIds: [j.body.job.id] });
  assert.ok(a.status >= 200 && a.status < 300, a.text);
  assert.equal((await history()).decisions[0].what, 'Plan approved for tomorrow: Nightly scenes');
  assert.ok(!(await history('manifold')).decisions.some((d: { what: string }) => /Nightly/.test(d.what)));
  const p = await call(srv.base, 'POST', '/api/v1/workspace/projects', { name: 'Trailer', goal: 'A trailer', product: 'CineForge', folder: projectFolder(), rules: ['No logos'] });
  assert.equal(p.status, 201, p.text);
  assert.equal((await history()).decisions[0].what, 'Project Trailer: created with 1 rule');
  assert.equal((await call(srv.base, 'PATCH', `/api/v1/workspace/projects/${p.body.project.id}`, { staysInside: true })).status, 200);
  assert.equal((await history()).decisions[0].what, 'Project Trailer: rule on, stays inside NexusHub');
});
