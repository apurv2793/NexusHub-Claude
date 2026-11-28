import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, openAiStub, testServer, type Stub } from './helpers.ts';

// Models › 💬 Try in a chat (spec: Models features, 19 Nov): one question to one local model, answered with which
// model and machine answered and how long it took. Never a cloud provider, never a YUGA model.
const srv = testServer(3979);
let stub: Stub;
before(async () => {
  stub = await openAiStub({ reply: 'stub answer', ps: [{ name: 'stub-model', size_vram: 1e9 }] }); // loaded: no new memory needed
  await srv.start();
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: stub.origin })).status, 200);
});
after(async () => { await srv.stop(); stub.close(); });

test('try: a local model answers, with the time it took', async () => {
  const r = await call(srv.base, 'POST', '/api/v1/models/try', { provider: 'ollama-macbook', model: 'stub-model', message: 'hello' });
  assert.equal(r.status, 200);
  assert.match(r.body.answer, /stub answer/);
  assert.equal(r.body.model, 'stub-model');
  assert.ok(typeof r.body.ms === 'number');
});

test('try: YUGA models are refused before any call', async () => {
  const before = stub.calls();
  const r = await call(srv.base, 'POST', '/api/v1/models/try', { provider: 'ollama-macbook', model: 'qwen3-koinon-t1:latest', message: 'hi' });
  assert.equal(r.status, 400);
  assert.equal(stub.calls(), before);
});

test('try: a cloud provider is refused', async () => {
  const r = await call(srv.base, 'POST', '/api/v1/models/try', { provider: 'kimi-cloud', model: 'kimi-code/k3 (cli default)', message: 'hi' });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /local/i);
});

test('try: bad input is refused', async () => {
  assert.equal((await call(srv.base, 'POST', '/api/v1/models/try', { provider: 'ollama-macbook', model: 'stub-model', message: '' })).status, 400);
  assert.equal((await call(srv.base, 'POST', '/api/v1/models/try', { provider: 'nope', model: 'm', message: 'hi' })).status, 404);
});
