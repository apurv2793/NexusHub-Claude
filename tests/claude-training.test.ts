import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, openAiStub, testServer, type Stub } from './helpers.ts';

// Owner, 29 Nov: "keep Claude answers out of training". Every way kept text becomes training material: the training
// export of product calls, the monthly report's material count, and the debate export. Stand-ins only.
const srv = testServer(3953);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-train-')), claude = path.join(dir, 'claude');
fs.writeFileSync(claude, `#!/usr/bin/env node
if (process.argv.includes('--version')) { console.log('2.1.0 (Claude Code)'); process.exit(0); }
process.stdin.on('data', () => {}).on('end', () => console.log(JSON.stringify({ type: 'result', is_error: false, result: 'CLAUDE DRAFT' })));
`, { mode: 0o755 });
let stub: Stub;
before(async () => {
  stub = await openAiStub({ ps: [{ name: 'poolside/laguna-s-2.1', size_vram: 1e9 }], reply: () => 'LOCAL ANSWER' });
  await srv.start({ NEXUSHUB_CLAUDE_BIN: claude, NEXUSHUB_CLI_HOME: dir, NEXUSHUB_CLI_TASKS_DIR: path.join(dir, 'tasks') });
  for (const p of ['ollama-419c', 'ollama-macbook', 'lmstudio-macbook']) await call(srv.base, 'PUT', `/api/v1/providers/${p}`, { baseUrl: stub.origin });
});
after(async () => { await srv.stop(); stub.close(); });
const P = '/api/v1/products/cineforge', UC = `${P}/usecases/nexushub.screenplay`, LAGUNA = 'poolside/laguna-s-2.1';
const stage = (id: string, ai: string) => ({ id, kind: 'ai', name: id, ai, role: id, gets: 'the question', handsOn: 'an answer', tools: [], timeLimitMin: 10, x: 0, y: 0 });
async function answerWith(title: string, ais: string[]) {
  const links = ais.slice(1).map((_, i) => ({ from: `s${i}`, to: `s${i + 1}`, kind: 'hands on' }));
  const r = (await call(srv.base, 'POST', '/api/v1/recipes', { title, stages: ais.map((a, i) => stage(`s${i}`, a)), links, chatView: { turn: 'one answer', view: 'Stages', result: 'the answer', terminal: 'none' } })).body.recipe;
  await call(srv.base, 'POST', `/api/v1/recipes/${r.id}/rating`, { rating: 'good' });
  assert.equal((await call(srv.base, 'POST', `/api/v1/recipes/${r.id}/publish`)).status, 200);
  await call(srv.base, 'POST', `${P}/recipes`, { recipeId: r.id });
  assert.equal((await call(srv.base, 'POST', `${UC}/try`, { recipeId: r.id, question: 'x' })).status, 200);
  assert.equal((await call(srv.base, 'PUT', `${UC}/answerer`, { recipeId: r.id, triedOk: true, confirm: true })).status, 200);
}
let key = '';
async function askAndVerify() {
  key ||= (await call(srv.base, 'POST', '/api/v1/services/nexushub.screenplay/keys', { caller: 'train-test' })).body.apiKey;
  const post = async (p: string, b: unknown) => (await fetch(`${srv.base}/v1/services/nexushub.screenplay${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key }, body: JSON.stringify(b) })).json();
  const a = await post('', { input: { prompt: 'a scene' } });
  assert.equal(a.result?.text, 'LOCAL ANSWER', JSON.stringify(a)); // the last stage is always the local model's
  return { id: a.requestId as string, kept: (await post('/feedback', { requestId: a.requestId, level: 'VERIFIED' })).keptUntil as string };
}
const exported = async () => (await call(srv.base, 'GET', '/api/v1/services/nexushub.screenplay/training-export?level=VERIFIED')).text.split('\n').filter(Boolean).map((l) => JSON.parse(l));

test('an answer Claude helped write is kept but never exported; a local recipe\'s is, with who wrote it', async () => {
  await answerWith('Claude then local', ['cloud:claude', LAGUNA]);
  const c = await askAndVerify();
  assert.match(c.kept, /never used for training/);
  assert.deepEqual(await exported(), [], 'a local last stage does not launder Claude\'s draft');
  await answerWith('Local only', [LAGUNA, LAGUNA]);
  const l = await askAndVerify();
  assert.equal(l.kept, 'kept for training (verified)');
  const rows = await exported();
  assert.deepEqual(rows.map((r) => r.requestId), [l.id]);
  assert.equal(rows[0].writtenBy.length, 1);
  assert.doesNotMatch(rows[0].writtenBy[0], /claude/i);
});

test('the debate export skips a debate with a Claude seat', async () => {
  const wf = (id: string, modelId: string) => ({ id, protocol: 'converge', draft: { summary: `draft ${id}` }, agents: [{ modelId, providerId: 'p' }, { modelId: 'qwen3.8:27b', providerId: 'ollama-419c' }], rounds: [{ ratification: {}, turns: [{ agentName: 'A', content: 'VOTE: ENDORSE' }], pointSupport: [{ id: 'P1', text: 'point' }] }] });
  const s = http.createServer((_q, r) => r.end(JSON.stringify({ workflows: [wf('local', 'ornith-1.5:35b'), wf('withclaude', 'claude-sonnet')] })));
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  const out = path.join(dir, 'out.jsonl');
  await new Promise<void>((ok, no) => execFile('node_modules/.bin/tsx', ['scripts/laya-export.ts', out], { env: { ...process.env, NEXUSHUB_URL: `http://127.0.0.1:${(s.address() as AddressInfo).port}` } }, (e) => (e ? no(e) : ok())));
  s.close();
  const text = fs.readFileSync(out, 'utf8');
  assert.equal(text.split('\n').filter(Boolean).length, 2);
  assert.equal(text.includes('withclaude'), false);
});

test('the monthly report\'s material count follows the same rule', async () => {
  const code = `import sys; sys.path.insert(0, 'scripts'); src = open('scripts/improvement_cycle.py').read()
i = src.index('def claude_wrote'); ns = {}; exec('import re\\n' + src[i:src.index('def calls_by_service')], ns); f = ns['claude_wrote']
print([bool(f(c)) for c in [{'model': 'qwen3.8:27b'}, {'model': 'recipe:r', 'writtenBy': ['Laguna @ mac']}, {'model': 'recipe:r', 'writtenBy': ['Laguna @ mac', 'Claude · sonnet']}, {'model': 'recipe:r'}]])`;
  const said = await new Promise<string>((ok, no) => execFile('python3', ['-c', code], (e, o) => (e ? no(e) : ok(o.trim()))));
  assert.equal(said, '[False, False, True, True]');
});
