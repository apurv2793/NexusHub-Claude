import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { call, projectFolder, testServer } from './helpers.ts';
import { sortTerms, termRow } from '../shared/projectTerms.ts';

// Project extras step 4 (owner-approved design 30 Nov, §8): the pane's terminals. The list only shows; nothing is
// started, typed or ended by looking.
const srv = testServer(3962), W = '/api/v1/workspace', C = '/api/v1/cli', dir = projectFolder(), runs = path.join(dir, 'runs');
before(async () => { await srv.start({ NEXUSHUB_RUNS_DIR: runs, NEXUSHUB_TERMINAL_SHELL: '/bin/sh' }); });
after(async () => { await srv.stop(); });
type Row = { id: string; tool: string; chatId: string; who: string; waits: boolean; state: string };
const ai = (key: string, label: string) => ({ role: 'AI', key, label, kind: 'cloud', model: 'm' });
const QWEN = ai('cloud:alibaba', 'Qwen'), AGY = ai('cloud:gemini', 'Antigravity'), KIMI = ai('cloud:kimi', 'Kimi');
const post = (p: string, b: object = {}) => call(srv.base, 'POST', p, b);
const project = async (name: string) => (await post(`${W}/projects`, { name, goal: 'g', folder: dir, rules: [], team: [] })).body.project.id as string;
const chat = async (projectId: string | null, slots: unknown[], b: object = {}) => (await post(`${W}/chats`, { title: 'c', mode: slots.length > 1 ? 'duel' : 'single', slots, projectId, ...b })).body.chat.id as string;
const open = async (chatId: string, tool: string, seat?: string) => (await post(`${C}/terminals`, { chatId, tool, seat })).body.terminal.id as string;
const list = async (p: string): Promise<Row[]> => (await call(srv.base, 'GET', `${W}/projects/${p}/terminals`)).body.terminals;
const keys = (id: string, data: string) => post(`${C}/terminals/${id}/keys`, { data });
const until = async (fn: () => Promise<boolean>) => { for (let k = 0; k < 40; k++) { if (await fn()) return true; await sleep(150); } return false; };

const T = { id: 't', tool: 'qwen', seat: 's1' as string | null, startedAt: '2026-12-01T10:00:00Z' };
const A = (x: object = {}) => ({ key: 'cloud:alibaba', label: 'Qwen', role: 'For', state: 'paste', prompt: 'p' as string | null, sentAt: null as string | null, seat: 's1' as string | undefined, ...x });
const row = (as: Array<ReturnType<typeof A>[]>, running = false, t: object = {}) => termRow({ ...T, ...t }, { id: 'c', title: 'Chat', entries: as.map((answers) => ({ answers })) }, running);

test('where a terminal stands: only what NexusHub knows', () => {
  const sent = '2026-12-01T10:05:00Z';
  const says = (r: ReturnType<typeof row>, w: boolean, s: RegExp) => { assert.equal(r.waits, w, r.state); assert.match(r.state, s); };
  says(row([]), false, /^no turn waiting, Qwen Code isn't running$/);
  says(row([], true), false, /^Qwen Code is running, no turn waiting$/);
  says(row([[A()]]), true, /paste its answer in the chat/);
  says(row([[A({ sentAt: sent })]]), true, /^typed: press Enter there$/);
  says(row([[A({ sentAt: sent })]], true), true, /^Qwen Code is running: if it isn't answering, press Enter there$/);
  says(row([[A({ key: 'cloud:kimi', sentAt: sent })]], true, { tool: 'kimi' }), true, /^Kimi Code is running: if it isn't answering, press Enter there$/);
  says(row([[A({ sentAt: '2026-12-01T09:00:00Z' })]]), true, /paste its answer in the chat/); // typed into a terminal that has ended
  for (const [why, a] of [['answered', { state: 'done' }], ['stopped', { state: 'error' }], ['no prompt yet', { prompt: null }], ['another seat', { seat: 's2' }], ['another tool', { key: 'cloud:gemini' }]] as const) assert.equal(row([[A({ sentAt: sent, ...a })]]).waits, false, why);
  assert.equal(row([[A({ seat: undefined })]], false, { seat: null }).waits, true, 'an older turn has no seat');
  assert.equal(row([[A()]], false, { seat: null }).waits, false, 'a seat\'s turn is not the seatless terminal\'s');
  assert.equal(row([[A({ role: 'For' })], [A({ role: 'Against' })]]).who, 'Against', 'the newest question');
  assert.equal(row([[A({ role: 'one', state: 'done' }), A({ role: 'two' })]]).who, 'two');
  assert.equal(row([[A({ state: 'done' })]]).who, 'For', 'a finished seat still says who it is');
  const x = (id: string, waits: boolean, startedAt: string) => ({ ...row([]), id, waits, startedAt });
  assert.deepEqual(sortTerms([x('a', false, '1'), x('b', true, '3'), x('c', true, '2')]).map((r) => r.id), ['c', 'b', 'a']);
});

test('a project\'s list: the open terminals of its own chats, and nothing else', async () => {
  const p = await project('A'), other = await project('B');
  const c1 = await chat(p, [QWEN, AGY]), c2 = await chat(p, [KIMI], { kimiOn: true }), c3 = await chat(other, [QWEN]), c4 = await chat(null, [QWEN]);
  assert.deepEqual(await list(p), []);
  const q = await open(c1, 'qwen', 's1'), g = await open(c1, 'agy', 's2'), k = await open(c2, 'kimi', 's1'), o = await open(c3, 'qwen', 's1');
  await open(c4, 'qwen', 's1');
  assert.deepEqual((await list(p)).map((r) => r.id).sort(), [q, g, k].sort());
  assert.deepEqual((await list(other)).map((r) => r.id), [o]);
  // a turn typed but not sent: the list says so; the owner's Enter is never pressed by looking
  const asked = await post(`${W}/chats/${c1}/entries`, { q: 'Which lamp?' });
  assert.ok(asked.status < 300, JSON.stringify(asked.body));
  await post(`${W}/chats/${c1}/start`, { n: 0 });
  assert.ok(await until(async () => (await list(p))[0].waits), 'its turn is ready');
  const ready = (await list(p)).find((r) => r.id === q)!;
  assert.match(ready.state, /paste its answer in the chat/);
  await post(`${C}/terminals/${q}/type`, { text: 'touch ran-by-itself' });
  await call(srv.base, 'PUT', `${W}/chats/${c1}/entries/0/answers/0`, { sentAt: new Date().toISOString() });
  for (let i = 0; i < 3; i++) await list(p);
  assert.match((await list(p)).find((r) => r.id === q)!.state, /^typed: press Enter there/);
  const folder = fs.readdirSync(runs, { recursive: true }).map(String);
  assert.ok(!folder.some((f) => f.endsWith('ran-by-itself')), 'looking never presses Enter');
  // something the owner started there
  await keys(q, '\x15sleep 20\r');
  assert.ok(await until(async () => /is running/.test((await list(p)).find((r) => r.id === q)!.state)));
  // answered: nothing waits there any more, the terminal stays
  await call(srv.base, 'PUT', `${W}/chats/${c1}/entries/0/answers/0`, { state: 'done', text: 'The blue one.', by: 'pasted' });
  assert.equal((await list(p)).find((r) => r.id === q)!.waits, false);
  // ended: gone from the list
  await keys(k, '\x15exit\r');
  assert.ok(await until(async () => !(await list(p)).some((r) => r.id === k)), 'an ended terminal is not listed');
  assert.deepEqual((await list(p)).map((r) => r.id).sort(), [q, g].sort(), 'the others stay open');
  const again = await open(c2, 'kimi', 's1');
  assert.notEqual(again, k, 'a turn typed after its terminal ended gets a new one');
  assert.equal((await post(`${W}/move`, { kind: 'chat', id: c2, to: 'project', projectId: other })).status, 200);
  assert.deepEqual([(await list(p)).some((r) => r.id === again), (await list(other)).some((r) => r.id === again)], [false, true], 'a moved chat takes its terminal along');
});

test('only on this Mac, only for a real project', async () => {
  const p = await project('C');
  assert.equal((await fetch(`${srv.base}${W}/projects/${p}/terminals`, { headers: { Authorization: 'Bearer test-admin-token', 'X-Forwarded-For': '100.64.0.9' } })).status, 403);
  assert.equal((await fetch(`${srv.base}${W}/projects/${p}/terminals`)).status, 401);
  assert.equal((await call(srv.base, 'GET', `${W}/projects/nope/terminals`)).status, 404);
});
