import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, openAiStub, testServer, type Stub } from './helpers.ts';

// Owner, 30 Nov: Claude answers only in the owner's own chats. A recipe with a Claude stage never answers a product call,
// a ticket, an exam, a try or a planned job by itself, and Claude Code is never even started for one.
const srv = testServer(3952);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-stage-')), claude = path.join(dir, 'claude'), started = path.join(dir, 'started');
fs.writeFileSync(claude, `#!/bin/sh
case "$*" in *--version*) echo '2.1.0 (Claude Code)'; exit 0;; esac
echo x >> '${started}'; echo '{"type":"result","is_error":false,"result":"CLAUDE-ANSWER"}'
`, { mode: 0o755 });
let stub: Stub;
before(async () => {
  stub = await openAiStub({ ps: [{ name: 'poolside/laguna-s-2.1', size_vram: 1e9 }, { name: 'qwen3.8:27b', size_vram: 1e9 }], reply: () => 'local answer' });
  await srv.start({ NEXUSHUB_CLAUDE_BIN: claude, NEXUSHUB_CLI_HOME: dir, NEXUSHUB_CLI_TASKS_DIR: path.join(dir, 'tasks') });
  for (const p of ['ollama-419c', 'ollama-macbook', 'lmstudio-macbook']) await call(srv.base, 'PUT', `/api/v1/providers/${p}`, { baseUrl: stub.origin });
});
after(async () => { await srv.stop(); stub.close(); });
const P = '/api/v1/products/cineforge', UC = `${P}/usecases/nexushub.screenplay`, WHY = /uses Claude, which answers only in your own chats/, LAGUNA = 'poolside/laguna-s-2.1';
const stage = (id: string, ai: string) => ({ id, kind: 'ai', name: id, ai, role: id, gets: 'the question', handsOn: 'an answer', tools: [], timeLimitMin: 10, x: 0, y: 0 });
async function recipe(title: string, ais: string[]) {
  const links = ais.slice(1).map((_, i) => ({ from: `s${i}`, to: `s${i + 1}`, kind: 'hands on' }));
  const r = (await call(srv.base, 'POST', '/api/v1/recipes', { title, stages: ais.map((a, i) => stage(`s${i}`, a)), links, chatView: { turn: 'one answer', view: 'Stages', result: 'the answer', terminal: 'none' } })).body.recipe;
  await call(srv.base, 'POST', `/api/v1/recipes/${r.id}/rating`, { rating: 'good' });
  assert.equal((await call(srv.base, 'POST', `/api/v1/recipes/${r.id}/publish`)).status, 200);
  await call(srv.base, 'POST', `${P}/recipes`, { recipeId: r.id });
  return r.id as string;
}

test('a Claude stage is refused everywhere a recipe runs by itself', async () => {
  const rid = await recipe('Claude then local', [LAGUNA, 'cloud:claude', LAGUNA]);
  assert.match((await call(srv.base, 'GET', `${UC}/gate?recipeId=${rid}`)).body.problem, WHY);
  const no = async (method: string, url: string, body: unknown) => { const r = await call(srv.base, method, url, body); assert.ok(r.status >= 400, `${url} ${r.status}`); assert.match(r.text, WHY); };
  await no('POST', `${UC}/try`, { recipeId: rid, question: 'x' });
  for (const mode of ['live', 'queued']) await no('PUT', `${UC}/answerer`, { recipeId: rid, mode, triedOk: true, confirm: true });
  await no('POST', '/api/v1/exams/manifold.supervisor/runs', { target: { kind: 'recipe', recipeId: rid } });
  await no('POST', '/api/v1/planner/jobs', { kind: 'recipe', name: 'planned', recipe: { recipeId: rid, question: 'x' } });
});

test('a Claude recipe that was already switched on: the use case\'s model answers instead', async () => {
  const local = await recipe('Local', [LAGUNA]), withClaude = await recipe('Had Claude', ['cloud:claude']);
  assert.equal((await call(srv.base, 'POST', `${UC}/try`, { recipeId: local, question: 'x' })).status, 200);
  assert.equal((await call(srv.base, 'PUT', `${UC}/answerer`, { recipeId: local, triedOk: true, confirm: true })).status, 200);
  const file = `${srv.db}.product-setup.json`, s = JSON.parse(fs.readFileSync(file, 'utf8'));
  const answers = Object.values(s.products ?? s).map((p) => (p as { answers?: Record<string, { recipeId: string; body?: unknown }> }).answers?.['nexushub.screenplay']).filter(Boolean);
  assert.equal(answers.length, 1);
  answers[0]!.recipeId = withClaude; // as if it had been approved before Claude stages were blocked
  answers[0]!.body = { ...(answers[0]!.body as object), stages: [stage('s0', 'cloud:claude')] };
  fs.writeFileSync(file, JSON.stringify(s));
  const key = (await call(srv.base, 'POST', '/api/v1/services/nexushub.screenplay/keys', { caller: 't' })).body.apiKey;
  const a = await (await fetch(`${srv.base}/v1/services/nexushub.screenplay`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key }, body: JSON.stringify({ input: { prompt: 'q' } }) })).json();
  assert.equal(a.result?.text, 'local answer', JSON.stringify(a));
  assert.equal(a.provenance.usedFallback, true);
  assert.match(a.provenance.reason, /uses Claude, which/);
  assert.equal(fs.existsSync(started), false, 'Claude Code was never started');
});
