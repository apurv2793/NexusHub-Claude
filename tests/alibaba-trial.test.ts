import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { assertLocalOnly, assertModelAllowed, isCloudProvider, resolveDeployment } from '../server/modelRegistry.ts';
import { call, openAiStub, simAgent, sleep, testServer, waitForWorkflow, type Stub } from './helpers.ts';

// W6 Alibaba Cloud trial (docs/ALIBABA-TRIAL.md). The cloud is a local stub standing in for Model Studio
// (the seeded alibaba-intl provider keeps cloud: true while it points at 127.0.0.1). Nothing leaves this machine.
// a) every manifold.* service, deployment, seat and exam refuses the cloud, even with the registry edited to point there;
// b) a Think Tank seat can use it; c) the key comes from the file and is never returned; d) the daily cap stops calls;
// e) a Coding Plan key (sk-sp-) switches the provider off before any call.

const ROOT = path.resolve(import.meta.dirname, '..');
const KEY = 'sk-test-file-key-do-not-leak-7f3a';
const srv = testServer(3985);
const BASE = srv.base;
const keyFile = path.join(`${srv.db}.keys`, 'alibaba-modelstudio.key');
let cloud: Stub;
let local: Stub;

const CLOUD = { provider: 'alibaba-intl', model: 'stub-model' };
const LOCAL = { provider: 'ollama-macbook', model: 'stub-model' };
const real = JSON.parse(fs.readFileSync(path.join(ROOT, 'config/model-registry.json'), 'utf8'));
const manifoldDeployments = Object.keys(real.deployments).filter((k) => k.startsWith('manifold.'));
const manifoldServices = Object.entries<any>(real.services).filter(([id, c]) => id.startsWith('manifold.') && c.kind === 'model').map(([id]) => id);
const manifoldExams = fs.readdirSync(path.join(ROOT, 'exams')).filter((f) => f.startsWith('manifold.') && f.endsWith('.json')).map((f) => f.replace(/\.json$/, ''));

before(async () => {
  cloud = await openAiStub({ reply: 'cloud answer' });
  local = await openAiStub({ reply: 'local answer' });
  // The registry, edited wrongly on purpose: every manifold.* deployment points at the cloud (its use case even renamed),
  // and manifold.supervisor's card points at a non-manifold deployment that is cloud-only.
  const reg = structuredClone(real);
  for (const k of manifoldDeployments) {
    reg.deployments[k] = { ...reg.deployments[k], useCase: 'nexushub.debate', primary: CLOUD, fallbacks: k === 'manifold.learning' ? [LOCAL] : [CLOUD] };
  }
  reg.deployments['test.cloud-only'] = { stage: 'live', primary: CLOUD, fallbacks: [] };
  reg.deployments['test.cloud-seat'] = { stage: 'live', primary: CLOUD, fallbacks: [LOCAL] };
  reg.services['manifold.supervisor'].deployment = 'test.cloud-only';
  const regFile = `${srv.db}.registry.json`;
  fs.writeFileSync(regFile, JSON.stringify(reg));
  fs.mkdirSync(path.dirname(keyFile), { recursive: true });
  fs.writeFileSync(keyFile, `${KEY}\n`);

  // Local-only mode: the final write-up runs on the local stub (no Kimi), as in local-only.test.ts.
  await srv.start({ NEXUSHUB_MODEL_REGISTRY: regFile, NEXUSHUB_LOCAL_ONLY: 'true', LOCAL_BRAIN_PROVIDER: 'ollama-macbook', LOCAL_BRAIN_MODEL: 'stub-model' });
  assert.equal((await call(BASE, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: local.origin })).status, 200);
  assert.equal((await call(BASE, 'PUT', '/api/v1/providers/alibaba-intl', { baseUrl: cloud.url, enabled: true })).status, 200);
  assert.equal((await call(BASE, 'POST', '/api/v1/providers/alibaba-intl/test')).body.status, 'online');
  assert.equal((await call(BASE, 'POST', '/api/v1/providers/ollama-macbook/test')).body.status, 'online');
});
after(async () => {
  await srv.stop();
  cloud.close();
  local.close();
});

test('cloud: a provider counts as cloud when flagged, by type, or by a host off the owner machines', () => {
  assert.equal(isCloudProvider({ cloud: true, baseUrl: 'http://127.0.0.1:1' }), true);
  assert.equal(isCloudProvider({ type: 'custom_openai', baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1' }), true, 'no flag needed for a public host');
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

test('cloud: trial models are locked to Think Tank and planning; non-Manifold exams are allowed', () => {
  for (const m of ['qwen3-max', 'qwen-plus', 'qwen3-coder-plus']) {
    assert.doesNotThrow(() => assertModelAllowed(m, 'nexushub.debate'));
    assert.doesNotThrow(() => assertModelAllowed(m, 'nexushub.decide'));
    assert.throws(() => assertModelAllowed(m, 'greyspace.unity_code'), /role-locked/);
    assert.throws(() => assertModelAllowed(m, 'manifold.supervisor'), /role-locked/);
    assert.doesNotThrow(() => assertModelAllowed(m, 'greyspace.unity_code', { exam: true }));
  }
  assert.throws(() => assertModelAllowed('qwen3-koinon-t1', 'greyspace.unity_code', { exam: true }), /role-locked/, 'other locks unchanged');
  const seats = Object.entries<any>(real.deployments).filter(([k]) => k.startsWith('seat.'));
  for (const [k, d] of Object.entries<any>(real.deployments)) {
    assert.notEqual(d.primary?.provider, 'alibaba-intl', `${k}: no live deployment routes to the trial yet`);
    assert.ok(!(d.fallbacks ?? []).some((f: any) => f.provider === 'alibaba-intl'), `${k}: not as a fallback either`);
  }
  assert.ok(seats.every(([, d]) => d.candidates.some((c: any) => c.provider === 'alibaba-intl')), 'every seat lists the trial as a candidate');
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
    assert.notEqual(row.serving?.provider, 'alibaba-intl', row.key);
  }
  for (const k of manifoldDeployments) {
    const p = await call(BASE, 'POST', `/api/v1/deployments/${k}/promote`, { provider: 'alibaba-intl', model: 'qwen3-max' });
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

test('cloud (b+c): a Think Tank seat uses the cloud with the key from the file; the key is never returned', async () => {
  const before = cloud.calls();
  const created = await call(BASE, 'POST', '/api/v1/workflows', {
    title: 'think tank on the cloud', taskDescription: 'plan the week', protocol: 'dialectic', maxRounds: 1,
    agents: [
      simAgent(1, { name: 'Cloud', providerId: 'alibaba-intl', modelId: 'qwen-plus' }),
      simAgent(2, { name: 'Seat', deployment: 'test.cloud-seat' }),
    ],
  });
  await call(BASE, 'POST', `/api/v1/workflows/${created.body.workflow.id}/start`);
  const wf = await waitForWorkflow(BASE, created.body.workflow.id, ['completed', 'failed']);
  assert.equal(wf.status, 'completed', JSON.stringify(wf.logs.filter((l: any) => l.level === 'error')));
  const turns = wf.rounds[0].turns;
  assert.equal(turns.find((t: any) => t.agentName === 'Cloud').modelId, 'qwen-plus');
  assert.equal(cloud.calls() - before, 2, 'both seats answered on the cloud stub');
  assert.ok(cloud.bodies.some((b) => JSON.parse(b).model === 'qwen-plus'));
  assert.ok(cloud.auth.includes(`Bearer ${KEY}`), 'the key read from the file is sent to the provider');

  const usage = await call(BASE, 'GET', '/api/v1/providers/cloud-usage');
  const a = usage.body.providers.find((p: any) => p.id === 'alibaba-intl');
  assert.equal(a.usedToday, 6, 'two calls × 3 completion tokens, from the usage field');
  assert.equal(a.today['qwen-plus'].calls, 1);

  await sleep(700); // past the persistence interval
  const seen = [
    (await call(BASE, 'GET', '/api/v1/providers')).text,
    (await call(BASE, 'POST', '/api/v1/providers/alibaba-intl/test')).text,
    (await call(BASE, 'POST', '/api/v1/providers/refresh-all')).text,
    (await call(BASE, 'PUT', '/api/v1/providers/alibaba-intl', { name: 'Alibaba Cloud Model Studio (Singapore) · trial' })).text,
    usage.text,
    (await call(BASE, 'GET', `/api/v1/workflows/${wf.id}`)).text,
    (await call(BASE, 'GET', '/api/v1/model-platform')).text,
    fs.readFileSync(srv.db).toString('latin1'),
  ];
  for (const s of seen) assert.ok(!s.includes(KEY), 'the key never appears in an API reply or the database');
  const p = (await call(BASE, 'GET', '/api/v1/providers')).body.providers.find((x: any) => x.id === 'alibaba-intl');
  assert.equal(p.hasApiKey, true);
  assert.equal(p.apiKeyFile, 'data/provider-keys/alibaba-modelstudio.key');
  assert.equal(p.apiKey, undefined);
});

test('cloud (d): the daily cap stops cloud calls; a seat with a local fallback moves to it', async () => {
  const used = (await call(BASE, 'GET', '/api/v1/providers/cloud-usage')).body.providers.find((p: any) => p.id === 'alibaba-intl').usedToday;
  assert.equal((await call(BASE, 'PUT', '/api/v1/providers/alibaba-intl', { dailyTokenCap: 'lots' })).status, 400);
  assert.equal((await call(BASE, 'PUT', '/api/v1/providers/alibaba-intl', { dailyTokenCap: used })).status, 200);
  const usage = (await call(BASE, 'GET', '/api/v1/providers/cloud-usage')).body.providers.find((p: any) => p.id === 'alibaba-intl');
  assert.equal(usage.capReached, true);
  assert.equal(usage.leftToday, 0);

  const before = cloud.calls();
  const run = async (agent: Record<string, unknown>) => {
    const created = await call(BASE, 'POST', '/api/v1/workflows', { title: 'over the cap', taskDescription: 'q', protocol: 'dialectic', maxRounds: 1, agents: [simAgent(1, agent)] });
    await call(BASE, 'POST', `/api/v1/workflows/${created.body.workflow.id}/start`);
    return waitForWorkflow(BASE, created.body.workflow.id, ['completed', 'failed']);
  };
  // A seat naming the cloud directly has nowhere to go: it answers "unavailable: daily cap reached".
  const direct = await run({ name: 'Cloud', providerId: 'alibaba-intl', modelId: 'qwen-plus', maxRetries: 0 });
  assert.equal(direct.status, 'failed');
  assert.match(JSON.stringify(direct.logs), /unavailable: daily cap reached/);
  // A seat on a deployment falls back to its local model, and the log says why.
  const seat = await run({ name: 'Seat', deployment: 'test.cloud-seat' });
  assert.equal(seat.status, 'completed', JSON.stringify(seat.logs.filter((l: any) => l.level === 'error')));
  assert.equal(seat.rounds[0].turns[0].providerId, 'ollama-macbook', 'the seat fell back to local');
  assert.match(JSON.stringify(seat.logs), /unavailable: daily cap reached/);
  assert.equal(cloud.calls(), before, 'no cloud call past the cap');
});

test('cloud (e): a Coding Plan key (sk-sp-) switches the provider off and nothing is sent', async () => {
  fs.writeFileSync(keyFile, 'sk-sp-test-coding-plan-key\n');
  assert.equal((await call(BASE, 'PUT', '/api/v1/providers/alibaba-intl', { dailyTokenCap: 1_000_000 })).status, 200);
  const sent = cloud.auth.length; // every request the stub sees, /models included
  const t = await call(BASE, 'POST', '/api/v1/providers/alibaba-intl/test');
  assert.equal(t.body.status, 'offline');
  assert.match(t.body.error, /Coding Plan keys are for interactive coding tools only; NexusHub needs a pay-as-you-go Model Studio key/);
  await call(BASE, 'POST', '/api/v1/providers/refresh-all');
  const p = (await call(BASE, 'GET', '/api/v1/providers')).body.providers.find((x: any) => x.id === 'alibaba-intl');
  assert.equal(p.enabled, false);
  assert.match(p.error, /Coding Plan keys/);
  assert.equal(cloud.auth.length, sent, 'no request reached the provider');
  assert.ok(!cloud.auth.some((a) => a.includes('sk-sp-')));
});
