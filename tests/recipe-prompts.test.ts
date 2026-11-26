import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, openAiStub, sleep, testServer, type Stub } from './helpers.ts';
import { answerLayout, checkRecipe, defaultPrompt, fillPrompt, unknownBlanks, type RecipeBody, type Stage } from '../shared/recipes.ts';

// Phase 6b (RC-1, RC-5): the stage prompt editor: known blanks only, the preview built the way a run builds it,
// and "Draft it for me" by the local model.
const st = (id: string, name: string, extra: Partial<Stage> = {}): Stage => ({ id, kind: 'ai', name, ai: 'cloud:claude', role: name, gets: '', handsOn: '', tools: [], timeLimitMin: 10, x: 0, y: 0, ...extra });
const cv = { turn: 'one stage', view: 'stages', result: 'the decision', terminal: 'none' };
const body = (review: Partial<Stage> = {}): RecipeBody => ({ title: 'Code review', chatView: cv, stages: [st('d', 'Draft'), st('r', 'Review', review)],
  links: [{ from: 'd', to: 'r', kind: 'hands on' }, { from: 'r', to: 'd', kind: 'send back', maxRounds: 1, when: { score: '<', n: 80 } }] });

test('only known blanks pass ✓ Check; the preview fills just the blanks the prompt uses, then adds the answer layout', () => {
  assert.deepEqual(unknownBlanks('Do {question} with {previous}, {foo} and {constructor} {foo}'), ['foo', 'constructor']);
  const bad = checkRecipe(body({ prompt: 'Review {previous} against {rules}' }), []).find((l) => l.fix?.field === 'prompt');
  assert.equal(bad?.s, 'n');
  assert.match(bad?.t ?? '', /\{rules\}/);
  assert.equal(bad?.fix?.stage, 'r');
  assert.ok(!checkRecipe(body({ prompt: 'Review {previous} for {question}' }), []).some((l) => l.fix?.field === 'prompt'));
  assert.ok(checkRecipe(body({ prompt: 'Use {lessons}' }), []).some((l) => l.s === 'w' && /stay empty/.test(l.t)));
  const used: string[] = [];
  const fill = new Proxy({}, { get: (_t, k: string) => () => { used.push(k); return `<${k}>`; } });
  const R = body({ prompt: 'Check {previous} for {question}.\n\n\n{nope}' });
  assert.equal(fillPrompt(R.stages[1], fill), 'Check <previous> for <question>.\n\n{nope}');
  assert.deepEqual(used, ['previous', 'question'], 'a summary is never made for a prompt that does not quote one');
  assert.match(answerLayout(R, R.stages[1]), /Score: N/);
  assert.equal(answerLayout(R, R.stages[0]), '');
  assert.match(fillPrompt(st('x', 'Plan', { gets: 'the brief' }), fill), /^\[Recipe · Plan\]\nQuestion: <question>/);
  assert.match(defaultPrompt(st('x', 'Plan', { role: 'planner' })), /\[Recipe · Plan · planner\]/);
});

// ---- server (stub local model; no real AI)
const srv = testServer(3916);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-rprompt-'));
let stub: Stub, draftReply = '```\nReview {previous} for {question}. List the risks.\n```';
before(async () => {
  stub = await openAiStub({ ps: [{ name: 'stub-model', size_vram: 1e9 }], reply: (b) => (b.includes('You write the prompt for one stage') ? draftReply : b.includes('Check this draft for') ? 'Fine.\nScore: 90' : 'DRAFT text') });
  await srv.start({ NEXUSHUB_RUNS_DIR: path.join(dir, 'runs'), NEXUSHUB_WORKSPACE_FILE: path.join(dir, 'workspace.json'), LOCAL_BRAIN_PROVIDER: 'ollama-macbook', LOCAL_BRAIN_MODEL: 'stub-model' });
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: stub.origin })).status, 200);
});
after(async () => { await srv.stop(); stub.close(); });

test('✓ Check on the server refuses an unknown blank', async () => {
  const lines = (await call(srv.base, 'POST', '/api/v1/recipes/check', body({ prompt: 'Review {previous} and {oops}' }))).body.lines;
  assert.ok(lines.some((l: any) => l.s === 'n' && /\{oops\}/.test(l.t)));
});

test('Draft it for me: the local model writes the prompt; fences go, unknown blanks are named, nothing is saved', async () => {
  const from = stub.bodies.length;
  const r = await call(srv.base, 'POST', '/api/v1/recipes/draft-prompt', { recipe: body({ role: 'find what the draft misses', gets: 'the draft' }), stage: 'r' });
  assert.equal(r.status, 200);
  assert.equal(r.body.prompt, 'Review {previous} for {question}. List the risks.');
  assert.equal(r.body.by, 'stub-model');
  assert.deepEqual(r.body.unknown, []);
  const ask = stub.bodies.slice(from).find((b) => b.includes('You write the prompt for one stage')) ?? '';
  assert.ok(ask.includes('find what the draft misses') && ask.includes('{previous}') && ask.includes('Score'), 'the ask names the role, the blanks and the score line NexusHub adds');
  draftReply = 'Look at {draft_text} for {question}';
  assert.deepEqual((await call(srv.base, 'POST', '/api/v1/recipes/draft-prompt', { recipe: body(), stage: 'r' })).body.unknown, ['draft_text']);
  assert.equal((await call(srv.base, 'POST', '/api/v1/recipes/draft-prompt', { recipe: body(), stage: 'zz' })).status, 400);
  draftReply = '<think>\nThe user wants a prompt.\n</think>\nReview {previous}.';
  assert.equal((await call(srv.base, 'POST', '/api/v1/recipes/draft-prompt', { recipe: body(), stage: 'r' })).body.prompt, 'Review {previous}.', 'thinking never lands in the prompt');
  draftReply = '<think>\nLet me plan the prompt and run out of words';
  assert.equal((await call(srv.base, 'POST', '/api/v1/recipes/draft-prompt', { recipe: body(), stage: 'r' })).status, 502, 'a reply cut off while thinking is no draft');
  assert.equal((await call(srv.base, 'GET', '/api/v1/recipes')).body.recipes.filter((x: any) => x.title === 'Code review').length, 0, 'nothing saved');
});

test('a run sends the stage\'s own prompt, filled, with the answer layout NexusHub adds', async () => {
  const R = body({ ai: 'stub-model', prompt: 'Check this draft for {question}.\n{previous}' });
  const id = (await call(srv.base, 'POST', '/api/v1/recipes', R)).body.recipe.id;
  const local = (role: string) => ({ role, key: 'local:ollama-macbook/stub-model', label: 'Stub', kind: 'local' });
  const c = (await call(srv.base, 'POST', '/api/v1/workspace/chats', { title: 'p', mode: 'recipe', recipeId: id, draft: true, slots: [local('Draft'), local('Review')] })).body.chat;
  await call(srv.base, 'POST', `/api/v1/workspace/chats/${c.id}/entries`, { q: 'Ship weekly?' });
  const from = stub.bodies.length;
  await call(srv.base, 'POST', `/api/v1/workspace/chats/${c.id}/run`, { n: 0 });
  for (let k = 0; k < 80 && !stub.bodies.slice(from).some((b) => b.includes('Check this draft for')); k++) await sleep(100);
  const sent = stub.bodies.slice(from).find((b) => b.includes('Check this draft for')) ?? '';
  assert.ok(sent.includes('Check this draft for Ship weekly?') && sent.includes('DRAFT text') && sent.includes('Score: N'));
});
