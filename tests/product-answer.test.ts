import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import { call, openAiStub, testServer, type Stub } from './helpers.ts';

// Product extras step 2 (owner-approved design 29 Nov, §2.1): a recipe answers one of a product's use cases, live,
// after its exam (or a try when the use case has none); when it fails or runs late, the use case's model answers and
// the reply says so. Stub models only; nothing real is reached.
const srv = testServer(3945);
let stub: Stub;
let gateSays = 'yes'; // a Gate stage's answer: "yes" lets a try finish; anything else stops the recipe
const P = '/api/v1/products';
before(async () => {
  stub = await openAiStub({
    ps: [{ name: 'qwen3.8:27b', size_vram: 1e9 }, { name: 'ornith-1.5:35b', size_vram: 1e9 }, { name: 'poolside/laguna-s-2.1', size_vram: 1e9 }],
    reply: (b) => (b.includes('Decide by this rule') ? gateSays : b.includes('[Recipe · Polish') ? 'POLISHED ANSWER' : b.includes('[Recipe · Draft') ? 'a rough draft' : 'model answer'),
  });
  await srv.start();
  for (const p of ['ollama-419c', 'ollama-macbook', 'lmstudio-macbook']) await call(srv.base, 'PUT', `/api/v1/providers/${p}`, { baseUrl: stub.origin });
});
after(async () => { await srv.stop(); stub.close(); });

const stage = (id: string, name: string, x: Record<string, unknown> = {}) => ({ id, kind: 'ai', name, ai: 'qwen3.8:27b', role: name, gets: 'the question', handsOn: 'an answer', tools: [], timeLimitMin: 10, x: 0, y: 0, ...x });
async function published(title: string, stages: unknown[], links: unknown[], product: string) {
  const r = (await call(srv.base, 'POST', '/api/v1/recipes', { title, stages, links, chatView: { turn: 'one answer', view: 'Stages', result: 'the answer', terminal: 'none' } })).body.recipe;
  await call(srv.base, 'POST', `/api/v1/recipes/${r.id}/rating`, { rating: 'good' });
  const pub = await call(srv.base, 'POST', `/api/v1/recipes/${r.id}/publish`);
  assert.equal(pub.status, 200, pub.text);
  assert.equal((await call(srv.base, 'POST', `${P}/${product}/recipes`, { recipeId: r.id })).status, 200);
  return r.id as string;
}
async function ask(service: string, prompt: string) {
  const k = await call(srv.base, 'POST', `/api/v1/services/${service}/keys`, { caller: 'test' });
  const r = await fetch(`${srv.base}/v1/services/${service}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': k.body.apiKey }, body: JSON.stringify({ input: { prompt } }) });
  return { status: r.status, body: await r.json() };
}
const UC = `${P}/cineforge/usecases/nexushub.screenplay`;
const tryIt = async (rid: string) => { const t = await call(srv.base, 'POST', `${UC}/try`, { recipeId: rid, question: 'A sample' }); assert.equal(t.status, 200, t.text); };

test('no exam for the use case: try once, then confirm; the product call is answered by the recipe', async () => {
  const rid = await published('Screenplay panel', [stage('d', 'Draft'), stage('p', 'Polish')], [{ from: 'd', to: 'p', kind: 'hands on' }], 'cineforge');
  const g = await call(srv.base, 'GET', `${UC}/gate?recipeId=${rid}`);
  assert.equal(g.status, 200, g.text);
  assert.equal(g.body.exam, null);
  assert.equal(g.body.problem, null);
  assert.equal((await call(srv.base, 'PUT', `${UC}/answerer`, { recipeId: rid, confirm: true })).status, 409, 'not before a try');
  assert.equal((await call(srv.base, 'PUT', `${UC}/answerer`, { recipeId: rid, triedOk: true, confirm: true })).status, 409, 'saying it was tried is not a try');
  const t = await call(srv.base, 'POST', `${UC}/try`, { recipeId: rid, question: 'Write scene 1' });
  assert.equal(t.status, 200, t.text);
  assert.equal(t.body.text, 'POLISHED ANSWER');
  const on = await call(srv.base, 'PUT', `${UC}/answerer`, { recipeId: rid, triedOk: true, confirm: true, limitSec: 60 });
  assert.equal(on.status, 200, on.text);
  const r = await ask('nexushub.screenplay', 'Write scene 2');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.result.text, 'POLISHED ANSWER');
  assert.equal(r.body.provenance.answeredBy, 'recipe');
  assert.match(r.body.provenance.model, /Screenplay panel/);
  assert.deepEqual(r.body.provenance.stages.map((s: { stage: string }) => s.stage), ['Draft', 'Polish']);
  assert.equal((await call(srv.base, 'GET', P)).body.products.find((p: { id: string }) => p.id === 'cineforge').settings.answers['nexushub.screenplay'].recipeId, rid);
});

test('a recipe that cannot finish: the model answers, marked as a fallback with the reason', async () => {
  const rid = await published('Gated panel', [stage('g', 'Gate', { kind: 'decision', rule: 'Is it good?' }), stage('p', 'Polish')], [{ from: 'g', to: 'p', kind: 'yes' }], 'cineforge');
  gateSays = 'perhaps';
  assert.equal((await call(srv.base, 'POST', `${UC}/try`, { recipeId: rid, question: 'A sample' })).status, 502);
  assert.equal((await call(srv.base, 'PUT', `${UC}/answerer`, { recipeId: rid, triedOk: true, confirm: true })).status, 409, 'a try that failed does not count');
  gateSays = 'yes';
  await tryIt(rid);
  assert.equal((await call(srv.base, 'PUT', `${UC}/answerer`, { recipeId: rid, triedOk: true, confirm: true })).status, 200);
  gateSays = 'perhaps';
  const r = await ask('nexushub.screenplay', 'Write scene 3');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.result.text, 'model answer');
  assert.equal(r.body.provenance.usedFallback, true);
  assert.match(r.body.provenance.reason, /Gated panel .* did not answer .*"yes" or "no"/);
  assert.equal((await call(srv.base, 'DELETE', `${UC}/answerer`)).status, 200);
  const back = await ask('nexushub.screenplay', 'Write scene 4');
  assert.equal(back.body.provenance.usedFallback, false, 'switched back: the model answers as before');
});

test('guards: not linked, not this product, a Claude stage, and an exam that was not run', async () => {
  const rid = await published('Claude panel', [stage('c', 'Think', { ai: 'cloud:claude' })], [], 'manifold');
  const g = await call(srv.base, 'GET', `${P}/manifold/usecases/manifold.supervisor/gate?recipeId=${rid}`);
  assert.match(g.body.problem, /Think uses Claude, which answers only in your own chats/);
  assert.equal((await call(srv.base, 'GET', `${P}/cineforge/usecases/manifold.supervisor/gate?recipeId=${rid}`)).status, 404, 'not a CineForge use case');
  const local = await published('Local checker', [stage('l', 'Check')], [], 'manifold');
  const e = await call(srv.base, 'PUT', `${P}/manifold/usecases/manifold.supervisor/answerer`, { recipeId: local, confirm: true });
  assert.equal(e.status, 409);
  assert.match(e.body.error, /Run the .* exam on Local checker \(v1 · published.*\) first/);
  const other = await published('Other', [stage('o', 'Only')], [], 'ashbound');
  assert.match((await call(srv.base, 'PUT', `${UC}/answerer`, { recipeId: other, triedOk: true, confirm: true })).body.error, /Link the recipe to CineForge first/);
});

test('with an exam: the recipe sits it, the model sits it, and the switch follows the scores', async () => {
  const rid = await published('Exam checker', [stage('x', 'Check')], [], 'manifold');
  const run = async (target: Record<string, unknown>) => {
    const r = await call(srv.base, 'POST', '/api/v1/exams/manifold.supervisor/runs', { target });
    assert.ok(r.status >= 200 && r.status < 300, r.text);
    for (let i = 0; i < 100; i++) {
      const s = (await call(srv.base, 'GET', `/api/v1/exams/runs/${r.body.runId}`)).body.run;
      if (s.status !== 'queued' && s.status !== 'running') return s;
      await new Promise((ok) => setTimeout(ok, 150));
    }
    throw new Error('exam did not finish');
  };
  const rec = await run({ kind: 'recipe', recipeId: rid });
  assert.match(rec.label, /⛓ Exam checker/);
  assert.ok(rec.cases.length > 0 && rec.cases.every((c: { error?: string }) => !c.error), JSON.stringify(rec.cases[0]));
  await run({ kind: 'model', provider: 'ollama-419c', model: 'qwen3.8:27b' });
  const g = (await call(srv.base, 'GET', `${P}/manifold/usecases/manifold.supervisor/gate?recipeId=${rid}`)).body;
  assert.ok(g.exam && g.recipe && g.model, JSON.stringify(g));
  const on = await call(srv.base, 'PUT', `${P}/manifold/usecases/manifold.supervisor/answerer`, { recipeId: rid, confirm: true });
  if (g.recipe.value >= g.model.value) assert.equal(on.status, 200, on.text);
  else assert.match(on.body.error, /must score at least as well/);
});

// ---- Step 4 (§2.1 queued): a ticket now; the planner runs the recipe in the next free window (the Mac's LM Studio
// lane here: no quiet hours, so the test doesn't depend on the clock).
const mac = (id: string, name: string, x: Record<string, unknown> = {}) => stage(id, name, { ai: 'poolside/laguna-s-2.1', ...x });
async function ticket(service: string, prompt: string, key?: string) {
  const k = key ?? (await call(srv.base, 'POST', `/api/v1/services/${service}/keys`, { caller: 'test' })).body.apiKey;
  const r = await fetch(`${srv.base}/v1/services/${service}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': k }, body: JSON.stringify({ input: { prompt } }) });
  return { status: r.status, body: await r.json(), key: k };
}
async function collect(url: string, key: string) {
  for (let i = 0; i < 80; i++) {
    const r = await (await fetch(`${srv.base}${url}`, { headers: { 'x-api-key': key } })).json();
    if (r.status === 'ok' || r.status === 'failed') return r;
    await new Promise((ok) => setTimeout(ok, 150));
  }
  throw new Error('ticket not answered');
}

test('queued: the product gets a ticket at once and collects the recipe\'s answer later', async () => {
  const rid = await published('Queued · panel', [mac('d', 'Draft'), mac('p', 'Polish')], [{ from: 'd', to: 'p', kind: 'hands on' }], 'cineforge');
  gateSays = 'yes';
  await tryIt(rid);
  assert.equal((await call(srv.base, 'PUT', `${UC}/answerer`, { recipeId: rid, mode: 'queued', triedOk: true, confirm: true })).status, 200);
  const t = await ticket('nexushub.screenplay', 'Write scene 5');
  assert.equal(t.status, 202, JSON.stringify(t.body));
  assert.equal(t.body.status, 'queued');
  assert.match(t.body.statusUrl, /\/v1\/services\/nexushub\.screenplay\/jobs\/ticket-/);
  const done = await collect(t.body.statusUrl, t.key);
  assert.equal(done.status, 'ok', JSON.stringify(done));
  assert.equal(done.result.text, 'POLISHED ANSWER');
  assert.equal(done.provenance.answeredBy, 'recipe');
  const other = (await call(srv.base, 'POST', '/api/v1/services/nexushub.screenplay/keys', { caller: 'someone-else' })).body.apiKey;
  assert.equal((await fetch(`${srv.base}${t.body.statusUrl}`, { headers: { 'x-api-key': other } })).status, 404, 'only the caller that asked can collect it');
  const plan = (await call(srv.base, 'GET', '/api/v1/planner')).body;
  assert.ok(!plan.jobs.some((j: { ticket?: string }) => j.ticket), 'an answered ticket leaves the job list');
  const file = fs.readFileSync(`${srv.db}.planner.json`, 'utf8');
  assert.equal(file.includes('Write scene 5'), false, 'the question is gone once answered');
  assert.equal(file.split('POLISHED ANSWER').length - 1, 1, 'the answer is held once, in its ticket');
  // Step 7: kept like a live call (the service keeps calls 30 days), so it shows in CineForge's Gallery.
  const kept = (await call(srv.base, 'GET', '/api/v1/products/cineforge/gallery')).body.answers.find((x: { id: string }) => x.id === t.body.requestId);
  assert.deepEqual([kept?.question, kept?.answer, kept?.answeredBy, kept?.by], ['Write scene 5', 'POLISHED ANSWER', 'recipe', '⛓ v1 · published']);
  const fb = await fetch(`${srv.base}/v1/services/nexushub.screenplay/feedback`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': t.key }, body: JSON.stringify({ requestId: t.body.requestId, level: 'VERIFIED' }) });
  assert.equal((await fb.json()).keptUntil, 'kept for training (verified)', 'who wrote a queued answer is recorded too');
});

test('queued: a recipe that cannot finish is answered by the model, marked as a fallback', async () => {
  const rid = await published('Queued gate', [mac('g', 'Gate', { kind: 'decision', rule: 'Good?' }), mac('p', 'Polish')], [{ from: 'g', to: 'p', kind: 'yes' }], 'cineforge');
  gateSays = 'yes';
  await tryIt(rid);
  assert.equal((await call(srv.base, 'PUT', `${UC}/answerer`, { recipeId: rid, mode: 'queued', triedOk: true, confirm: true })).status, 200);
  gateSays = 'perhaps';
  const t = await ticket('nexushub.screenplay', 'Write scene 6');
  const done = await collect(t.body.statusUrl, t.key);
  assert.equal(done.status, 'ok', JSON.stringify(done));
  assert.equal(done.result.text, 'model answer');
  assert.equal(done.provenance.usedFallback, true);
  assert.match(done.provenance.reason, /Queued gate .* did not answer/);
  assert.equal((await call(srv.base, 'GET', '/api/v1/products/cineforge/gallery')).body.answers.find((x: { id: string }) => x.id === t.body.requestId)?.answeredBy, 'fallback');
  await call(srv.base, 'DELETE', `${UC}/answerer`);
});
