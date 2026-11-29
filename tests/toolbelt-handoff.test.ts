import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, sleep, testServer } from './helpers.ts';

// Toolbelt step 3 (design §7.1 + §8.4, owner 29 Nov): when a Claude turn starts, NexusHub hands Claude only the
// add-ons this chat may use (Auto, plus the "Ask me" ones you gave it), only healthy ones, through a per-chat MCP
// config and --allowedTools. Keys reach the add-on through Claude's environment; never written into the config file.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-handoff-'));
const OUT = path.join(TMP, 'out'), KEYS = path.join(TMP, 'keys');
fs.mkdirSync(OUT);
fs.mkdirSync(KEYS);
// A fake Claude: records its arguments, its environment and any MCP config it was given, then answers.
const claude = path.join(TMP, 'claude');
fs.writeFileSync(claude, `#!/bin/sh
if [ "$1" = "--version" ]; then echo "fake 1.0"; exit 0; fi
printf '%s\\n' "$@" > "${OUT}/args.txt"
env > "${OUT}/env.txt"
rm -f "${OUT}/mcp.json"
prev=""; for a in "$@"; do if [ "$prev" = "--mcp-config" ]; then cp "$a" "${OUT}/mcp.json"; fi; prev="$a"; done
echo '{"type":"result","subtype":"success","is_error":false,"result":"done","usage":{"input_tokens":1,"output_tokens":1}}'
`, { mode: 0o755 });
// A stub MCP add-on so the health check can turn lights green.
const STUB = path.join(TMP, 'stub.mjs');
fs.writeFileSync(STUB, `let b = '';
process.stdin.on('data', (d) => { b += d; let i; while ((i = b.indexOf('\\n')) >= 0) { const m = JSON.parse(b.slice(0, i)); b = b.slice(i + 1);
  const out = (r) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: r }) + '\\n');
  if (m.method === 'initialize') out({ protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 's', version: '1' } });
  if (m.method === 'tools/list') out({ tools: [{ name: 't' }] }); } });
`);

const srv = testServer(3943);
const W = '/api/v1/workspace', T = '/api/v1/toolbelt';
before(async () => {
  await srv.start({ NEXUSHUB_CLAUDE_BIN: claude, NEXUSHUB_CLI_HOME: TMP, NEXUSHUB_RUNS_DIR: path.join(TMP, 'runs'), NEXUSHUB_CLI_TASKS_DIR: path.join(TMP, 'tasks'), NEXUSHUB_ADDON_KEYS_DIR: KEYS });
});
after(async () => { await srv.stop(); });

/** An approved, green connector with the given permission. */
async function addon(name: string, permission: 'ask' | 'auto' | 'off', key?: string) {
  const a = (await call(srv.base, 'POST', `${T}/inbox`, { from: name })).body.addon;
  await call(srv.base, 'PUT', `${T}/${a.id}/launch`, { launch: `node ${STUB}`, ...(key ? { keyEnv: 'STUB_KEY', keyFile: a.id } : {}) });
  if (key) fs.writeFileSync(path.join(KEYS, a.id), `${key}\n`);
  await call(srv.base, 'POST', `${T}/${a.id}/decide`, { action: 'approve', confirmUnknown: true });
  const c = await call(srv.base, 'POST', `${T}/${a.id}/check`);
  assert.equal(c.body.addon.health.light, 'green', c.text);
  if (permission !== 'ask') await call(srv.base, 'PUT', `${T}/${a.id}/permission`, { permission });
  return a.id as string;
}
const cl = { role: 'AI', key: 'cloud:claude', label: 'Claude', kind: 'cloud', model: 'opus' };
/** Make a Claude chat, ask once, send the turn and wait for it to finish; return what Claude was given. */
async function turn(body: Record<string, unknown> = {}) {
  const r = await call(srv.base, 'POST', `${W}/chats`, { title: 't', mode: 'single', slots: [cl], ...body });
  assert.equal(r.status, 201, r.text);
  const id = r.body.chat.id;
  await call(srv.base, 'POST', `${W}/chats/${id}/entries`, { q: 'Q?' });
  await call(srv.base, 'POST', `${W}/chats/${id}/run`, { n: 0 });
  for (let i = 0; i < 40 && !(await call(srv.base, 'GET', `${W}/chats/${id}`)).body.chat.entries[0].answers[0].prompt; i++) await sleep(150);
  await call(srv.base, 'POST', `${W}/chats/${id}/entries/0/answers/0/send`);
  for (let i = 0; i < 60 && (await call(srv.base, 'GET', `${W}/chats/${id}`)).body.chat.entries[0].answers[0].state !== 'done'; i++) await sleep(150);
  const args = fs.readFileSync(path.join(OUT, 'args.txt'), 'utf8').split('\n');
  const mcp = fs.existsSync(path.join(OUT, 'mcp.json')) ? fs.readFileSync(path.join(OUT, 'mcp.json'), 'utf8') : null;
  return { args, mcp, env: fs.readFileSync(path.join(OUT, 'env.txt'), 'utf8'), chatId: id };
}

test('no add-ons: Claude starts as before, with no MCP config', async () => {
  const t = await turn();
  assert.ok(!t.args.includes('--mcp-config'));
  assert.equal(t.mcp, null);
});

let autoId = '', askId = '', offId = '';
test('Auto add-ons are handed over; Ask me only when given for this chat; Off never', async () => {
  autoId = await addon('auto stub', 'auto', 'key-auto-999');
  askId = await addon('ask stub', 'ask');
  offId = await addon('off stub', 'off');
  const plain = await turn();
  assert.ok(plain.args.includes('--mcp-config'));
  const cfg = JSON.parse(plain.mcp!);
  assert.deepEqual(Object.keys(cfg.mcpServers), ['auto-stub']);
  assert.equal(plain.args[plain.args.indexOf('--allowedTools') + 1], 'mcp__auto-stub');
  assert.ok(plain.args.indexOf('--allowedTools') < plain.args.indexOf('-p'), 'its options come before the prompt');
  const given = await turn({ addons: [askId] });
  assert.deepEqual(Object.keys(JSON.parse(given.mcp!).mcpServers).sort(), ['ask-stub', 'auto-stub']);
  assert.equal(given.args[given.args.indexOf('--allowedTools') + 1], 'mcp__auto-stub,mcp__ask-stub');
  const off = await turn({ addons: [offId] });
  assert.ok(!Object.keys(JSON.parse(off.mcp!).mcpServers).includes('off-stub'), 'Off is never handed over, even when asked');
});

test('the key goes in Claude\'s environment, never into the config file', async () => {
  const t = await turn();
  assert.doesNotMatch(t.mcp!, /key-auto-999/);
  assert.equal(JSON.parse(t.mcp!).mcpServers['auto-stub'].env.STUB_KEY, '${STUB_KEY}');
  assert.match(t.env, /^STUB_KEY=key-auto-999$/m);
});

test('a red add-on is never handed over', async () => {
  fs.rmSync(path.join(KEYS, autoId));
  await call(srv.base, 'POST', `${T}/${autoId}/check`);
  const t = await turn({ addons: [askId] });
  assert.deepEqual(Object.keys(JSON.parse(t.mcp!).mcpServers), ['ask-stub']);
});

test('each hand-over is logged once per chat; bad add-on ids are refused', async () => {
  const log = JSON.stringify((await call(srv.base, 'GET', T)).body.log);
  assert.match(log, /Handed ask stub to Claude/);
  assert.equal((await call(srv.base, 'POST', `${W}/chats`, { title: 't', mode: 'single', slots: [cl], addons: ['../x'] })).status, 400);
});

test('step 4: a project set to "Pick" with nothing ticked gives its chats no add-ons; ticking one gives just that', async () => {
  const p = (await call(srv.base, 'POST', `${W}/projects`, { name: 'P', goal: 'g', folder: path.join(TMP, 'proj'), toolbelt: 'pick' })).body.project;
  const none = await turn({ projectId: p.id, addons: [askId] });
  assert.equal(none.mcp, null);
  assert.equal((await call(srv.base, 'PATCH', `${W}/projects/${p.id}/toolbelt`, { toolbelt: 'pick', toolbeltItems: ['../x'] })).status, 400);
  assert.equal((await call(srv.base, 'PATCH', `${W}/projects/${p.id}/toolbelt`, { toolbelt: 'pick', toolbeltItems: [askId] })).status, 200);
  const one = await turn({ projectId: p.id, addons: [askId] });
  assert.deepEqual(Object.keys(JSON.parse(one.mcp!).mcpServers), ['ask-stub']);
});
