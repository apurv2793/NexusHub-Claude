import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';

// Studio v2 › Settings (owner, 19 Nov): every change is logged with Undo; key files are listed by name and date,
// never their contents; the Trash is listed, never emptied.
const srv = testServer(3977);
before(async () => {
  fs.mkdirSync(`${srv.db}.keys`, { recursive: true });
  fs.writeFileSync(`${srv.db}.keys/test-provider.key`, 'sk-secret-never-shown');
  fs.mkdirSync(`${srv.db}.trash`, { recursive: true });
  fs.writeFileSync(`${srv.db}.trash/old-draft.json`, '{}');
  await srv.start();
});
after(() => srv.stop());

test('settings: defaults, a change, the log, and undo', async () => {
  assert.equal((await call(srv.base, 'GET', '/api/v1/settings')).body.values['appearance.panels'], 'rows');
  const ch = await call(srv.base, 'PUT', '/api/v1/settings/appearance.panels', { value: 'mondrian' });
  assert.equal(ch.status, 200);
  assert.equal(ch.body.values['appearance.panels'], 'mondrian');
  const log = (await call(srv.base, 'GET', '/api/v1/settings')).body.log;
  assert.equal(log[0].to, 'mondrian');
  const undo = await call(srv.base, 'POST', `/api/v1/settings/undo/${log[0].index}`);
  assert.equal(undo.body.values['appearance.panels'], 'rows');
  const after = (await call(srv.base, 'GET', '/api/v1/settings')).body.log;
  assert.equal(after.length, 2, 'undo adds an entry; nothing is erased');
  assert.equal((await call(srv.base, 'POST', `/api/v1/settings/undo/${log[0].index}`)).status, 409);
});

test('settings: only listed settings and allowed values', async () => {
  assert.equal((await call(srv.base, 'PUT', '/api/v1/settings/kimi.enabled', { value: 'on' })).status, 404);
  assert.equal((await call(srv.base, 'PUT', '/api/v1/settings/appearance.panels', { value: 'cubes' })).status, 400);
});

test('settings: key files by name and age, never their contents', async () => {
  const r = await call(srv.base, 'GET', '/api/v1/settings/keys');
  assert.equal(r.body.files[0].name, 'test-provider.key');
  assert.equal(r.body.files[0].readable, true);
  assert.ok(!r.text.includes('sk-secret'));
});

test('settings: the Trash is listed', async () => {
  const r = await call(srv.base, 'GET', '/api/v1/settings/trash');
  assert.equal(r.body.items[0].name, 'old-draft.json');
});
