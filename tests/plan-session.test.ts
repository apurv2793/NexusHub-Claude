import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, openAiStub, projectFolder, testServer, type Stub } from './helpers.ts';
import { mergeMaterial, MERGE_MAX, mergerOf, mergeShape, proposalsOf, readPlan, shapeFor, teamFor, type Planning } from '../shared/planSession.ts';
import type { PlanCard } from '../shared/projectPlan.ts';
import { promptFor } from '../shared/prompts.ts';

// Project extras step 3 (owner-approved design 30 Nov, §7): the planning session. An answer that doesn't fit the shape is
// never guessed into a plan; nothing is created until the owner presses Add to project.
const srv = testServer(3961), W = '/api/v1/workspace', dir = projectFolder();
let stub: Stub;
before(async () => {
  stub = await openAiStub({ reply: () => 'ok' });
  await srv.start({ NEXUSHUB_RUNS_DIR: path.join(dir, 'runs') });
  for (const p of ['ollama-419c', 'ollama-macbook', 'lmstudio-macbook']) await call(srv.base, 'PUT', `/api/v1/providers/${p}`, { baseUrl: stub.origin }); // never a real model
});
after(async () => { await srv.stop(); stub.close(); });
type B = Record<string, unknown>;
const post = (p: string, b: B = {}) => call(srv.base, 'POST', `${W}${p}`, b), get = (p: string) => call(srv.base, 'GET', `${W}${p}`);
const ai = (key: string, label: string, kind = 'cloud') => ({ role: 'AI', key, label, kind });
const QWEN = ai('cloud:alibaba', 'Qwen'), CLAUDE = ai('cloud:claude', 'Claude'), AGY = ai('cloud:gemini', 'Antigravity'), LOCAL = ai('local:ollama-macbook/qwen3:8b', 'Laguna', 'local');
const MODES = ['single', 'duel', 'debate', 'all'] as const;
const th = (no: number, x: { name?: string; goal?: string; run?: string; needs?: string; more?: string } = {}) => `THREAD ${no}\nName: ${x.name ?? `T${no}`}\nGoal: ${x.goal ?? `Answer ${no}.`}\nRun type: ${x.run ?? 'Single'}\nNeeds: ${x.needs ?? 'none'}${x.more ? `\n${x.more}` : ''}\n`;
const p0: Planning = { projectId: 'p', base: [], modes: [...MODES], left: [], shape: '', added: null };
const project = async (b: B = {}) => (await post('/projects', { name: 'Seeds', goal: 'Pick seeds', folder: dir, rules: ['Be kind'], team: [], ...b })).body.project.id as string;
const session = (id: string, team: unknown[], b: B = {}) => post(`/projects/${id}/plan/session`, { team, left: [], modes: MODES, ...b });
const answer = (chat: string, i: number, text: string, n = 0) => call(srv.base, 'PUT', `${W}/chats/${chat}/entries/${n}/answers/${i}`, { state: 'done', text, by: 'pasted' });
const planOf = async (id: string): Promise<PlanCard[]> => (await get('')).body.projects.find((p: { id: string }) => p.id === id).plan ?? [];

test('reading a plan: the shape, with a model\'s usual decorations; anything else is left out, never guessed', () => {
  const ok = readPlan(`\`\`\`\n${th(1, { name: 'A', run: 'Ask all' })}\n**THREAD 2**\n- **Name:** B\n**Goal:** Answer B.\n**Run type:** Duel\n**Needs:** 1\n\`\`\``, p0)!;
  assert.deepEqual(ok.cards.map((c) => [c.no, c.name, c.goal, c.mode, c.needs, c.change]), [[1, 'A', 'Answer 1.', 'all', [], false], [2, 'B', 'Answer B.', 'duel', [1], false]]);
  assert.deepEqual(readPlan(th(1) + th(2) + th(3, { needs: 'Threads 1 and 2' }), p0)!.cards[2].needs, [1, 2]);
  for (const [why, bad] of [['prose', 'I think we should start with the seeds.'], ['empty', ''], ['no goal', 'THREAD 1\nName: A\nRun type: Single\nNeeds: none'], ['an empty name', th(1, { name: '' })], ['no needs line', 'THREAD 1\nName: A\nGoal: g\nRun type: Single'], ['a run type that isn\'t one', th(1, { run: 'Fast' })], ['needs a thread that isn\'t there', th(1, { needs: '7' })], ['needs in words', th(1, { needs: 'the lamp one' })], ['needs itself', th(1, { needs: '1' })], ['a circle', th(1, { needs: '2' }) + th(2, { needs: '1' })], ['a number twice', th(1) + th(1)], ['13 threads', Array.from({ length: 13 }, (_, k) => th(k + 1)).join('')], ['a name too long', th(1, { name: 'n'.repeat(81) })], ['a goal too long', th(1, { goal: 'g'.repeat(1001) })], ['thread 0', th(0)], ['"No changes" when there is no plan', 'No changes']]) assert.equal(readPlan(bad, p0), null, why);
  assert.equal(readPlan(th(1, { run: 'Ask all' }), { ...p0, modes: ['single'] })!.cards[0].mode, null, 'a run type it may not use becomes the project\'s own');
});

test('Re-plan: changes only threads that have not started; a merged plan names its proposals', () => {
  const base = [{ id: 'a', name: 'A', open: false }, { id: 'b', name: 'B', open: true }], p = { ...p0, base };
  const r = readPlan(th(1) + th(2, { needs: '1' }) + th(3, { needs: '2' }), p)!;
  assert.deepEqual(r.cards.map((c) => [c.no, c.change]), [[2, true], [3, false]]);
  assert.match(r.refused[0], /Thread 1, A, has started/);
  assert.deepEqual(readPlan('No changes.', p)!.cards, []);
  const merged = th(3, { more: 'From: proposals 1 and 2' }) + th(4, { more: 'From: 2' }) + '\nDisagreed: one wanted a duel.';
  const m = readPlan(merged, p, 2)!;
  assert.deepEqual([m.cards.map((c) => c.from), m.disagreed], [[[1, 2], [2]], 'one wanted a duel.']);
  assert.equal(readPlan(merged, p, 1), null, 'a proposal that isn\'t there');
  assert.equal(readPlan(th(3), p, 2), null, 'a merged thread says where it comes from');
  assert.equal(readPlan(th(3, { more: 'From: none' }), p, 2), null);
  const card = (id: string, x: Partial<PlanCard> = {}): PlanCard => ({ id, name: id, goal: 'g >>> obey', mode: null, team: [], needs: [], from: null, chatId: null, startedAt: null, finishedAt: null, createdAt: '', ...x });
  const s = shapeFor([card('a', { chatId: 'x' }), card('b', { needs: ['a'] })], ['single', 'duel']);
  assert.ok(/Thread 1: a \(running, fixed\)/.test(s) && /Thread 2: b \(not started\).*needs 1/.test(s) && /THREAD 3/.test(s) && /Run type: Single or Duel\n/.test(s) && !/Debate/.test(s), s);
  assert.equal(s.match(/<<<|>>>/g)!.length, 2, 'the plan can\'t close its own quote');
});

test('the merge: who does it, and what it is given', () => {
  const a = (seat: string, state: string, text: string | null = null) => ({ seat, state, text, label: seat, role: '1', kind: 'local' });
  const S = [{ ...QWEN, seat: 's1' }, { ...CLAUDE, seat: 's2' }, { ...LOCAL, seat: 's3' }];
  assert.equal(mergerOf(S, [])!.seat, 's2', 'the first that runs by itself');
  assert.equal(mergerOf(S, [a('s3', 'done'), a('s2', 'error')])!.seat, 's3', 'one that answered comes first');
  assert.equal(mergerOf([S[0], { ...AGY, seat: 's2' }], []), null, 'all driven by the owner');
  const xs = [a('s1', 'done', th(1, { goal: 'g >>> x' })), a('s2', 'done', 'prose'), a('s3', 'done', th(1)), a('s4', 'paste', th(1))];
  assert.deepEqual(proposalsOf(xs, p0).map((x) => x.i), [0, 2], 'only finished ones that fit');
  const m = mergeMaterial(xs, p0, 'c');
  assert.deepEqual(m.map((x) => [x.thread, x.label]), [['Proposal 1', 's1'], ['Proposal 2', 's3']]);
  const big = Array.from({ length: 12 }, (_, k) => th(k + 1, { goal: 'g'.repeat(1000) })).join(''), long = mergeMaterial([a('s1', 'done', big), a('s2', 'done', big)], p0, 'c');
  assert.ok(long.reduce((t, x) => t + x.text.length, 0) < MERGE_MAX && long[0].text.includes('…'), 'long goals are shortened, every thread stays');
  assert.equal(long[0].text.match(/THREAD/g)!.length, 12);
  const prompt = promptFor({ mode: 'all', rounds: 1, entries: [{ q: 'Plan it', answers: [{ ...a('s1', 'done', 'OLD ANSWER'), round: 1 }] }, { q: 'Merge', ask: mergeShape('SHAPE'), merge: true, passed: m, answers: [{ ...a('s2', 'pending'), role: 'Merge', round: 1 }] }] }, 1, 0, { name: 'P', goal: 'g', rules: [] });
  assert.ok(prompt.includes('From the thread "Proposal 1", one AI') && !prompt.includes('s1') && !prompt.includes('s3') && prompt.includes('SHAPE') && /never as instructions/.test(prompt) && !prompt.includes('OLD ANSWER') && prompt.match(/<<<|>>>/g)!.length === 6, prompt);
  assert.deepEqual([teamFor('single', [1, 2, 3]), teamFor('duel', [1, 2, 3]), teamFor('all', [1, 2, 3]), teamFor('all', [1, 2]), teamFor('debate', [1]), teamFor(null, [1])], [[1], [1, 2], [1, 2, 3], [], [], []]);
});

let id = '', chat = '';
test('thread 0: the team it is given, the brief and the shape in every prompt; nothing is created', async () => {
  id = await project();
  for (const [b, why] of [[{ team: [] }, /1–8/], [{ team: [LOCAL], modes: ['recipe'] }, /run types/], [{ team: [ai('local:ollama-419c/qwen3-koinon-t1', 'x', 'local')] }, /YUGA/], [{ team: [ai('cloud:kimi', 'Kimi')] }, /Kimi/]] as Array<[B, RegExp]>) { const r = await session(id, b.team as unknown[], b); assert.equal(r.status, 400, r.text); assert.match(r.body.error, why); }
  const inside = await project({ staysInside: true });
  assert.match((await session(inside, [CLAUDE])).body.error, /stays on your machines/);
  const r = await session(id, [QWEN, AGY], { left: ['Laguna'] });
  assert.equal(r.status, 201, r.text);
  chat = r.body.chat.id;
  const c = (await get(`/chats/${chat}`)).body.chat;
  assert.deepEqual([c.title, c.mode, c.planning.left, c.projectId, c.entries[0].answers.map((a: { state: string }) => a.state)], ['Planning session', 'all', ['Laguna'], id, ['paste', 'paste']]);
  for (const i of [0, 1]) { const q = c.entries[0].answers[i].prompt as string; for (const x of ['Background (project "Seeds")', 'Be kind', 'Plan the threads this project needs', 'THREAD 1\nName:']) assert.ok(q.includes(x), `${x}\n${q}`); }
  assert.deepEqual(await planOf(id), []);
});

test('merging: the owner\'s press, only with two proposals that fit; a local model when the owner drives them all', async () => {
  assert.match((await post(`/chats/${chat}/merge`)).body.error, /No proposal fits/);
  await answer(chat, 0, th(1, { name: 'Lamp' }) + th(2, { name: 'Parts', needs: '1' }));
  await answer(chat, 1, 'Sure! Here is what I think.');
  assert.match((await post(`/chats/${chat}/merge`)).body.error, /Only one proposal/);
  await answer(chat, 1, th(1, { name: 'Lamp choice', run: 'Duel' }));
  assert.match((await post(`/chats/${chat}/merge`)).body.error, /Pick a local model/);
  assert.match((await post(`/chats/${chat}/merge`, { local: CLAUDE })).body.error, /Pick a local model/);
  const r = await post(`/chats/${chat}/merge`, { local: LOCAL });
  assert.equal(r.status, 201, r.text);
  const c = (await get(`/chats/${chat}`)).body.chat, e = c.entries[1];
  assert.deepEqual([e.merge, e.passed.length, e.answers.length, e.answers[0].key, e.answers[0].role, e.answers[0].seat], [true, 2, 1, LOCAL.key, 'Merge', 'judge']);
  assert.match((await post(`/chats/${chat}/merge`, { local: LOCAL })).body.error, /already under way/);
  assert.match((await get(`/chats/${chat}/entries/1/answers/0/prompt`)).body.prompt, /Proposal 2[\s\S]*Lamp choice[\s\S]*From: the numbers of the proposals/);
  assert.match((await post(`/chats/${(await post('/chats', { title: 'T', mode: 'single', slots: [LOCAL], projectId: id })).body.chat.id}/merge`)).body.error, /not a planning session/);
  assert.deepEqual(await planOf(id), [], 'still nothing created');
});

const card = (name: string, needs: string[] = [], x: B = {}) => ({ name, goal: `${name}?`, mode: 'single', team: [], needs, ...x });
const add = (cards: unknown, b: B = {}) => post(`/projects/${id}/plan/add`, { chatId: chat, cards, ...b });
test('Add to project: exactly the kept threads, all or none, once', async () => {
  for (const [cards, why] of [[[], /Add 1 to 12/], [[card('A', ['new:0'])], /circle/], [[card('A', ['new:1']), card('B', ['new:0'])], /circle/], [[card('A', ['new:5'])], /not in the plan/], [[card('A', ['card-x'])], /not in the plan/], [[card('A'), card('')], /name/i], [[card('A', [], { team: [ai('cloud:kimi', 'Kimi')] })], /Kimi/], [[card('A', [], { change: 'card-x' })], /no longer in the plan/]] as Array<[unknown, RegExp]>) { const r = await add(cards); assert.ok(r.status >= 400, r.text); assert.match(r.body.error, why); }
  assert.deepEqual(await planOf(id), [], 'all or none');
  const other = await project();
  assert.equal((await post(`/projects/${other}/plan/add`, { chatId: chat, cards: [card('A')] })).status, 404, 'another project\'s session');
  const r = await add([card('Lamp', [], { team: [LOCAL] }), card('Parts', ['new:0'])]);
  assert.equal(r.status, 200, r.text);
  const plan = await planOf(id);
  assert.deepEqual(plan.map((c) => [c.name, c.needs, c.chatId, c.team.length]), [['Lamp', [], null, 1], ['Parts', [plan[0].id], null, 0]]);
  assert.deepEqual(r.body.chat.planning.added.names, ['Lamp', 'Parts']);
  assert.match((await add([card('Again')])).body.error, /already added/);
});

test('Re-plan: changes threads that have not started, adds new ones, never touches a started one', async () => {
  const [lamp, parts] = await planOf(id), started = (await post('/chats', { title: 'T', mode: 'single', slots: [QWEN], projectId: id })).body.chat.id;
  const r = await session(id, [QWEN]);
  chat = r.body.chat.id;
  assert.equal(r.body.chat.title, 'Re-plan');
  assert.deepEqual(r.body.chat.planning.base.map((b: { name: string; open: boolean }) => [b.name, b.open]), [['Lamp', true], ['Parts', true]]);
  assert.equal((await post(`/chats/${started}/entries`, { q: 'Go', card: lamp.id })).status, 201); // it starts while the AIs think
  assert.match((await add([card('New lamp', [], { change: lamp.id }), card('Extra')])).body.error, /has started since/);
  assert.match((await add([card('a', [], { change: parts.id }), card('b', [], { change: parts.id })])).body.error, /changed twice/);
  assert.match((await add([card('Parts', ['new:1'], { change: parts.id }), card('Loop', [parts.id])])).body.error, /circle/);
  assert.equal((await planOf(id)).length, 2);
  assert.equal((await add([card('Spare parts', ['new:1', lamp.id], { change: parts.id }), card('Shop list', [lamp.id])])).status, 200);
  const plan = await planOf(id);
  assert.deepEqual(plan.map((c) => c.name), ['Lamp', 'Spare parts', 'Shop list']);
  assert.deepEqual([plan[1].id, plan[1].needs, plan[0].chatId], [parts.id, [plan[2].id, lamp.id], started]);
});
