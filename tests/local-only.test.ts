import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, openAiStub, simAgent, testServer, waitForWorkflow, type Stub } from './helpers.ts';

// NEXUSHUB_LOCAL_ONLY=true: Kimi is never called. Kimi's agent seats and the
// final write-up run on the local brain (here: a stub standing in for Ollama).

const REPORT = JSON.stringify({
  verdictSummary: 'Local verdict',
  synthesisedSolution: 'Answer written by the local brain',
  keyAgreements: ['shared point'],
  unresolvedDissents: [],
  actionPlan: ['next step'],
});

const srv = testServer(3994);
const BASE = srv.base;
let brain: Stub;

before(async () => {
  brain = await openAiStub({ reply: REPORT });
  await srv.start({ NEXUSHUB_LOCAL_ONLY: 'true', LOCAL_BRAIN_PROVIDER: 'ollama-macbook', LOCAL_BRAIN_MODEL: 'stub-model' });
  // Point the seeded MacBook Ollama provider at the stub.
  const put = await call(BASE, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: brain.origin });
  assert.equal(put.status, 200);
});
after(async () => {
  await srv.stop();
  brain.close();
});

test('local-only: health reports the mode and the brain model', async () => {
  const h = await (await fetch(BASE + '/api/v1/system/health')).json();
  assert.equal(h.localOnly, true);
  assert.match(h.brain, /stub-model/);
});

test('local-only: Kimi is reported switched off, never probed', async () => {
  await call(BASE, 'POST', '/api/v1/providers/refresh-all');
  const kimi = (await call(BASE, 'GET', '/api/v1/providers')).body.providers.find((p: any) => p.type === 'kimi');
  assert.equal(kimi.status, 'offline');
  assert.match(kimi.error, /local models only/);
});

test('local-only: a Kimi seat and the final answer both run on the local brain', async () => {
  const created = await call(BASE, 'POST', '/api/v1/workflows', {
    title: 'local only',
    taskDescription: 'q',
    protocol: 'dialectic',
    maxRounds: 1,
    agents: [
      simAgent(1, { name: 'Local', providerId: 'ollama-macbook', modelId: 'stub-model' }),
      simAgent(2, { name: 'Kimi', providerId: 'kimi-cloud', modelId: 'kimi-code/k3 (cli default)' }),
    ],
  });
  const wf = created.body.workflow;
  const callsBefore = brain.calls();
  await call(BASE, 'POST', `/api/v1/workflows/${wf.id}/start`);
  const done = await waitForWorkflow(BASE, wf.id, ['completed', 'failed']);

  assert.equal(done.status, 'completed', JSON.stringify(done.logs.filter((l: any) => l.level === 'error')));
  const kimiTurn = done.rounds[0].turns.find((t: any) => t.agentName === 'Kimi');
  assert.equal(kimiTurn.modelId, 'stub-model', 'Kimi seat should record the model that actually answered');
  assert.ok(done.logs.some((l: any) => l.source === 'LocalOnly'), 'the run log should say the seat was rerouted');
  assert.ok(brain.calls() - callsBefore >= 3, 'two turns + the final write-up should hit the local brain');

  const r = done.consensusReport;
  assert.equal(r.generationMethod, 'local_judge');
  assert.match(r.writtenBy, /stub-model/);
  assert.equal(r.synthesisedSolution, 'Answer written by the local brain');
  assert.ok(!JSON.stringify(done.logs).toLowerCase().includes('kimi cli'), 'Kimi CLI must never be invoked');
});
