import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ADMIN, call, createApi, createWorkflow, openAiStub, readFor, simAgent, sleep, testServer, waitForWorkflow } from './helpers.ts';

const srv = testServer(3992);
const BASE = srv.base;
before(() => srv.start());
after(() => srv.stop());

const run = (api: { slug: string; apiKey: string }, body: unknown, query = '') =>
  fetch(`${BASE}/v1/run/${api.slug}${query}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': api.apiKey },
    body: JSON.stringify(body),
  });

async function stubProvider(delayMs = 0) {
  const stub = await openAiStub({ delayMs });
  const res = await call(BASE, 'POST', '/api/v1/providers', { name: `stub-${delayMs}`, type: 'custom_openai', baseUrl: stub.url, defaultModel: 'stub-model' });
  assert.equal(res.status, 201);
  return { stub, providerId: res.body.provider.id as string };
}

test('C1: an agent\'s systemPrompt reaches the model', async () => {
  const { stub, providerId } = await stubProvider();
  const wf = await createWorkflow(BASE, {
    dryRun: false,
    agents: [simAgent(1, { providerId, modelId: 'stub-model', systemPrompt: 'MARKER-7f3a always answer in haiku' })],
  });
  await call(BASE, 'POST', `/api/v1/workflows/${wf.id}/start`);
  await waitForWorkflow(BASE, wf.id, ['completed', 'failed']);
  assert.ok(stub.bodies.length > 0, 'provider was never called');
  assert.ok(stub.bodies.some((b) => b.includes('MARKER-7f3a')), 'systemPrompt missing from the request sent to the model');
  stub.close();
});

test('C3: the workflow stream emits NAMED events', async () => {
  const wf = await createWorkflow(BASE);
  const stream = await fetch(`${BASE}/api/v1/workflows/${wf.id}/stream`, { headers: ADMIN });
  assert.equal(stream.status, 200);
  const reading = readFor(stream, 4000);
  await call(BASE, 'POST', `/api/v1/workflows/${wf.id}/start`);
  const text = await reading;
  assert.match(text, /^event: initial_state$/m);
  assert.match(text, /^event: turn_completed$/m);
  assert.match(text, /^event: workflow_completed$/m);
});

test('C7: malformed priority is a 400 and never leaks a concurrency slot', async () => {
  const api = await createApi(BASE, { concurrencyLimit: 2 });
  for (let i = 0; i < 5; i++) {
    assert.equal((await run(api, { task: 'x', priority: 1, dry_run: true })).status, 400);
  }
  const ok = await run(api, { task: 'x', dry_run: true }, '?wait=true');
  assert.equal(ok.status, 200);
  const listed = (await call(BASE, 'GET', '/api/v1/published-apis')).body.apis.find((a: any) => a.id === api.id);
  assert.equal(listed.activeExecutions, 0);
  const health = await fetch(BASE + '/api/v1/system/health');
  assert.equal(health.status, 200);
  // The running code's commit, so a deploy can prove the live app matches main.
  const h = await health.json();
  assert.match(h.commit, /^[0-9a-f]{7,}$/);
  // What is running now, so a deploy can wait for a quiet moment instead of dropping live calls.
  assert.deepEqual(Object.keys(h.busy).sort(), ['chatTurns', 'debates', 'dockTurns', 'exams', 'ownerTurns', 'productSessions', 'serviceCalls']); // exams and chat turns too: a restart stops them half-way
});

test('C7: unauthenticated-era dispatch route survives junk input', async () => {
  const api = await createApi(BASE);
  const res = await call(BASE, 'POST', '/api/v1/orchestrator/dispatch', { apiId: api.id, priority: 12345, customParameters: 'not-an-object' });
  assert.equal(res.status, 202);
  await sleep(500);
  assert.equal((await fetch(BASE + '/api/v1/system/health')).status, 200);
});

test('C9: double start runs the workflow once', async () => {
  // A slow provider keeps the first run in flight (an instant dry-run would
  // finish before the second start arrives, making a restart legitimate).
  const { stub, providerId } = await stubProvider(400);
  const wf = await createWorkflow(BASE, {
    dryRun: false,
    agents: [simAgent(1, { providerId, modelId: 'stub-model' }), simAgent(2, { providerId, modelId: 'stub-model' })],
  });
  const [a, b] = await Promise.all([
    call(BASE, 'POST', `/api/v1/workflows/${wf.id}/start`),
    call(BASE, 'POST', `/api/v1/workflows/${wf.id}/start`),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  const done = await waitForWorkflow(BASE, wf.id, ['completed']);
  assert.equal(done.rounds.length, 1);
  assert.equal(done.rounds[0].turns.length, 2); // two agents, one turn each — not four
  assert.equal(stub.calls(), 2);
  stub.close();
});

test('C10: batches reject unknown APIs and dangling dependencies', async () => {
  const api = await createApi(BASE);
  const unknownApi = await call(BASE, 'POST', '/api/v1/orchestrator/batches', { title: 'b', tasks: [{ taskTitle: 't', apiId: 'does-not-exist' }] });
  assert.equal(unknownApi.status, 400);
  const dangling = await call(BASE, 'POST', '/api/v1/orchestrator/batches', { title: 'b', tasks: [{ id: 't1', taskTitle: 't', apiId: api.id, dependsOnTaskId: 'nope' }] });
  assert.equal(dangling.status, 400);
  assert.equal((await call(BASE, 'POST', '/api/v1/orchestrator/dispatch', { apiId: 'does-not-exist' })).status, 404);
});

test('C10: a dependency cycle ends the batch instead of spinning forever', async () => {
  const api = await createApi(BASE);
  const created = await call(BASE, 'POST', '/api/v1/orchestrator/batches', {
    title: 'cycle',
    executionMode: 'concurrent',
    tasks: [
      { id: 'a', taskTitle: 'A', apiId: api.id, dependsOnTaskId: 'b' },
      { id: 'b', taskTitle: 'B', apiId: api.id, dependsOnTaskId: 'a' },
    ],
  });
  assert.equal(created.status, 201);
  const id = created.body.batch.id;
  await call(BASE, 'POST', `/api/v1/orchestrator/batches/${id}/start`);
  let batch: any;
  for (let i = 0; i < 25; i++) {
    await sleep(200);
    batch = (await call(BASE, 'GET', '/api/v1/orchestrator/batches')).body.batches.find((b: any) => b.id === id);
    if (batch.status !== 'running') break;
  }
  assert.equal(batch.status, 'failed');
  assert.ok(batch.tasks.every((t: any) => t.status === 'skipped' && /Unsatisfiable/.test(t.error)));
});

test('C10: a valid dependent batch runs in order and completes', async () => {
  const api = await createApi(BASE, { workflow: { dryRun: true } });
  // Batch tasks dispatch real (non-dry) runs of the backing workflow; its agents
  // use the simulator provider, so this stays offline.
  const created = await call(BASE, 'POST', '/api/v1/orchestrator/batches', {
    title: 'chain',
    executionMode: 'concurrent',
    tasks: [
      { id: 'first', taskTitle: 'first', apiId: api.id },
      { id: 'second', taskTitle: 'second', apiId: api.id, dependsOnTaskId: 'first' },
    ],
  });
  const batch0 = created.body.batch;
  assert.equal(batch0.tasks[1].dependsOnTaskId, batch0.tasks[0].id); // client ref remapped to the server id
  await call(BASE, 'POST', `/api/v1/orchestrator/batches/${batch0.id}/start`);
  const again = await call(BASE, 'POST', `/api/v1/orchestrator/batches/${batch0.id}/start`);
  assert.equal(again.status, 409); // C9 for batches
  let batch: any;
  for (let i = 0; i < 150; i++) {
    await sleep(200);
    batch = (await call(BASE, 'GET', '/api/v1/orchestrator/batches')).body.batches.find((b: any) => b.id === batch0.id);
    if (batch.status !== 'running') break;
  }
  assert.equal(batch.status, 'completed', JSON.stringify(batch.tasks.map((t: any) => [t.status, t.error])));
});

test('C11: cancelling a request aborts the in-flight model call', async () => {
  const { stub, providerId } = await stubProvider(2500);
  const api = await createApi(BASE, {
    workflow: { dryRun: false, maxRounds: 3, agents: [simAgent(1, { providerId, modelId: 'stub-model' }), simAgent(2, { providerId, modelId: 'stub-model' })] },
  });
  const accepted = await run(api, { task: 'slow one' });
  assert.equal(accepted.status, 202);
  const requestId = (await accepted.json()).id;
  await sleep(600); // first turn is now waiting on the slow provider
  assert.equal(stub.calls(), 1);

  const cancel = await call(BASE, 'POST', `/api/v1/orchestrator/requests/${requestId}/cancel`);
  assert.equal(cancel.status, 200);
  assert.equal(cancel.body.aborted, true);

  await sleep(3500); // long enough for a non-aborted loop to have made more calls
  assert.equal(stub.calls(), 1, 'the loop kept calling the provider after cancel');
  const req = (await call(BASE, 'GET', '/api/v1/orchestrator/requests')).body.requests.find((r: any) => r.id === requestId);
  assert.equal(req.status, 'cancelled');
  assert.equal((await call(BASE, 'POST', `/api/v1/orchestrator/requests/${requestId}/cancel`)).status, 409);
  const listed = (await call(BASE, 'GET', '/api/v1/published-apis')).body.apis.find((a: any) => a.id === api.id);
  assert.equal(listed.activeExecutions, 0);
  stub.close();
});

test('C11: hanging up on /v1/messages stops the run', async () => {
  const { stub, providerId } = await stubProvider(2500);
  const api = await createApi(BASE, {
    workflow: { dryRun: false, maxRounds: 3, agents: [simAgent(1, { providerId, modelId: 'stub-model' }), simAgent(2, { providerId, modelId: 'stub-model' })] },
  });
  const controller = new AbortController();
  const pending = fetch(`${BASE}/v1/messages`, {
    method: 'POST',
    signal: controller.signal,
    headers: { 'Content-Type': 'application/json', 'x-api-key': api.apiKey },
    body: JSON.stringify({ model: api.slug, max_tokens: 100, messages: [{ role: 'user', content: 'hi' }] }),
  }).catch(() => null);
  await sleep(600);
  controller.abort();
  await pending;
  await sleep(3500);
  assert.equal(stub.calls(), 1, 'the run continued after the caller disconnected');
  stub.close();
});

test('C15: /v1/messages says so when asked to stream', async () => {
  const api = await createApi(BASE);
  const res = await fetch(`${BASE}/v1/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': api.apiKey },
    body: JSON.stringify({ model: api.slug, max_tokens: 10, stream: true, messages: [{ role: 'user', content: 'hi' }] }),
  });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error.message, /stream/);
});

test('Express 5: a POST with no body gets a 400 with a reason (not a 500), and app routes fall back to the UI', async () => {
  const res = await fetch(BASE + '/api/v1/orchestrator/batches', { method: 'POST', headers: ADMIN });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /required/);
  const ui = await fetch(BASE + '/runs/some-id');
  assert.notEqual(ui.status, 404);
});
