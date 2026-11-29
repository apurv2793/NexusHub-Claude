import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import { call, openAiStub, sleep, testServer, type Stub } from './helpers.ts';

// Owner, 30 Nov ("close both gaps"): a recipe that answers a product keeps answering with the version and the lessons that
// were examined and approved. A newer version or a new lesson waits for its exam (or try) and the owner's OK; a lesson that
// is switched off, removed or no longer backed by its rating stops at once. Stub models only.
const srv = testServer(3957);
let stub: Stub;
const ps = ['poolside/laguna-s-2.1', 'qwen3.8:27b', 'ornith-1.5:35b'].map((name) => ({ name, size_vram: 1e9 }));
const asked: string[] = [];
before(async () => {
  stub = await openAiStub({ ps, reply: (b) => { if (b.includes('You compare')) return '{"pass":true,"why":"w"}'; asked.push(b); return b.includes('VERSION-TWO') ? 'FROM V2' : b.includes('VERSION-ONE') ? 'FROM V1' : 'model answer'; } });
  await srv.start();
  for (const p of ['ollama-419c', 'ollama-macbook', 'lmstudio-macbook']) await call(srv.base, 'PUT', `/api/v1/providers/${p}`, { baseUrl: stub.origin, status: 'online' });
});
after(async () => { await srv.stop(); stub.close(); });
const P = '/api/v1/products/cineforge', SC = 'nexushub.screenplay', UC = `${P}/usecases/${SC}`;
const body = (title: string, role: string) => ({ title, stages: [{ id: 's', kind: 'ai', name: 'Only', ai: 'poolside/laguna-s-2.1', role, gets: 'q', handsOn: 'a', tools: [], timeLimitMin: 10, x: 0, y: 0 }], links: [], chatView: { turn: 'one answer', view: 'Stages', result: 'the answer', terminal: 'none' } });
const publish = async (id: string) => { await call(srv.base, 'POST', `/api/v1/recipes/${id}/rating`, { rating: 'good' }); const r = await call(srv.base, 'POST', `/api/v1/recipes/${id}/publish`); assert.equal(r.status, 200, r.text); };
const gate = async () => (await call(srv.base, 'GET', `${UC}/gate?recipeId=${rid}`)).body;
const tryIt = async () => { const r = await call(srv.base, 'POST', `${UC}/try`, { recipeId: rid, question: 'x' }); assert.equal(r.status, 200, r.text); return r.body.text as string; };
const approve = (x: object = {}) => call(srv.base, 'PUT', `${UC}/answerer`, { recipeId: rid, triedOk: true, confirm: true, ...x });
let rid = '', key = '';
async function ask(prompt: string) {
  key ||= (await call(srv.base, 'POST', `/api/v1/services/${SC}/keys`, { caller: 'av' })).body.apiKey;
  asked.length = 0;
  let r = await (await fetch(`${srv.base}/v1/services/${SC}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key }, body: JSON.stringify({ input: { prompt } }) })).json();
  for (let i = 0; i < 80 && (r.status === 'queued' || r.status === 'waiting' || r.status === 'running'); i++) { await sleep(100); r = await (await fetch(`${srv.base}${r.statusUrl ?? `/v1/services/${SC}/jobs/${r.requestId}`}`, { headers: { 'x-api-key': key } })).json(); }
  return { text: r.result?.text as string, id: r.requestId as string, prov: r.provenance, sent: asked.join('\n'), all: r };
}
const need = async () => (await call(srv.base, 'GET', '/api/v1/needs')).body.items.find((x: { key: string }) => x.key === `recipe_update:cineforge:${SC}`);

test('a newer version waits: the approved one keeps answering, live and queued, until it is tried and approved', async () => {
  rid = (await call(srv.base, 'POST', '/api/v1/recipes', body('Scene', 'VERSION-ONE'))).body.recipe.id;
  await publish(rid); await call(srv.base, 'POST', `${P}/recipes`, { recipeId: rid });
  await tryIt(); assert.equal((await approve()).status, 200);
  assert.equal((await ask('a')).text, 'FROM V1');
  assert.equal(await need(), undefined);
  const saved = await call(srv.base, 'PUT', `/api/v1/recipes/${rid}`, body('Scene', 'VERSION-TWO'));
  assert.ok(saved.status < 300, saved.text);
  assert.equal((await ask('b')).text, 'FROM V1', 'a draft changes nothing');
  await publish(rid);
  const b = await ask('c');
  assert.deepEqual([b.text, b.prov.answeredBy], ['FROM V1', 'recipe'], 'published, not approved: the approved version answers');
  assert.deepEqual((await gate()).waiting, { version: 'v2 · published', lessons: 0 });
  assert.match((await need()).title, /CineForge: Scene · v1 · published has a new version to examine/);
  const pipe = (await call(srv.base, 'GET', `${P}/pipeline`)).body.steps.find((s: { useCase?: string }) => s.useCase === SC);
  assert.equal(pipe.chips.length, 1);
  assert.equal((await approve()).status, 409, 'v1 was tried, v2 was not');
  assert.equal(await tryIt(), 'FROM V2');
  assert.equal((await approve({ mode: 'queued' })).status, 200);
  assert.equal((await ask('d')).text, 'FROM V2');
  assert.equal(await need(), undefined);
  await call(srv.base, 'PUT', `/api/v1/recipes/${rid}`, body('Scene', 'VERSION-THREE')); await publish(rid);
  const q = await ask('e');
  assert.equal(q.text, 'FROM V2', JSON.stringify(q.all));
  const g = (await call(srv.base, 'GET', `${P}/gallery`)).body.answers.find((x: { id: string }) => x.id === q.id);
  assert.equal(g.by, '⛓ v2 · published', 'and the Gallery says which version answered');
  await call(srv.base, 'PUT', `/api/v1/recipes/${rid}`, body('Scene', 'VERSION-TWO')); await publish(rid);
  await tryIt(); assert.equal((await approve()).status, 200);
});

test('switched off while its ticket waits: the use case’s model answers it, marked as a fallback', async () => {
  assert.equal((await approve({ mode: 'queued' })).status, 200);
  const plan = () => JSON.parse(fs.readFileSync(`${srv.db}.planner.json`, 'utf8'));
  const book = (bookings: unknown[]) => fs.writeFileSync(`${srv.db}.bookings.json`, JSON.stringify({ bookings }));
  book([{ id: 'b', provider: 'lmstudio-macbook', start: new Date(Date.now() - 60_000).toISOString(), end: new Date(Date.now() + 3600_000).toISOString(), what: 'busy' }]);
  const t = await (await fetch(`${srv.base}/v1/services/${SC}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key }, body: JSON.stringify({ input: { prompt: 'waits' } }) })).json();
  assert.equal(plan().tickets[t.requestId].status, 'waiting', 'its machine is booked');
  assert.equal((await call(srv.base, 'DELETE', `${UC}/answerer`)).status, 200);
  book([]);
  await call(srv.base, 'POST', `/api/v1/planner/jobs/${plan().jobs.find((j: { ticket?: string }) => j.ticket === t.requestId).id}/run-now`);
  let r = t; for (let i = 0; i < 60 && r.status !== 'ok' && r.status !== 'failed'; i++) { await sleep(100); r = await (await fetch(`${srv.base}/v1/services/${SC}/jobs/${t.requestId}`, { headers: { 'x-api-key': key } })).json(); }
  assert.deepEqual([r.status, r.result?.text, r.provenance?.usedFallback], ['ok', 'model answer', true], JSON.stringify(r));
  assert.match(r.provenance.reason, /switched off meanwhile/);
  await tryIt(); assert.equal((await approve()).status, 200);
});

const rate = (id: string, stars: number) => call(srv.base, 'PUT', `${P}/gallery/answer/${id}/rating`, { stars });
test('a new or edited lesson waits; off, removed or rated otherwise = it stops at once', async () => {
  const bad = (await ask('scene at noon')).id; await rate(bad, 1);
  assert.equal((await call(srv.base, 'POST', `${P}/gallery/answer/${bad}/teach`, { kind: 'avoid', reasons: ['facts'], lesson: 'LESSON-A' })).status, 201);
  assert.equal((await ask('f')).sent.includes('LESSON-A'), false, 'not approved yet');
  assert.deepEqual((await gate()).waiting, { version: null, lessons: 1 });
  assert.match((await need()).title, /has 1 new lesson to examine/);
  assert.equal((await approve()).status, 409, 'it was tried without this lesson');
  asked.length = 0; await tryIt(); assert.ok(asked.join().includes('LESSON-A'), 'the try carries it');
  assert.equal((await approve()).status, 200);
  assert.ok((await ask('g')).sent.includes('LESSON-A'));
  const ex = (await call(srv.base, 'GET', `${P}/teach`)).body.useCases[0].examples[0].id, E = `${P}/examples/${ex}`;
  await call(srv.base, 'PATCH', E, { lesson: 'LESSON-B' });
  const edited = (await ask('h')).sent;
  assert.deepEqual([edited.includes('LESSON-A'), edited.includes('LESSON-B')], [false, false], 'the old wording stops, the new one waits');
  await tryIt(); await approve(); assert.ok((await ask('i')).sent.includes('LESSON-B'));
  await call(srv.base, 'PATCH', E, { lessonOn: false }); assert.equal((await ask('j')).sent.includes('LESSON-B'), false, 'off: at once');
  await call(srv.base, 'PATCH', E, { lessonOn: true }); assert.ok((await ask('k')).sent.includes('LESSON-B'), 'on again: it was approved');
  await rate(bad, 5); assert.equal((await ask('l')).sent.includes('LESSON-B'), false, 'rated otherwise: at once');
  await rate(bad, 1); await call(srv.base, 'DELETE', E); assert.equal((await ask('m')).sent.includes('LESSON-B'), false, 'removed: at once');
  assert.equal(await need(), undefined, 'a lesson gone is not something to examine');
});

test('an approval without its version is not trusted: the model answers', async () => {
  const file = `${srv.db}.product-setup.json`, s = JSON.parse(fs.readFileSync(file, 'utf8')), a = s.products.cineforge.answers[SC], keep = JSON.stringify(s);
  delete a.body; delete a.version; a.mode = 'live'; fs.writeFileSync(file, JSON.stringify(s));
  const r = await ask('n');
  assert.equal(r.text, 'model answer');
  assert.match(r.prov.reason, /approve it again/);
  fs.writeFileSync(file, keep);
});

test('exams: one version and one set of lessons throughout; a score of another version or other lessons opens no gate', async () => {
  const M = '/api/v1/products/manifold', MU = `${M}/usecases/manifold.supervisor`, t = { title: 'Checker' };
  const r = (await call(srv.base, 'POST', '/api/v1/recipes', body('Checker', 'VERSION-ONE'))).body.recipe; await publish(r.id);
  await call(srv.base, 'POST', `${M}/recipes`, { recipeId: r.id });
  const run = async (target: unknown) => { const x = await call(srv.base, 'POST', '/api/v1/exams/manifold.supervisor/runs', { target }); for (let i = 0; i < 200; i++) { const y = (await call(srv.base, 'GET', `/api/v1/exams/runs/${x.body.runId}`)).body.run; if (y.status !== 'running' && y.status !== 'queued') return y; await sleep(50); } throw new Error('slow'); };
  const main = (await call(srv.base, 'GET', '/api/v1/deployments')).body.deployments['manifold.supervisor'].primary;
  await run({ kind: 'model', provider: main.provider, model: main.model });
  const one = await run({ kind: 'recipe', recipeId: r.id });
  assert.equal(one.target.title, 'Checker · v1 · published'); assert.ok(one.lessons);
  const put = () => call(srv.base, 'PUT', `${MU}/answerer`, { recipeId: r.id, confirm: true });
  assert.equal((await call(srv.base, 'GET', `${MU}/gate?recipeId=${r.id}`)).body.recipe.runId, one.id);
  await call(srv.base, 'PUT', `/api/v1/recipes/${r.id}`, body(t.title, 'VERSION-TWO')); await publish(r.id);
  assert.equal((await call(srv.base, 'GET', `${MU}/gate?recipeId=${r.id}`)).body.recipe, null, 'v1’s score is not v2’s');
  const no = await put(); assert.equal(no.status, 409); assert.match(no.body.error, /\(v2 · published, with its lessons as they are now\) first/);
  const two = await run({ kind: 'recipe', recipeId: r.id });
  assert.equal(two.target.title, 'Checker · v2 · published');
  assert.equal((await call(srv.base, 'GET', `${MU}/gate?recipeId=${r.id}`)).body.recipe.runId, two.id);
});
