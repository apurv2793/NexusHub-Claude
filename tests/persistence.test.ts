import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import Database from 'better-sqlite3';
import { call, createApi, createWorkflow, sleep, testServer, waitForWorkflow } from './helpers.ts';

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
  // R1: an interrupted debate resumes instead of being marked failed.
  const resumed = await waitForWorkflow(BASE, wf.id, ['completed', 'failed']);
  assert.equal(resumed.status, 'completed', 'a debate interrupted by a restart did not resume');
  assert.ok(resumed.logs.some((l: any) => /resuming where it stopped/.test(l.message)));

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

test('X1: a save writes only the rows that changed and deletes only the rows that went away', async () => {
  const a = await createWorkflow(BASE, { title: 'x1-untouched' });
  const b = await createWorkflow(BASE, { title: 'x1-deleted' });
  await sleep(1000);
  const stamp = (id: string) => {
    const db = new Database(srv.db, { readonly: true });
    const row = db.prepare('SELECT updated_at FROM workflows WHERE id = ?').get(id) as { updated_at: string } | undefined;
    db.close();
    return row?.updated_at;
  };
  const before = stamp(a.id);
  assert.ok(before && stamp(b.id));
  assert.equal((await call(BASE, 'DELETE', `/api/v1/workflows/${b.id}`)).status < 300, true);
  const c = await createWorkflow(BASE, { title: 'x1-new' });
  await sleep(1000);
  assert.equal(stamp(b.id), undefined, 'deleted row still saved');
  assert.ok(stamp(c.id), 'new row not saved');
  assert.equal(stamp(a.id), before, 'an unchanged row was rewritten');
});

test('R1: a gateway request cut off by a restart resumes and settles; a second cut-off fails honestly', async () => {
  const api = await createApi(BASE);
  const req = (await call(BASE, 'POST', '/api/v1/orchestrator/dispatch', { apiId: api.id, taskTitle: 'r1' })).body.request;
  const twice = await createWorkflow(BASE, { title: 'r1-twice' });
  let r: any;
  for (let i = 0; i < 100 && r?.status !== 'completed'; i++) {
    await sleep(200);
    r = (await call(BASE, 'GET', '/api/v1/orchestrator/requests')).body.requests.find((x: any) => x.id === req.id);
  }
  assert.equal(r.status, 'completed');
  await sleep(1000);
  await srv.stop();

  // Rewind the request and its debate to "mid-run", as a crash would leave them.
  const db = new Database(srv.db);
  const patch = (table: string, id: string, f: (d: any) => any) => {
    const row = db.prepare(`SELECT data FROM ${table} WHERE id = ?`).get(id) as { data: string };
    db.prepare(`UPDATE ${table} SET data = ? WHERE id = ?`).run(JSON.stringify(f(JSON.parse(row.data))), id);
  };
  patch('orchestrator_requests', req.id, ({ completedAt: _c, resultSummary: _s, ...d }) => ({ ...d, status: 'executing' }));
  patch('workflows', r.workflowId, ({ consensusReport: _r, ...d }) => ({ ...d, status: 'running', rounds: [], currentRound: 1 }));
  patch('workflows', twice.id, (d) => ({ ...d, status: 'running', resumedAfterRestart: true }));
  db.close();
  await srv.start();

  for (let i = 0; i < 100; i++) {
    r = (await call(BASE, 'GET', '/api/v1/orchestrator/requests')).body.requests.find((x: any) => x.id === req.id);
    if (r.status !== 'executing') break;
    await sleep(200);
  }
  assert.equal(r.status, 'completed', 'the resumed request did not settle');
  const wf = await waitForWorkflow(BASE, r.workflowId, ['completed']);
  assert.ok(wf.logs.some((l: any) => /resuming where it stopped/.test(l.message)));
  const failed = await waitForWorkflow(BASE, twice.id, ['failed']);
  assert.ok(failed.logs.some((l: any) => /restarted twice/.test(l.message)));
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

test('owner 20 Nov: a database that still holds the removed Alibaba trial starts without it; other providers survive', async () => {
  await sleep(1000);
  await srv.stop();
  const db = new Database(srv.db);
  const row = (id: string, extra = {}) => JSON.stringify({ id, name: id, type: 'custom_openai', baseUrl: 'http://127.0.0.1:1', enabled: false, status: 'untested', availableModels: [], defaultModel: '', ...extra });
  db.prepare('INSERT OR REPLACE INTO providers (id, data, updated_at) VALUES (?, ?, ?)').run('alibaba-intl', row('alibaba-intl', { cloud: true, apiKeyFile: 'data/provider-keys/alibaba-modelstudio.key' }), 'x');
  db.prepare('INSERT OR REPLACE INTO providers (id, data, updated_at) VALUES (?, ?, ?)').run('prov-keep', row('prov-keep'), 'x');
  const before = (db.prepare('SELECT id FROM providers').all() as Array<{ id: string }>).map((r) => r.id);
  db.close();
  // Owner overrides naming the trial: a candidate and a backup on one deployment, the main on another.
  const overrides = `${srv.db}.deployment-overrides.json`;
  const keep = { provider: 'ollama-419c', model: 'gemma4:31b' };
  const trial = { provider: 'alibaba-intl', model: 'qwen3-max' };
  fs.writeFileSync(overrides, JSON.stringify({
    'seat.gemma': { stage: 'live', primary: keep, fallbacks: [trial, { provider: 'kimi-cloud', model: 'k' }], candidates: [{ ...trial, stage: 'candidate' }] },
    'seat.qwen': { stage: 'live', primary: trial, fallbacks: [keep] },
    'seat.laguna': { stage: 'live', primary: keep, fallbacks: [] },
  }));

  await srv.start();
  const ids = (await call(BASE, 'GET', '/api/v1/providers')).body.providers.map((p: any) => p.id);
  assert.ok(!ids.includes('alibaba-intl'), 'the trial provider is gone');
  assert.deepEqual(ids.sort(), before.filter((id) => id !== 'alibaba-intl').sort(), 'every other provider survives');
  const saved = JSON.parse(fs.readFileSync(overrides, 'utf8'));
  assert.deepEqual(saved['seat.gemma'], { stage: 'live', primary: keep, fallbacks: [{ provider: 'kimi-cloud', model: 'k' }], candidates: [] });
  assert.equal(saved['seat.qwen'], undefined, 'an override the trial served is dropped (the git map serves again)');
  assert.deepEqual(saved['seat.laguna'], { stage: 'live', primary: keep, fallbacks: [] }, 'untouched');
  await sleep(1000);
  const left = new Database(srv.db, { readonly: true });
  const stored = (left.prepare('SELECT id FROM providers').all() as Array<{ id: string }>).map((r) => r.id);
  left.close();
  assert.ok(!stored.includes('alibaba-intl') && stored.includes('prov-keep'), 'the database row is gone too');
});
