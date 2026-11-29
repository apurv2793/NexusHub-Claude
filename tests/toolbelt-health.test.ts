import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';
import { parseLaunch, readLaunch, showLaunch } from '../shared/toolbelt.ts';

// Toolbelt step 2 (design §8.3, owner 29 Nov): the health check starts an approved connector once, asks it the two
// standard MCP questions (initialize, tools/list), counts its actions and stops it. Never before approval; a missing
// key file is red without starting anything; the add-on never sees NexusHub's own environment.

test('start commands: npx, uvx or node with plain arguments, or a web address; never a shell', () => {
  assert.deepEqual(parseLaunch('npx -y @brave/brave-search-mcp-server'), { command: 'npx', args: ['-y', '@brave/brave-search-mcp-server'] });
  assert.deepEqual(parseLaunch('https://mcp.example.com/mcp'), { url: 'https://mcp.example.com/mcp' });
  assert.equal(parseLaunch('bash -c "rm -rf ~"'), null);
  assert.equal(parseLaunch('npx pkg; rm -rf ~'), null);
  assert.equal(parseLaunch('npx $(whoami)'), null);
  assert.equal(readLaunch({ command: 'npx', args: ['a b'] }), null, 'an argument with a space is refused');
  assert.equal(readLaunch({ command: 'npx', args: Array(13).fill('x') }), null);
  assert.equal(showLaunch({ command: 'uvx', args: ['mcp-server-time'] }), 'uvx mcp-server-time');
});

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-health-'));
const FILE = path.join(TMP, 'toolbelt.json'), KEYS = path.join(TMP, 'keys');
// A stub MCP server: answers initialize and tools/list over stdin/stdout. 3 actions when its key arrived, else 1.
// It writes the names of the environment variables it was given, and a mark that it started.
const STUB = path.join(TMP, 'stub.mjs');
fs.writeFileSync(STUB, `import fs from 'node:fs';
const dir = process.argv[2];
fs.writeFileSync(dir + '/started', '1');
fs.writeFileSync(dir + '/env.json', JSON.stringify(Object.keys(process.env)));
if (process.argv[3] === 'hang') setInterval(() => {}, 1000);
else {
  let buf = '';
  process.stdin.on('data', (d) => {
    buf += d; let i;
    while ((i = buf.indexOf('\\n')) >= 0) {
      const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
      const out = (r) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: r }) + '\\n');
      if (m.method === 'initialize') out({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'stub', version: '1' } });
      if (m.method === 'tools/list') out({ tools: (process.env.STUB_KEY === 'k-123' ? ['a', 'b', 'c'] : ['a']).map((name) => ({ name, inputSchema: { type: 'object' } })) });
    }
  });
}
`);
const runDir = (n: string) => { const d = path.join(TMP, n); fs.mkdirSync(d, { recursive: true }); return d; };

// A stub web MCP server (streamable HTTP): JSON answers, a session id from initialize.
let web: http.Server, WEB = '';
const srv = testServer(3942);
before(async () => {
  web = http.createServer((q, r) => {
    let b = '';
    q.on('data', (d) => { b += d; });
    q.on('end', () => {
      const m = JSON.parse(b || '{}');
      if (!m.id) return void r.writeHead(202).end();
      if (m.method === 'tools/list' && q.headers['mcp-session-id'] !== 's-1') return void r.writeHead(400).end('no session');
      const result = m.method === 'initialize' ? { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'w', version: '1' } } : { tools: [{ name: 'x' }, { name: 'y' }] };
      r.writeHead(200, { 'Content-Type': 'application/json', ...(m.method === 'initialize' ? { 'Mcp-Session-Id': 's-1' } : {}) }).end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }));
    });
  });
  await new Promise<void>((r) => web.listen(0, '127.0.0.1', () => r()));
  WEB = `http://127.0.0.1:${(web.address() as { port: number }).port}/mcp`;
  await srv.start({ NEXUSHUB_TOOLBELT_FILE: FILE, NEXUSHUB_ADDON_KEYS_DIR: KEYS, NEXUSHUB_ADDON_CHECK_MS: '3000' });
});
after(async () => { await srv.stop(); web.close(); });

/** An approved connector (added by name, so nothing is fetched), then given a start command. */
async function approved(name: string, launch: string | null, extra: Record<string, unknown> = {}) {
  const a = (await call(srv.base, 'POST', '/api/v1/toolbelt/inbox', { from: name })).body.addon;
  if (launch) assert.equal((await call(srv.base, 'PUT', `/api/v1/toolbelt/${a.id}/launch`, { launch, ...extra })).status, 200);
  assert.equal((await call(srv.base, 'POST', `/api/v1/toolbelt/${a.id}/decide`, { action: 'approve', confirmUnknown: true })).status, 200);
  return a.id as string;
}
const check = (id: string) => call(srv.base, 'POST', `/api/v1/toolbelt/${id}/check`);

test('a working connector: green, its action count, stopped; it never sees NexusHub\'s environment', async () => {
  const d = runDir('ok');
  const id = await approved('stub ok', `node ${STUB} ${d}`);
  const r = await check(id);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.addon.health.light, 'green');
  assert.equal(r.body.addon.health.actions, 1);
  assert.match(r.body.addon.health.why, /started, listed 1 action, stopped/);
  const env: string[] = JSON.parse(fs.readFileSync(path.join(d, 'env.json'), 'utf8'));
  assert.ok(!env.some((k) => k.startsWith('NEXUSHUB_') || k === 'LOCAL_BRAIN_MODEL'), `env leaked: ${env.join(',')}`);
});

test('its key reaches it only through the named environment variable, and never comes back in an answer', async () => {
  const d = runDir('key');
  const a = (await call(srv.base, 'POST', '/api/v1/toolbelt/inbox', { from: 'stub key' })).body.addon;
  assert.equal((await call(srv.base, 'PUT', `/api/v1/toolbelt/${a.id}/launch`, { launch: `node ${STUB} ${d}`, keyEnv: 'STUB_KEY', keyFile: 'stub-key' })).status, 200);
  await call(srv.base, 'POST', `/api/v1/toolbelt/${a.id}/decide`, { action: 'approve', confirmUnknown: true });
  const missing = await check(a.id);
  assert.equal(missing.body.addon.health.light, 'red');
  assert.match(missing.body.addon.health.why, /key file missing/);
  assert.equal(fs.existsSync(path.join(d, 'started')), false, 'nothing starts without its key');
  fs.mkdirSync(KEYS, { recursive: true });
  fs.writeFileSync(path.join(KEYS, 'stub-key'), 'k-123\n');
  const r = await check(a.id);
  assert.equal(r.body.addon.health.light, 'green', r.text);
  assert.equal(r.body.addon.health.actions, 3, 'the key arrived');
  assert.doesNotMatch(r.text, /k-123/);
  assert.doesNotMatch((await call(srv.base, 'GET', '/api/v1/toolbelt')).text, /k-123/);
});

test('one that never answers is red, and is stopped', async () => {
  const id = await approved('stub hang', `node ${STUB} ${runDir('hang')} hang`);
  const r = await check(id);
  assert.equal(r.body.addon.health.light, 'red');
  assert.match(r.body.addon.health.why, /no answer in 3 s/);
});

test('one that cannot start is red with the reason', async () => {
  const id = await approved('stub gone', `node ${path.join(TMP, 'nope.mjs')}`);
  const r = await check(id);
  assert.equal(r.body.addon.health.light, 'red');
  assert.match(r.body.addon.health.why, /stopped before answering/);
});

test('a web connector: the same two questions over HTTP, with its session', async () => {
  const id = await approved('stub web', WEB);
  const r = await check(id);
  assert.equal(r.body.addon.health.light, 'green', r.text);
  assert.equal(r.body.addon.health.actions, 2);
});

test('no start command: grey and says so; never checked before approval; a shell is refused', async () => {
  const id = await approved('stub none', null);
  const r = await check(id);
  assert.equal(r.body.addon.health.light, 'grey');
  assert.match(r.body.addon.health.why, /no start command/);
  const waiting = (await call(srv.base, 'POST', '/api/v1/toolbelt/inbox', { from: 'stub waiting' })).body.addon;
  assert.equal((await check(waiting.id)).status, 409, 'never before you approve');
  assert.equal((await call(srv.base, 'PUT', `/api/v1/toolbelt/${waiting.id}/launch`, { launch: 'bash -c "echo hi"' })).status, 400);
  assert.equal((await call(srv.base, 'PUT', `/api/v1/toolbelt/${waiting.id}/launch`, { launch: 'npx pkg', keyEnv: 'lower case' })).status, 400);
});

test('changing the start command turns the light grey again and is logged', async () => {
  const id = await approved('stub change', `node ${STUB} ${runDir('change')}`);
  assert.equal((await check(id)).body.addon.health.light, 'green');
  const keep = await call(srv.base, 'PUT', `/api/v1/toolbelt/${id}/launch`, { keyFile: 'some-file' });
  assert.match(keep.body.addon.launch.args.join(' '), /change/, 'saving only the key file keeps the start command');
  const r = await call(srv.base, 'PUT', `/api/v1/toolbelt/${id}/launch`, { launch: `node ${STUB} ${runDir('change2')}`, keyFile: null });
  assert.equal(r.body.addon.health.light, 'grey');
  assert.match(JSON.stringify((await call(srv.base, 'GET', '/api/v1/toolbelt')).body.log), /start command/);
});
