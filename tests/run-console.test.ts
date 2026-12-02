import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, projectFolder, sleep, testServer } from './helpers.ts';

// Run console (owner, 2 Dec): A, every driven seat's terminal ready at once (Kimi's start command typed ahead, once);
// B, the tools may save their answer file in their own seat folder without asking. NexusHub never presses Enter, and
// never touches the owner's own tool settings.
const srv = testServer(3966), dir = projectFolder(), runs = path.join(dir, 'runs'), W = '/api/v1/workspace', C = '/api/v1/cli';
before(() => srv.start({ NEXUSHUB_RUNS_DIR: runs, NEXUSHUB_TERMINAL_SHELL: '/bin/sh' }));
after(() => srv.stop());
const ai = (key: string, label: string, model: string) => ({ role: 'AI', key, label, kind: 'cloud', model });
const post = (p: string, b: object = {}) => call(srv.base, 'POST', p, b);
/** Everything a terminal printed so far. */
async function screen(id: string, ms = 700): Promise<string> {
  const ac = new AbortController();
  const res = await fetch(`${srv.base}${C}/terminals/${id}/stream`, { headers: { Authorization: 'Bearer test-admin-token' }, signal: ac.signal });
  let text = '';
  const reader = res.body!.getReader();
  const t = setTimeout(() => ac.abort(), ms);
  try { for (;;) { const { done, value } = await reader.read(); if (done) break; text += new TextDecoder().decode(value); } } catch { /* aborted */ }
  clearTimeout(t);
  return text.split('\n').filter((l) => l.startsWith('data: ')).map((l) => Buffer.from(l.slice(6), 'base64').toString('utf8')).join('');
}

test('B: a Qwen seat folder lets Qwen save only its answer files there; Antigravity starts with accept-edits', async () => {
  const c = (await post(`${W}/chats`, { title: 'b', mode: 'duel', slots: [ai('cloud:alibaba', 'Qwen', 'token-plan/qwen3.8-max'), ai('cloud:gemini', 'Antigravity', 'gemini-3.8-flash-medium')] })).body.chat;
  const q = (await post(`${C}/terminals`, { chatId: c.id, tool: 'qwen', seat: 's1' })).body.terminal;
  const g = (await post(`${C}/terminals`, { chatId: c.id, tool: 'agy', seat: 's2' })).body.terminal;
  const seat = (s: string) => path.join(runs, c.id, 'seats', s);
  const qs = JSON.parse(fs.readFileSync(path.join(seat('s1'), '.qwen', 'settings.json'), 'utf8'));
  assert.deepEqual(qs, { permissions: { allow: ['Edit(./*.answer.md)'] }, tools: { approvalMode: 'default' } }, 'only answer files, commands still ask');
  assert.equal(fs.existsSync(path.join(seat('s2'), '.qwen')), false, 'only for Qwen');
  await sleep(300);
  const tq = (await post(`${C}/terminals/${q.id}/turn`, { label: 'q1-r1-a', prompt: 'P', model: 'token-plan/qwen3.8-max' })).body;
  const tg = (await post(`${C}/terminals/${g.id}/turn`, { label: 'q1-r1-b', prompt: 'P', model: 'gemini-3.8-flash-medium' })).body;
  assert.equal(tq.typed, `qwen -m token-plan/qwen3.8-max -i "$(cat 'q1-r1-a-qwen.prompt.md')"`);
  assert.equal(tg.typed, `agy --mode=accept-edits --model gemini-3.8-flash-medium -i "$(cat 'q1-r1-b-agy.prompt.md')"`);
  for (const t of [q, g]) await post(`${C}/terminals/${t.id}/close`);
});

test('A: Kimi start command is typed ahead once, never twice on one line, and never Enter', async () => {
  const c = (await post(`${W}/chats`, { title: 'a', mode: 'single', kimiOn: true, slots: [ai('cloud:kimi', 'Kimi', 'kimi-code/k3')] })).body.chat;
  const k = (await post(`${C}/terminals`, { chatId: c.id, tool: 'kimi', seat: 's1' })).body.terminal;
  await sleep(300);
  assert.deepEqual((await post(`${C}/terminals/${k.id}/launch`, { model: 'kimi-code/k3' })).body, { typed: true, sent: false });
  assert.equal((await post(`${C}/terminals/${k.id}/launch`, { model: 'kimi-code/k3' })).body.typed, false, 'once');
  assert.equal((await post(`${C}/terminals/${k.id}/launch`, { model: 'bad; rm -rf' })).status, 200, 'already typed: nothing more is typed, whatever is asked');
  const turn = (await post(`${C}/terminals/${k.id}/turn`, { label: 'q1-r1', prompt: 'P', model: 'kimi-code/k3' })).body;
  assert.deepEqual([turn.mode, turn.typed], ['launch', ''], 'its turn: the start command is already on the line');
  await sleep(300);
  const sc = await screen(k.id);
  assert.equal((sc.match(/kimi -m kimi-code\/k3/g) ?? []).length, 1, sc);
  assert.ok(!/\r?\n.*kimi -m kimi-code\/k3\r?\n/.test(sc.split('kimi -m kimi-code/k3')[1] ?? ''), 'not run: nobody pressed Enter');
  // started by the owner (a stand-in), then the turn goes as a one-line pointer
  await post(`${C}/terminals/${k.id}/keys`, { data: '\u0015sleep 20\r' });
  await sleep(600);
  assert.equal((await post(`${C}/terminals/${k.id}/launch`, {})).body.typed, false, 'never while it runs');
  assert.equal((await post(`${C}/terminals/${k.id}/turn`, { label: 'q1-r1', prompt: 'P', model: 'kimi-code/k3' })).body.mode, 'pointer');
  // a second Kimi seat: a bad model is refused; once Kimi runs (you started it yourself), nothing is typed ahead
  const c2 = (await post(`${W}/chats`, { title: 'a2', mode: 'single', kimiOn: true, slots: [ai('cloud:kimi', 'Kimi', 'kimi-code/k3')] })).body.chat;
  const k2 = (await post(`${C}/terminals`, { chatId: c2.id, tool: 'kimi', seat: 's1' })).body.terminal;
  await sleep(300);
  assert.equal((await post(`${C}/terminals/${k2.id}/launch`, { model: 'bad; rm -rf' })).status, 400);
  await post(`${C}/terminals/${k2.id}/keys`, { data: 'sleep 20\r' });
  await sleep(600);
  assert.equal((await post(`${C}/terminals/${k2.id}/launch`, { model: 'kimi-code/k3' })).body.typed, false, 'never while it runs');
  await post(`${C}/terminals/${k2.id}/close`);
  const q = (await post(`${W}/chats`, { title: 'q', mode: 'single', slots: [ai('cloud:alibaba', 'Qwen', 'token-plan/x')] })).body.chat;
  const qt = (await post(`${C}/terminals`, { chatId: q.id, tool: 'qwen', seat: 's1' })).body.terminal;
  assert.equal((await post(`${C}/terminals/${qt.id}/launch`, {})).body.typed, false, 'Qwen takes its turn at start: nothing typed ahead');
  for (const t of [k, qt]) await post(`${C}/terminals/${t.id}/close`);
});
