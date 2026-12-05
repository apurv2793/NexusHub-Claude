import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, deskShell, projectFolder, sleep, testServer } from './helpers.ts';

// Chat redesign, window per chat (owner, 5 Dec): each chat has its own window per AI, open until the chat is closed;
// one desk folder per AI with one in-file and answer file per chat; NexusHub types one line and never presses Enter;
// the answer file is filed into the run folder.
const srv = testServer(3967), dir = projectFolder(), testShell = deskShell(dir), runs = path.join(dir, 'runs'), desks = path.join(dir, 'desks'), D = '/api/v1/dock';
before(() => srv.start({ NEXUSHUB_RUNS_DIR: runs, NEXUSHUB_DESKS_DIR: desks, NEXUSHUB_DOCK_FILE: path.join(dir, 'dock.json'), NEXUSHUB_DOCK_STATE: path.join(dir, 'dock-state.json'), NEXUSHUB_TERMINAL_SHELL: testShell, NEXUSHUB_DOCK_TICK_MS: '200' }));
after(() => srv.stop());
const post = (p: string, b: object = {}) => call(srv.base, 'POST', p, b);
const get = (p: string) => call(srv.base, 'GET', p);
async function screen(id: string, ms = 700): Promise<string> {
  const ac = new AbortController();
  const res = await fetch(`${srv.base}/api/v1/cli/terminals/${id}/stream`, { headers: { Authorization: 'Bearer test-admin-token' }, signal: ac.signal });
  let text = '';
  const reader = res.body!.getReader();
  const t = setTimeout(() => ac.abort(), ms);
  try { for (;;) { const { done, value } = await reader.read(); if (done) break; text += new TextDecoder().decode(value); } } catch { /* aborted */ }
  clearTimeout(t);
  return text.split('\n').filter((l) => l.startsWith('data: ')).map((l) => Buffer.from(l.slice(6), 'base64').toString('utf8')).join('')
    .replace(/\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07/g, '') // colour / paste-highlight codes (newer bash on the CI runner)
    .replace(/ \r/g, ''); // undo the shell's 80-column wrap
}
const win = async (id: string, chat: string) => (await get(D)).body.windows.find((w: { provider: string; chat: string }) => w.provider === id && w.chat === chat);
async function until(f: () => Promise<boolean>, ms = 8000) { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return; await sleep(200); } throw new Error('timed out'); }
const ptr = (id: string, chat: string) => `Read in\\.${chat}\\.md in this folder and follow it\\. Save your full answer, and nothing else, to ${id}\\.${chat}\\.answer\\.md in this folder\\.`;

test('cards: four by default, a fifth can be added, a bad one is refused', async () => {
  const r = (await get(D)).body;
  assert.deepEqual(r.providers.map((p: { id: string }) => p.id), ['qwen', 'agy', 'kimi', 'claude-code']);
  assert.deepEqual(r.windows, [], 'no windows before any turn');
  assert.equal(r.cols, 4);
  const five = [...r.providers, { id: 'gemini-cli', name: 'Gemini CLI', color: '#9b8cff', bin: 'gemini', start: '{bin} -i "{line}"' }];
  assert.equal((await call(srv.base, 'PUT', `${D}/providers`, { providers: five })).status, 200);
  assert.equal((await get(D)).body.cols, 3);
  const bad = await call(srv.base, 'PUT', `${D}/providers`, { providers: [{ ...five[0], start: '{bin} -i "{line}"; rm -rf ~' }] });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /not allowed/);
  assert.equal((await call(srv.base, 'PUT', `${D}/providers`, { providers: five.slice(0, 4) })).status, 200, 'back to four');
});

test('a turn: the chat\'s in-file written, one line typed, never Enter; the answer is filed; the window stays', async () => {
  const j = await post(`${D}/qwen/turns`, { owner: 'run-a', label: '01-positions', input: 'Should we ship weekly?' });
  assert.equal(j.status, 201);
  const desk = path.join(desks, 'qwen');
  assert.equal(fs.readFileSync(path.join(desk, 'in.run-a.md'), 'utf8'), 'Should we ship weekly?');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(desk, '.qwen', 'settings.json'), 'utf8')).permissions.allow, ['Edit(./*.answer.md)']);
  const w = await win('qwen', 'run-a');
  assert.equal(w.current.label, '01-positions');
  await sleep(1200);
  const sc = await screen(w.termId);
  assert.match(sc, new RegExp(`qwen --session-id [0-9a-f-]{36} -i "${ptr('qwen', 'run-a')}"`));
  assert.doesNotMatch(sc, /not found/, 'typed, not run: nobody pressed Enter');
  assert.equal(sc.match(/\$ /g)?.length, 1, 'one shell prompt only: any Enter would show a second');
  fs.writeFileSync(path.join(desk, 'qwen.run-a.answer.md'), 'Weekly.');
  await until(async () => (await win('qwen', 'run-a')).lastFiled?.label === '01-positions');
  assert.equal(fs.readFileSync(path.join(runs, 'run-a', 'steps', '01-positions', 'qwen.md'), 'utf8'), 'Weekly.');
  assert.equal(fs.existsSync(path.join(desk, 'qwen.run-a.answer.md')), false);
  assert.equal(fs.existsSync(path.join(desk, 'in.run-a.md')), false);
  const after = await win('qwen', 'run-a');
  assert.equal(after.current, null);
  assert.equal(after.termId, w.termId, 'the window stays open for the next turn');
});

test('two chats, one AI: each chat has its own window, both typed at once, no line between chats', async () => {
  await post(`${D}/agy/turns`, { owner: 'run-b', label: '01-a', input: 'first chat' });
  await post(`${D}/agy/turns`, { owner: 'run-c', label: '01-b', input: 'second chat' });
  const b = await win('agy', 'run-b'), c = await win('agy', 'run-c');
  assert.equal(b.current.label, '01-a');
  assert.equal(c.current.label, '01-b', 'not waiting behind the other chat');
  assert.notEqual(b.termId, c.termId);
  assert.equal(fs.readFileSync(path.join(desks, 'agy', 'in.run-b.md'), 'utf8'), 'first chat');
  assert.equal(fs.readFileSync(path.join(desks, 'agy', 'in.run-c.md'), 'utf8'), 'second chat');
  await sleep(1200);
  const sb = await screen(b.termId), scr = await screen(c.termId);
  assert.match(sb, new RegExp(`agy --mode=accept-edits -i "${ptr('agy', 'run-b')}"`));
  assert.match(scr, new RegExp(ptr('agy', 'run-c')));
  assert.equal(sb.match(/\$ /g)?.length, 1, 'Antigravity: typed, never sent');
  fs.writeFileSync(path.join(desks, 'agy', 'agy.run-c.answer.md'), 'C');
  await until(async () => (await win('agy', 'run-c')).lastFiled?.label === '01-b');
  assert.equal((await win('agy', 'run-b')).current.label, '01-a', "one chat's answer never touches the other");
  assert.equal(fs.existsSync(path.join(runs, 'run-b', 'steps', '01-a', 'agy.md')), false);
  assert.equal((await post(`${D}/agy/front`, { jobId: 'x' })).status, 404, 'no "do this first": there is no line between chats');
});

test('the same window takes the next turn: the pointer is typed into the tool already running there', async () => {
  const w = await win('qwen', 'run-a');
  await post(`/api/v1/cli/terminals/${w.termId}/keys`, { data: '\u0015sleep 30\r' }); // the owner started "Qwen" (a stand-in)
  await until(async () => (await get(D)).body.windows.find((x: { termId: string }) => x.termId === w.termId)?.running === true);
  await post(`${D}/qwen/turns`, { owner: 'run-a', label: '02-next', input: 'And then?' });
  const n = await win('qwen', 'run-a');
  assert.equal(n.termId, w.termId, 'same window');
  assert.match(n.current.typed, new RegExp(`^${ptr('qwen', 'run-a')}$`), 'just the pointer: no new start');
  await until(async () => new RegExp(ptr('qwen', 'run-a')).test((await screen(w.termId, 400)).split('sleep 30').pop() ?? ''));
  assert.ok((await get('/api/v1/system/health')).body.busy.dockTurns >= 1, 'a turn being answered: a deploy waits for it');
});

test('close chat: its windows end, its desk files go, other chats keep theirs; Trash closes too', async () => {
  const b = await win('agy', 'run-b');
  assert.equal((await post(`${D}/chats/run-b/close`)).body.closed, 1);
  assert.equal(await win('agy', 'run-b'), undefined);
  assert.equal(fs.existsSync(path.join(desks, 'agy', 'in.run-b.md')), false);
  await until(async () => (await get(`/api/v1/cli/terminals/${b.termId}/status`)).body?.ended !== false);
  assert.ok(await win('agy', 'run-c'), 'the other chat keeps its window');
  assert.ok(await win('qwen', 'run-a'));
  assert.equal((await post(`${D}/chats/nobody/close`)).body.closed, 0);
});

test('Kimi: refused unless switched on; start command first, the pointer once it runs', async () => {
  assert.equal((await post(`${D}/kimi/turns`, { owner: 'run-k', label: '01-x', input: 'Q' })).status, 403);
  assert.equal((await post(`${D}/kimi/turns`, { owner: 'run-k', label: '01-x', input: 'Q', kimiOn: true })).status, 201);
  const r = await win('kimi', 'run-k');
  await sleep(1200);
  const sc = await screen(r.termId);
  assert.match(sc, /kimi/);
  assert.equal(sc.match(/\$ /g)?.length, 1, 'Kimi: start command typed, never sent');
  assert.doesNotMatch(sc, /Read in\./, 'not yet: Kimi has not been started');
  await post(`/api/v1/cli/terminals/${r.termId}/keys`, { data: '\u0015sleep 30\r' }); // the owner starts "Kimi" (a stand-in)
  await until(async () => new RegExp(ptr('kimi', 'run-k')).test(await screen(r.termId, 400)));
});

test('Claude: its desk may save only answer files; typed with its session; unknown AI → 404; no paths', async () => {
  assert.equal((await post(`${D}/claude-code/turns`, { owner: 'run-c2', label: '01-y', input: 'Q' })).status, 201);
  const desk = path.join(desks, 'claude-code');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(desk, '.claude', 'settings.json'), 'utf8')), { permissions: { allow: ['Edit(./*.answer.md)'] } });
  await sleep(1200);
  const cc = await screen((await win('claude-code', 'run-c2')).termId);
  assert.equal(cc.match(/\$ /g)?.length, 1, 'Claude: typed, never sent');
  assert.match(cc, new RegExp(`claude --session-id [0-9a-f-]{36} "${ptr('claude-code', 'run-c2')}"`));
  assert.equal((await post(`${D}/nobody/turns`, { owner: 'r', label: 'l', input: 'Q' })).status, 404);
  assert.equal((await post(`${D}/qwen/turns`, { owner: '../x', label: 'l', input: 'Q' })).status, 400, 'no paths in owner or label');
  for (const bad of ['..', '.']) for (const b of [{ owner: bad, label: 'l' }, { owner: 'r', label: bad }]) assert.equal((await post(`${D}/qwen/turns`, { ...b, input: 'Q' })).status, 400, `"${bad}" never names a folder`);
  assert.equal((await post(`${D}/qwen/../open`)).status, 404);
  assert.equal((await post(`${D}/qwen/..%2Fx/open`)).status, 400);
});
