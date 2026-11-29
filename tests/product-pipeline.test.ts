import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, openAiStub, testServer, type Stub } from './helpers.ts';

// Product extras step 6 (owner-approved design 29 Nov, §4 W2): a product's Pipeline — its use cases as NexusHub's
// steps (a recipe's stages as chips with today's runs), and your own steps around them. Stub models only.
const srv = testServer(3949);
let stub: Stub;
const P = '/api/v1/products';
before(async () => {
  stub = await openAiStub({ ps: [{ name: 'poolside/laguna-s-2.1', size_vram: 1e9 }], reply: (b) => (b.includes('[Recipe · Polish') ? 'POLISHED' : 'a draft') });
  await srv.start();
  for (const p of ['ollama-419c', 'ollama-macbook', 'lmstudio-macbook']) await call(srv.base, 'PUT', `/api/v1/providers/${p}`, { baseUrl: stub.origin });
});
after(async () => { await srv.stop(); stub.close(); });
const stage = (id: string, name: string) => ({ id, kind: 'ai', name, ai: 'poolside/laguna-s-2.1', role: name, gets: 'the question', handsOn: 'an answer', tools: [], timeLimitMin: 10, x: 0, y: 0 });
type Step = { id: string; kind: string; useCase?: string; chips?: Array<{ name: string; runs: number; failed: number; p50Ms: number | null }> | null; today?: { calls: number } };
const pipe = async (id = 'cineforge') => (await call(srv.base, 'GET', `${P}/${id}/pipeline`)).body.steps as Step[];

test('a one-model use case is one step; a recipe use case shows its stages as chips with today\'s runs', async () => {
  const sc = (await pipe()).find((s) => s.useCase === 'nexushub.screenplay')!;
  assert.equal(sc.kind, 'nexushub');
  assert.equal(sc.chips, null, 'one model: no chips');
  const r = (await call(srv.base, 'POST', '/api/v1/recipes', { title: 'Scene panel', stages: [stage('d', 'Draft'), stage('p', 'Polish')], links: [{ from: 'd', to: 'p', kind: 'hands on' }], chatView: { turn: 'one answer', view: 'Stages', result: 'the answer', terminal: 'none' } })).body.recipe;
  await call(srv.base, 'POST', `/api/v1/recipes/${r.id}/rating`, { rating: 'good' });
  assert.equal((await call(srv.base, 'POST', `/api/v1/recipes/${r.id}/publish`)).status, 200);
  assert.equal((await call(srv.base, 'POST', `${P}/cineforge/recipes`, { recipeId: r.id })).status, 200);
  assert.equal((await call(srv.base, 'POST', `${P}/cineforge/usecases/nexushub.screenplay/try`, { recipeId: r.id, question: 'A sample' })).status, 200);
  const on = await call(srv.base, 'PUT', `${P}/cineforge/usecases/nexushub.screenplay/answerer`, { recipeId: r.id, triedOk: true, confirm: true });
  assert.equal(on.status, 200, on.text);
  const before = (await pipe()).find((s) => s.useCase === 'nexushub.screenplay')!;
  assert.deepEqual(before.chips!.map((c) => [c.name, c.runs, c.p50Ms]), [['Draft', 1, before.chips![0].p50Ms], ['Polish', 1, before.chips![1].p50Ms]], 'the try counts as a run');
  const k = await call(srv.base, 'POST', '/api/v1/services/nexushub.screenplay/keys', { caller: 'pipe-test' });
  const a = await fetch(`${srv.base}/v1/services/nexushub.screenplay`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': k.body.apiKey }, body: JSON.stringify({ input: { prompt: 'SECRET-Q' } }) });
  assert.equal(a.status, 200, await a.text());
  const now = (await pipe()).find((s) => s.useCase === 'nexushub.screenplay')!;
  assert.deepEqual(now.chips!.map((c) => [c.name, c.runs, c.failed, typeof c.p50Ms]), [['Draft', 2, 0, 'number'], ['Polish', 2, 0, 'number']]);
  const runs = await call(srv.base, 'GET', `${P}/cineforge/pipeline/runs?useCase=nexushub.screenplay&stage=p`);
  assert.deepEqual(runs.body.runs.map((x: { via: string }) => x.via), ['live', 'try']);
  assert.equal(runs.text.includes('SECRET-Q') || runs.text.includes('POLISHED'), false, 'never the text');
  assert.equal((await call(srv.base, 'GET', `${P}/cineforge/pipeline/runs?useCase=manifold.supervisor`)).status, 404, 'not its use case');
});

test('your own steps: add, order, remove; checked; paused products are read-only; each change is a decision', async () => {
  const ids = (await pipe()).map((s) => s.id);
  const order = ['own:Idea', ...ids, 'own:Edit'];
  const put = await call(srv.base, 'PUT', `${P}/cineforge/pipeline`, { order });
  assert.equal(put.status, 200, put.text);
  assert.deepEqual((await pipe()).map((s) => s.id), order);
  assert.equal((await call(srv.base, 'PUT', `${P}/cineforge/pipeline`, { order: [...order.slice(1), 'own:Idea'] })).status, 200);
  assert.deepEqual((await pipe()).map((s) => s.id).at(-1), 'own:Idea');
  assert.equal((await call(srv.base, 'PUT', `${P}/cineforge/pipeline`, { order: ['uc:manifold.supervisor'] })).status, 400, 'another product\'s use case');
  assert.equal((await call(srv.base, 'PUT', `${P}/cineforge/pipeline`, { order: ['own:x', 'own:x'] })).status, 400);
  assert.equal((await call(srv.base, 'PUT', `${P}/cineforge/pipeline`, { order: [`own:${'x'.repeat(41)}`] })).status, 400);
  // A use case missing from a saved order still shows, at the end.
  assert.equal((await call(srv.base, 'PUT', `${P}/cineforge/pipeline`, { order: ['own:Shoot'] })).status, 200);
  const after = await pipe();
  assert.equal(after[0].id, 'own:Shoot');
  assert.equal(after.length, ids.length + 1);
  assert.equal((await call(srv.base, 'PUT', `${P}/greyspace/pipeline`, { order: ['own:Idea'] })).status, 409, 'paused');
  const h = (await call(srv.base, 'GET', `${P}/cineforge/history`)).body.decisions.map((d: { what: string }) => d.what);
  assert.match(h[0], /Pipeline: 1 own step \(was 2\)/);
});
