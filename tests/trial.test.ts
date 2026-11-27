import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, openAiStub, sleep, testServer, type Stub } from './helpers.ts';
import { canPromote, trialVerdict } from '../shared/trial.ts';

// Phase 8b (MD-1 A, owner 25 Nov): the trial lane. A candidate (one row per thinking level) sits beside each job's
// current main with both exam scores; Promote asks "for which job?", is refused where it scores lower, and needs Confirm.
// The new drafter / summariser job (local) has no exam: the owner decides. Stub models only; no real machine is called.
test('verdicts: lower is blocked; unmeasured and current cannot be promoted from the lane', () => {
  const v = (main: number | null, cand: number | null, exam: string | null = 'x', current = false) => trialVerdict({ current, exam, main, cand });
  assert.equal(v(0.9, 0.5), 'lower');
  assert.equal(v(0.5, 0.5), 'equal');
  assert.equal(v(0.5, 0.9), 'better');
  assert.equal(v(0.5, null), 'unmeasured');
  assert.equal(v(null, 0.5), 'no-main-score');
  assert.equal(v(null, null, null), 'no-exam');
  assert.equal(v(0.5, 0.5, 'x', true), 'current');
  assert.deepEqual(['lower', 'unmeasured', 'current', 'equal', 'better', 'no-exam', 'no-main-score'].map((x) => canPromote(x as never)), [false, false, false, true, true, true, true]);
});

const ROOT = path.resolve(import.meta.dirname, '..');
const srv = testServer(3921);
let stub: Stub;
const real = JSON.parse(fs.readFileSync(path.join(ROOT, 'config/model-registry.json'), 'utf8'));
const JOB = 'manifold.supervisor_check', CAND = { provider: 'ollama-macbook', model: 'stub-model' };
// The checker stub: "APPROVE" passes 6 of the 22 cases; at "medium" the candidate answers nonsense (0%).
const reply = (b: string) => (b.includes('"think":"medium"') ? 'no idea' : b.includes('propose 0 to 3 lessons') ? '{"lessons":[]}' : '{"verdict":"APPROVE","checks":[]}');
async function exam(target: Record<string, unknown>) {
  const r = await call(srv.base, 'POST', `/api/v1/exams/${JOB}/runs`, { target: { kind: 'model', ...target } });
  assert.equal(r.status, 202, r.text);
  for (let i = 0; i < 150; i++, await sleep(100)) if ((await call(srv.base, 'GET', `/api/v1/exams/runs/${r.body.runId}`)).body.run.status === 'done') return;
  throw new Error('exam did not finish');
}
before(async () => {
  stub = await openAiStub({ reply, ps: [{ name: 'stub-model', size_vram: 1e9 }] });
  const reg = structuredClone(real), regFile = `${srv.db}.registry.json`;
  reg.models['stub-model'] = { label: 'Stub', family: 'Test', status: 'candidate', thinkLevels: ['high', 'medium'] };
  reg.models['stub-main'] = { label: 'Stub main', family: 'Test', status: 'live' };
  reg.deployments[JOB] = { ...reg.deployments[JOB], primary: { provider: 'ollama-macbook', model: 'stub-main' }, fallbacks: [] };
  fs.writeFileSync(regFile, JSON.stringify(reg));
  await srv.start({ NEXUSHUB_MODEL_REGISTRY: regFile, LOCAL_BRAIN_PROVIDER: 'ollama-macbook', LOCAL_BRAIN_MODEL: 'stub-model' });
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: stub.origin })).status, 200);
  await exam({ provider: 'ollama-macbook', model: 'stub-main' });
  await exam({ ...CAND, think: 'medium' });
  await exam({ ...CAND, think: 'high' });
});
after(async () => { await srv.stop(); stub.close(); });

test('the lane: each job beside its current main, both scores, a verdict per job', async () => {
  const med = (await call(srv.base, 'GET', '/api/v1/deployments/trial?model=stub-model&think=medium')).body.jobs;
  const j = med.find((x: any) => x.key === JOB);
  assert.equal(j.exam, JOB);
  assert.equal(j.main.model, 'stub-main');
  assert.equal(Math.round(j.main.value * 100), 27, 'the APPROVE stub passes 6 of 22');
  assert.equal(j.cand.value, 0);
  assert.equal(j.verdict, 'lower');
  assert.equal(med.find((x: any) => x.key === 'nexushub.drafter').verdict, 'no-exam', 'the new drafter / summariser job');
  assert.ok(!med.some((x: any) => x.key.startsWith('seat.') || x.key.startsWith('yuga.')));
  const hi = (await call(srv.base, 'GET', '/api/v1/deployments/trial?model=stub-model&think=high')).body.jobs.find((x: any) => x.key === JOB);
  assert.equal(hi.verdict, 'equal', 'levels are judged separately');
});

test('Promote is refused where it scores lower; allowed where it ties; the level is kept; YUGA never', async () => {
  const lower = await call(srv.base, 'POST', `/api/v1/deployments/${JOB}/promote`, { ...CAND, think: 'medium' });
  assert.equal(lower.status, 400);
  assert.match(lower.body.error, /scores lower .*\(0% against 27%\)/);
  assert.match((await call(srv.base, 'POST', `/api/v1/deployments/${JOB}/promote`, { ...CAND, think: 'low' })).body.error, /thinking levels \(high, medium\)/);
  assert.match((await call(srv.base, 'POST', `/api/v1/deployments/${JOB}/promote`, { provider: 'ollama-macbook', model: 'qwen3-koinon-t1' })).body.error, /YUGA/);
  const ok = await call(srv.base, 'POST', `/api/v1/deployments/${JOB}/promote`, { ...CAND, think: 'high' });
  assert.equal(ok.status, 200, ok.text);
  assert.deepEqual(ok.body.deployment.primary, { ...CAND, think: 'high' });
  assert.equal((await call(srv.base, 'POST', `/api/v1/deployments/${JOB}/rollback`)).body.deployment.primary.model, 'stub-main');
});

test('the drafter job: no exam, so the owner decides; drafts then run on it at its level', async () => {
  const p = await call(srv.base, 'POST', '/api/v1/deployments/nexushub.drafter/promote', { ...CAND, think: 'medium' });
  assert.equal(p.status, 200, p.text);
  const W = '/api/v1/workspace';
  const chatId = (await call(srv.base, 'POST', `${W}/chats`, { title: 't', mode: 'single', slots: [{ role: 'AI', key: 'local:ollama-macbook/stub-model', label: 'Stub', kind: 'local' }] })).body.chat.id;
  await call(srv.base, 'POST', `${W}/chats/${chatId}/entries`, { q: 'Q?' });
  await call(srv.base, 'POST', `${W}/chats/${chatId}/run`, { n: 0 });
  for (let i = 0; i < 80 && (await call(srv.base, 'GET', `${W}/chats/${chatId}`)).body.chat.entries[0].answers[0].state !== 'done'; i++) await sleep(100);
  const from = stub.bodies.length;
  await call(srv.base, 'POST', '/api/v1/memory/draft', { chatId, n: 0 });
  const sent = stub.bodies.slice(from).map((b) => JSON.parse(b)).find((b) => JSON.stringify(b).includes('propose 0 to 3 lessons'));
  assert.equal(sent?.think, 'medium', 'the drafter job sends its level');
  const undo = await call(srv.base, 'POST', '/api/v1/deployments/nexushub.drafter/rollback');
  assert.equal(undo.status, 200, undo.text);
  assert.equal(undo.body.deployment.primary, null, '↶ Undo: back to the local brain');
});
