import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, openAiStub, testServer, type Stub } from './helpers.ts';

// Product extras step 5 (owner-approved design 29 Nov, §4 W1): a product's History — its decisions (what, why, who)
// and one line per day of its calls, from the call log (times only, never the text). Stub models only.
const srv = testServer(3948);
let stub: Stub;
const P = '/api/v1/products';
before(async () => {
  stub = await openAiStub({ ps: [{ name: 'qwen3.8:27b', size_vram: 1e9 }, { name: 'poolside/laguna-s-2.1', size_vram: 1e9 }], reply: 'model answer' });
  await srv.start();
  for (const p of ['ollama-419c', 'ollama-macbook', 'lmstudio-macbook']) await call(srv.base, 'PUT', `/api/v1/providers/${p}`, { baseUrl: stub.origin });
});
after(async () => { await srv.stop(); stub.close(); });
const uaeToday = () => new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 10);

test('decisions land in their product history, newest first, with who and why', async () => {
  assert.equal((await call(srv.base, 'POST', `${P}/greyspace/resume`)).status, 200);
  assert.equal((await call(srv.base, 'POST', `${P}/greyspace/pause`)).status, 200);
  assert.equal((await call(srv.base, 'PUT', `${P}/cineforge/toolbelt`, { toolbelt: 'pick', toolbeltItems: [], why: 'keep it small' })).status, 200);
  const g = (await call(srv.base, 'GET', `${P}/greyspace/history`)).body;
  assert.deepEqual(g.decisions.map((d: { what: string }) => d.what), ['Paused (read-only)', 'Resumed']);
  assert.equal(g.decisions[0].by, 'admin access', 'one admin token: it never claims to know who');
  const c = (await call(srv.base, 'GET', `${P}/cineforge/history`)).body;
  assert.equal(c.decisions[0].what, 'Toolbelt: 0 picked add-ons');
  assert.equal(c.decisions[0].why, 'keep it small');
  assert.equal((await call(srv.base, 'GET', `${P}/ashbound/history`)).body.decisions.length, 0, 'other products see none of it');
  assert.equal((await call(srv.base, 'GET', `${P}/nope/history`)).status, 404);
});

test('calls: one line per UAE day; the day opens its calls, never their text; keys are decisions', async () => {
  const k = await call(srv.base, 'POST', '/api/v1/services/nexushub.screenplay/keys', { caller: 'history-test' });
  assert.equal(k.status, 201, k.text);
  const r = await fetch(`${srv.base}/v1/services/nexushub.screenplay`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': k.body.apiKey }, body: JSON.stringify({ input: { prompt: 'SECRET-PROMPT-TEXT' } }) });
  assert.equal(r.status, 200, await r.text());
  let h: { callDays: Array<{ date: string; calls: number; errors: number; p50Ms: number | null }>; decisions: Array<{ what: string }> } = { callDays: [], decisions: [] };
  for (let i = 0; i < 20 && !h.callDays.length; i++) { await new Promise((s) => setTimeout(s, 100)); h = (await call(srv.base, 'GET', `${P}/cineforge/history`)).body; } // the call log is written async
  assert.equal(h.callDays.length, 1);
  assert.deepEqual({ ...h.callDays[0], p50Ms: typeof h.callDays[0].p50Ms }, { date: uaeToday(), calls: 1, errors: 0, p50Ms: 'number', byRecipe: 0, queued: 0 });
  assert.match(h.decisions[0].what, /Caller key made for history-test \(nexushub\.screenplay/);
  const day = await call(srv.base, 'GET', `${P}/cineforge/history/calls?date=${uaeToday()}`);
  assert.equal(day.body.calls.length, 1);
  assert.equal(day.body.calls[0].caller, 'history-test');
  assert.equal(day.text.includes('SECRET-PROMPT-TEXT'), false, 'never the call text');
  assert.equal((await call(srv.base, 'GET', `${P}/manifold/history`)).body.callDays.length, 0, 'not another product');
  assert.equal((await call(srv.base, 'GET', `${P}/cineforge/history/calls?date=today`)).status, 400);
  // Rotated logs (service-timings-<date>.jsonl) are read too.
  const at = new Date(Date.now() - 2 * 86_400_000).toISOString();
  fs.writeFileSync(path.join(path.dirname(srv.db), `service-timings-${at.slice(0, 10)}.jsonl`), `${JSON.stringify({ at, service: 'nexushub.screenplay', model: 'm', outcome: 'timeout', latencyMs: 9000, caller: 'old' })}\n`);
  const h2 = (await call(srv.base, 'GET', `${P}/cineforge/history`)).body;
  assert.equal(h2.callDays.length, 2);
  assert.equal(h2.callDays[1].errors, 1);
  assert.equal(h2.callDays[1].p50Ms, null, 'no answered call: no made-up time');
});
