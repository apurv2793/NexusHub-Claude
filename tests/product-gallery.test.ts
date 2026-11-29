import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, openAiStub, testServer, type Stub } from './helpers.ts';

// Product extras step 7 (owner-approved design 29 Nov, §4 W3): a product's Gallery — the answers NexusHub gave it (only
// those its services keep under their data rule) and its finished work (sent with its own key), both rated ★ by you;
// ratings of recipe answers count in that recipe's track record. Stub models only.
const srv = testServer(3950);
let stub: Stub;
const P = '/api/v1/products';
before(async () => {
  stub = await openAiStub({ ps: [{ name: 'poolside/laguna-s-2.1', size_vram: 1e9 }], reply: (b) => (b.includes('[Recipe · Polish') ? 'POLISHED SCENE' : 'a draft') });
  await srv.start();
  for (const p of ['ollama-419c', 'ollama-macbook', 'lmstudio-macbook']) await call(srv.base, 'PUT', `/api/v1/providers/${p}`, { baseUrl: stub.origin });
});
after(async () => { await srv.stop(); stub.close(); });
const stage = (id: string, name: string) => ({ id, kind: 'ai', name, ai: 'poolside/laguna-s-2.1', role: name, gets: 'the question', handsOn: 'an answer', tools: [], timeLimitMin: 10, x: 0, y: 0 });
const gallery = async (id = 'cineforge') => (await call(srv.base, 'GET', `${P}/${id}/gallery`)).body;
let key = '', rid = '';

test('kept answers show in the Gallery; your ★ is stored and counts in the recipe track record', async () => {
  const r = (await call(srv.base, 'POST', '/api/v1/recipes', { title: 'Scene panel', stages: [stage('d', 'Draft'), stage('p', 'Polish')], links: [{ from: 'd', to: 'p', kind: 'hands on' }], chatView: { turn: 'one answer', view: 'Stages', result: 'the answer', terminal: 'none' } })).body.recipe;
  rid = r.id;
  await call(srv.base, 'POST', `/api/v1/recipes/${rid}/rating`, { rating: 'good' });
  assert.equal((await call(srv.base, 'POST', `/api/v1/recipes/${rid}/publish`)).status, 200);
  assert.equal((await call(srv.base, 'POST', `${P}/cineforge/recipes`, { recipeId: rid })).status, 200);
  assert.equal((await call(srv.base, 'POST', `${P}/cineforge/usecases/nexushub.screenplay/try`, { recipeId: rid, question: 'sample' })).status, 200);
  assert.equal((await call(srv.base, 'PUT', `${P}/cineforge/usecases/nexushub.screenplay/answerer`, { recipeId: rid, triedOk: true, confirm: true })).status, 200);
  key = (await call(srv.base, 'POST', '/api/v1/services/nexushub.screenplay/keys', { caller: 'cineforge-app' })).body.apiKey;
  const a = await fetch(`${srv.base}/v1/services/nexushub.screenplay`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key }, body: JSON.stringify({ input: { prompt: 'A scene at dawn' } }) });
  const ans = await a.json();
  assert.equal(a.status, 200, JSON.stringify(ans));
  const g = await gallery();
  assert.equal(g.answers.length, 1);
  assert.deepEqual({ id: g.answers[0].id, by: g.answers[0].by, answeredBy: g.answers[0].answeredBy, q: g.answers[0].question, a: g.answers[0].answer, stars: g.answers[0].stars },
    { id: ans.requestId, by: '⛓ v1 · published', answeredBy: 'recipe', q: 'A scene at dawn', a: 'POLISHED SCENE', stars: null });
  assert.equal((await gallery('manifold')).answers.length, 0, 'not another product\'s');
  assert.equal((await call(srv.base, 'PUT', `${P}/cineforge/gallery/answer/${ans.requestId}/rating`, { stars: 6 })).status, 400);
  assert.equal((await call(srv.base, 'PUT', `${P}/manifold/gallery/answer/${ans.requestId}/rating`, { stars: 4 })).status, 404, 'rated only under its own product');
  assert.equal((await call(srv.base, 'PUT', `${P}/cineforge/gallery/answer/${ans.requestId}/rating`, { stars: 2 })).status, 200);
  assert.equal((await call(srv.base, 'PUT', `${P}/cineforge/gallery/answer/${ans.requestId}/rating`, { stars: 4 })).status, 200);
  assert.equal((await gallery()).answers[0].stars, 4, 'the newest rating wins');
  const track = (await call(srv.base, 'GET', `/api/v1/workspace/recipes/${rid}/track`)).body.runs.filter((x: { mode: string }) => x.mode === 'product call');
  assert.deepEqual(track.map((x: { rating: number; version: string; thread: string }) => [x.rating, x.version, x.thread]), [[4, 'v1', 'cineforge · Gallery']]);
});

test('finished work: sent with one of the product\'s own keys, checked, rated, removed to the Trash', async () => {
  const send = (k: string, body: unknown, id = 'cineforge') => fetch(`${srv.base}/v1/products/${id}/work`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': k }, body: JSON.stringify(body) });
  assert.equal((await send('nope', { title: 'x', text: 'y' })).status, 401);
  const other = (await call(srv.base, 'POST', '/api/v1/services/manifold.supervisor/keys', { caller: 'manifold' })).body.apiKey;
  assert.equal((await send(other, { title: 'x', text: 'y' })).status, 401, 'another product\'s key');
  assert.equal((await send(key, { text: 'no title' })).status, 400);
  assert.equal((await send(key, { title: 'Bad link', url: 'javascript:alert(1)' })).status, 400);
  assert.equal((await send(key, { title: 'Nothing' })).status, 400);
  const ok = await send(key, { title: 'Dawn scene, final cut', url: 'https://example.com/v/1', text: 'Final cut notes', ref: 'req-1' });
  const w = await ok.json();
  assert.equal(ok.status, 201, JSON.stringify(w));
  const g = await gallery();
  assert.deepEqual({ ...g.work[0], at: undefined }, { id: w.id, at: undefined, caller: 'cineforge-app', service: 'nexushub.screenplay', title: 'Dawn scene, final cut', text: 'Final cut notes', url: 'https://example.com/v/1', ref: 'req-1', stars: null });
  assert.equal((await call(srv.base, 'PUT', `${P}/cineforge/gallery/work/${w.id}/rating`, { stars: 5 })).status, 200);
  assert.equal((await gallery()).work[0].stars, 5);
  assert.equal((await call(srv.base, 'DELETE', `${P}/cineforge/gallery/work/${w.id}`)).status, 200);
  assert.equal((await gallery()).work.length, 0);
  assert.equal((await call(srv.base, 'DELETE', `${P}/cineforge/gallery/work/${w.id}`)).status, 404);
});

test('Manifold\'s answers stay hidden (server-side), and verified answers show no end date', async () => {
  const mk = (await call(srv.base, 'POST', '/api/v1/services/manifold.supervisor/keys', { caller: 'manifold' })).body.apiKey;
  const r = await fetch(`${srv.base}/v1/services/manifold.supervisor`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': mk }, body: JSON.stringify({ input: { prompt: 'MANIFOLD-SECRET' } }) });
  const body = await r.json();
  assert.equal(r.status, 200, JSON.stringify(body));
  const g = await call(srv.base, 'GET', `${P}/manifold/gallery`);
  assert.deepEqual([g.body.answers, g.body.answersHidden], [[], true]);
  assert.equal(g.text.includes('MANIFOLD-SECRET'), false);
  assert.equal((await call(srv.base, 'PUT', `${P}/manifold/gallery/answer/${body.requestId}/rating`, { stars: 3 })).status, 404, 'a real kept Manifold call, still not rateable here');
  assert.equal((await gallery()).answers[0].expiresAt, null, 'CineForge screenplay calls are kept indefinitely (owner, 25 Oct): no end date shown');
  const sk = (await call(srv.base, 'POST', '/api/v1/services/sideshow.unity_code/keys', { caller: 'sideshow' })).body.apiKey;
  const post = (p: string, b: unknown) => fetch(`${srv.base}/v1/services/sideshow.unity_code${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': sk }, body: JSON.stringify(b) });
  const side = await (await post('', { input: { prompt: 'a script' } })).json();
  const one = async () => (await gallery('sideshow')).answers.find((x: { id: string }) => x.id === side.requestId);
  assert.ok((await one())?.expiresAt, `an unverified 90-day answer shows its end date: ${JSON.stringify(side)}`);
  assert.equal((await post('/feedback', { requestId: side.requestId, level: 'VERIFIED' })).status, 200);
  assert.equal((await one()).expiresAt, null, 'verified: kept');
});
