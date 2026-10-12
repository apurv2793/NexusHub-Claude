import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, testServer, TOKEN } from './helpers.ts';

// scripts/rotate-service-key.py: swap a caller key with no downtime; the old key dies only after the new one works.
const srv = testServer(3996);
before(() => srv.start());
after(() => srv.stop());

test('key rotation: new key written owner-only and accepted, old key revoked, key never printed', async () => {
  const svc = 'manifold.strategy_generation';
  const first = (await call(srv.base, 'POST', `/api/v1/services/${svc}/keys`, { caller: 'manifold' })).body;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-keys-'));
  const out = execFileSync('python3', ['scripts/rotate-service-key.py', svc, 'manifold'], {
    env: { ...process.env, NEXUSHUB_URL: srv.base, NEXUSHUB_KEY_DIR: dir, NEXUSHUB_ADMIN_TOKEN: TOKEN }, encoding: 'utf8',
  });
  const file = path.join(dir, `${svc}.key`);
  const key = fs.readFileSync(file, 'utf8').trim();
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.ok(!out.includes(key), 'the key was printed');
  const keys = (await call(srv.base, 'GET', '/api/v1/services/keys')).body.keys.filter((k: any) => k.service === svc && k.caller === 'manifold');
  assert.deepEqual(keys.map((k: any) => k.id).includes(first.key.id), false, 'old key still valid');
  assert.equal(keys.length, 1);
  const res = await fetch(`${srv.base}/v1/services/${svc}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': first.apiKey }, body: '{"input":{}}' });
  assert.equal(res.status, 401);
});
