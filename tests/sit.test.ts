import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';

// SIT (owner, 19 Nov): the test copy may read the fleet but must never change what is loaded on it.
const srv = testServer(3981);
let hits = 0;
let fake: http.Server;

before(async () => {
  // A fake Ollama that counts every request; SIT must not send it a single one for fleet-changing actions.
  fake = http.createServer((_req, res) => { hits++; res.setHeader('Content-Type', 'application/json'); res.end('{"models":[{"name":"m:1","size_vram":1}]}'); });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
  await srv.start({ NEXUSHUB_SIT: 'true' });
  const origin = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: origin })).status, 200);
  hits = 0;
});
after(async () => { await srv.stop(); fake.close(); });

test('SIT: health says env sit', async () => {
  const h = await (await fetch(srv.base + '/api/v1/system/health')).json();
  assert.equal(h.env, 'sit');
});

test('SIT: unload is a dry run and never reaches the model server', async () => {
  const r = await call(srv.base, 'POST', '/api/v1/system/providers/ollama-macbook/unload');
  assert.equal(r.status, 200);
  assert.equal(r.body.dryRun, true);
  assert.match(r.body.message, /SIT/);
  assert.equal(hits, 0);
});

test('SIT: free GPU memory and benchmarks are dry runs too', async () => {
  for (const p of ['/api/v1/tailscale/nodes/ts-macbook/purge-vram', '/api/v1/tailscale/nodes/ts-macbook/benchmark', '/api/v1/system/benchmark']) {
    const r = await call(srv.base, 'POST', p);
    assert.equal(r.status, 200, p);
    assert.equal(r.body.dryRun, true, p);
  }
  assert.equal(hits, 0);
});
