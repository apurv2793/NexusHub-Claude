import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, openAiStub, sleep, testServer, type Stub } from './helpers.ts';
import { firstStage, nextSpots, scoreOf, yesNo } from '../shared/recipeRun.ts';
import type { RecipeBody, Stage } from '../shared/recipes.ts';

// Phase 6a (RC-4, RC-5): which stage runs next, worked out from the answers so far.
const st = (id: string, name: string, kind: Stage['kind'] = 'ai'): Stage => ({ id, kind, name, ai: kind === 'ai' ? 'cloud:claude' : '', role: name, gets: '', handsOn: '', tools: [], timeLimitMin: 10, x: 0, y: 0 });
const body: RecipeBody = {
  title: 'Code review', chatView: { turn: '', view: '', result: '', terminal: '' },
  stages: [st('d', 'Draft'), st('r', 'Review'), st('x', 'Decide', 'you')],
  links: [{ from: 'd', to: 'r', kind: 'hands on' }, { from: 'r', to: 'x', kind: 'hands on', when: { score: '>=', n: 80 } }, { from: 'r', to: 'd', kind: 'send back', maxRounds: 1, when: { score: '<', n: 80 } }],
};
const done = (stage: string, text: string, from: number | null = null, via: number | null = null) => ({ stage, state: 'done', text, from, via });

test('linear, score loop, loop max, and a missing score waits', () => {
  assert.equal(firstStage(body)?.id, 'd');
  assert.deepEqual(nextSpots(body, [done('d', 'draft')]).spots, [{ stage: 'r', from: 0, via: 0 }]);
  const a = [done('d', 'draft'), done('r', 'Weak.\nScore: 70', 0, 0)];
  assert.deepEqual(nextSpots(body, a).spots, [{ stage: 'd', from: 1, via: 2 }], 'below 80: back to Draft');
  const b = [...a, done('d', 'draft 2', 1, 2)];
  assert.deepEqual(nextSpots(body, b).spots, [{ stage: 'r', from: 2, via: 0 }]);
  assert.deepEqual(nextSpots(body, [...b, done('r', 'Better. Score: 85', 2, 0)]).spots, [{ stage: 'x', from: 3, via: 1 }]);
  const again = nextSpots(body, [...b, done('r', 'Still weak. Score: 60', 2, 0)]);
  assert.deepEqual(again.spots, [], 'loop used up (max 1) and the forward arrow needs 80: the run ends here');
  const noScore = nextSpots(body, [done('d', 'draft'), done('r', 'Looks fine to me', 0, 0)]);
  assert.deepEqual(noScore.spots, []);
  assert.match(noScore.wait ?? '', /no "Score: N" line/);
  assert.deepEqual(nextSpots(body, [done('d', 'draft'), { stage: 'r', state: 'paste', text: null, from: 0, via: 0 }]).spots, [], 'nothing while a turn is open');
});

test('a decision follows its yes / no arrow; anything else waits; a skipped stage follows plain arrows', () => {
  const dec: RecipeBody = { ...body, stages: [st('a', 'Ask'), { ...st('q', 'Ship it?', 'decision'), ai: '', rule: 'ship if tests pass' }, st('y', 'Ship'), st('n', 'Fix')],
    links: [{ from: 'a', to: 'q', kind: 'hands on' }, { from: 'q', to: 'y', kind: 'yes' }, { from: 'q', to: 'n', kind: 'no' }] };
  assert.deepEqual(nextSpots(dec, [done('a', 'x'), done('q', 'No, two tests fail', 0, 0)]).spots, [{ stage: 'n', from: 1, via: 2 }]);
  assert.deepEqual(nextSpots(dec, [done('a', 'x'), done('q', '**Yes**', 0, 0)]).spots, [{ stage: 'y', from: 1, via: 1 }]);
  assert.match(nextSpots(dec, [done('a', 'x'), done('q', 'Maybe', 0, 0)]).wait ?? '', /"yes" or "no"/);
  assert.deepEqual(nextSpots(body, [{ stage: 'd', state: 'error', text: null, skipped: true }]).spots, [{ stage: 'r', from: 0, via: 0 }]);
  assert.equal(scoreOf('Score: **84**/100'), 84);
  assert.equal(scoreOf('no number'), null);
  assert.equal(yesNo('> yes, because'), 'yes');
});

// ---- end to end (stub local models; no real AI)
const srv = testServer(3915);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-recipe-'));
const runs = path.join(dir, 'runs');
const W = '/api/v1/workspace';
let stub: Stub, reviews = 0;
before(async () => {
  stub = await openAiStub({ ps: [{ name: 'stub-model', size_vram: 1e9 }], reply: (b) => (b.includes('[Recipe · Review') ? (++reviews === 1 ? 'Weak: no rollback plan.\nScore: 70' : 'Good now.\nScore: 88') : 'DRAFT text') });
  await srv.start({ NEXUSHUB_RUNS_DIR: runs, NEXUSHUB_WORKSPACE_FILE: path.join(dir, 'workspace.json'), LOCAL_BRAIN_PROVIDER: 'ollama-macbook', LOCAL_BRAIN_MODEL: 'stub-model' });
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: stub.origin })).status, 200);
});
after(async () => { await srv.stop(); stub.close(); });
const cv = { turn: 'one stage', view: 'stages', result: 'the decision', terminal: 'none' };
const mk = async (stages: Stage[], links: RecipeBody['links']) => (await call(srv.base, 'POST', '/api/v1/recipes', { title: 'R', stages, links, chatView: cv })).body.recipe.id as string;
const local = (role: string) => ({ role, key: 'local:ollama-macbook/stub-model', label: 'Stub', kind: 'local' });

test('a recipe test-runs in a chat: Draft → Review (70) → back to Draft → Review (88) → Decide waits for you', async () => {
  const id = await mk(body.stages, body.links);
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: 'recipe run', mode: 'recipe', recipeId: id, draft: true, slots: [local('Draft'), local('Review'), { role: 'Decide', key: 'you', label: 'You', kind: 'you' }] })).body.chat;
  assert.equal(c.slots[2].kind, 'you');
  await call(srv.base, 'POST', `${W}/chats/${c.id}/entries`, { q: 'Should we ship weekly?' });
  const from = stub.bodies.length;
  await call(srv.base, 'POST', `${W}/chats/${c.id}/run`, { n: 0 });
  let got: any;
  for (let k = 0; k < 120; k++, await sleep(120)) { got = (await call(srv.base, 'GET', `${W}/chats/${c.id}`)).body.chat; if (got.entries[0].answers.some((a: any) => a.stage === 'x')) break; }
  const ans = got.entries[0].answers;
  assert.deepEqual(ans.map((a: any) => `${a.role}${a.round}:${a.state}`), ['Draft1:done', 'Review1:done', 'Draft2:done', 'Review2:done', 'Decide1:paste']);
  const sent = stub.bodies.slice(from);
  assert.ok(sent.some((b) => b.includes('The Review stage sent this back to you') && b.includes('no rollback plan')), 'the loop hands the review back');
  assert.ok(sent.filter((b) => b.includes('[Recipe · Review')).every((b) => b.includes('Score: N')), 'review is asked for a score');
  const manifest = JSON.parse(fs.readFileSync(path.join(runs, c.id, 'run.json'), 'utf8'));
  assert.match(manifest.recipe.label, /test run/);
  assert.ok(!sent.some((b) => b.includes('Summarise this answer')), 'no summaries when no prompt quotes one');
  const done = (await call(srv.base, 'PUT', `${W}/chats/${c.id}/entries/0/answers/4`, { state: 'done', text: 'Ship weekly.', by: 'pasted' })).body.chat;
  await sleep(400);
  assert.equal((await call(srv.base, 'GET', `${W}/chats/${c.id}`)).body.chat.entries[0].answers.length, done.entries[0].answers.length, 'the recipe ends after Decide');
});

test('⚡ Run now takes seats from the published recipe; Kimi off and unpublished recipes are refused', async () => {
  const cl = (id: string, name: string, ai: string): Stage => ({ ...st(id, name), ai });
  const two = await mk([cl('a', 'Draft', 'cloud:claude'), st('b', 'Decide', 'you')], [{ from: 'a', to: 'b', kind: 'hands on' }]);
  assert.equal((await call(srv.base, 'POST', `${W}/chats`, { title: 't', mode: 'recipe', recipeId: two })).status, 409, 'not published yet');
  await call(srv.base, 'POST', `/api/v1/recipes/${two}/rating`, { rating: 'good' });
  const pub = await call(srv.base, 'POST', `/api/v1/recipes/${two}/publish`);
  assert.equal(pub.status, 200, JSON.stringify(pub.body));
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: 'now', mode: 'recipe', recipeId: two })).body.chat;
  assert.deepEqual(c.slots.map((s: any) => [s.role, s.key, s.kind, s.stage]), [['Draft', 'cloud:claude', 'cloud', 'a'], ['Decide', 'you', 'you', 'b']]);
  assert.equal(c.recipe.label, 'v1 · published');
  const k = await mk([cl('a', 'Draft', 'cloud:kimi')], []);
  await call(srv.base, 'POST', `/api/v1/recipes/${k}/rating`, { rating: 'good' });
  await call(srv.base, 'POST', `/api/v1/recipes/${k}/publish`);
  const refused = await call(srv.base, 'POST', `${W}/chats`, { title: 'k', mode: 'recipe', recipeId: k });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /Kimi, which is off/);
});
