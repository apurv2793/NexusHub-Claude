import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, openAiStub, testServer, type Stub } from './helpers.ts';

// Owner, 29 Nov ("fix the Claude-stage files"): a recipe's Claude stage answering a product leaves the question and the
// answer nowhere: no files, no Claude session, not in the process list, and not in an error NexusHub stores.
const srv = testServer(3952);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-stage-')), claude = path.join(dir, 'claude'), tasks = path.join(dir, 'tasks');
let stub: Stub;
// A stand-in that notes its arguments, folder and stdin, and answers; a question with FAIL ends in an error that quotes it.
fs.writeFileSync(claude, `#!/usr/bin/env node
if (process.argv.includes('--version')) { console.log('2.1.0 (Claude Code)'); process.exit(0); }
let q = ''; process.stdin.on('data', (c) => { q += c; }).on('end', () => {
  const all = q + process.argv.join(' ');
  require('fs').writeFileSync(${JSON.stringify(path.join(dir, 'seen.json'))}, JSON.stringify({ args: process.argv.slice(2), stdin: q, env: process.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY ?? null }));
  const bad = all.includes('FAIL');
  console.log(JSON.stringify({ type: 'result', is_error: bad, result: bad ? 'LEAK-OUT could not do it' : 'CLAUDE-ANSWER', usage: { output_tokens: 1 } }));
  process.exit(bad ? 1 : 0);
});
`, { mode: 0o755 });
before(async () => {
  stub = await openAiStub({ ps: [{ name: 'poolside/laguna-s-2.1', size_vram: 1e9 }], reply: () => 'model answer' });
  await srv.start({ NEXUSHUB_CLAUDE_BIN: claude, NEXUSHUB_CLI_HOME: dir, NEXUSHUB_CLI_TASKS_DIR: tasks });
  for (const p of ['ollama-419c', 'ollama-macbook', 'lmstudio-macbook']) await call(srv.base, 'PUT', `/api/v1/providers/${p}`, { baseUrl: stub.origin });
});
after(async () => { await srv.stop(); stub.close(); });
const P = '/api/v1/products/cineforge', UC = `${P}/usecases/nexushub.screenplay`;
const filesWith = (root: string, word: string) => (fs.readdirSync(root, { recursive: true }) as string[]).map((f) => path.join(root, f)).filter((f) => fs.statSync(f).isFile() && fs.readFileSync(f).includes(word));
let key = '';
const ask = async (prompt: string) => (await fetch(`${srv.base}/v1/services/nexushub.screenplay`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key }, body: JSON.stringify({ input: { prompt } }) })).json();

test('a Claude stage answers a product and leaves no text behind', async () => {
  const r = (await call(srv.base, 'POST', '/api/v1/recipes', { title: 'Claude panel', stages: [{ id: 'c', kind: 'ai', name: 'Think', ai: 'cloud:claude', role: 'Think', gets: 'the question', handsOn: 'an answer', tools: [], timeLimitMin: 10, x: 0, y: 0 }], links: [], chatView: { turn: 'one answer', view: 'Stages', result: 'the answer', terminal: 'none' } })).body.recipe;
  await call(srv.base, 'POST', `/api/v1/recipes/${r.id}/rating`, { rating: 'good' });
  assert.equal((await call(srv.base, 'POST', `/api/v1/recipes/${r.id}/publish`)).status, 200);
  assert.equal((await call(srv.base, 'POST', `${P}/recipes`, { recipeId: r.id })).status, 200);
  const t = await call(srv.base, 'POST', `${UC}/try`, { recipeId: r.id, question: 'SECRET-Q one' });
  assert.equal(t.body.text, 'CLAUDE-ANSWER', t.text);
  assert.equal((await call(srv.base, 'PUT', `${UC}/answerer`, { recipeId: r.id, triedOk: true, confirm: true })).status, 200);
  key = (await call(srv.base, 'POST', '/api/v1/services/nexushub.screenplay/keys', { caller: 'stage-test' })).body.apiKey;
  const a = await ask('SECRET-Q two');
  assert.equal(a.result.text, 'CLAUDE-ANSWER');
  assert.match(a.provenance.stages[0].by, /Claude/);
  assert.deepEqual([...filesWith(tasks, 'SECRET-Q'), ...filesWith(tasks, 'CLAUDE-ANSWER')], [], 'no prompt or answer file');
  const seen = JSON.parse(fs.readFileSync(path.join(dir, 'seen.json'), 'utf8'));
  assert.ok(seen.stdin.includes('SECRET-Q two'));
  assert.equal(seen.args.join(' ').includes('SECRET-Q'), false, 'arguments show in the process list');
  for (const o of ['--no-session-persistence', '--safe-mode', '--restricted', '--strict-mcp-config']) assert.ok(seen.args.includes(o), o);
  assert.equal(seen.args[seen.args.indexOf('--tools') + 1], '', 'no tools');
  assert.equal(seen.env, '1');
});

test('a Claude stage that fails: the reason is in fixed words, never what it printed', async () => {
  const a = await ask('FAIL SECRET-Q three');
  assert.equal(a.result.text, 'model answer', JSON.stringify(a));
  assert.match(a.provenance.reason, /Think failed: Claude ended with an error \(code 1\)/);
  const runs = await call(srv.base, 'GET', `${P}/pipeline/runs?useCase=nexushub.screenplay&stage=c`);
  assert.equal(runs.body.runs[0].ok, false);
  assert.match(runs.body.runs[0].error, /code 1/);
  assert.deepEqual([...filesWith(tasks, 'LEAK-OUT'), ...filesWith(path.dirname(srv.db), 'LEAK-OUT')], []);
});
