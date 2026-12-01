import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, sleep, testServer } from './helpers.ts';

// The shadow recorder on the real server, with stand-in models: Laguna (OpenAI-style) and Inkling (Ollama). A fake game
// with a fake compiler stands in for Ashbound, so nothing real is called.
const srv = testServer(3926), BASE = srv.base;
const ID = 'ashbound.engine_code', MANIFOLD = 'manifold.supervisor_check', MINE = '```ts\nexport const a = 1;\n```', THEIRS = '```ts\nexport const b = 2;\n```';
let laguna: http.Server, inkling: http.Server, key = '';
let inklingWaits = false, cutOff = 0, lagunaDelayMs = 0, lagunaSays = MINE;
const asked: any[] = [], lagunaAsked: any[] = [];
const origin = (s: http.Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
const read = (req: http.IncomingMessage) => new Promise<any>((r) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => r(b ? JSON.parse(b) : {})); });

before(async () => {
  laguna = http.createServer(async (req, res) => {
    const body = await read(req);
    res.setHeader('Content-Type', 'application/json');
    if (req.url?.endsWith('/models')) return void res.end(JSON.stringify({ data: [{ id: 'poolside/laguna-s-2.1' }] }));
    if (!req.url?.endsWith('/chat/completions')) return void res.end('{}');
    lagunaAsked.push(body);
    setTimeout(() => res.end(JSON.stringify({ choices: [{ message: { content: lagunaSays } }] })), lagunaDelayMs);
  });
  inkling = http.createServer(async (req, res) => {
    const body = await read(req);
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/tags') return void res.end(JSON.stringify({ models: [{ name: 'inkling-2-mini:latest' }] }));
    if (req.url !== '/api/chat') return void res.end(JSON.stringify({ models: [], version: 'stub' }));
    asked.push(body);
    if (inklingWaits) return void res.on('close', () => { cutOff++; }); // never answers: only being stopped ends it
    res.end(JSON.stringify({ message: { role: 'assistant', content: THEIRS }, done: true }));
  });
  for (const s of [laguna, inkling]) await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const game = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-game-'));
  fs.mkdirSync(path.join(game, 'node_modules', '.bin'), { recursive: true });
  fs.mkdirSync(path.join(game, 'src'));
  fs.writeFileSync(path.join(game, 'tsconfig.json'), '{}');
  fs.writeFileSync(path.join(game, 'node_modules', '.bin', 'tsc'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  await srv.start({ NEXUSHUB_ASHBOUND_PATH: game });
  // 419c is a real machine by default: point it at a dead port before anything is asked, so nothing can reach it.
  assert.equal((await call(BASE, 'PUT', '/api/v1/providers/ollama-419c', { baseUrl: 'http://127.0.0.1:1', enabled: false })).status, 200);
  for (const [id, s] of [['lmstudio-macbook', laguna], ['ollama-macbook', inkling]] as const) {
    assert.equal((await call(BASE, 'PUT', `/api/v1/providers/${id}`, { baseUrl: origin(s) })).status, 200);
    await call(BASE, 'POST', `/api/v1/providers/${id}/test`);
  }
  key = (await call(BASE, 'POST', `/api/v1/services/${ID}/keys`, { caller: 'ashbound' })).body.apiKey;
});
after(async () => { await srv.stop(); for (const s of [laguna, inkling]) { s.closeAllConnections(); s.close(); } });

const ask = async (input: object = {}, options: object = {}) => {
  const r = await fetch(`${BASE}/v1/services/${ID}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key },
    body: JSON.stringify({ input: { prompt: 'Write it.', path: 'src/engine/a.ts', ...input }, options }) });
  return { status: r.status, body: await r.json() as any };
};
const row = async () => (await call(BASE, 'GET', '/api/v1/training/shadow-models')).body.services[ID]?.models['inkling-2-mini:latest (thinking: high)'];
const health = async () => (await call(BASE, 'GET', '/api/v1/system/health')).body;
const until = async (what: string, f: () => Promise<boolean> | boolean) => { for (let i = 0; i < 100; i++) { if (await f()) return; await sleep(50); } assert.fail(`never happened: ${what}`); };

test('a real request is shadowed at the same settings; the caller only ever sees Laguna', async () => {
  const r = await ask({}, { temperature: 0.7, maxTokens: 900 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.result.text, MINE);
  await until('the pair is measured', async () => (await row())?.measured === 1);
  assert.deepEqual([asked[0].options, asked[0].think], [{ temperature: 0.7, num_predict: 900 }, 'high']);
  assert.deepEqual([lagunaAsked[0].temperature, lagunaAsked[0].max_tokens], [0.7, 900]);
  assert.deepEqual(asked[0].messages, lagunaAsked[0].messages, 'the same instructions and question');
  const m = await row();
  assert.deepEqual([m.pairs, m.passed, m.mainPassed, m.notMeasured], [1, 1, 1, 0]);
});

test('JSON and a caller\'s thinking choice reach the candidate too', async () => {
  asked.length = 0;
  const schema = { type: 'object', properties: { a: { type: 'number' } } };
  lagunaSays = 'not JSON';
  assert.equal((await ask({}, { json: true, schema })).body.status, 'failed'); // nothing kept, so nothing shadowed
  lagunaSays = '{"a":1}';
  await ask({}, { json: true, schema });
  await until('the JSON request is shadowed', () => asked.length === 1);
  assert.deepEqual(asked[0].format, schema);
  await until('idle', async () => (await health()).busy.shadow === 0);
  lagunaSays = MINE;
  await ask({}, { think: false });
  await until('the second request is shadowed', () => asked.length === 2);
  assert.equal(asked[1].think, false);
  await until('idle', async () => (await health()).busy.shadow === 0);
});

test('shadow answers stay out of statistics, the Gallery, feedback and training', async () => {
  const stats = (await call(BASE, 'GET', `/api/v1/services/${ID}/calls/stats`)).body;
  assert.equal(stats.kept, 3, 'the three real answers only');
  const usage = (await call(BASE, 'GET', '/api/v1/services/overview')).body.services.find((s: any) => s.id === ID).usage;
  assert.deepEqual([usage.keptCalls, usage.awaitingFeedback], [3, 3]);
  const everywhere = JSON.stringify([
    (await call(BASE, 'GET', '/api/v1/products')).body,
    (await call(BASE, 'GET', '/api/v1/products/ashbound/gallery')).body,
    (await call(BASE, 'GET', `/api/v1/services/${ID}/training-export?level=VERIFIED`)).text,
  ]);
  assert.ok(!everywhere.includes('export const b'), 'Inkling\'s answer appears nowhere');
  const { default: Database } = await import('better-sqlite3');
  const db = new Database(srv.db, { readonly: true });
  await until('kept in their own table', () => (db.prepare('SELECT count(*) n FROM shadow_calls').get() as any).n === 3);
  const shadowId = (db.prepare('SELECT id FROM shadow_calls LIMIT 1').get() as any).id;
  db.close();
  const fb = await fetch(`${BASE}/v1/services/${ID}/feedback`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key }, body: JSON.stringify({ requestId: shadowId, level: 'VERIFIED' }) });
  assert.equal(fb.status, 404, 'feedback can never reach a shadow answer');
});

test('a live call arriving while the candidate works stops it; the skip is kept, the answer is not', async () => {
  inklingWaits = true;
  const before = await row(), was = asked.length;
  await ask();
  await until('the candidate is working', () => asked.length === was + 1);
  assert.equal((await health()).busy.shadow, 1, 'a deploy waits for it');
  // A real Manifold request reaches Laguna on the same Mac.
  lagunaDelayMs = 1500;
  const mkey = (await call(BASE, 'POST', `/api/v1/services/${MANIFOLD}/keys`, { caller: 'manifold' })).body.apiKey;
  const live = fetch(`${BASE}/v1/services/${MANIFOLD}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': mkey }, body: JSON.stringify({ input: { prompt: 'Check it.' } }) });
  await until('the candidate was stopped', () => cutOff === 1);
  assert.equal((await (await live).json() as any).provenance.provider, 'lmstudio-macbook', 'the live call is answered by the stand-in Laguna');
  lagunaDelayMs = 0;
  await until('idle', async () => (await health()).busy.shadow === 0);
  const now = await row();
  assert.deepEqual([now.pairs, now.skippedBusy], [before.pairs, before.skippedBusy + 1]);
});

test('a path that leaves src/ is refused before any model is asked', async () => {
  const was = lagunaAsked.length;
  assert.equal((await ask({ path: 'src/engine/../../x.ts' })).status, 400);
  assert.equal(lagunaAsked.length, was);
});

test('a deploy\'s drain stops the candidate, and its skip survives a restart', async () => {
  const was = asked.length, before = await row();
  await ask();
  await until('the candidate is working', () => asked.length === was + 1);
  await call(BASE, 'POST', '/api/v1/system/drain', { seconds: 60 });
  await until('stopped', async () => (await health()).busy.shadow === 0);
  assert.equal((await row()).skippedBusy, before.skippedBusy + 1);
  await srv.stop();
  await srv.start();
  assert.equal((await row()).skippedBusy, before.skippedBusy + 1);
});
