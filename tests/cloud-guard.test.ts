import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { assertLocalOnly, isCloudProvider, resolveDeployment } from '../server/modelRegistry.ts';
import { call, openAiStub, simAgent, testServer, waitForWorkflow, type Stub } from './helpers.ts';

// The local-only rule (guardrail cloud-kept-out). The cloud is a local stub on a provider whose route is
// cloud_internet, so it counts as cloud while it points at 127.0.0.1. Nothing leaves this machine.
// a) every manifold.* service, deployment, seat and exam refuses the cloud, even with the registry edited to point there;
// b) a Think Tank seat can use it, and its tokens are counted; d) the daily cap stops calls.
// (The Alibaba Model Studio trial this test was first written for was removed by the owner, 20 Nov.)

const ROOT = path.resolve(import.meta.dirname, '..');
const srv = testServer(3985);
const BASE = srv.base;
let cloud: Stub;
let local: Stub;

const CLOUD = { provider: '', model: 'stub-model' }; // the provider id is set once the server has made it
const LOCAL = { provider: 'ollama-macbook', model: 'stub-model' };
const real = JSON.parse(fs.readFileSync(path.join(ROOT, 'config/model-registry.json'), 'utf8'));
const manifoldDeployments = Object.keys(real.deployments).filter((k) => k.startsWith('manifold.'));
const manifoldServices = Object.entries<any>(real.services).filter(([id, c]) => id.startsWith('manifold.') && c.kind === 'model').map(([id]) => id);
const manifoldExams = fs.readdirSync(path.join(ROOT, 'exams')).filter((f) => f.startsWith('manifold.') && f.endsWith('.json')).map((f) => f.replace(/\.json$/, ''));

before(async () => {
  cloud = await openAiStub({ reply: 'cloud answer' });
  local = await openAiStub({ reply: 'local answer' });
  const regFile = `${srv.db}.registry.json`;
  fs.writeFileSync(regFile, JSON.stringify(real));
  // Local-only mode: the final write-up runs on the local stub (no Kimi), as in local-only.test.ts.
  await srv.start({ NEXUSHUB_MODEL_REGISTRY: regFile, NEXUSHUB_LOCAL_ONLY: 'true', LOCAL_BRAIN_PROVIDER: 'ollama-macbook', LOCAL_BRAIN_MODEL: 'stub-model' });
  const made = await call(BASE, 'POST', '/api/v1/providers', { name: 'Cloud stand-in', type: 'custom_openai', baseUrl: cloud.url, networkRoute: 'cloud_internet' });
  assert.equal(made.status, 201, made.text);
  CLOUD.provider = made.body.provider.id;
  // The registry, edited wrongly on purpose: every manifold.* deployment points at the cloud (its use case even renamed),
  // and manifold.supervisor's card points at a non-manifold deployment that is cloud-only.
  const reg = structuredClone(real);
  for (const k of manifoldDeployments) {
    reg.deployments[k] = { ...reg.deployments[k], useCase: 'nexushub.debate', primary: CLOUD, fallbacks: k === 'manifold.learning' ? [LOCAL] : [CLOUD] };
  }
  reg.deployments['test.cloud-only'] = { stage: 'live', primary: CLOUD, fallbacks: [] };
  reg.deployments['test.cloud-seat'] = { stage: 'live', primary: CLOUD, fallbacks: [LOCAL] };
  reg.services['manifold.supervisor'].deployment = 'test.cloud-only';
  fs.writeFileSync(regFile, JSON.stringify(reg)); // read fresh on every call
  assert.equal((await call(BASE, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: local.origin })).status, 200);
  assert.equal((await call(BASE, 'PUT', `/api/v1/providers/${CLOUD.provider}`, { dailyTokenCap: 1_000_000 })).status, 200);
  assert.equal((await call(BASE, 'POST', `/api/v1/providers/${CLOUD.provider}/test`)).body.status, 'online');
  assert.equal((await call(BASE, 'POST', '/api/v1/providers/ollama-macbook/test')).body.status, 'online');
});
after(async () => {
  await srv.stop();
  cloud.close();
  local.close();
});

test('cloud: a provider counts as cloud when flagged, by type, or by a host off the owner machines', () => {
  assert.equal(isCloudProvider({ cloud: true, baseUrl: 'http://127.0.0.1:1' }), true);
  assert.equal(isCloudProvider({ type: 'custom_openai', baseUrl: 'https://api.example.com/v1' }), true, 'no flag needed for a public host');
  assert.equal(isCloudProvider({ type: 'kimi', baseUrl: 'http://localhost:1' }), true);
  assert.equal(isCloudProvider({ type: 'custom_openai', baseUrl: 'not a url' }), true, 'fails closed');
  for (const u of ['http://localhost:1234', 'http://100.96.87.0:11434', 'http://192.168.1.5:1', 'http://box.tail1234.ts.net:1']) {
    assert.equal(isCloudProvider({ type: 'ollama', baseUrl: u }), false, u);
  }
  assert.equal(isCloudProvider({ type: 'simulation', baseUrl: 'local://simulator' }), false);
});

test('cloud: every manifold.* use case refuses a cloud provider; a cloud fallback is skipped for it', () => {
  const cloudy = { id: 'x', cloud: true };
  for (const uc of ['manifold.supervisor', 'manifold.anything_new', 'MANIFOLD.validator']) {
    assert.throws(() => assertLocalOnly(uc, cloudy), /local-only/);
  }
  assert.doesNotThrow(() => assertLocalOnly('nexushub.debate', cloudy));
  assert.doesNotThrow(() => assertLocalOnly('manifold.supervisor', { id: 'ollama-419c', type: 'ollama', baseUrl: 'http://100.96.87.0:11434' }));
  // The real map: manifold.supervisor's primary host flagged cloud → its local fallback serves; a seat may use it.
  const views = [
    { id: 'ollama-419c', status: 'online', cloud: true, availableModels: ['qwen3.8:27b', 'gemma4:31b'] },
    { id: 'lmstudio-macbook', status: 'online', availableModels: ['poolside/laguna-s-2.1'] },
  ];
  const r = resolveDeployment('manifold.supervisor', views);
  assert.deepEqual([r.provider, r.usedFallback], ['lmstudio-macbook', true]);
  assert.match(r.reason!, /cloud provider and this use case is local-only/);
  assert.equal(resolveDeployment('seat.qwen', views).provider, 'ollama-419c');
  assert.equal(resolveDeployment('seat.qwen', views, 'manifold.supervisor').provider, 'lmstudio-macbook', "the caller's use case counts");
});

test('cloud (a): manifold.* services, deployments, seats and exams never reach the cloud stub', async () => {
  assert.ok(manifoldServices.length >= 4 && manifoldDeployments.length >= 5 && manifoldExams.length >= 4);
  const before = cloud.calls();
  for (const id of manifoldServices) {
    const k = await call(BASE, 'POST', `/api/v1/services/${id}/keys`, { caller: 'test' });
    assert.equal(k.status, 201, k.text);
    const r = await fetch(`${BASE}/v1/services/${id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': k.body.apiKey },
      body: JSON.stringify({ input: { prompt: 'secret Manifold data' } }),
    });
    const body = await r.json();
    if (id === 'manifold.learning') {
      assert.equal(r.status, 200, JSON.stringify(body));
      assert.equal(body.provenance.provider, 'ollama-macbook', 'served by its local fallback');
      assert.match(body.provenance.reason, /local-only/);
    } else {
      assert.equal(r.status, 503, `${id}: ${JSON.stringify(body)}`);
      assert.match(body.error.message ?? body.error, /local-only/);
    }
    // A caller pinning the cloud model gets refused too.
    const pinned = await fetch(`${BASE}/v1/services/${id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': k.body.apiKey },
      body: JSON.stringify({ input: { prompt: 'x' }, options: { model: 'stub-model' } }),
    });
    assert.notEqual(pinned.status, 200, id);
  }

  const platform = await call(BASE, 'GET', '/api/v1/model-platform');
  for (const row of platform.body.deployments.filter((d: any) => d.key.startsWith('manifold.'))) {
    assert.notEqual(row.serving?.provider, CLOUD.provider, row.key);
  }
  for (const k of manifoldDeployments) {
    const p = await call(BASE, 'POST', `/api/v1/deployments/${k}/promote`, { provider: CLOUD.provider, model: 'stub-model' });
    assert.equal(p.status, 400, k);
    assert.match(p.body.error, /local-only/);
  }
  for (const uc of manifoldExams) {
    const e = await call(BASE, 'POST', `/api/v1/exams/${uc}/runs`, { target: { kind: 'model', ...CLOUD } });
    assert.equal(e.status, 400, `${uc}: ${e.text}`);
    assert.match(e.body.error, /local-only/);
  }

  // A debate seat on a manifold.* deployment: the turn fails rather than reach the cloud.
  const created = await call(BASE, 'POST', '/api/v1/workflows', {
    title: 'manifold seat', taskDescription: 'q', protocol: 'dialectic', maxRounds: 1,
    agents: [simAgent(1, { name: 'M', deployment: 'manifold.validator' }), simAgent(2, { name: 'L', providerId: 'ollama-macbook', modelId: 'stub-model' })],
  });
  await call(BASE, 'POST', `/api/v1/workflows/${created.body.workflow.id}/start`);
  const wf = await waitForWorkflow(BASE, created.body.workflow.id, ['completed', 'failed']);
  assert.ok(!wf.rounds.flatMap((r: any) => r.turns).some((t: any) => t.agentName === 'M'), 'the manifold seat never spoke');
  assert.match(JSON.stringify(wf.logs), /local-only/);

  assert.equal(cloud.calls(), before, 'the cloud stub got no Manifold call at all');
  assert.ok(!cloud.bodies.some((b) => b.includes('secret Manifold data')));
});

test('cloud (b): a Think Tank seat uses the cloud, and its tokens are counted', async () => {
  const before = cloud.calls();
  const created = await call(BASE, 'POST', '/api/v1/workflows', {
    title: 'think tank on the cloud', taskDescription: 'plan the week', protocol: 'dialectic', maxRounds: 1,
    agents: [
      simAgent(1, { name: 'Cloud', providerId: CLOUD.provider, modelId: 'stub-model' }),
      simAgent(2, { name: 'Seat', deployment: 'test.cloud-seat' }),
    ],
  });
  await call(BASE, 'POST', `/api/v1/workflows/${created.body.workflow.id}/start`);
  const wf = await waitForWorkflow(BASE, created.body.workflow.id, ['completed', 'failed']);
  assert.equal(wf.status, 'completed', JSON.stringify(wf.logs.filter((l: any) => l.level === 'error')));
  assert.equal(wf.rounds[0].turns.find((t: any) => t.agentName === 'Cloud').providerId, CLOUD.provider);
  assert.equal(cloud.calls() - before, 2, 'both seats answered on the cloud stub');

  const usage = await call(BASE, 'GET', '/api/v1/providers/cloud-usage');
  const a = usage.body.providers.find((p: any) => p.id === CLOUD.provider);
  assert.equal(a.usedToday, 6, 'two calls × 3 completion tokens, from the usage field');
  assert.equal(a.today['stub-model'].calls, 2);
});

test('cloud (d): the daily cap stops cloud calls; a seat with a local fallback moves to it', async () => {
  const used = (await call(BASE, 'GET', '/api/v1/providers/cloud-usage')).body.providers.find((p: any) => p.id === CLOUD.provider).usedToday;
  assert.equal((await call(BASE, 'PUT', `/api/v1/providers/${CLOUD.provider}`, { dailyTokenCap: 'lots' })).status, 400);
  assert.equal((await call(BASE, 'PUT', `/api/v1/providers/${CLOUD.provider}`, { dailyTokenCap: used })).status, 200);
  const usage = (await call(BASE, 'GET', '/api/v1/providers/cloud-usage')).body.providers.find((p: any) => p.id === CLOUD.provider);
  assert.equal(usage.capReached, true);
  assert.equal(usage.leftToday, 0);

  const before = cloud.calls();
  const run = async (agent: Record<string, unknown>) => {
    const created = await call(BASE, 'POST', '/api/v1/workflows', { title: 'over the cap', taskDescription: 'q', protocol: 'dialectic', maxRounds: 1, agents: [simAgent(1, agent)] });
    await call(BASE, 'POST', `/api/v1/workflows/${created.body.workflow.id}/start`);
    return waitForWorkflow(BASE, created.body.workflow.id, ['completed', 'failed']);
  };
  // A seat naming the cloud directly has nowhere to go: it answers "unavailable: daily cap reached".
  const direct = await run({ name: 'Cloud', providerId: CLOUD.provider, modelId: 'stub-model', maxRetries: 0 });
  assert.equal(direct.status, 'failed');
  assert.match(JSON.stringify(direct.logs), /unavailable: daily cap reached/);
  // A seat on a deployment falls back to its local model, and the log says why.
  const seat = await run({ name: 'Seat', deployment: 'test.cloud-seat' });
  assert.equal(seat.status, 'completed', JSON.stringify(seat.logs.filter((l: any) => l.level === 'error')));
  assert.equal(seat.rounds[0].turns[0].providerId, 'ollama-macbook', 'the seat fell back to local');
  assert.match(JSON.stringify(seat.logs), /unavailable: daily cap reached/);
  assert.equal(cloud.calls(), before, 'no cloud call past the cap');
});
