import http from 'node:http';
import type { AddressInfo } from 'node:net';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';

// Model service (docs/SERVICES.md): manifold.strategy_generation → the deployment
// map's model (Ornith, else its listed fallback), per-caller keys, one envelope.

const srv = testServer(3996);
const BASE = srv.base;
let models = ['ornith-1.5:35b', 'qwen3.8:27b'];
let reply = '{"strategyName":"S1","economicThesis":"t","definition":{}}';
const bodies: any[] = [];
let stubDelayMs = 0;
let stub: http.Server;

before(async () => {
  // Stand-in for 419c's Ollama: lists `models`, answers /api/chat (and raw /api/generate) with `reply`.
  stub = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/tags') return void res.end(JSON.stringify({ models: models.map((name) => ({ name })) }));
      if (req.url === '/api/ps' || req.url === '/api/version') return void res.end(JSON.stringify({ models: [], version: 'stub' }));
      bodies.push(JSON.parse(b || '{}'));
      if (stubDelayMs) return void setTimeout(() => answer(), stubDelayMs);
      return void answer();
      function answer() {
      const meta = { done: true, eval_count: 7, load_duration: 2_000_000 };
      res.end(JSON.stringify(req.url === '/api/generate' ? { response: reply, ...meta } : { message: { role: 'assistant', content: reply }, ...meta }));
      }
    });
  });
  await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r));
  await srv.start();
  const origin = `http://127.0.0.1:${(stub.address() as AddressInfo).port}`;
  assert.equal((await call(BASE, 'PUT', '/api/v1/providers/ollama-419c', { baseUrl: origin })).status, 200);
  await call(BASE, 'POST', '/api/v1/providers/ollama-419c/test');
});
after(async () => {
  await srv.stop();
  stub.close();
});

const svc = async (body: unknown, key?: string) => {
  const r = await fetch(`${BASE}/v1/services/manifold.strategy_generation`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(key ? { 'x-api-key': key } : {}) },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
};
const ask = { input: { system: 'You are the quant core.', prompt: 'Devise a thesis. JSON only.' }, options: { json: true, temperature: 0.65 } };

test('model service: keys, JSON answer from Ornith, measured provenance, revocation', async () => {
  const list = await (await fetch(`${BASE}/v1/services`)).json();
  assert.ok(list.services.some((s: any) => s.id === 'manifold.strategy_generation' && s.kind === 'model' && s.available));
  assert.equal((await svc(ask)).status, 401, 'a key is required');
  assert.equal((await svc(ask, 'nx_live_wrong')).status, 401);

  const created = await call(BASE, 'POST', '/api/v1/services/manifold.strategy_generation/keys', { caller: 'manifold' });
  assert.equal(created.status, 201, created.text);
  const key = created.body.apiKey as string;
  const listed = await call(BASE, 'GET', '/api/v1/services/keys');
  assert.ok(!JSON.stringify(listed.body).includes(key) && !JSON.stringify(listed.body).includes('keyHash'), 'keys are never returned again');

  const ok = await svc(ask, key);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.status, 'ok');
  assert.equal(ok.body.result.json.strategyName, 'S1');
  assert.equal(ok.body.provenance.model, 'ornith-1.5:35b');
  assert.equal(ok.body.provenance.provider, 'ollama-419c');
  assert.equal(ok.body.provenance.usedFallback, false);
  assert.equal(ok.body.provenance.loadMs, 2);
  assert.equal(ok.body.provenance.tokens, 7);
  const sent = bodies.at(-1);
  assert.equal(sent.model, 'ornith-1.5:35b');
  assert.equal(typeof sent.format, 'object', 'the card’s answer format reaches the model, not just "json"');
  assert.deepEqual(sent.format.required, ['universe', 'sizing', 'rebalance', 'risk'], 'fallback = Manifold recipe format (ST-1)');
  assert.ok(sent.format.definitions.rule, 'nested rule format is forced too');
  assert.equal(sent.format.$comment, undefined);
  assert.equal(sent.options.temperature, 0.65);
  assert.deepEqual(sent.messages.map((m: any) => m.role), ['system', 'user']);

  // JSON asked for, prose returned: an honest failure, with the text kept.
  reply = 'Here is a thesis in words.';
  const bad = await svc(ask, key);
  assert.equal(bad.body.status, 'failed');
  assert.match(bad.body.error, /valid JSON/);
  assert.equal(bad.body.result.text, 'Here is a thesis in words.');
  reply = '{"strategyName":"S2"}';

  const revoked = await call(BASE, 'DELETE', `/api/v1/services/keys/${created.body.key.id}`);
  assert.equal(revoked.status, 200);
  assert.equal((await svc(ask, key)).status, 401, 'a revoked key stops working');
});

test('model service: Ornith missing → the listed fallback serves, named with its reason', async () => {
  const key = (await call(BASE, 'POST', '/api/v1/services/manifold.strategy_generation/keys', { caller: 'manifold' })).body.apiKey;
  models = ['qwen3.8:27b'];
  await call(BASE, 'POST', '/api/v1/providers/ollama-419c/test');
  const r = await svc(ask, key);
  assert.equal(r.body.status, 'ok', JSON.stringify(r.body));
  assert.equal(r.body.provenance.model, 'qwen3.8:27b');
  assert.equal(r.body.provenance.usedFallback, true);
  assert.equal(bodies.at(-1).raw, true, 'Qwen goes through Ollama raw mode (its tool-call reader crashes)');
  assert.ok(r.body.provenance.reason);
  assert.ok(bodies.at(-1).prompt.endsWith('<|im_start|>assistant\n'), 'thinking unset: the model\'s default');
  // Study 2 (15 Nov): think:false used to be ignored in raw mode.
  assert.equal((await svc({ ...ask, options: { ...ask.options, think: false } }, key)).body.status, 'ok');
  assert.ok(bodies.at(-1).prompt.endsWith('<|im_start|>assistant\n<think>\n\n</think>\n\n'), 'thinking off: the empty think block');

  models = ['gemma4:31b']; // second fallback (owner 2026-10-11: the strategy factory pins Gemma too)
  await call(BASE, 'POST', '/api/v1/providers/ollama-419c/test');
  const g = await svc(ask, key);
  assert.equal(g.body.provenance?.model, 'gemma4:31b', JSON.stringify(g.body));

  models = ['mistral:latest']; // none of the listed models: loud 503, never an unlisted model
  await call(BASE, 'POST', '/api/v1/providers/ollama-419c/test');
  assert.equal((await svc(ask, key)).status, 503);
});

test('feedback: the caller verifies its own calls; only verified calls reach the training export', async () => {
  models = ['ornith-1.5:35b', 'qwen3.8:27b'];
  await call(BASE, 'POST', '/api/v1/providers/ollama-419c/test');
  reply = '{"strategyName":"S3","economicThesis":"t","definition":{}}';
  const key = (await call(BASE, 'POST', '/api/v1/services/manifold.strategy_generation/keys', { caller: 'manifold' })).body.apiKey;
  const other = (await call(BASE, 'POST', '/api/v1/services/manifold.strategy_generation/keys', { caller: 'someone-else' })).body.apiKey;
  const fbk = async (body: unknown, k: string) => {
    const r = await fetch(`${BASE}/v1/services/manifold.strategy_generation/feedback`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': k }, body: JSON.stringify(body),
    });
    return { status: r.status, body: await r.json() };
  };
  const a = (await svc({ ...ask, options: { ...ask.options, callerRef: 'manifold-claude:generateStrategy' } }, key)).body.requestId;
  const b = (await svc(ask, key)).body.requestId;
  const c = (await svc(ask, key)).body.requestId;

  assert.equal((await fbk({ requestId: a, level: 'VERIFIED' }, other)).status, 403, 'another caller cannot verify it');
  assert.equal((await fbk({ requestId: a, level: 'NOT_VERIFIED' }, key)).status, 400, 'a rejection names the failed check');
  assert.equal((await fbk({ requestId: 'req-nope', level: 'VERIFIED' }, key)).status, 404);
  assert.equal((await fbk({ requestId: a, level: 'VERIFIED' }, key)).status, 200);
  const bt = await fbk({ requestId: b, level: 'BACKTESTED', runId: 'run-7', results: { inSample: { sharpe: 3.1 }, outOfSample: { sharpe: 0.6 } } }, key);
  assert.equal(bt.status, 200);
  assert.equal((await fbk({ requestId: c, level: 'NOT_VERIFIED', failedCheck: 'V5_SCHEMA' }, key)).status, 200);

  const stats = await call(BASE, 'GET', '/api/v1/services/manifold.strategy_generation/calls/stats');
  assert.equal(stats.body.levels.VERIFIED, 1);
  assert.equal(stats.body.levels.BACKTESTED, 1);
  assert.equal(stats.body.levels.NOT_VERIFIED, 1);
  assert.equal(stats.body.verifiedRate7d, 0.67);

  const fmt = (await call(BASE, 'GET', '/api/v1/services/manifold.strategy_generation/training-export?level=VERIFIED')).text.trim().split('\n').map((l: string) => JSON.parse(l));
  assert.deepEqual(fmt.map((r: any) => r.requestId).sort(), [a, b].sort(), 'NOT_VERIFIED and unchecked calls never export');
  assert.equal(fmt[0].system, 'You are the quant core.');
  const quality = await call(BASE, 'GET', '/api/v1/services/manifold.strategy_generation/training-export?level=BACKTESTED');
  assert.ok(quality.text.includes('"outOfSample":{"sharpe":0.6}'));
  assert.ok(!quality.text.includes('3.1'), 'in-sample numbers are never kept');
  assert.equal((await fetch(`${BASE}/api/v1/services/manifold.strategy_generation/training-export?level=VERIFIED`)).status, 401, 'export is admin-only');

  // Owner, 2026-10-13: PAPER_HELD and GRADUATED follow BACKTESTED; a level only moves up and keeps earlier results.
  const paper = { paperFrom: '2026-10-01', paperTo: '2026-10-29', perYearPct: 14.2, maxDrawdownPct: 3.1 };
  assert.equal((await fbk({ requestId: b, level: 'PAPER_HELD', runId: 'run-7' }, key)).status, 400, 'paper results are required');
  assert.equal((await fbk({ requestId: b, level: 'PAPER_HELD', runId: 'run-7', paper }, key)).status, 200);
  assert.equal((await fbk({ requestId: b, level: 'BACKTESTED', runId: 'run-7', results: { outOfSample: { sharpe: 0.1 } } }, key)).status, 409, 'never down');
  assert.equal((await fbk({ requestId: b, level: 'NOT_VERIFIED', failedCheck: 'X' }, key)).status, 409, 'never from verified to rejected');
  assert.equal((await fbk({ requestId: b, level: 'GRADUATED', runId: 'run-7', paper: { ...paper, paperTo: '2027-04-01' } }, key)).status, 200);
  const grad = (await call(BASE, 'GET', '/api/v1/services/manifold.strategy_generation/training-export?level=PAPER_HELD')).text.trim().split('\n').map((l: string) => JSON.parse(l));
  assert.deepEqual(grad.map((r: any) => [r.requestId, r.level]), [[b, 'GRADUATED']], 'a level exports that level and above');
  assert.deepEqual(grad[0].outOfSample, { sharpe: 0.6 }, 'the backtest result survives the upgrade');
  assert.equal(grad[0].paper.paperTo, '2027-04-01');
  const bq = await call(BASE, 'GET', '/api/v1/services/manifold.strategy_generation/training-export?level=BACKTESTED');
  assert.ok(bq.text.includes(b), 'upgraded calls stay in the quality set');
  assert.equal((await call(BASE, 'GET', '/api/v1/services/manifold.strategy_generation/calls/stats')).body.levels.GRADUATED, 1);
});

test('manifold.learning: its own service and key for Manifold\'s learning jobs, same models as strategy', async () => {
  models = ['ornith-1.5:35b', 'qwen3.8:27b'];
  await call(BASE, 'POST', '/api/v1/providers/ollama-419c/test');
  reply = '{"lesson":"x"}';
  const key = (await call(BASE, 'POST', '/api/v1/services/manifold.learning/keys', { caller: 'manifold' })).body.apiKey;
  const strategyKey = (await call(BASE, 'POST', '/api/v1/services/manifold.strategy_generation/keys', { caller: 'manifold' })).body.apiKey;
  const go = (k: string) => fetch(`${BASE}/v1/services/manifold.learning`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': k },
    body: JSON.stringify({ input: { prompt: 'post-mortem' }, options: { json: true, model: 'qwen3.8:27b', callerRef: 'manifold-claude:learning:j1:2026-10-14' } }),
  });
  assert.equal((await go(strategyKey)).status, 401, 'a strategy key does not open the learning service');
  const r = await go(key);
  const body = await r.json();
  assert.equal(body.status, 'ok', JSON.stringify(body));
  assert.equal(body.provenance.model, 'qwen3.8:27b');
});

test('maker-checker: a caller pins one of the service\'s models; a pinned call never falls back', async () => {
  const key = (await call(BASE, 'POST', '/api/v1/services/manifold.supervisor_check/keys', { caller: 'manifold' })).body.apiKey;
  models = ['ornith-1.5:35b', 'qwen3.8:27b'];
  await call(BASE, 'POST', '/api/v1/providers/ollama-419c/test');
  const check = async (options: Record<string, unknown>) => {
    const r = await fetch(`${BASE}/v1/services/manifold.supervisor_check`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key },
      body: JSON.stringify({ input: { prompt: 'Mission … proposed call …' }, options }),
    });
    return { status: r.status, body: await r.json() };
  };
  reply = '{"verdict":"APPROVE","reason":"matches the mission","corrected_call":null}';
  const ok = await check({ model: 'qwen3.8:27b', json: true });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.provenance.model, 'qwen3.8:27b', 'the reply names the model that answered');
  assert.equal(ok.body.provenance.reason, 'pinned by caller');
  assert.equal(ok.body.result.json.verdict, 'APPROVE');
  assert.equal(bodies.at(-1).format.properties.verdict.enum.join(), 'APPROVE,CHALLENGE', "the card's checker schema is forced");

  // Trial 2026-10-08: Laguna computed the order-cap breach, then approved anyway. Such an APPROVE is refused.
  reply = '{"checks":[{"rule":"one order <= 25% of its sleeve","observed":"41%","limit":"25%","pass":false}],"verdict":"APPROVE","reason":"market order","corrected_call":null}';
  const bad = await check({ model: 'qwen3.8:27b', json: true });
  assert.equal(bad.body.status, 'failed');
  assert.match(bad.body.error, /approved although its own check failed \(one order <= 25% of its sleeve\)/);
  reply = '{"checks":[{"rule":"one order <= 25% of its sleeve","observed":"41%","limit":"25%","pass":false}],"verdict":"CHALLENGE","reason":"over the cap","corrected_call":null}';
  assert.equal((await check({ model: 'qwen3.8:27b', json: true })).body.status, 'ok', 'a CHALLENGE with a failing check is consistent');
  assert.equal((await check({ model: 'gemma4:31b' })).status, 400, 'only the service\'s own models can be pinned');
  // Laguna's provider switched off: a call pinned to Laguna is a 503, never a quiet switch to Qwen.
  assert.equal((await call(BASE, 'PUT', '/api/v1/providers/lmstudio-macbook', { enabled: false })).status, 200);
  const down = await check({ model: 'poolside/laguna-s-2.1' });
  assert.equal(down.status, 503, JSON.stringify(down.body));
  assert.match(down.body.error.message ?? JSON.stringify(down.body), /pinned model poolside\/laguna-s-2.1 cannot serve/);

  const own = { type: 'object', properties: { status: { type: 'string' } }, required: ['status'] };
  assert.equal((await check({ model: 'qwen3.8:27b', json: true, schema: own })).status, 200);
  assert.deepEqual(bodies.at(-1).format, own, "a caller's own schema replaces the card's");
  assert.equal((await check({ schema: ['not', 'a', 'schema'] })).status, 400);
});

test('greyspace.check: house-rule lint per file + a compile of the project (compile skipped without Unity)', async () => {
  const key = (await call(BASE, 'POST', '/api/v1/services/greyspace.check/keys', { caller: 'greyspace' })).body.apiKey;
  const post = async (input: unknown) => {
    const r = await fetch(`${BASE}/v1/services/greyspace.check`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key }, body: JSON.stringify({ input }) });
    return { status: r.status, body: await r.json() };
  };
  const good = 'using UnityEngine;\npublic static class NxProbe { public static int Twice(int x) => Mathf.Max(0, x * 2); }';
  const bad = 'using UnityEngine;\npublic class NxProbe2 : MonoBehaviour { void Start(){ var m = Shader.Find("URP/Lit"); } }';
  const r = await post({ files: [{ name: 'NxProbe.cs', code: good }, { name: 'NxProbe2.cs', code: bad }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.result.lint, { 'NxProbe.cs': [], 'NxProbe2.cs': ['Shader.Find'] });
  assert.equal(r.body.result.pass, false, 'a broken house rule fails the check');
  assert.equal(r.body.provenance.model, null, 'no model involved');
  if (r.body.result.compile.checked) assert.equal(r.body.result.compile.ok, true, r.body.result.compile.errors.join('\n'));
  assert.equal((await post({ files: [{ name: '../../etc/passwd', code: 'x' }] })).status, 400, 'file names are plain .cs names');
});

test('busy service: a call waits for a free slot instead of being refused; the wait is reported', async () => {
  const key = (await call(BASE, 'POST', '/api/v1/services/manifold.strategy_generation/keys', { caller: 'manifold' })).body.apiKey;
  models = ['ornith-1.5:35b', 'qwen3.8:27b'];
  await call(BASE, 'POST', '/api/v1/providers/ollama-419c/test');
  reply = '{"strategyName":"S1","economicThesis":"t","definition":{}}';
  stubDelayMs = 400;
  try {
    const rs = await Promise.all([1, 2, 3].map(() => svc(ask, key))); // the card allows 2 at once
    assert.deepEqual(rs.map((r) => r.status), [200, 200, 200]);
    assert.ok(rs.some((r) => r.body.provenance.queueMs >= 200), 'the third call waited for a slot');
  } finally {
    stubDelayMs = 0;
  }
});

test('JSON requested: a reply that is only reasoning is a clear failure, never passed off as the answer', async () => {
  const { localComplete } = await import('../server/services/brain.ts');
  const lm = http.createServer((_q, r) => { r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify({ choices: [{ message: { content: '', reasoning_content: 'Let me analyze… But wait…' } }] })); });
  await new Promise<void>((ok) => lm.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(lm.address() as AddressInfo).port}/v1`;
  try {
    const p = { id: 'lm', name: 'LM stub', type: 'openai', baseUrl: url } as any;
    await assert.rejects(localComplete(p, 'm', 's', 'u', { json: true }), /used its whole answer budget reasoning/);
    assert.equal(await localComplete(p, 'm', 's', 'u'), 'Let me analyze… But wait…', 'plain text keeps the old fallback');
  } finally {
    lm.close();
  }
});

test('calendar: read-only, lists bookings, recurring slots and what is available now', async () => {
  const r = await fetch(`${BASE}/v1/calendar`);
  assert.equal(r.status, 200);
  const c = await r.json();
  assert.equal(c.timezone, 'Asia/Dubai');
  assert.ok(Array.isArray(c.bookings) && Array.isArray(c.recurring) && Array.isArray(c.now));
  assert.ok(c.recurring.some((x: any) => /rotation/.test(x.what)));
});

test('timing log: every model-service call is logged with its outcome and time (no call text)', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const file = path.join(path.dirname(srv.db), 'service-timings.jsonl');
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').length : 0;
  models = ['ornith-1.5:35b', 'qwen3.8:27b'];
  await call(BASE, 'POST', '/api/v1/providers/ollama-419c/test');
  const key = (await call(BASE, 'POST', '/api/v1/services/manifold.strategy_generation/keys', { caller: 'manifold' })).body.apiKey;
  const ok = await svc({ ...ask, options: { ...ask.options, model: 'ornith-1.5:35b', callerRef: 'manifold-claude:factory:t1', think: false } }, key);
  assert.equal(ok.body.status, 'ok', JSON.stringify(ok.body));
  // Thinking on/off comparison (owner 2026-10-15): the caller's choice reaches Ollama and is logged.
  assert.equal(bodies.at(-1).think, false);
  assert.equal((await svc({ ...ask, options: { ...ask.options, think: 'no' } }, key)).status, 400);
  models = ['mistral:latest']; // nothing listed can serve → 503 before any model runs; logged as 'unavailable'
  await call(BASE, 'POST', '/api/v1/providers/ollama-419c/test');
  assert.equal((await svc({ ...ask, options: { ...ask.options, callerRef: 'manifold-claude:factory:t2' } }, key)).status, 503);
  // The log is written in the background (NH-3), so give the last line a moment to land (419c CI, 25 Oct).
  let lines: Array<Record<string, any>> = [];
  for (let i = 0; i < 50; i++) {
    lines = fs.readFileSync(file, 'utf8').trim().split('\n').slice(before).map((l: string) => JSON.parse(l));
    if (lines.some((l) => l.callerRef === 'manifold-claude:factory:t2')) break;
    await new Promise((r) => setTimeout(r, 20));
  }
  const mine = lines.find((l) => l.callerRef === 'manifold-claude:factory:t1') as any;
  assert.ok(mine, 'the successful call is logged');
  assert.deepEqual([mine.service, mine.model, mine.outcome, mine.pinned], ['manifold.strategy_generation', 'ornith-1.5:35b', 'ok', true]);
  assert.equal(typeof mine.latencyMs, 'number');
  assert.equal(mine.deadlineSeconds, 900); // owner 2026-10-15: 600 → 900 s
  assert.equal(mine.think, false);
  assert.ok(!('prompt' in mine) && !('output' in mine) && !('input' in mine), 'no call text in the timing log');
  // An unreachable machine counts against availability, so the benchmark sees outages too.
  const down = lines.find((l) => l.callerRef === 'manifold-claude:factory:t2') as any;
  assert.deepEqual([down?.outcome, down?.latencyMs], ['unavailable', 0]);
  models = ['ornith-1.5:35b', 'qwen3.8:27b'];
  await call(BASE, 'POST', '/api/v1/providers/ollama-419c/test');
});

test('screenplay service (CineForge E1): caller schema forced, thinking off by default, Ornith first', async () => {
  // A trimmed copy of CineForge's 1-idea rung schema (the caller sends its own per call).
  const schema = { type: 'object', additionalProperties: false, required: ['premise', 'theme'], properties: { premise: { type: 'string' }, theme: { type: 'string' } } };
  models = ['ornith-1.5:35b', 'qwen3.8:27b'];
  await call(BASE, 'POST', '/api/v1/providers/ollama-419c/test');
  const key = (await call(BASE, 'POST', '/api/v1/services/nexushub.screenplay/keys', { caller: 'cineforge' })).body.apiKey;
  const post = (options: Record<string, unknown>) => fetch(`${BASE}/v1/services/nexushub.screenplay`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key },
    body: JSON.stringify({ input: { system: 'You are a screenwriter.', prompt: 'A lighthouse keeper finds a message in a bottle.' }, options: { json: true, schema, callerRef: 'cineforge:idea:1', ...options } }),
  }).then(async (r) => ({ status: r.status, body: await r.json() }));
  reply = '{"premise":"A keeper finds a bottle.","theme":"Hope"}';
  const r = await post({});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.result.json, { premise: 'A keeper finds a bottle.', theme: 'Hope' });
  assert.equal(r.body.provenance.model, 'ornith-1.5:35b');
  const sent = bodies.at(-1);
  assert.deepEqual(sent.format, schema, 'the caller schema reaches the model');
  assert.equal(sent.think, false, 'thinking off unless the caller asks');
  await post({ think: true, callerRef: 'cineforge:idea:2' });
  assert.equal(bodies.at(-1).think, true, 'the caller may turn it on');
  reply = '{"strategyName":"S1","economicThesis":"t","definition":{}}';
});

test('ashbound.check: an engine rule is caught; a path outside src/ is a 400 with a reason', async () => {
  const key = (await call(BASE, 'POST', '/api/v1/services/ashbound.check/keys', { caller: 'ashbound' })).body.apiKey;
  const post = async (input: unknown) => {
    const r = await fetch(`${BASE}/v1/services/ashbound.check`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key }, body: JSON.stringify({ input }) });
    return { status: r.status, body: await r.json() };
  };
  const r = await post({ path: 'src/engine/nxProbe.ts', text: '```ts\nexport const roll = () => Math.random();\n```' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.result.pass, false);
  assert.ok(r.body.result.rulesBroken.length > 0);
  assert.equal(r.body.provenance.model, null, 'no model involved');
  const bad = await post({ path: '../x.ts', text: '```ts\n```' });
  assert.equal(bad.status, 400);
  assert.match(JSON.stringify(bad.body), /under src\//);
});
