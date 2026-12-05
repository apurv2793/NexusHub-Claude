import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, openAiStub, projectFolder, testServer, type Stub } from './helpers.ts';

// Chat redesign phase 8 (parts 18–19): the recipe helper (a local model edits the recipe from the owner's words; what
// it sends back is checked before the owner sees it), and versions with roll back.
const srv = testServer(3974), dir = projectFolder(), B = '/api/v1/blocks';
let stub: Stub, reply = '';
before(async () => {
  stub = await openAiStub({ ps: [{ name: 'stub-model', size_vram: 1e9 }], reply: () => reply });
  await srv.start({ NEXUSHUB_BLOCK_RECIPES_FILE: path.join(dir, 'block-recipes.json'), NEXUSHUB_DOCK_FILE: path.join(dir, 'dock.json'), NEXUSHUB_RUNS_DIR: path.join(dir, 'runs') });
  for (const p of ['ollama-419c', 'ollama-macbook', 'lmstudio-macbook']) await call(srv.base, 'PUT', `/api/v1/providers/${p}`, { baseUrl: stub.origin });
});
after(async () => { await srv.stop(); stub.close(); });
const post = (p: string, b: object) => call(srv.base, 'POST', p, b);
const review = { id: 'code-review', name: 'Code review', version: 0, blocks: [{ id: 'fix', kind: 'ask', title: 'Fix', who: ['qwen'], task: 'Write the fix' }, { id: 'review', kind: 'ask', title: 'Review', who: ['agy'], sees: ['last'], task: 'Review the fix' }] };

test('helper: words become a checked recipe; a muddled, made-up or endless answer is refused with a plain reason', async () => {
  reply = `Sure!\n${JSON.stringify({ said: 'Added a fix step and a review step.', recipe: review })}\nDone.`;
  const ok = await post(`${B}/helper`, { message: 'Qwen fixes the bug, Antigravity reviews it', recipe: { id: 'new', name: 'New recipe', version: 0, blocks: [] } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.said, 'Added a fix step and a review step.');
  assert.deepEqual(ok.body.recipe.blocks.map((b: { id: string }) => b.id), ['fix', 'review']);
  assert.equal(ok.body.recipe.id, 'new', 'the recipe keeps its own id');
  // A real local model sent "sees": "last" (5 Dec): a single value becomes a list; a wrong shape is refused, never passed on.
  reply = JSON.stringify({ said: 'ok', recipe: { ...review, blocks: [review.blocks[0], { ...review.blocks[1], sees: 'last', who: 'agy' }] } });
  const one = await post(`${B}/helper`, { message: 'x', recipe: review });
  assert.equal(one.status, 200, JSON.stringify(one.body));
  assert.deepEqual([one.body.recipe.blocks[1].sees, one.body.recipe.blocks[1].who], [['last'], ['agy']]);
  reply = JSON.stringify({ said: 'x', recipe: { ...review, blocks: [{ ...review.blocks[0], sees: { last: true } }] } });
  assert.match((await post(`${B}/helper`, { message: 'x', recipe: review })).body.error, /are lists/);
  assert.match((await post(`${B}/recipes`, { recipe: { ...review, blocks: [{ ...review.blocks[0], sees: ['everything'] }] } })).body.error, /does not know/, 'saved recipes are checked the same way');
  reply = 'I think you should add a review.';
  assert.match((await post(`${B}/helper`, { message: 'x', recipe: review })).body.error, /could not be read/);
  reply = JSON.stringify({ said: 'x', recipe: { ...review, blocks: [{ id: 'a', kind: 'ask', title: 'A', who: ['gpt-9'] }] } });
  assert.match((await post(`${B}/helper`, { message: 'x', recipe: review })).body.error, /not in the dock \("gpt-9"\)/);
  reply = JSON.stringify({ said: 'x', recipe: { ...review, blocks: [...review.blocks, { id: 'again', kind: 'check', title: 'Again?', rule: 'owner', back: 'fix' }] } });
  assert.match((await post(`${B}/helper`, { message: 'x', recipe: review })).body.error, /round limit/);
});

test('versions: every save is a new version; roll back = the old one saved again as the newest', async () => {
  await post(`${B}/recipes`, { recipe: review });
  await post(`${B}/recipes`, { recipe: { ...review, blocks: [...review.blocks, { id: 'merge', kind: 'ask', title: 'Merge', who: ['qwen'], sees: ['all'] }] } });
  let v = (await call(srv.base, 'GET', `${B}/recipes/code-review/versions`)).body.versions;
  assert.deepEqual(v.map((x: { version: number; blocks: unknown[] }) => [x.version, x.blocks.length]), [[1, 2], [2, 3]]);
  const back = await post(`${B}/recipes`, { recipe: v[0] });
  assert.equal(back.body.recipe.version, 3);
  v = (await call(srv.base, 'GET', `${B}/recipes/code-review/versions`)).body.versions;
  assert.deepEqual(v.map((x: { version: number; blocks: unknown[] }) => [x.version, x.blocks.length]), [[1, 2], [2, 3], [3, 2]], 'old versions kept; the newest is version 1 again');
  assert.equal((await call(srv.base, 'GET', `${B}/recipes/single/versions`)).status, 404, 'built-ins have no versions');
});
