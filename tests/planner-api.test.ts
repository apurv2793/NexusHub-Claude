import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, openAiStub, sleep, testServer, type Stub } from './helpers.ts';

// Product extras step 3 (design §3): the planner's jobs, plans, approval and "Run now", on stub models only.
// The 30-second loop is off in tests (NEXUSHUB_PLANNER_TICK=off); "Run now" starts a job directly.
const srv = testServer(3946);
let stub: Stub;
const PL = '/api/v1/planner';
before(async () => {
  stub = await openAiStub({ ps: [{ name: 'qwen3.8:27b', size_vram: 1e9 }], reply: 'APPROVE' });
  await srv.start();
  for (const p of ['ollama-419c', 'ollama-macbook', 'lmstudio-macbook']) await call(srv.base, 'PUT', `/api/v1/providers/${p}`, { baseUrl: stub.origin });
});
after(async () => { await srv.stop(); stub.close(); });
const exam = { useCase: 'manifold.supervisor', target: { kind: 'model', provider: 'ollama-macbook', model: 'qwen3.8:27b' } }; // the Mac: no quiet hours, so the test doesn't depend on the clock

test('a new job: learning, planned today and tomorrow, waits for your OK, and Home says so', async () => {
  const r = await call(srv.base, 'POST', `${PL}/jobs`, { name: 'Supervisor exam', kind: 'exam', exam, pattern: { every: 'day', at: '23:30' } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.job.provider, 'ollama-macbook');
  assert.equal(r.body.job.model, 'qwen3.8:27b');
  const g = (await call(srv.base, 'GET', PL)).body;
  assert.match(g.jobs[0].size.from, /learning · 3 of 3 runs left/);
  const t = g.tomorrow.slots.find((s: { jobId: string }) => s.jobId === r.body.job.id);
  assert.equal(t.status, 'learning');
  assert.equal(g.tomorrow.waiting, 1);
  const needs = (await call(srv.base, 'GET', '/api/v1/needs')).body.items;
  assert.ok(needs.some((x: { key: string }) => x.key === 'plan_waits'), 'Home: tomorrow\'s plan waits');
  const ok = await call(srv.base, 'POST', `${PL}/days/tomorrow/approve`, {});
  assert.equal(ok.body.waiting, 0);
  assert.equal((await call(srv.base, 'GET', PL)).body.jobs[0].approved, true, 'an approved pattern repeats by itself');
  assert.equal((await call(srv.base, 'PUT', `${PL}/jobs/${r.body.job.id}`, { pattern: { every: 'day', at: '22:00' } })).body.job.approved, false, 'a change waits for your OK again');
});

test('Run now: the exam runs, its time is measured, and the day records it', async () => {
  const id = (await call(srv.base, 'GET', PL)).body.jobs[0].id;
  const r = await call(srv.base, 'POST', `${PL}/jobs/${id}/run-now`);
  assert.equal(r.status, 200, r.text);
  let job: any;
  for (let i = 0; i < 80; i++) {
    const g = (await call(srv.base, 'GET', PL)).body;
    job = g.jobs.find((j: { id: string }) => j.id === id);
    if (job.runs.length) { assert.ok(g.today.runs[id].end); break; }
    await sleep(250);
  }
  assert.equal(job.runs.length, 1, 'measured once');
  assert.equal(job.runs[0].ok, true);
  assert.match(job.size.from, /2 of 3 runs left/);
});

test('recipe jobs, chains and bad input', async () => {
  const rec = (await call(srv.base, 'POST', '/api/v1/recipes', { title: 'Nightly digest', stages: [{ id: 's', kind: 'ai', name: 'Sum', ai: 'qwen3.8:27b', role: 'r', gets: 'g', handsOn: 'h', tools: [], timeLimitMin: 10, x: 0, y: 0 }], links: [], chatView: { turn: 'a', view: 'Stages', result: 'r', terminal: 'none' } })).body.recipe;
  await call(srv.base, 'POST', `/api/v1/recipes/${rec.id}/rating`, { rating: 'good' });
  await call(srv.base, 'POST', `/api/v1/recipes/${rec.id}/publish`);
  const first = (await call(srv.base, 'GET', PL)).body.jobs[0].id;
  const j = await call(srv.base, 'POST', `${PL}/jobs`, { name: 'Digest after the exam', kind: 'recipe', recipe: { recipeId: rec.id, question: 'Sum up today' }, pattern: { every: 'day', at: '22:00' }, after: first });
  assert.equal(j.status, 200, j.text);
  assert.equal(j.body.job.provider, 'ollama-419c', "the recipe's first local stage decides the machine");
  const plan = (await call(srv.base, 'GET', PL)).body.tomorrow.slots;
  const a = plan.find((s: { jobId: string }) => s.jobId === first), b = plan.find((s: { jobId: string }) => s.jobId === j.body.job.id);
  assert.ok(b.start >= a.end, 'the chain runs after its job');
  for (const bad of [{ kind: 'nope', name: 'x' }, { kind: 'exam', name: 'x', exam: { useCase: 'no.such' } }, { kind: 'exam', name: 'x', exam, pattern: { every: 'day', at: '25:00' } }, { kind: 'exam', name: 'x', exam, after: 'job-nope' }])
    assert.equal((await call(srv.base, 'POST', `${PL}/jobs`, bad)).status, 400, JSON.stringify(bad));
  assert.equal((await call(srv.base, 'DELETE', `${PL}/jobs/${first}`)).status, 200);
  assert.equal((await call(srv.base, 'GET', PL)).body.jobs.find((x: { id: string }) => x.id === j.body.job.id).after, null, 'its chain now starts on its own time');
});
