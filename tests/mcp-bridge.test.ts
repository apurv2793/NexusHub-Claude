import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, testServer, TOKEN } from './helpers.ts';
import { buildAskRequest } from '../scripts/mcp/nexushub-mcp.ts';

// W1 Claude Code bridge (docs/CLAUDE-CODE-BRIDGE.md): the MCP script, spawned the way Claude Code runs it, talks to
// a real test server whose claude.assist models are stand-ins for LM Studio (Laguna) and 419c's Ollama.

const srv = testServer(3990);
const BASE = srv.base;
const keyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-mcp-keys-'));
const bodies: Array<{ url: string; body: any }> = [];
let stub: http.Server;
let mcp: ChildProcessWithoutNullStreams;
const pending = new Map<number, (m: any) => void>();
let nextId = 1;

before(async () => {
  stub = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      const url = req.url ?? '';
      if (url === '/api/tags') return void res.end(JSON.stringify({ models: [{ name: 'ornith-1.5:35b' }, { name: 'qwen3.8:27b' }] }));
      if (url === '/api/ps') return void res.end(JSON.stringify({ models: [{ name: 'qwen3.8:27b', size_vram: 20e9 }] }));
      if (url === '/api/version') return void res.end(JSON.stringify({ version: 'stub' }));
      if (url.endsWith('/models')) return void res.end(JSON.stringify({ data: [{ id: 'poolside/laguna-s-2.1', state: 'loaded' }] }));
      bodies.push({ url, body: JSON.parse(b || '{}') });
      const content = 'stub answer';
      if (url === '/api/generate') return void res.end(JSON.stringify({ response: content, done: true, eval_count: 3 }));
      if (url === '/api/chat') return void res.end(JSON.stringify({ message: { role: 'assistant', content }, done: true, eval_count: 3 }));
      res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { completion_tokens: 3 } }));
    });
  });
  await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r));
  await srv.start();
  const origin = `http://127.0.0.1:${(stub.address() as AddressInfo).port}`;
  for (const p of ['ollama-419c', 'lmstudio-macbook']) {
    assert.equal((await call(BASE, 'PUT', `/api/v1/providers/${p}`, { baseUrl: origin })).status, 200);
    await call(BASE, 'POST', `/api/v1/providers/${p}/test`);
  }
  const made = await call(BASE, 'POST', '/api/v1/services/claude.assist/keys', { caller: 'claude-code' });
  assert.equal(made.status, 201, made.text);
  fs.writeFileSync(path.join(keyDir, 'claude.assist.key'), made.body.apiKey + '\n', { mode: 0o600 });

  mcp = spawn(process.execPath, ['--experimental-strip-types', 'scripts/mcp/nexushub-mcp.ts'], {
    env: { ...process.env, NEXUSHUB_URL: BASE, NEXUSHUB_KEY_DIR: keyDir, NEXUSHUB_ADMIN_TOKEN: TOKEN },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  readline.createInterface({ input: mcp.stdout }).on('line', (line) => {
    const m = JSON.parse(line);
    pending.get(m.id)?.(m);
    pending.delete(m.id);
  });
});
after(async () => {
  mcp?.kill();
  await srv.stop();
  stub.close();
});

const rpc = (method: string, params?: unknown): Promise<any> => {
  const id = nextId++;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
};
const tool = async (name: string, args: Record<string, unknown> = {}) => (await rpc('tools/call', { name, arguments: args })).result;

test('MCP bridge: handshake, then nexushub_ask reaches the local model with provenance; status names what is loaded', async () => {
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.deepEqual(init.result.capabilities, { tools: {} });
  mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n'); // no reply expected
  const list = await rpc('tools/list');
  assert.deepEqual(list.result.tools.map((t: any) => t.name), ['nexushub_ask', 'nexushub_status']);
  assert.deepEqual(list.result.tools[0].inputSchema.properties.model.enum, ['poolside/laguna-s-2.1', 'ornith-1.5:35b', 'qwen3.8:27b'], 'pins = the registry deployment');

  // Default: Laguna on the Mac (LM Studio), with the system prompt, prompt and a shorter answer cap passed on.
  const a = await tool('nexushub_ask', { prompt: 'Summarise this log.', system: 'Be brief.', maxTokens: 123 });
  assert.equal(a.isError, false, a.content[0].text);
  assert.match(a.content[0].text, /^stub answer\n\n\[poolside\/laguna-s-2\.1 on lmstudio-macbook, \d+\.\d s\]$/);
  const lm = bodies.at(-1)!;
  assert.equal(lm.body.model, 'poolside/laguna-s-2.1');
  assert.equal(lm.body.max_tokens, 123);
  assert.deepEqual(lm.body.messages.map((m: any) => m.content), ['Be brief.', 'Summarise this log.']);

  // Pinned: Qwen on 419c, never a quiet switch.
  const q = await tool('nexushub_ask', { prompt: 'Draft tests.', model: 'qwen3.8:27b', maxTokens: 50 });
  assert.match(q.content[0].text, /\[qwen3\.8:27b on ollama-419c, .* pinned by caller\]$/);
  assert.equal(bodies.at(-1)!.body.options.num_predict, 50);
  assert.match((await tool('nexushub_ask', { prompt: 'x', model: 'gemma4:31b' })).content[0].text, /HTTP 400.*not one of this service's models/);

  const s = await tool('nexushub_status');
  assert.equal(s.isError, false);
  assert.match(s.content[0].text, /^NexusHub ok/);
  assert.match(s.content[0].text, /claude\.assist: available/);
  assert.match(s.content[0].text, /\[ollama-419c\]: online, loaded: qwen3\.8:27b \(20 GB\)/);
  assert.match(s.content[0].text, /\[lmstudio-macbook\]: online, loaded: poolside\/laguna-s-2\.1/);

  // Clear errors: no key file, and a bad call never echoes the key.
  const file = path.join(keyDir, 'claude.assist.key');
  const key = fs.readFileSync(file, 'utf8').trim();
  fs.renameSync(file, file + '.off');
  const missing = await tool('nexushub_ask', { prompt: 'hi' });
  assert.equal(missing.isError, true);
  assert.match(missing.content[0].text, /No NexusHub key: .*claude\.assist\.key is missing/);
  fs.writeFileSync(file, 'nx_live_wrong\n');
  const wrong = await tool('nexushub_ask', { prompt: 'hi' });
  assert.match(wrong.content[0].text, /refused the key/);
  assert.ok(!wrong.content[0].text.includes('nx_live_wrong') && !JSON.stringify(s).includes(key) && !JSON.stringify(s).includes(TOKEN), 'keys are never printed');
  fs.renameSync(file + '.off', file);
});

test('MCP bridge: request shape matches the model-service contract', () => {
  const r = buildAskRequest({ prompt: 'p', system: 's', model: 'ornith-1.5:35b', json: true, maxTokens: 10 });
  assert.match(r.url, /\/v1\/services\/claude\.assist$/);
  assert.deepEqual(r.body, { input: { system: 's', prompt: 'p' }, options: { callerRef: 'claude-code:nexushub_ask', model: 'ornith-1.5:35b', json: true, maxTokens: 10 } });
  assert.deepEqual(buildAskRequest({ prompt: 'p', maxTokens: -1, json: 'yes' }).body.options, { callerRef: 'claude-code:nexushub_ask' });
  assert.throws(() => buildAskRequest({ prompt: '  ' }), /prompt/);
});
