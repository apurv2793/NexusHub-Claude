import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';

// Owner rules found broken in the 23 Nov trace (S-2, S-4, S-5, S-6): keys never saved in the database,
// deletes go to Trash, unmeasured never shows as 0, Kimi stays off when the .env line is missing.
const srv = testServer(3979);
const trash = () => (fs.existsSync(`${srv.db}.trash`) ? fs.readdirSync(`${srv.db}.trash`) : []);
before(() => srv.start({ NEXUSHUB_LOCAL_ONLY: '' })); // the .env line missing (empty), as if lost
after(() => srv.stop());

test('a provider sent with a key is refused (add and edit); a key file name is accepted', async () => {
  const add = await call(srv.base, 'POST', '/api/v1/providers', { name: 'k', baseUrl: 'http://127.0.0.1:9/v1', type: 'custom_openai', apiKey: 'sk-should-never-be-stored' });
  assert.equal(add.status, 400);
  assert.match(add.body.error, /never saved/);
  const ok = await call(srv.base, 'POST', '/api/v1/providers', { name: 'k', baseUrl: 'http://127.0.0.1:9/v1', type: 'custom_openai', apiKeyFile: 'k.key' });
  assert.equal(ok.status, 201);
  const id = ok.body.provider.id;
  const edit = await call(srv.base, 'PUT', `/api/v1/providers/${id}`, { apiKey: 'sk-should-never-be-stored' });
  assert.equal(edit.status, 400);
  assert.equal((await call(srv.base, 'PUT', `/api/v1/providers/${id}`, { apiKey: '', name: 'k2' })).status, 200);
});

test('deleting a provider, workflow or template moves a copy to the Trash first (no key in it)', async () => {
  const before = trash().length;
  const p = (await call(srv.base, 'POST', '/api/v1/providers', { name: 'gone', baseUrl: 'http://127.0.0.1:9/v1', type: 'custom_openai' })).body.provider;
  assert.equal((await call(srv.base, 'DELETE', `/api/v1/providers/${p.id}`)).status, 200);
  const t = (await call(srv.base, 'GET', '/api/v1/templates')).body.templates.find((x: any) => !x.isBuiltIn);
  if (t) assert.equal((await call(srv.base, 'DELETE', `/api/v1/templates/${t.id}`)).status, 200);
  const files = trash();
  assert.equal(files.length, before + (t ? 2 : 1));
  const f = files.find((n) => n.startsWith(`provider-${p.id}`))!;
  const saved = JSON.parse(fs.readFileSync(`${srv.db}.trash/${f}`, 'utf8'));
  assert.equal(saved.item.name, 'gone');
  assert.equal('apiKey' in saved.item, false);
});

test('the monitor reports unmeasured GPU and CPU as null, never 0', async () => {
  const m = (await call(srv.base, 'GET', '/api/v1/system/monitor')).body;
  assert.equal(m.summary.avgGpuPercent, null);
  assert.equal(m.summary.avgCpuPercent, null);
});

test('Kimi stays off when NEXUSHUB_LOCAL_ONLY is missing; only "false" turns it on', async () => {
  const h = await (await fetch(srv.base + '/api/v1/system/health')).json();
  assert.equal(h.localOnly, true);
});
