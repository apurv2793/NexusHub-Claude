import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, openAiStub, sleep, testServer, type Stub } from './helpers.ts';
import { levelOf, levelRows } from '../shared/thinkLevels.ts';

// Phase 8a (MD-2 A, owner 25 Nov): a model's thinking levels are separate register rows, scored separately; a job
// (deployment) names model + level; the level is sent with every call and recorded on the run. Stub model only.
test('levels: one row per level, the first is the default, old runs without a level count as the default', () => {
  assert.deepEqual(levelRows('m', { thinkLevels: ['high', 'medium'] }).map((r) => [r.rowId, r.think, r.suffix]), [['m@high', 'high', ' · high'], ['m@medium', 'medium', ' · medium']]);
  assert.deepEqual(levelRows('m', {}).map((r) => [r.rowId, r.think]), [['m', null]]);
  assert.equal(levelOf({}, { thinkLevels: ['high', 'medium'] }), 'high');
  assert.equal(levelOf({ think: 'medium' }, { thinkLevels: ['high', 'medium'] }), 'medium');
  assert.equal(levelOf({}, {}), null);
});

const ROOT = path.resolve(import.meta.dirname, '..');
const srv = testServer(3920);
let stub: Stub;
const real = JSON.parse(fs.readFileSync(path.join(ROOT, 'config/model-registry.json'), 'utf8'));
before(async () => {
  stub = await openAiStub({ reply: (b) => (b.includes('heartbeat') ? '{"status":"ok"}' : 'stub answer') });
  const reg = structuredClone(real), regFile = `${srv.db}.registry.json`;
  reg.models['stub-model'] = { label: 'Stub', family: 'Test', status: 'candidate', thinkLevels: ['high', 'medium'] };
  reg.deployments['test.levels'] = { stage: 'live', primary: { provider: 'ollama-macbook', model: 'stub-model', think: 'medium' }, fallbacks: [] };
  reg.services['test.levels'] = { ...reg.services['manifold.learning'], label: 'Levels test', deployment: 'test.levels' };
  fs.writeFileSync(regFile, JSON.stringify(reg));
  await srv.start({ NEXUSHUB_MODEL_REGISTRY: regFile });
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: stub.origin })).status, 200);
  assert.equal((await call(srv.base, 'POST', '/api/v1/providers/ollama-macbook/test')).body.status, 'online');
});
after(async () => { await srv.stop(); stub.close(); });

test('an exam at "medium" sends the level and is its own row; an unknown level is refused', async () => {
  const bad = await call(srv.base, 'POST', '/api/v1/exams/manifold.heartbeat_assess/runs', { target: { kind: 'model', provider: 'ollama-macbook', model: 'stub-model', think: 'low' } });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /not one of stub-model's thinking levels \(high, medium\)/);
  const from = stub.bodies.length;
  const r = await call(srv.base, 'POST', '/api/v1/exams/manifold.heartbeat_assess/runs', { target: { kind: 'model', provider: 'ollama-macbook', model: 'stub-model', think: 'medium' } });
  assert.equal(r.status, 202, r.text);
  assert.match(r.body.label, /stub-model @ ollama-macbook · thinking medium/);
  for (let i = 0; i < 100; i++, await sleep(100)) if ((await call(srv.base, 'GET', `/api/v1/exams/runs/${r.body.runId}`)).body.run.status === 'done') break;
  const sent = stub.bodies.slice(from);
  assert.ok(sent.length > 0 && sent.every((b) => JSON.parse(b).think === 'medium'), 'every exam call carries the level');

  const rows = (await call(srv.base, 'GET', '/api/v1/model-register')).body.models.filter((m: any) => m.model === 'stub-model');
  assert.deepEqual(rows.map((m: any) => [m.id, m.label, m.think]), [['stub-model@high', 'Stub · high', 'high'], ['stub-model@medium', 'Stub · medium', 'medium']]);
  const [hi, med] = rows;
  assert.equal(hi.exams.length, 0, 'scored separately');
  assert.deepEqual(med.exams.map((e: any) => e.useCase), ['manifold.heartbeat_assess']);
  assert.deepEqual(med.usedBy, [{ key: 'test.levels', as: 'primary' }], 'the job picked model + level');
  assert.deepEqual(hi.usedBy, []);
});

test('a job at "medium" sends the level with each call and records it', async () => {
  const k = await call(srv.base, 'POST', '/api/v1/services/test.levels/keys', { caller: 'test' });
  assert.equal(k.status, 201, k.text);
  const from = stub.bodies.length;
  const r = await fetch(`${srv.base}/v1/services/test.levels`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': k.body.apiKey }, body: JSON.stringify({ input: { prompt: 'hello' } }) });
  const body = await r.json();
  assert.equal(r.status, 200, JSON.stringify(body));
  assert.equal(JSON.parse(stub.bodies[from]).think, 'medium');
  assert.equal(body.provenance.think, 'medium', 'recorded on the call');
});
