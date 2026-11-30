import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, sleep, testServer, projectFolder } from './helpers.ts';

// Piece 3 (owner, 23 Nov): Claude, Gemini and Kimi answer a chat's turns through their own CLI in one-prompt mode.
// Stand-in CLIs (shell scripts) take their place, so nothing real is called. Kimi runs only in a chat switched on
// for it; Qwen Code is never started; a forwarded (remote) call is refused.
const srv = testServer(3901);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-cli-'));
const fake = path.join(dir, 'fake-cli');
fs.writeFileSync(fake, `#!/bin/sh
if [ "$1" = "--version" ]; then echo "fake 1.0"; exit 0; fi
if [ "$1" = "models" ]; then printf 'Available Gemini Models:\\n\\nauto (Auto)\\n  Description: x\\n\\n\\033[1mfake-pro\\033[0m (fake-pro)\\n'; exit 0; fi
case "$*" in *FAIL*) echo "boom: not signed in" >&2; exit 1;; esac
printf '\\033[32manswer\\033[0m from %s\\n' "$*"
`, { mode: 0o755 });
fs.mkdirSync(path.join(dir, '.kimi-code'));
fs.writeFileSync(path.join(dir, '.kimi-code', 'config.toml'), 'default_model = "kimi-code/k3"\n[models."kimi-code/fast"]\nmodel = "fast"\n[models."kimi-code/k3"]\nmodel = "k3"\n');
const W = '/api/v1/workspace';

before(() => srv.start({ NEXUSHUB_CLAUDE_BIN: fake, NEXUSHUB_KIMI_BIN: fake, NEXUSHUB_CLI_HOME: dir, NEXUSHUB_CLI_TASKS_DIR: path.join(dir, 'tasks'), NEXUSHUB_TERMINAL_SHELL: '/bin/sh' }));
after(() => srv.stop());

const chat = async (extra: Record<string, unknown> = {}) => (await call(srv.base, 'POST', `${W}/chats`, { title: 'cli', mode: 'single', slots: [{ role: 'AI', key: 'cloud:claude', label: 'Claude', kind: 'cloud', model: 'opus' }], ...extra })).body.chat;
async function finished(id: string) {
  for (let i = 0; i < 50; i++) { const r = (await call(srv.base, 'GET', `/api/v1/cli/runs/${id}`)).body.run; if (r.state !== 'running') return r; await sleep(100); }
  throw new Error('run never finished');
}

test('cli tools: each CLI and the models it offers', async () => {
  const t = (await call(srv.base, 'GET', '/api/v1/cli/tools')).body.tools;
  assert.deepEqual(t.map((x: any) => [x.tool, x.installed]), [['claude', true], ['kimi', true]], 'Gemini CLI is gone (personal accounts, June 2026)');
  assert.deepEqual(t[0].models, ['opus', 'sonnet', 'haiku']);
  assert.deepEqual(t[1].models, ['kimi-code/k3', 'kimi-code/fast'], 'default model first');
});

test('cli run: the answer comes back clean and both files land in the chat task folder', async () => {
  const c = await chat();
  const r = await call(srv.base, 'POST', '/api/v1/cli/runs', { chatId: c.id, tool: 'claude', model: 'opus', prompt: 'Round 1: open the case', label: 'r1-for' });
  assert.equal(r.status, 201);
  const done = await finished(r.body.run.id);
  assert.equal(done.state, 'done');
  assert.equal(done.answer, 'answer from -p --output-format stream-json --verbose --model opus Round 1: open the case');
  assert.ok(!done.output.includes('\x1b'), 'colour codes stripped');
  const files = fs.readdirSync(path.join(dir, 'tasks', c.id)).sort();
  assert.deepEqual(files, ['r1-for-claude.answer.md', 'r1-for-claude.prompt.md']);
});

test('cli run: a failing CLI is an error with its own message, never an empty answer', async () => {
  const c = await chat();
  const r = await call(srv.base, 'POST', '/api/v1/cli/runs', { chatId: c.id, tool: 'claude', model: 'haiku', prompt: 'FAIL please' });
  const done = await finished(r.body.run.id);
  assert.equal(done.state, 'error');
  assert.match(done.error, /not signed in/);
  assert.equal(done.answer, null);
});

test('cli run: unknown model, Qwen, Antigravity, unknown chat and a forwarded call are refused', async () => {
  const c = await chat();
  assert.equal((await call(srv.base, 'POST', '/api/v1/cli/runs', { chatId: c.id, tool: 'claude', model: '--dangerously-skip-permissions', prompt: 'x' })).status, 400);
  assert.equal((await call(srv.base, 'POST', '/api/v1/cli/runs', { chatId: c.id, tool: 'qwen', model: 'x', prompt: 'x' })).status, 400);
  assert.equal((await call(srv.base, 'POST', '/api/v1/cli/runs', { chatId: c.id, tool: 'agy', model: 'x', prompt: 'x' })).status, 400);
  assert.equal((await call(srv.base, 'POST', '/api/v1/cli/runs', { chatId: c.id, tool: 'gemini', model: 'x', prompt: 'x' })).status, 400);
  assert.equal((await call(srv.base, 'POST', '/api/v1/cli/runs', { chatId: 'nope', tool: 'claude', model: 'opus', prompt: 'x' })).status, 404);
  const fwd = await fetch(`${srv.base}/api/v1/cli/tools`, { headers: { Authorization: 'Bearer test-admin-token', 'X-Forwarded-For': '100.64.0.9' } });
  assert.equal(fwd.status, 403);
});

test('Kimi is owner-driven (D-7): never run headless; its terminal opens only in a chat switched on for it', async () => {
  const off = await chat();
  assert.equal((await call(srv.base, 'POST', '/api/v1/cli/terminals', { chatId: off.id, tool: 'kimi' })).status, 403);
  const kimi = { role: 'AI', key: 'cloud:kimi', label: 'Kimi', kind: 'cloud', model: 'kimi-code/k3' };
  assert.equal((await call(srv.base, 'POST', `${W}/chats`, { title: 'k', mode: 'single', slots: [kimi] })).status, 400, 'no switch, no Kimi');
  const on = await chat({ kimiOn: true, slots: [kimi] });
  const r = await call(srv.base, 'POST', '/api/v1/cli/runs', { chatId: on.id, tool: 'kimi', model: 'kimi-code/k3', prompt: 'x' });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /owner-driven/);
  const t = (await call(srv.base, 'POST', '/api/v1/cli/terminals', { chatId: on.id, tool: 'kimi' })).body.terminal;
  assert.equal(t.tool, 'kimi');
  await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/close`);
});

test('a debate takes up to 4 speakers', async () => {
  const sp = (role: string, key: string) => ({ role, key, label: key, kind: 'cloud', model: 'm' });
  const four = [sp('For', 'cloud:claude'), sp('Against', 'cloud:alibaba'), sp('For', 'cloud:gemini'), sp('Against', 'cloud:kimi')];
  const r = await call(srv.base, 'POST', `${W}/chats`, { title: 'd', mode: 'debate', rounds: 1, kimiOn: true, slots: four });
  assert.equal(r.status, 201);
  assert.equal((await call(srv.base, 'POST', `${W}/chats`, { title: 'd', mode: 'debate', rounds: 1, kimiOn: true, slots: [...four, sp('For', 'cloud:claude')] })).status, 400);
});

/** Everything a terminal printed so far (its SSE stream, read for `ms`). */
async function screen(id: string, ms = 1200): Promise<string> {
  const ac = new AbortController();
  const res = await fetch(`${srv.base}/api/v1/cli/terminals/${id}/stream`, { headers: { Authorization: 'Bearer test-admin-token' }, signal: ac.signal });
  let text = '';
  const reader = res.body!.getReader();
  const t = setTimeout(() => ac.abort(), ms);
  try { for (;;) { const { done, value } = await reader.read(); if (done) break; text += new TextDecoder().decode(value); } } catch { /* aborted */ }
  clearTimeout(t);
  return text.split('\n').filter((l) => l.startsWith('data: ')).map((l) => Buffer.from(l.slice(6), 'base64').toString('utf8')).join('');
}

test('terminal: one per chat; ⤓ Paste types but never presses Enter; the owner presses Enter to run it', async () => {
  const c = await chat();
  const t = (await call(srv.base, 'POST', '/api/v1/cli/terminals', { chatId: c.id })).body.terminal;
  assert.equal((await call(srv.base, 'POST', '/api/v1/cli/terminals', { chatId: c.id })).body.terminal.id, t.id, 'same chat, same terminal');
  await sleep(400);
  assert.equal((await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/type`, { text: 'echo PART1\necho PART2' })).body.sent, false);
  await sleep(400);
  const before = await screen(t.id);
  assert.equal((before.match(/PART1 echo PART2/g) ?? []).length, 1, 'typed on one line, not run');
  await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/keys`, { data: '\r' });
  await sleep(500);
  const after = await screen(t.id);
  assert.match(after, /\r?\nPART1 echo PART2\r?\n/, 'ran only after the owner pressed Enter');
  assert.equal((await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/resize`, { cols: 120, rows: 40 })).status, 200);
});

test('terminal: the answer file in the task folder is picked up', async () => {
  const c = await chat();
  const t = (await call(srv.base, 'POST', '/api/v1/cli/terminals', { chatId: c.id })).body.terminal;
  const a0 = (await call(srv.base, 'GET', `/api/v1/cli/terminals/${t.id}/answer?label=r1-against`)).body;
  assert.equal(a0.text, null);
  assert.equal(a0.file, 'r1-against-qwen.answer.md');
  const g = (await call(srv.base, 'POST', '/api/v1/cli/terminals', { chatId: c.id, tool: 'agy' })).body.terminal;
  assert.notEqual(g.id, t.id, 'Antigravity gets its own terminal in the same chat');
  assert.equal((await call(srv.base, 'GET', `/api/v1/cli/terminals/${g.id}/answer?label=r1-for`)).body.file, 'r1-for-agy.answer.md');
  assert.equal((await call(srv.base, 'POST', '/api/v1/cli/terminals', { chatId: c.id, tool: 'gemini' })).status, 400);
  await call(srv.base, 'POST', `/api/v1/cli/terminals/${g.id}/close`);
  fs.writeFileSync(path.join(dir, 'tasks', c.id, a0.file), 'Against: no.\n');
  assert.equal((await call(srv.base, 'GET', `/api/v1/cli/terminals/${t.id}/answer?label=r1-against`)).body.text, null, 'not taken until it stops growing');
  await sleep(1700);
  assert.equal((await call(srv.base, 'GET', `/api/v1/cli/terminals/${t.id}/answer?label=r1-against`)).body.text, 'Against: no.');
  await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/close`);
});

test('a chat reviews CLI prompts first unless "send automatically" is on; it can be switched later', async () => {
  const c = await chat();
  assert.equal(c.autoSend, false);
  const on = (await call(srv.base, 'PATCH', `${W}/chats/${c.id}`, { autoSend: true })).body.chat;
  assert.equal(on.autoSend, true);
  assert.equal(on.title, 'cli', 'title kept');
});

test('privacy tier: a Manifold chat never reaches a cloud AI or a terminal; cloud chats cannot move in', async () => {
  const proj = (await call(srv.base, 'POST', `${W}/projects`, { name: 'M', goal: 'g', folder: projectFolder(), product: 'Manifold' })).body.project;
  const local = { role: 'AI', key: 'local:ollama-macbook/stub', label: 'Stub', kind: 'local' };
  const cloudSlot = { role: 'AI', key: 'cloud:claude', label: 'Claude', kind: 'cloud', model: 'opus' };
  const refused = await call(srv.base, 'POST', `${W}/chats`, { title: 'm', mode: 'single', projectId: proj.id, slots: [cloudSlot] });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /stays on your machines/);
  const ok = (await call(srv.base, 'POST', `${W}/chats`, { title: 'm', mode: 'single', projectId: proj.id, slots: [local] })).body.chat;
  assert.equal((await call(srv.base, 'POST', '/api/v1/cli/runs', { chatId: ok.id, tool: 'claude', model: 'opus', prompt: 'x' })).status, 403);
  assert.equal((await call(srv.base, 'POST', '/api/v1/cli/terminals', { chatId: ok.id, tool: 'qwen' })).status, 403);
  const c = await chat();
  const mv = await call(srv.base, 'POST', `${W}/move`, { kind: 'chat', id: c.id, to: 'product', product: 'Manifold', ack: true });
  assert.equal(mv.status, 400);
  assert.equal((await call(srv.base, 'POST', '/api/v1/cli/runs', { chatId: c.id, tool: 'claude', model: 'opus', prompt: 'still allowed outside Manifold' })).status, 201);
});

test('turn: tool not running → its start command carries the prompt; running → a one-line pointer; never Enter', async () => {
  const c = await chat();
  const t = (await call(srv.base, 'POST', '/api/v1/cli/terminals', { chatId: c.id, tool: 'qwen' })).body.terminal;
  await sleep(400);
  const first = (await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/turn`, { label: 'q1-r1-against', prompt: 'Line one\nLine two', model: 'token-plan/qwen3.8-max' })).body;
  assert.equal(first.mode, 'start');
  assert.equal(first.typed, `qwen -m token-plan/qwen3.8-max -i "$(cat 'q1-r1-against-qwen.prompt.md')"`);
  assert.equal(first.sent, false);
  const file = fs.readFileSync(path.join(dir, 'tasks', c.id, 'q1-r1-against-qwen.prompt.md'), 'utf8');
  assert.match(file, /^Line one\nLine two\n\nWhen you have answered, also save your full answer, and nothing else, to the file q1-r1-against-qwen\.answer\.md/);
  assert.ok(!(await screen(t.id, 500)).includes('Line two'), 'the prompt itself is never typed');
  // the owner starts something in the terminal (a stand-in for the tool)
  await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/keys`, { data: '\x15sleep 20\r' });
  await sleep(600);
  assert.equal((await call(srv.base, 'GET', `/api/v1/cli/terminals/${t.id}/status`)).body.toolRunning, true);
  const next = (await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/turn`, { label: 'q1-r2-against', prompt: 'Round two', model: 'token-plan/qwen3.8-max' })).body;
  assert.equal(next.mode, 'pointer');
  assert.equal(next.typed, 'Read q1-r2-against-qwen.prompt.md in this folder and follow it. Save your full answer, and nothing else, to q1-r2-against-qwen.answer.md in this folder.');
  assert.equal((await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/turn`, { label: 'x', prompt: 'y', model: 'bad model; rm -rf' })).status, 400);
  await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/close`);
});

test('Kimi turn: not running → only "kimi -m <model>" is typed (launch); running → the one-line pointer; never Enter', async () => {
  const kimi = { role: 'AI', key: 'cloud:kimi', label: 'Kimi', kind: 'cloud', model: 'kimi-code/k3' };
  const c = await chat({ kimiOn: true, slots: [kimi] });
  const t = (await call(srv.base, 'POST', '/api/v1/cli/terminals', { chatId: c.id, tool: 'kimi' })).body.terminal;
  await sleep(400);
  const first = (await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/turn`, { label: 'q1-r1-against', prompt: 'Kimi prompt', model: 'kimi-code/k3' })).body;
  assert.equal(first.mode, 'launch');
  assert.equal(first.typed, 'kimi -m kimi-code/k3');
  assert.equal(first.sent, false);
  assert.ok(fs.existsSync(path.join(dir, 'tasks', c.id, 'q1-r1-against-kimi.prompt.md')), 'prompt file written for the pointer that follows');
  // the owner presses Enter and Kimi runs (a stand-in: something running in the shell)
  await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/keys`, { data: '\x15sleep 20\r' });
  await sleep(600);
  const next = (await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/turn`, { label: 'q1-r1-against', prompt: 'Kimi prompt', model: 'kimi-code/k3' })).body;
  assert.equal(next.mode, 'pointer');
  assert.equal(next.typed, 'Read q1-r1-against-kimi.prompt.md in this folder and follow it. Save your full answer, and nothing else, to q1-r1-against-kimi.answer.md in this folder.');
  await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/close`);
});

test('step 1b stand-in: a whole Qwen turn and a pointer turn are answered and picked up with no clicks but Enter', async () => {
  const c = await chat();
  const t = (await call(srv.base, 'POST', '/api/v1/cli/terminals', { chatId: c.id, tool: 'qwen' })).body.terminal;
  await sleep(400);
  // copied under a folder name with a space, like the real "Claude only" checkout
  const spaced = path.join(dir, 'with space');
  fs.mkdirSync(spaced, { recursive: true });
  fs.copyFileSync(path.resolve('scripts/paste-standin.sh'), path.join(spaced, 'paste-standin.sh'));
  fs.chmodSync(path.join(spaced, 'paste-standin.sh'), 0o755);
  const env = { standin: `'${path.join(spaced, 'paste-standin.sh')}'` };
  // the server was started without NEXUSHUB_QWEN_CMD, so type the stand-in's start line by hand as the owner would
  await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/keys`, { data: `\x15${env.standin} -i "Round one. Save your answer to the file q1-r1-x-qwen.answer.md in this folder."\r` });
  for (let i = 0; i < 20 && !(await call(srv.base, 'GET', `/api/v1/cli/terminals/${t.id}/answer?label=q1-r1-x`)).body.text; i++) await sleep(500);
  assert.match((await call(srv.base, 'GET', `/api/v1/cli/terminals/${t.id}/answer?label=q1-r1-x`)).body.text, /\[stand-in standin\] Round one/);
  assert.equal((await call(srv.base, 'GET', `/api/v1/cli/terminals/${t.id}/status`)).body.toolRunning, true);
  const next = (await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/turn`, { label: 'q1-r2-x', prompt: 'Round two' })).body;
  assert.equal(next.mode, 'pointer');
  await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/keys`, { data: '\r' }); // the owner's Enter
  for (let i = 0; i < 20 && !(await call(srv.base, 'GET', `/api/v1/cli/terminals/${t.id}/answer?label=q1-r2-x`)).body.text; i++) await sleep(500);
  assert.match((await call(srv.base, 'GET', `/api/v1/cli/terminals/${t.id}/answer?label=q1-r2-x`)).body.text, /Round two/);
  await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/close`);
});
