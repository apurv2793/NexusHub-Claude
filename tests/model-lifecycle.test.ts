import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';

// Studio v2 › Models (owner, 19 Nov): promote as backup, take it out, retire (refused while a main), bring back.
const srv = testServer(3976);
before(() => srv.start());
after(() => srv.stop());

const fallbacks = async (key: string) => (await call(srv.base, 'GET', '/api/v1/model-platform')).body.deployments.find((d: any) => d.key === key).fallbacks ?? [];

test('backup: a local model joins a job as its last backup, once, and can be taken out', async () => {
  const add = await call(srv.base, 'POST', '/api/v1/deployments/manifold.validator/backup', { provider: 'ollama-419c', model: 'gemma4:31b' });
  assert.equal(add.status, 200);
  assert.ok((await fallbacks('manifold.validator')).some((f: any) => f.model === 'gemma4:31b'));
  assert.equal((await call(srv.base, 'POST', '/api/v1/deployments/manifold.validator/backup', { provider: 'ollama-419c', model: 'gemma4:31b' })).status, 400);
  assert.equal((await call(srv.base, 'POST', '/api/v1/deployments/manifold.validator/backup', { provider: 'ollama-419c', model: 'gemma4:31b', remove: true })).status, 200);
  assert.ok(!(await fallbacks('manifold.validator')).some((f: any) => f.model === 'gemma4:31b'));
});

test('backup: a cloud model never backs up a Manifold job; YUGA is refused', async () => {
  const cloud = await call(srv.base, 'POST', '/api/v1/deployments/manifold.validator/backup', { provider: 'kimi-cloud', model: 'gemma4:31b' });
  assert.equal(cloud.status, 400);
  assert.match(cloud.body.error, /local-only/);
  assert.equal((await call(srv.base, 'POST', '/api/v1/deployments/manifold.validator/backup', { provider: 'ollama-419c', model: 'qwen3-koinon-t1' })).status, 400);
});

test('retire: refused while the model is a main; a model with no main is retired and comes back', async () => {
  const main = await call(srv.base, 'POST', `/api/v1/models/${encodeURIComponent('qwen3.8:27b')}/retire`);
  assert.equal(main.status, 409);
  assert.match(main.body.error, /main for/);
  const id = encodeURIComponent('nomic-embed-text:latest');
  assert.equal((await call(srv.base, 'POST', `/api/v1/models/${id}/retire`)).status, 200);
  const reg = (await call(srv.base, 'GET', '/api/v1/model-register')).body.models;
  assert.equal(reg.find((m: any) => m.id === 'nomic-embed-text:latest').status, 'retired');
  assert.equal((await call(srv.base, 'POST', `/api/v1/models/${id}/restore`)).status, 200);
  assert.notEqual((await call(srv.base, 'GET', '/api/v1/model-register')).body.models.find((m: any) => m.id === 'nomic-embed-text:latest').status, 'retired');
});
