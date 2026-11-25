import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, sleep, testServer } from './helpers.ts';

// Phase 2 (owner-approved design 26 Nov 2026): tokens are measured, attributed by time, or "—" (null). Never guessed.
const srv = testServer(3904);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-meter-'));
const runs = path.join(dir, 'runs'), qwen = path.join(dir, 'qwen');
const claude = path.join(dir, 'claude');
fs.writeFileSync(claude, `#!/bin/sh
if [ "$1" = "--version" ]; then echo "fake 1.0"; exit 0; fi
case "$*" in *FAIL*) echo '{"type":"result","subtype":"error_during_execution","is_error":true,"result":"Claude hit a limit"}'; exit 1;; esac
echo '{"type":"system","subtype":"init"}'
echo '{"type":"assistant","message":{"content":[{"type":"text","text":"Ship "}]}}'
echo '{"type":"assistant","message":{"content":[{"type":"text","text":"weekly."}]}}'
echo '{"type":"result","subtype":"success","is_error":false,"result":"Ship weekly.","usage":{"input_tokens":120,"cache_read_input_tokens":30,"cache_creation_input_tokens":5,"output_tokens":7}}'
`, { mode: 0o755 });
const W = '/api/v1/workspace';

before(() => srv.start({ NEXUSHUB_RUNS_DIR: runs, NEXUSHUB_CLI_TASKS_DIR: path.join(dir, 'tasks'), NEXUSHUB_CLAUDE_BIN: claude, NEXUSHUB_KIMI_BIN: claude, NEXUSHUB_CLI_HOME: dir, NEXUSHUB_QWEN_DIR: qwen, NEXUSHUB_TERMINAL_SHELL: '/bin/sh' }));
after(() => srv.stop());
async function finished(id: string) {
  for (let i = 0; i < 50; i++) { const r = (await call(srv.base, 'GET', `/api/v1/cli/runs/${id}`)).body.run; if (r.state !== 'running') return r; await sleep(100); }
  throw new Error('run never finished');
}

test('Claude: answer and usage come from its own stream-json result (measured); its error is shown as an error', async () => {
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: 'm', mode: 'single', slots: [{ role: 'AI', key: 'cloud:claude', label: 'Claude', kind: 'cloud', model: 'opus' }] })).body.chat;
  const r = (await call(srv.base, 'POST', '/api/v1/cli/runs', { chatId: c.id, tool: 'claude', model: 'opus', prompt: 'Ship?', label: 'q1-r1-ai', seat: 's1' })).body.run;
  const done = await finished(r.id);
  assert.equal(done.state, 'done');
  assert.equal(done.answer, 'Ship weekly.');
  assert.deepEqual(done.usage, { input: 155, output: 7 });
  assert.match(done.output, /Ship weekly\./, 'live text, not raw JSON');
  assert.ok(!done.output.includes('"type"'));
  const bad = await finished((await call(srv.base, 'POST', '/api/v1/cli/runs', { chatId: c.id, tool: 'claude', model: 'opus', prompt: 'FAIL', seat: 's1' })).body.run.id);
  assert.equal(bad.state, 'error');
  assert.match(bad.error, /Claude hit a limit/);
  assert.equal(bad.usage, null);
});

test('Qwen: tokens from its own log for this seat folder and time window only (attributed by time)', async () => {
  const q = { role: 'AI', key: 'cloud:alibaba', label: 'Qwen', kind: 'cloud' };
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: 'q', mode: 'single', slots: [q] })).body.chat;
  const t = (await call(srv.base, 'POST', '/api/v1/cli/terminals', { chatId: c.id, tool: 'qwen', seat: 's1' })).body.terminal;
  const since = Date.now() - 1000, seat = path.join(runs, c.id, 'seats', 's1');
  const line = (cwd: string, at: number, id: string, inp: number, out: number) => JSON.stringify({ type: 'assistant', sessionId: 'S', cwd, timestamp: new Date(at).toISOString(), customProviderId: 'token-plan', message: { id, model: 'qwen3.8-max', usage: { input_tokens: inp, output_tokens: out, cache_read_input_tokens: 0 } } });
  fs.mkdirSync(path.join(qwen, 'projects', 'p'), { recursive: true });
  fs.writeFileSync(path.join(qwen, 'projects', 'p', 'S.jsonl'), [
    line(seat, Date.now(), 'm1', 100, 20),                 // this seat, this turn: counted
    line(seat, since - 60_000, 'm0', 999, 999),            // this seat, before the turn: not counted
    line(path.join(dir, 'elsewhere'), Date.now(), 'm2', 50, 50), // another folder: not counted
  ].join('\n') + '\n');
  fs.writeFileSync(path.join(seat, 'q1-r1-ai-qwen.answer.md'), 'Qwen: yes.\n');
  await call(srv.base, 'GET', `/api/v1/cli/terminals/${t.id}/answer?label=q1-r1-ai&since=${since}`);
  await sleep(1700);
  const a = (await call(srv.base, 'GET', `/api/v1/cli/terminals/${t.id}/answer?label=q1-r1-ai&since=${since}`)).body;
  assert.equal(a.text, 'Qwen: yes.');
  assert.deepEqual(a.usage, { requests: 1, inputTokens: 100, outputTokens: 20, cachedInputTokens: 0 });
  const noSince = (await call(srv.base, 'GET', `/api/v1/cli/terminals/${t.id}/answer?label=q1-r1-ai`)).body;
  assert.equal(noSince.usage, null, 'no time window, no attribution');
  await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/close`);
});

test('an answer stores tokens in / out and where they came from; meta.json carries them; "—" stays null', async () => {
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: 'a', mode: 'single', slots: [{ role: 'AI', key: 'cloud:claude', label: 'Claude', kind: 'cloud', model: 'opus' }] })).body.chat;
  await call(srv.base, 'POST', `${W}/chats/${c.id}/entries`, { q: 'Q?' });
  const ok = await call(srv.base, 'PUT', `${W}/chats/${c.id}/entries/0/answers/0`, { state: 'done', text: 'A.', by: 'model', tokens: 7, tokensIn: 155, tokenSource: 'measured' });
  const a = ok.body.chat.entries[0].answers[0];
  assert.deepEqual([a.tokens, a.tokensIn, a.tokenSource], [7, 155, 'measured']);
  const meta = JSON.parse(fs.readFileSync(path.join(runs, c.id, 'seats', 's1', 'q1-r1-ai-claude.meta.json'), 'utf8'));
  assert.deepEqual([meta.tokens, meta.tokensIn, meta.tokenSource], [7, 155, 'measured']);
  const bad = (await call(srv.base, 'PUT', `${W}/chats/${c.id}/entries/0/answers/0`, { tokensIn: -3, tokenSource: 'guessed' })).body.chat.entries[0].answers[0];
  assert.deepEqual([bad.tokensIn, bad.tokenSource], [null, null], 'anything not measured or attributed is null');
});
