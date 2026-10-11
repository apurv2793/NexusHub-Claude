import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import Database from 'better-sqlite3';
import { call, createApi, createWorkflow, sleep, testServer } from './helpers.ts';

const srv = testServer(3993);
const BASE = srv.base;
before(() => srv.start());
after(() => srv.stop());

const health = async () => (await fetch(BASE + '/api/v1/system/health')).json();

test('D1: a burst of dispatches gets unique ids and every one is saved', async () => {
  const api = await createApi(BASE);
  const results = await Promise.all(
    Array.from({ length: 40 }, () => call(BASE, 'POST', '/api/v1/orchestrator/dispatch', { apiId: api.id, taskTitle: 'burst' })),
  );
  assert.ok(results.every((r) => r.status === 202));
  const ids = results.map((r) => r.body.request.id);
  assert.equal(new Set(ids).size, 40);

  await sleep(1500); // several persistence cycles (300ms interval in tests)
  assert.equal((await health()).persistence.lastPersistError, null);

  const db = new Database(srv.db, { readonly: true });
  const saved = new Set((db.prepare('SELECT id FROM orchestrator_requests').all() as Array<{ id: string }>).map((r) => r.id));
  db.close();
  assert.ok(ids.every((id) => saved.has(id)), 'some requests were not persisted');
});

test('D2 + C8 + S3: restart keeps user data, survives a corrupt row, zeroes counters, migrates legacy keys', async () => {
  const wf = await createWorkflow(BASE, { title: 'keep-me' });
  const api = await createApi(BASE);
  await sleep(1000);
  await srv.stop();

  const db = new Database(srv.db);
  // Simulate an upgrade (older seed version) …
  db.prepare("UPDATE meta SET value = '0' WHERE key = 'seed_version'").run();
  // … a corrupt row …
  db.prepare("INSERT INTO workflows (id, data, updated_at) VALUES ('corrupt-row', '{oops', 'x')").run();
  // … a debate that was mid-run when the server stopped …
  const wrow = db.prepare('SELECT data FROM workflows WHERE id = ?').get(wf.id) as { data: string };
  db.prepare('UPDATE workflows SET data = ? WHERE id = ?').run(JSON.stringify({ ...JSON.parse(wrow.data), status: 'running' }), wf.id);
  // … a counter left non-zero by a crash mid-run, and a pre-migration plaintext key.
  const row = db.prepare('SELECT data FROM published_apis WHERE id = ?').get(api.id) as { data: string };
  const legacy = { ...JSON.parse(row.data), activeExecutions: 3, apiKey: 'nx_live_legacy_plaintext_key_0001' };
  delete legacy.apiKeyHash;
  delete legacy.apiKeyPrefix;
  db.prepare('UPDATE published_apis SET data = ? WHERE id = ?').run(JSON.stringify(legacy), api.id);
  db.close();

  await srv.start();
  assert.equal((await health()).status, 'ok');

  const workflows = (await call(BASE, 'GET', '/api/v1/workflows')).body.workflows;
  assert.ok(workflows.some((w: any) => w.id === wf.id && w.title === 'keep-me'), 'user workflow lost across a seed-version change');
  assert.equal(workflows.find((w: any) => w.id === wf.id).status, 'failed', 'a debate interrupted by a restart still shows running');

  const apis = (await call(BASE, 'GET', '/api/v1/published-apis')).body.apis;
  assert.ok(apis.every((a: any) => a.activeExecutions === 0), 'activeExecutions not reset at boot');

  // The legacy plaintext key still works after migration, but is no longer stored in the clear.
  const res = await fetch(`${BASE}/v1/run/${api.slug}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': 'nx_live_legacy_plaintext_key_0001' },
    body: JSON.stringify({ task: 'x', dry_run: true }),
  });
  assert.equal(res.status, 202);
  await sleep(1000);
  const after = new Database(srv.db, { readonly: true });
  const dump = (after.prepare('SELECT data FROM published_apis').all() as Array<{ data: string }>).map((r) => r.data).join('\n');
  after.close();
  assert.ok(!dump.includes('nx_live_legacy_plaintext_key_0001'), 'plaintext key still in the database');
  assert.ok(!dump.includes('"apiKey"'), 'an apiKey field is still persisted');
});

test('D3: request history stays capped', async () => {
  const api = await createApi(BASE);
  for (let batch = 0; batch < 11; batch++) {
    await Promise.all(Array.from({ length: 50 }, () => call(BASE, 'POST', '/api/v1/orchestrator/dispatch', { apiId: api.id })));
  }
  let requests: any[] = [];
  for (let i = 0; i < 100; i++) {
    await sleep(300);
    requests = (await call(BASE, 'GET', '/api/v1/orchestrator/requests')).body.requests;
    if (requests.every((r) => r.status !== 'queued' && r.status !== 'executing')) break;
  }
  assert.ok(requests.length <= 500, `kept ${requests.length} requests`);
  const clones = (await call(BASE, 'GET', '/api/v1/workflows')).body.workflows.filter((w: any) => w.id.startsWith('wf-exec-'));
  assert.ok(clones.length <= 100, `kept ${clones.length} cloned workflows`);
});
