import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, deskShell, openAiStub, projectFolder, sleep, testServer, type Stub } from './helpers.ts';

// Chat redesign phase 3 (spec §3): chats run by the blocks engine, through the real dock (answers written into the
// desks as the tools would) and a stubbed local model. Old team templates come back as recipes.
const srv = testServer(3969), dir = projectFolder(), B = '/api/v1/blocks';
const runs = path.join(dir, 'runs'), desks = path.join(dir, 'desks');
const env = { NEXUSHUB_RUNS_DIR: runs, NEXUSHUB_DESKS_DIR: desks, NEXUSHUB_DOCK_FILE: path.join(dir, 'dock.json'), NEXUSHUB_DOCK_STATE: path.join(dir, 'dock-state.json'), NEXUSHUB_TERMINAL_SHELL: deskShell(dir), NEXUSHUB_DOCK_TICK_MS: '200', NEXUSHUB_BLOCK_RECIPES_FILE: path.join(dir, 'block-recipes.json'), NEXUSHUB_WORKSPACE_FILE: path.join(dir, 'workspace.json') };
let stub: Stub;
const startSrv = async () => { await srv.start(env); for (const p of ['ollama-419c', 'ollama-macbook', 'lmstudio-macbook']) await call(srv.base, 'PUT', `/api/v1/providers/${p}`, { baseUrl: stub.origin }); };
before(async () => { stub = await openAiStub({ ps: [{ name: 'stub-model', size_vram: 1e9 }], reply: 'LOCAL ANSWER' }); await startSrv(); });
after(async () => { await srv.stop(); stub.close(); });
const post = (p: string, b: object = {}) => call(srv.base, 'POST', p, b);
const run = async (id: string) => (await call(srv.base, 'GET', `${B}/chats/${id}`)).body.run;
async function until(f: () => Promise<boolean>, what: string, ms = 10_000) { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return; await sleep(200); } throw new Error(`timed out: ${what}`); }
/** The tool saves its answer in its desk once this chat's turn is the one out there. */
async function answerAs(ai: string, chat: string, label: string, text: string) {
  await until(async () => { const r = (await call(srv.base, 'GET', '/api/v1/dock')).body.providers.find((p: { id: string }) => p.id === ai); return r.current?.owner === chat && r.current.label === label; }, `${ai} on ${label}`);
  const inMd = fs.readFileSync(path.join(desks, ai, 'in.md'), 'utf8');
  fs.writeFileSync(path.join(desks, ai, `${ai}.answer.md`), text);
  await until(async () => fs.existsSync(path.join(runs, chat, 'steps', label, `${ai}.md`)), `${ai} ${label} filed`);
  return inMd;
}

test('recipes: the built-ins as chains; old team templates converted under Yours', async () => {
  const r = (await call(srv.base, 'GET', `${B}/recipes`)).body;
  assert.deepEqual(r.builtIn.map((x: { id: string }) => x.id), ['single', 'duel', 'debate', 'standoff', 'ask-all']);
  const tt = r.yours.find((x: { id: string }) => x.id === 'template-think-tank');
  assert.ok(tt, 'the seeded Think Tank template is a recipe now');
  assert.ok(tt.blocks.every((b: { kind: string }) => b.kind === 'ask'));
  assert.deepEqual(tt.blocks.slice(1).map((b: { sees: string[] }) => b.sees), tt.blocks.slice(1).map(() => ['last']), 'each stage gets what the one before handed on');
  assert.ok(!JSON.stringify(r).match(/koinon/i), 'never a YUGA model');
});

test('save as my recipe: a new version each time; a loop with no limit is refused', async () => {
  const mine = { id: 'code-review', name: 'Code review', version: 0, blocks: [{ id: 'fix', kind: 'ask', title: 'Fix', who: ['qwen'] }, { id: 'review', kind: 'ask', title: 'Review', who: ['agy'], sees: ['last'] }] };
  const a = await post(`${B}/recipes`, { recipe: mine });
  assert.equal(a.status, 201);
  assert.equal(a.body.recipe.version, 1);
  assert.equal((await post(`${B}/recipes`, { recipe: mine })).body.recipe.version, 2);
  // A recipe that names its own AIs starts without picking any: Qwen fixes, Antigravity reviews what it handed on.
  const c = await post(`${B}/chats`, { recipeId: 'code-review', question: 'Fix the null check.' });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  assert.deepEqual(c.body.run.ctx.ais, ['qwen', 'agy']);
  await answerAs('qwen', c.body.chat.id, '01-fix', 'FIXED CODE');
  assert.match(await answerAs('agy', c.body.chat.id, '02-review', 'LGTM'), /FIXED CODE/);
  await until(async () => (await run(c.body.chat.id)).status === 'done', 'code review done');
  assert.ok((await call(srv.base, 'GET', `${B}/recipes`)).body.yours.some((x: { id: string; version: number }) => x.id === 'code-review' && x.version === 2));
  const bad = await post(`${B}/recipes`, { recipe: { ...mine, blocks: [...mine.blocks, { id: 'again', kind: 'check', title: 'Again?', rule: 'owner', back: 'fix' }] } });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /round limit/);
});

test('preview: each AI\'s first in.md, nothing started', async () => {
  const p = await post(`${B}/preview`, { recipeId: 'debate', question: 'Weekly releases?', fields: { sides: 'Qwen: yes · Antigravity: no' }, ais: ['qwen', 'agy'] });
  assert.equal(p.status, 200);
  assert.deepEqual(p.body.turns.map((t: { ai: string }) => t.ai), ['qwen', 'agy']);
  assert.match(p.body.turns[0].input, /# Question\n\nWeekly releases\?[\s\S]*## sides\n\nQwen: yes/);
  assert.equal((await call(srv.base, 'GET', '/api/v1/dock')).body.providers.every((x: { current: unknown }) => !x.current), true, 'nothing queued');
  // ⚙ per chat: the Standoff's round cap and drafters; anything else, or a loop with no limit, is refused.
  const t = await post(`${B}/preview`, { recipeId: 'standoff', question: 'Q', ais: ['qwen', 'agy'], tweaks: { ceasefire: { max: 2 }, tally: { drafts: { threshold: 2, min: 2, max: 2 } }, positions: { words: 200 } } });
  assert.equal(t.status, 200, JSON.stringify(t.body));
  assert.match(t.body.turns[0].input, /Keep it under 200 words\./);
  assert.equal((await post(`${B}/preview`, { recipeId: 'standoff', question: 'Q', ais: ['qwen'], tweaks: { ceasefire: { max: 0 } } })).status, 400);
  assert.match((await post(`${B}/preview`, { recipeId: 'standoff', question: 'Q', ais: ['qwen'], tweaks: { ceasefire: { back: 'positions' } } })).body.error, /Only the round limit/);
  assert.equal((await post(`${B}/preview`, { recipeId: 'standoff', question: 'Q', ais: ['qwen'], tweaks: { tally: { drafts: { threshold: 3, min: 3, max: 2 } } } })).status, 400);
});

test('Debate through the dock: openings → rebuttals (each sees the other side only) → owner verdict', async () => {
  const c = await post(`${B}/chats`, { recipeId: 'debate', question: 'Ship weekly?', ais: ['qwen', 'agy'] });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  const id = c.body.chat.id;
  assert.equal(c.body.chat.mode, 'blocks');
  await answerAs('qwen', id, '01-openings', 'QWEN OPENING');
  await answerAs('agy', id, '01-openings', 'AGY OPENING');
  const qIn = await answerAs('qwen', id, '02-rebuttals', 'QWEN REBUTTAL');
  const step = qIn.slice(qIn.indexOf('# Question')); // its memory note (phase 2) may hold its own words; the step never hands them back
  assert.match(step, /AGY OPENING/);
  assert.doesNotMatch(step, /QWEN OPENING/);
  await answerAs('agy', id, '02-rebuttals', 'AGY REBUTTAL');
  await until(async () => (await run(id)).status === 'owner', 'waiting for the verdict');
  assert.equal((await run(id)).waiting.what, 'verdict');
  const v = await post(`${B}/chats/${id}/owner`, { act: 'pick', pick: 'agy', note: 'Better evidence.' });
  assert.equal(v.body.run.status, 'done');
  assert.match(fs.readFileSync(path.join(runs, id, 'verdict.md'), 'utf8'), /Antigravity[\s\S]*Better evidence/);
  assert.match(fs.readFileSync(path.join(runs, id, 'brief.md'), 'utf8'), /Ship weekly\?/);
});

test('a local model answers in its machine\'s line; Ask all mixes it with a dock AI', async () => {
  const c = await post(`${B}/chats`, { recipeId: 'ask-all', question: 'One word?', ais: ['qwen', 'local:ollama-macbook/stub-model'] });
  const id = c.body.chat.id;
  await until(async () => fs.existsSync(path.join(runs, id, 'steps', '01-answers', 'local_ollama-macbook_stub-model.md')), 'local answer');
  assert.equal(fs.readFileSync(path.join(runs, id, 'steps', '01-answers', 'local_ollama-macbook_stub-model.md'), 'utf8'), 'LOCAL ANSWER');
  assert.equal((await run(id)).status, 'running', 'still waiting for Qwen');
  await answerAs('qwen', id, '01-answers', 'Q');
  await until(async () => (await run(id)).status === 'done', 'done');
});

test('refusals: Kimi off, YUGA, unknown AI, a project that stays inside, an owner act when nothing waits', async () => {
  assert.equal((await post(`${B}/chats`, { recipeId: 'single', question: 'Q', ais: ['kimi'] })).status, 403);
  assert.match((await post(`${B}/chats`, { recipeId: 'single', question: 'Q', ais: ['local:qwen3-koinon-t1'] })).body.error, /YUGA/);
  assert.equal((await post(`${B}/chats`, { recipeId: 'single', question: 'Q', ais: ['nobody'] })).status, 400);
  assert.equal((await post(`${B}/chats`, { recipeId: 'nope', question: 'Q', ais: ['qwen'] })).status, 404);
  fs.mkdirSync(path.join(dir, 'private'), { recursive: true });
  const pr = await call(srv.base, 'POST', '/api/v1/workspace/projects', { name: 'Private', goal: 'g', team: [], rules: [], staysInside: true, folder: path.join(dir, 'private') });
  assert.equal(pr.status, 201, JSON.stringify(pr.body));
  const p = pr.body.project.id;
  assert.match((await post(`${B}/chats`, { recipeId: 'single', question: 'Q', ais: ['qwen'], projectId: p })).body.error, /local AIs only/);
  const c = await post(`${B}/chats`, { recipeId: 'single', question: 'Q', ais: ['local:ollama-macbook/stub-model'] });
  await until(async () => (await run(c.body.chat.id)).status === 'done', 'single local done');
  assert.equal((await post(`${B}/chats/${c.body.chat.id}/owner`, { act: 'continue' })).status, 409);
});

test('pause between steps: the owner\'s note reaches the next in.md; a restart mid-run loses nothing', async () => {
  const c = await post(`${B}/chats`, { recipeId: 'debate', question: 'Ship weekly?', ais: ['qwen', 'agy'], pauseBetween: true });
  const id = c.body.chat.id;
  await answerAs('qwen', id, '01-openings', 'Q1');
  await answerAs('agy', id, '01-openings', 'A1');
  await until(async () => (await run(id)).waiting?.what === 'continue', 'pause after openings');
  await post(`${B}/chats/${id}/owner`, { act: 'continue', note: 'Mind the cost.' });
  await until(async () => (await call(srv.base, 'GET', '/api/v1/dock')).body.providers.find((p: { id: string }) => p.id === 'qwen').current?.label === '02-rebuttals', 'rebuttal out');
  assert.match(fs.readFileSync(path.join(desks, 'qwen', 'in.md'), 'utf8'), /# Note from the owner\n\nMind the cost\./);
  await srv.stop();
  fs.writeFileSync(path.join(desks, 'qwen', 'qwen.answer.md'), 'Q2 written while NexusHub was down');
  await startSrv();
  await until(async () => fs.existsSync(path.join(runs, id, 'steps', '02-rebuttals', 'qwen.md')), 'filed after the restart');
  await answerAs('agy', id, '02-rebuttals', 'A2');
  await until(async () => (await run(id)).waiting?.what === 'continue', 'pause after rebuttals (the engine went on after the restart)');
});

test('a jump or a stop takes the chat\'s waiting turns out of the queues; a typed turn is left alone', async () => {
  const busy = await post(`${B}/chats`, { recipeId: 'single', question: 'Busy Qwen', ais: ['qwen'] });
  const c = await post(`${B}/chats`, { recipeId: 'standoff', question: 'Ship weekly?', ais: ['qwen', 'agy'] });
  const id = c.body.chat.id, dock = async (ai: string) => (await call(srv.base, 'GET', '/api/v1/dock')).body.providers.find((p: { id: string }) => p.id === ai);
  await until(async () => (await dock('qwen')).queue.some((q: { owner: string }) => q.owner === id), 'standoff waits behind the busy chat');
  await answerAs('agy', id, '01-positions', 'A stance');
  const j = await post(`${B}/chats/${id}/owner`, { act: 'jump', to: 'tally' });
  assert.equal(j.status, 200, JSON.stringify(j.body));
  assert.ok(!(await dock('qwen')).queue.some((q: { owner: string; label: string }) => q.owner === id && q.label === '01-positions'), "the left step's waiting turn is gone");
  assert.ok((await dock('qwen')).queue.some((q: { owner: string; label: string }) => q.owner === id && q.label === '05-drafts'), 'the drafts turn waits instead');
  assert.match(JSON.stringify((await run(id)).log), /taken out of the queue/);
  await post(`${B}/chats/${id}/owner`, { act: 'stop' });
  assert.ok(!(await dock('qwen')).queue.some((q: { owner: string }) => q.owner === id), 'stopped: nothing of it waits');
  await answerAs('qwen', busy.body.chat.id, '01-answer', 'done');
});

