import http from 'node:http';
import type { AddressInfo } from 'node:net';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';

// Model service (docs/SERVICES.md): manifold.strategy_generation → the deployment
// map's model (Ornith, else its listed fallback), per-caller keys, one envelope.

const srv = testServer(3996);
const BASE = srv.base;
let models = ['ornith-1.5:35b', 'qwen3.8-fixed:27b'];
let reply = '{"strategyName":"S1","economicThesis":"t","definition":{}}';
const bodies: any[] = [];
let stub: http.Server;

before(async () => {
  // Stand-in for 419c's Ollama: lists `models`, answers /api/chat with `reply`.
  stub = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/tags') return void res.end(JSON.stringify({ models: models.map((name) => ({ name })) }));
      if (req.url === '/api/ps' || req.url === '/api/version') return void res.end(JSON.stringify({ models: [], version: 'stub' }));
      bodies.push(JSON.parse(b || '{}'));
      res.end(JSON.stringify({ message: { role: 'assistant', content: reply }, done: true, eval_count: 7, load_duration: 2_000_000 }));
    });
  });
  await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r));
  await srv.start();
  const origin = `http://127.0.0.1:${(stub.address() as AddressInfo).port}`;
  assert.equal((await call(BASE, 'PUT', '/api/v1/providers/ollama-419c', { baseUrl: origin })).status, 200);
  await call(BASE, 'POST', '/api/v1/providers/ollama-419c/test');
});
after(async () => {
  await srv.stop();
  stub.close();
});

const svc = async (body: unknown, key?: string) => {
  const r = await fetch(`${BASE}/v1/services/manifold.strategy_generation`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(key ? { 'x-api-key': key } : {}) },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
};
const ask = { input: { system: 'You are the quant core.', prompt: 'Devise a thesis. JSON only.' }, options: { json: true, temperature: 0.65 } };

test('model service: keys, JSON answer from Ornith, measured provenance, revocation', async () => {
  const list = await (await fetch(`${BASE}/v1/services`)).json();
  assert.ok(list.services.some((s: any) => s.id === 'manifold.strategy_generation' && s.kind === 'model' && s.available));
  assert.equal((await svc(ask)).status, 401, 'a key is required');
  assert.equal((await svc(ask, 'nx_live_wrong')).status, 401);

  const created = await call(BASE, 'POST', '/api/v1/services/manifold.strategy_generation/keys', { caller: 'manifold' });
  assert.equal(created.status, 201, created.text);
  const key = created.body.apiKey as string;
  const listed = await call(BASE, 'GET', '/api/v1/services/keys');
  assert.ok(!JSON.stringify(listed.body).includes(key) && !JSON.stringify(listed.body).includes('keyHash'), 'keys are never returned again');

  const ok = await svc(ask, key);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.status, 'ok');
  assert.equal(ok.body.result.json.strategyName, 'S1');
  assert.equal(ok.body.provenance.model, 'ornith-1.5:35b');
  assert.equal(ok.body.provenance.provider, 'ollama-419c');
  assert.equal(ok.body.provenance.usedFallback, false);
  assert.equal(ok.body.provenance.loadMs, 2);
  assert.equal(ok.body.provenance.tokens, 7);
  const sent = bodies.at(-1);
  assert.equal(sent.model, 'ornith-1.5:35b');
  assert.equal(sent.format, 'json', 'JSON mode reaches the model');
  assert.equal(sent.options.temperature, 0.65);
  assert.deepEqual(sent.messages.map((m: any) => m.role), ['system', 'user']);

  // JSON asked for, prose returned: an honest failure, with the text kept.
  reply = 'Here is a thesis in words.';
  const bad = await svc(ask, key);
  assert.equal(bad.body.status, 'failed');
  assert.match(bad.body.error, /valid JSON/);
  assert.equal(bad.body.result.text, 'Here is a thesis in words.');
  reply = '{"strategyName":"S2"}';

  const revoked = await call(BASE, 'DELETE', `/api/v1/services/keys/${created.body.key.id}`);
  assert.equal(revoked.status, 200);
  assert.equal((await svc(ask, key)).status, 401, 'a revoked key stops working');
});

test('model service: Ornith missing → the listed fallback serves, named with its reason', async () => {
  const key = (await call(BASE, 'POST', '/api/v1/services/manifold.strategy_generation/keys', { caller: 'manifold' })).body.apiKey;
  models = ['qwen3.8-fixed:27b'];
  await call(BASE, 'POST', '/api/v1/providers/ollama-419c/test');
  const r = await svc(ask, key);
  assert.equal(r.body.status, 'ok', JSON.stringify(r.body));
  assert.equal(r.body.provenance.model, 'qwen3.8-fixed:27b');
  assert.equal(r.body.provenance.usedFallback, true);
  assert.ok(r.body.provenance.reason);

  models = ['nemotron-3.5-lightning:30b']; // neither Ornith nor its fallback: loud 503, never an unlisted model
  await call(BASE, 'POST', '/api/v1/providers/ollama-419c/test');
  assert.equal((await svc(ask, key)).status, 503);
});
