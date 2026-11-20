import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, openAiStub, sleep, testServer, type Stub } from './helpers.ts';

// Qwen Code doorway (docs/QWEN-CODE.md): POST /v1/chat/completions passes the body through to the chosen local
// model's own OpenAI endpoint (stand-ins for LM Studio and 419c's Ollama here), streamed or not; GET /v1/models lists
// the three models for a local.chat key; a cloud provider is never reached even with the registry edited to allow it;
// the timing log and the database never hold the prompt or the answer. Plus the read-only Qwen Code usage view.

const ROOT = path.resolve(import.meta.dirname, '..');
const srv = testServer(3984);
const BASE = srv.base;
const SECRET = 'PRIVATE-CODE-7c1e-do-not-log';
const ANSWER = 'ANSWER-TEXT-91ab-do-not-log';
const MODELS = ['poolside/laguna-s-2.1', 'ornith-1.5:35b', 'qwen3.8:27b', 'stub-model'];
const seen: Array<{ url: string; auth: string; body: any }> = [];
const qwenDir = `${srv.db}.qwen`;
let local: http.Server;
let cloud: Stub;
let cloudId = ''; // the cloud stand-in's provider id, made by the server
let key = '';

const sse = [
  { id: 'c1', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { role: 'assistant', content: ANSWER.slice(0, 6) } }] },
  { id: 'c1', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: ANSWER.slice(6) }, finish_reason: 'stop' }] },
  { id: 'c1', object: 'chat.completion.chunk', choices: [], usage: { prompt_tokens: 21, completion_tokens: 4, total_tokens: 25 } },
].map((c) => `data: ${JSON.stringify(c)}\n\n`).concat('data: [DONE]\n\n');
const reply = (model: string) => ({
  id: 'r1', object: 'chat.completion', model,
  choices: [{ index: 0, message: { role: 'assistant', content: null, tool_calls: [{ id: 't1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.ts"}' } }] }, finish_reason: 'tool_calls' }],
  usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 },
});

const chat = (body: unknown, headers: Record<string, string> = { Authorization: `Bearer ${key}` }) =>
  fetch(`${BASE}/v1/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

function writeFakeQwen() {
  const day = (offsetDays: number, hhmm = '10:00') => new Date(Date.now() - offsetDays * 86_400_000).toISOString().slice(0, 10) + `T${hhmm}:00.000Z`;
  const line = (o: unknown) => JSON.stringify(o);
  const assistant = (id: string, ts: string, model: string, usage?: object, provider = 'token-plan') =>
    line({ type: 'assistant', sessionId: 's1', timestamp: ts, customProviderId: provider, modelSource: 'custom',
      message: { id, model, role: 'assistant', content: [{ type: 'text', text: SECRET }], ...(usage ? { usage } : {}) } });
  const proj = path.join(qwenDir, 'projects', '-Users-owner');
  fs.mkdirSync(path.join(proj, 's1', 'subagents'), { recursive: true });
  fs.writeFileSync(path.join(qwenDir, 'settings.json'), '{"providers":{"token-plan":{"apiKey":"sk-fake-never-read"}}}');
  fs.writeFileSync(path.join(proj, 's1.jsonl'), [
    line({ type: 'user', sessionId: 's1', timestamp: day(1), message: { role: 'user', content: `${SECRET} "usage" in my prompt` } }),
    assistant('m1', day(1), 'qwen4.0-max-preview'), // partial lines of one reply: no usage yet
    assistant('m1', day(1), 'qwen4.0-max-preview', { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 80 }),
    assistant('m1', day(1), 'qwen4.0-max-preview', { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 80 }), // repeated on resume
    assistant('m2', day(1), 'qwen4.0-max-preview', { input_tokens: 50, output_tokens: 5 }),
    assistant('m3', day(1, '21:30'), 'qwen4.0-max-preview', { input_tokens: 1, output_tokens: 1 }), // 01:30 next day in the UAE
    assistant('m4', day(45), 'qwen4.0-max-preview', { input_tokens: 999, output_tokens: 999 }), // older than 30 days
    '{not json',
  ].join('\n') + '\n');
  fs.writeFileSync(path.join(proj, 's1', 'subagents', 'a.jsonl'), assistant('m5', day(1), 'poolside/laguna-s-2.1', { input_tokens: 20, output_tokens: 2 }, 'nexushub') + '\n');
}

before(async () => {
  local = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      const url = req.url ?? '';
      res.setHeader('Content-Type', 'application/json');
      if (url === '/api/tags') return void res.end(JSON.stringify({ models: [{ name: 'ornith-1.5:35b' }, { name: 'qwen3.8:27b' }] }));
      if (url === '/api/ps' || url === '/api/version') return void res.end(JSON.stringify({ models: [], version: 'stub' }));
      if (req.method === 'GET' && url.endsWith('/models')) return void res.end(JSON.stringify({ data: [{ id: 'poolside/laguna-s-2.1' }] }));
      const body = JSON.parse(b || '{}');
      seen.push({ url, auth: req.headers.authorization ?? '', body });
      if (body.model === 'qwen3.8:27b') {
        res.statusCode = 500;
        return void res.end(JSON.stringify({ error: { message: 'EOF' } })); // Ollama's Qwen tool-call reader
      }
      if (!body.stream) return void res.end(JSON.stringify(reply(body.model)));
      res.setHeader('Content-Type', 'text/event-stream');
      let i = 0;
      const next = () => (i < sse.length ? (res.write(sse[i++]), setTimeout(next, 15)) : res.end());
      next();
    });
  });
  await new Promise<void>((r) => local.listen(0, '127.0.0.1', r));
  cloud = await openAiStub({ reply: 'cloud answer' });
  // The registry, edited wrongly on purpose: a cloud model added to local.chat and the use case dropped from
  // localOnlyUseCases. The doorway's own code must still refuse it.
  const reg = JSON.parse(fs.readFileSync(path.join(ROOT, 'config/model-registry.json'), 'utf8'));
  reg.localOnlyUseCases = [];
  fs.writeFileSync(`${srv.db}.registry.json`, JSON.stringify(reg));
  writeFakeQwen();
  await srv.start({ NEXUSHUB_MODEL_REGISTRY: `${srv.db}.registry.json` });
  const made0 = await call(BASE, 'POST', '/api/v1/providers', { name: 'Cloud stand-in', type: 'custom_openai', baseUrl: cloud.url, networkRoute: 'cloud_internet' });
  assert.equal(made0.status, 201, made0.text);
  cloudId = made0.body.provider.id;
  reg.deployments['local.chat'].fallbacks.push({ provider: cloudId, model: 'stub-model' });
  fs.writeFileSync(`${srv.db}.registry.json`, JSON.stringify(reg)); // read fresh on every call
  const origin = `http://127.0.0.1:${(local.address() as AddressInfo).port}`;
  for (const p of ['ollama-419c', 'lmstudio-macbook']) {
    assert.equal((await call(BASE, 'PUT', `/api/v1/providers/${p}`, { baseUrl: origin })).status, 200);
    await call(BASE, 'POST', `/api/v1/providers/${p}/test`);
  }
  assert.equal((await call(BASE, 'POST', `/api/v1/providers/${cloudId}/test`)).body.status, 'online');
  const made = await call(BASE, 'POST', '/api/v1/services/local.chat/keys', { caller: 'qwen-code' });
  assert.equal(made.status, 201, made.text);
  key = made.body.apiKey;
});
after(async () => {
  await srv.stop();
  local.close();
  cloud.close();
});

test('doorway: non-streamed call goes through unchanged (tools included) and the reply comes back as the model sent it', async () => {
  const body = {
    model: 'poolside/laguna-s-2.1',
    messages: [{ role: 'system', content: 'You are a coder.' }, { role: 'user', content: SECRET }],
    tools: [{ type: 'function', function: { name: 'read_file', parameters: { type: 'object', properties: { path: { type: 'string' } } } } }],
    tool_choice: 'auto',
    temperature: 0.1,
    max_tokens: 2048,
  };
  const r = await chat(body);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-nexushub-provider'), 'lmstudio-macbook');
  assert.deepEqual(await r.json(), reply('poolside/laguna-s-2.1'));
  const got = seen.at(-1)!;
  assert.equal(got.url, '/v1/chat/completions', 'LM Studio: <baseUrl>/v1/chat/completions');
  assert.deepEqual(got.body, body, 'body forwarded unchanged');
  assert.equal(got.auth, '', "the caller's key is never passed on");
});

test('doorway: stream true pipes the SSE back as is (x-api-key works too), to Ollama /v1/chat/completions', async () => {
  const r = await chat({ model: 'ornith-1.5:35b', stream: true, stream_options: { include_usage: true }, messages: [{ role: 'user', content: SECRET }] }, { 'x-api-key': key });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type') ?? '', /text\/event-stream/);
  assert.equal(await r.text(), sse.join(''));
  assert.equal(seen.at(-1)!.url, '/v1/chat/completions');
  assert.deepEqual(seen.at(-1)!.body.stream_options, { include_usage: true });
});

test('doorway: unknown model is a 400 naming the allowed ids; keys are checked; provider errors come back OpenAI-style', async () => {
  const before = seen.length;
  const bad = await chat({ model: 'gpt-4o', messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(bad.status, 400);
  const e = (await bad.json()).error;
  assert.equal(e.type, 'invalid_request_error');
  for (const m of MODELS) assert.ok(e.message.includes(m), e.message);
  assert.equal((await chat({ messages: [{ role: 'user', content: 'hi' }] })).status, 400, 'missing model');
  assert.equal(seen.length, before, 'nothing forwarded');

  const none = await chat({ model: MODELS[0], messages: [] }, {});
  assert.equal(none.status, 401);
  assert.equal((await none.json()).error.type, 'authentication_error');
  assert.equal((await chat({ model: MODELS[0], messages: [{ role: 'user', content: 'hi' }] }, { Authorization: 'Bearer nx_live_wrong' })).status, 401);

  const q = await chat({ model: 'qwen3.8:27b', messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(q.status, 500);
  assert.match((await q.json()).error.message, /HTTP 500: EOF/);
});

test('doorway: a cloud provider is never reached, even when the registry lists one for local.chat', async () => {
  const r = await chat({ model: 'stub-model', messages: [{ role: 'user', content: SECRET }] });
  assert.equal(r.status, 403);
  assert.equal((await r.json()).error.type, 'permission_error');
  assert.equal(cloud.calls(), 0);
});

test('GET /v1/models: a local.chat key sees exactly its models, OpenAI-style; other callers are unchanged', async () => {
  const r = await fetch(`${BASE}/v1/models`, { headers: { Authorization: `Bearer ${key}` } });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.object, 'list');
  assert.deepEqual(j.data.map((m: any) => m.id), MODELS);
  assert.equal(j.data[0].owned_by, 'nexushub:lmstudio-macbook');
  const anon = await (await fetch(`${BASE}/v1/models`)).json();
  assert.equal(anon.object, undefined);
  assert.ok(Array.isArray(anon.data) && 'has_more' in anon, 'published-API listing as before');
});

test('logging: one timing line per call with tokens, and no prompt or answer text anywhere', async () => {
  await sleep(800); // timing lines are written async; the database snapshots every 300 ms in tests
  const log = fs.readFileSync(path.join(path.dirname(srv.db), 'service-timings.jsonl'), 'utf8');
  const rows = log.trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x.service === 'local.chat');
  const ok = rows.filter((x) => x.outcome === 'ok');
  assert.equal(ok.length, 2);
  assert.deepEqual(ok.map((x) => [x.model, x.provider, x.stream, x.caller]), [
    ['poolside/laguna-s-2.1', 'lmstudio-macbook', false, 'qwen-code'],
    ['ornith-1.5:35b', 'ollama-419c', true, 'qwen-code'],
  ]);
  assert.deepEqual(ok[0].usage, { promptTokens: 7, completionTokens: 3, totalTokens: 10 });
  assert.deepEqual(ok[1].usage, { promptTokens: 21, completionTokens: 4, totalTokens: 25 }, 'from the final stream chunk');
  assert.ok(ok.every((x) => typeof x.latencyMs === 'number' && x.deadlineSeconds === 600));
  assert.ok(rows.some((x) => x.outcome === 'error' && x.model === 'qwen3.8:27b' && x.reason === 'HTTP 500 from ollama-419c'));
  assert.ok(rows.some((x) => x.outcome === 'refused' && x.provider === cloudId));
  for (const text of [SECRET, ANSWER.slice(0, 6), ANSWER.slice(6)]) {
    assert.ok(!log.includes(text), 'timing log holds no call text');
    for (const f of fs.readdirSync(path.dirname(srv.db)).filter((n) => n.startsWith(path.basename(srv.db)) && !n.endsWith('.qwen'))) {
      const p = path.join(path.dirname(srv.db), f);
      if (fs.statSync(p).isFile()) assert.ok(!fs.readFileSync(p).includes(text), `${f} holds no call text`);
    }
  }
  assert.equal((await call(BASE, 'GET', '/api/v1/services/local.chat/calls/stats')).body.kept, 0, 'no call text kept');
});

test('Qwen Code usage: per UAE day and model from a ~/.qwen-shaped folder, numbers only', async () => {
  const r = await call(BASE, 'GET', '/api/v1/usage/qwen-code');
  assert.equal(r.status, 200);
  assert.ok(!r.text.includes(SECRET) && !r.text.includes('sk-fake-never-read'), 'no message text, no keys');
  const b = r.body;
  assert.deepEqual([b.plan, b.monthlyCredits, b.found, b.timezone], ['Token Plan Standard', 25000, true, 'Asia/Dubai']);
  assert.match(b.note, /credits per request vary by model/);
  const y = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const uae = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date(iso));
  const d1 = uae(`${y}T10:00:00Z`);
  const d2 = uae(`${y}T21:30:00Z`);
  assert.notEqual(d1, d2, '21:30 UTC is the next day in the UAE');
  assert.deepEqual(b.days, [
    { day: d1, model: 'poolside/laguna-s-2.1', provider: 'nexushub', requests: 1, inputTokens: 20, outputTokens: 2, cachedInputTokens: 0 },
    { day: d1, model: 'qwen4.0-max-preview', provider: 'token-plan', requests: 2, inputTokens: 150, outputTokens: 15, cachedInputTokens: 80 },
    { day: d2, model: 'qwen4.0-max-preview', provider: 'token-plan', requests: 1, inputTokens: 1, outputTokens: 1, cachedInputTokens: 0 },
  ]);
  assert.deepEqual(b.totals, { requests: 4, inputTokens: 171, outputTokens: 18, cachedInputTokens: 80 });
  assert.equal((await fetch(`${BASE}/api/v1/usage/qwen-code`)).status, 401, 'admin only');
});
