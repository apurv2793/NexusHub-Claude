import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import { ADMIN, JSON_ADMIN, KIMI_KEY, TOKEN, call, createApi, createWorkflow, openAiStub, testServer } from './helpers.ts';

const srv = testServer(3991);
const BASE = srv.base;
before(() => srv.start());
after(() => srv.stop());

// ---- S1: management API requires the admin token ----

test('S1: /api rejects requests without the admin token', async () => {
  for (const p of ['/api/v1/providers', '/api/v1/workflows', '/api/v1/published-apis', '/api/v1/system/monitor']) {
    assert.equal((await fetch(BASE + p)).status, 401, p);
  }
  const dispatch = await fetch(BASE + '/api/v1/orchestrator/dispatch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert.equal(dispatch.status, 401);
});

test('S1: /api accepts the token (Bearer) and a wrong token is refused', async () => {
  assert.equal((await fetch(BASE + '/api/v1/providers', { headers: ADMIN })).status, 200);
  assert.equal((await fetch(BASE + '/api/v1/providers', { headers: { Authorization: 'Bearer nope' } })).status, 401);
});

test('S1: cookie login works for browser + SSE clients', async () => {
  const bad = await fetch(BASE + '/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'wrong' }) });
  assert.equal(bad.status, 401);
  const ok = await fetch(BASE + '/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: TOKEN }) });
  assert.equal(ok.status, 200);
  const setCookie = ok.headers.get('set-cookie') ?? '';
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Strict/);
  const cookie = setCookie.split(';')[0];
  assert.equal((await fetch(BASE + '/api/v1/providers', { headers: { Cookie: cookie } })).status, 200);
});

test('S1: no wildcard CORS on /api; /v1 keeps it for external callers', async () => {
  const api = await fetch(BASE + '/api/v1/providers', { headers: ADMIN });
  assert.equal(api.headers.get('access-control-allow-origin'), null);
  const v1 = await fetch(BASE + '/v1/models');
  assert.equal(v1.headers.get('access-control-allow-origin'), '*');
});

test('S1: refuses to boot on a network interface without a token', () => {
  const r = spawnSync('npx', ['tsx', 'server/index.ts'], {
    env: { ...process.env, HOST: '0.0.0.0', NEXUSHUB_ADMIN_TOKEN: '', PORT: '3981', NEXUSHUB_DB: srv.db + '.boot', NODE_ENV: 'production' },
    encoding: 'utf8',
    timeout: 20000,
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Refusing to start/);
});

// ---- O4: health is real, unknown API paths are JSON 404 ----

test('O4: health is public JSON; unknown /api and /v1 paths are JSON 404', async () => {
  const h = await fetch(BASE + '/api/v1/system/health');
  assert.equal(h.status, 200);
  const body = await h.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.persistence.lastPersistError, null);
  const missing = await fetch(BASE + '/api/v1/definitely-not-a-route', { headers: ADMIN });
  assert.equal(missing.status, 404);
  assert.match(missing.headers.get('content-type') ?? '', /json/);
  assert.equal((await fetch(BASE + '/v1/nope')).status, 404);
});

test('O4: malformed JSON body returns a JSON 400, not a stack trace', async () => {
  const res = await fetch(BASE + '/api/v1/workflows', { method: 'POST', headers: JSON_ADMIN, body: '{not json' });
  assert.equal(res.status, 400);
  assert.match(res.headers.get('content-type') ?? '', /json/);
});

// ---- S2: provider keys never leave the server ----

test('S2: provider keys are never stored or returned (create, update, list, monitor)', async () => {
  const stub = await openAiStub();
  try {
    // Owner rule: keys live in files only, so a key sent in a request is refused, never stored.
    const refused = await call(BASE, 'POST', '/api/v1/providers', { name: 'keyed', type: 'custom_openai', baseUrl: stub.url, apiKey: 'sk-provider-secret-123' });
    assert.equal(refused.status, 400);
    fs.mkdirSync(`${srv.db}.keys`, { recursive: true });
    fs.writeFileSync(`${srv.db}.keys/keyed.key`, 'sk-provider-secret-123\n');
    const created = await call(BASE, 'POST', '/api/v1/providers', { name: 'keyed', type: 'custom_openai', baseUrl: stub.url, apiKeyFile: 'keyed.key' });
    assert.equal(created.status, 201);
    assert.equal(created.body.provider.hasApiKey, true);
    assert.ok(!created.text.includes('sk-provider-secret-123'));

    // An edit form posts an empty key when unchanged: allowed, and the key file still counts.
    const updated = await call(BASE, 'PUT', `/api/v1/providers/${created.body.provider.id}`, { name: 'renamed', apiKey: '' });
    assert.equal(updated.body.provider.name, 'renamed');
    assert.equal(updated.body.provider.hasApiKey, true);

    for (const p of ['/api/v1/providers', '/api/v1/system/monitor']) {
      const res = await call(BASE, 'GET', p);
      assert.ok(!res.text.includes('sk-provider-secret-123'), p);
      assert.ok(!res.text.includes('"apiKey"'), p);
      assert.ok(!res.text.includes(KIMI_KEY), p);
    }

    // ...and the key from the file is the one actually used on the wire.
    await call(BASE, 'POST', `/api/v1/providers/${created.body.provider.id}/test`);
    assert.ok(stub.auth.includes('Bearer sk-provider-secret-123'));
  } finally {
    stub.close();
  }
});

test('S2: the env Kimi key is never sent to a re-pointed provider', async () => {
  const stub = await openAiStub();
  const moved = await call(BASE, 'PUT', '/api/v1/providers/kimi-cloud', { baseUrl: stub.url });
  assert.equal(moved.status, 200);
  await call(BASE, 'POST', '/api/v1/providers/kimi-cloud/test');
  await call(BASE, 'POST', '/api/v1/system/benchmark', { providerId: 'kimi-cloud' });
  assert.ok(stub.auth.length > 0, 'expected the benchmark to reach the re-pointed endpoint');
  assert.ok(stub.auth.every((h) => !h.includes(KIMI_KEY)), `leaked: ${stub.auth.join(' | ')}`);
  stub.close();
});

// ---- S4: outbound-URL guard ----

test('S4: provider URLs outside the allowlist are rejected', async () => {
  for (const baseUrl of ['http://169.254.169.254/latest', 'http://192.168.1.10:11434', 'https://example.com/v1', 'file:///etc/passwd', 'not a url']) {
    const res = await call(BASE, 'POST', '/api/v1/providers', { name: 'x', type: 'custom_openai', baseUrl });
    assert.equal(res.status, 400, baseUrl);
  }
  const put = await call(BASE, 'PUT', '/api/v1/providers/kimi-cloud', { baseUrl: 'http://10.0.0.5:8080/v1' });
  assert.equal(put.status, 400);
  // Loopback and the tailnet range stay usable.
  assert.equal((await call(BASE, 'POST', '/api/v1/providers', { name: 'tail', type: 'ollama', baseUrl: 'http://100.96.87.0:11434' })).status, 201);
});

test('S4: tailscale node IP must be a literal IP', async () => {
  const bad = await call(BASE, 'POST', '/api/v1/tailscale/nodes', { name: 'x', tailscaleIp: 'evil.example.com/path?' });
  assert.equal(bad.status, 400);
  const good = await call(BASE, 'POST', '/api/v1/tailscale/nodes', { name: 'ok', tailscaleIp: '100.64.0.9' });
  assert.equal(good.status, 201);
});

test('S4: webhook to a private address is rejected', async () => {
  for (const webhookUrl of ['http://127.0.0.1:9/hook', 'http://169.254.169.254/', 'http://10.1.2.3/hook']) {
    const res = await call(BASE, 'POST', '/api/v1/workflows', { title: 't', taskDescription: 'd', protocol: 'dialectic', agents: [], webhookUrl });
    assert.equal(res.status, 400, webhookUrl);
  }
});

// ---- S5: update routes only accept whitelisted fields ----

test('S5: PUT cannot overwrite server-owned fields', async () => {
  const api = await createApi(BASE);
  const res = await call(BASE, 'PUT', `/api/v1/published-apis/${api.id}`, {
    id: 'hacked', apiKeyHash: 'deadbeef', apiKey: 'nx_live_mine', activeExecutions: 99, totalRequests: 12345, name: 'renamed',
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.api.id, api.id);
  assert.equal(res.body.api.name, 'renamed');
  assert.equal(res.body.api.activeExecutions, 0);
  assert.equal(res.body.api.totalRequests, 0);
  // The attacker-chosen key does not work; the real one still does.
  const forged = await fetch(`${BASE}/v1/run/${api.slug}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': 'nx_live_mine' }, body: JSON.stringify({ task: 'x', dry_run: true }) });
  assert.equal(forged.status, 401);
  const real = await fetch(`${BASE}/v1/run/${api.slug}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': api.apiKey }, body: JSON.stringify({ task: 'x', dry_run: true }) });
  assert.equal(real.status, 202);

  const tpl = (await call(BASE, 'GET', '/api/v1/templates')).body.templates.find((t: any) => t.isBuiltIn);
  assert.ok(tpl, 'expected a built-in template in seed data');
  const put = await call(BASE, 'PUT', `/api/v1/templates/${tpl.id}`, { isBuiltIn: false, id: 'hacked', stats: { usageCount: 999 } });
  assert.equal(put.body.template.id, tpl.id);
  assert.equal(put.body.template.isBuiltIn, true);
  assert.notEqual(put.body.template.stats?.usageCount, 999);

  const prov = await call(BASE, 'PUT', '/api/v1/providers/simulation-dryrun', { id: 'hacked', status: 'online', resources: { vramUsedMb: 1 } });
  assert.equal(prov.body.provider.id, 'simulation-dryrun');
});

// ---- S3: gateway keys ----

test('S3: keys that shipped in public seed data are dead', async () => {
  for (const [slug, key] of [['ledger-consensus-evaluator', 'nx_live_948f2c31e78041a9bc49'], ['adversarial-security-triage', 'nx_live_83b10ea98d752c00fa81']]) {
    const res = await fetch(`${BASE}/v1/run/${slug}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key }, body: JSON.stringify({ task: 'x', dry_run: true }) });
    assert.equal(res.status, 401, slug);
  }
});

test('S3: key is strong, returned once, never listed, and rotation kills the old one', async () => {
  const api = await createApi(BASE);
  assert.match(api.apiKey, /^nx_live_[A-Za-z0-9_-]{32}$/);

  const list = await call(BASE, 'GET', '/api/v1/published-apis');
  assert.ok(!list.text.includes(api.apiKey));
  assert.ok(!list.text.includes('apiKeyHash'));
  const listed = list.body.apis.find((a: any) => a.id === api.id);
  assert.equal(listed.hasKey, true);
  assert.equal(listed.apiKey, undefined);

  const run = (key: string) => fetch(`${BASE}/v1/run/${api.slug}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key }, body: JSON.stringify({ task: 'x', dry_run: true }) });
  assert.equal((await run(api.apiKey)).status, 202);

  const rotated = await call(BASE, 'POST', `/api/v1/published-apis/${api.id}/rotate-key`);
  assert.equal(rotated.status, 200);
  assert.notEqual(rotated.body.apiKey, api.apiKey);
  assert.equal((await run(api.apiKey)).status, 401);
  assert.equal((await run(rotated.body.apiKey)).status, 202);
});

// Keep this test LAST in the file: it deliberately trips the per-IP throttle.
test('S3: repeated bad keys are throttled (429), even for a then-valid key', async () => {
  const api = await createApi(BASE);
  let last = 0;
  for (let i = 0; i < 15; i++) {
    last = (await fetch(BASE + '/v1/models', { headers: { 'x-api-key': `nx_live_wrong_${i}` } })).status;
  }
  assert.equal(last, 429);
  const res = await fetch(`${BASE}/v1/run/${api.slug}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': api.apiKey }, body: JSON.stringify({ task: 'x', dry_run: true }) });
  assert.equal(res.status, 429);
  await createWorkflow(BASE); // management API is unaffected by the gateway throttle
});
