import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';

// Studio v2 › Machines (owner, 19 Nov): book a window (quiet hours, clashes, next free slot, saved only on Confirm);
// load a model only if the machine keeps its 24 GB floor; unload one model.
const srv = testServer(3978);
const generated: string[] = [];
let fake: http.Server;
let loaded = [{ name: 'resident:1', size_vram: 30e9 }];

before(async () => {
  fake = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/ps') return void res.end(JSON.stringify({ models: loaded }));
      if (req.url === '/api/tags') return void res.end(JSON.stringify({ models: [{ name: 'big:1', size: 90e9 }, { name: 'small:1', size: 1e9 }, { name: 'resident:1', size: 30e9 }] }));
      if (req.url === '/api/generate') { generated.push(b); return void res.end('{"done":true}'); }
      res.end('{}');
    });
  });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
  await srv.start();
  const origin = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-419c', { baseUrl: origin })).status, 200);
});
after(async () => { await srv.stop(); fake.close(); });

/** A UAE-time ISO string for tomorrow at hh:mm. */
const tomorrow = (hm: string) => {
  const d = new Date(Date.now() + 4 * 3600_000 + 86_400_000).toISOString().slice(0, 10);
  return `${d}T${hm}+04:00`;
};

test('booking: inside 419c quiet hours is refused, with the next free slot', async () => {
  const r = await call(srv.base, 'POST', '/api/v1/bookings', { provider: 'ollama-419c', start: tomorrow('05:00'), end: tomorrow('08:00'), what: 'Stage 2 training', dryRun: true });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, false);
  assert.equal(r.body.checks.find((c: any) => c.id === 'quiet').ok, false);
  assert.ok(r.body.nextFree);
  assert.ok(Date.parse(r.body.nextFree.start) >= Date.parse(tomorrow('07:45')));
});

test('booking: a free window is saved on Confirm, shows in the calendar, and blocks a clash', async () => {
  const ok = await call(srv.base, 'POST', '/api/v1/bookings', { provider: 'ollama-419c', start: tomorrow('15:00'), end: tomorrow('18:00'), what: 'Stage 2 training' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.ok, true);
  const cal = (await call(srv.base, 'GET', '/api/v1/calendar')).body;
  assert.ok(cal.bookings.some((b: any) => b.what === 'Stage 2 training'));
  const clash = await call(srv.base, 'POST', '/api/v1/bookings', { provider: 'ollama-419c', start: tomorrow('16:00'), end: tomorrow('17:00'), what: 'other' });
  assert.equal(clash.status, 409);
  assert.equal(clash.body.checks.find((c: any) => c.id === 'clash').ok, false);
});

test('booking: bad input is refused', async () => {
  assert.equal((await call(srv.base, 'POST', '/api/v1/bookings', { provider: 'nope', start: tomorrow('10:00'), end: tomorrow('11:00'), what: 'x' })).status, 400);
  assert.equal((await call(srv.base, 'POST', '/api/v1/bookings', { provider: 'ollama-419c', start: tomorrow('11:00'), end: tomorrow('10:00'), what: 'x' })).status, 400);
  assert.equal((await call(srv.base, 'POST', '/api/v1/bookings', { provider: 'ollama-419c', start: tomorrow('09:00'), end: tomorrow('23:30'), what: 'x' })).status, 400);
});

test('load: refused when the machine would drop under the 24 GB floor; nothing sent', async () => {
  const r = await call(srv.base, 'POST', '/api/v1/system/providers/ollama-419c/load', { model: 'big:1' });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /24 GB floor/);
  assert.equal(generated.length, 0);
});

test('load: a model that fits is loaded', async () => {
  const r = await call(srv.base, 'POST', '/api/v1/system/providers/ollama-419c/load', { model: 'small:1' });
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(generated.at(-1)!).model, 'small:1');
});

test('load: YUGA models are refused', async () => {
  const r = await call(srv.base, 'POST', '/api/v1/system/providers/ollama-419c/load', { model: 'qwen3-koinon-t1:latest' });
  assert.equal(r.status, 400);
});

test('unload: one model only', async () => {
  loaded = [{ name: 'resident:1', size_vram: 30e9 }, { name: 'small:1', size_vram: 1e9 }];
  generated.length = 0;
  const r = await call(srv.base, 'POST', '/api/v1/system/providers/ollama-419c/unload', { model: 'small:1' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.unloadedModels, ['small:1']);
  assert.equal(generated.length, 1);
  assert.equal(JSON.parse(generated[0]).model, 'small:1');
});
