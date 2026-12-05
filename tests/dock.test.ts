import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, projectFolder, sleep, testServer } from './helpers.ts';

// Chat redesign phase 1: one desk and one terminal per provider, a queue per provider, NexusHub types one line and
// never presses Enter, the answer file is filed into the run folder.
// The real qwen / agy / kimi / claude are installed on this Mac, and NexusHub's terminals start a LOGIN shell (which
// re-reads the profile and puts them back on PATH). Test desks get a locked-down shell instead: no profile, a PATH
// without them, a fixed prompt. So even a stray Enter (or a mutation that adds one) runs nothing. Never run agy.
const safePath = (process.env.PATH ?? '').split(':').filter((d) => !/\.local\/bin|\.kimi-code|\.qwen|antigravity|\.npm|node\/bin|homebrew/i.test(d)).join(':') || '/usr/bin:/bin';
const srv = testServer(3967), dir = projectFolder(), testShell = path.join(dir, 'desk-shell.sh'), runs = path.join(dir, 'runs'), desks = path.join(dir, 'desks'), D = '/api/v1/dock';
before(() => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(testShell, `#!/bin/sh\nexport PATH='${safePath}' PS1='desk$ ' ENV= BASH_ENV=\nexec /bin/bash --noprofile --norc -i\n`, { mode: 0o755 });
});
before(() => srv.start({ NEXUSHUB_RUNS_DIR: runs, NEXUSHUB_DESKS_DIR: desks, NEXUSHUB_DOCK_FILE: path.join(dir, 'dock.json'), NEXUSHUB_TERMINAL_SHELL: testShell, NEXUSHUB_DOCK_TICK_MS: '200' }));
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
const row = async (id: string) => (await get(D)).body.providers.find((p: { id: string }) => p.id === id);
async function until(f: () => Promise<boolean>, ms = 8000) { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return; await sleep(200); } throw new Error('timed out'); }

test('cards: four by default, a fifth can be added, a bad one is refused', async () => {
  const r = (await get(D)).body;
  assert.deepEqual(r.providers.map((p: { id: string }) => p.id), ['qwen', 'agy', 'kimi', 'claude-code']);
  assert.equal(r.cols, 4);
  const five = [...r.providers.map(({ id, name, color, bin, start, launchOnly, settings }: Record<string, unknown>) => ({ id, name, color, bin, start, launchOnly, settings })), { id: 'gemini-cli', name: 'Gemini CLI', color: '#9b8cff', bin: 'gemini', start: '{bin} -i "{line}"' }];
  assert.equal((await call(srv.base, 'PUT', `${D}/providers`, { providers: five })).status, 200);
  assert.equal((await get(D)).body.cols, 3);
  const bad = await call(srv.base, 'PUT', `${D}/providers`, { providers: [{ ...five[0], start: '{bin} -i "{line}"; rm -rf ~' }] });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /not allowed/);
  assert.equal((await call(srv.base, 'PUT', `${D}/providers`, { providers: five.slice(0, 4) })).status, 200, 'back to four');
});

test('a turn: in.md written, one line typed, never Enter; the answer is filed and the desk cleared', async () => {
  const j = await post(`${D}/qwen/turns`, { owner: 'run-a', label: '01-positions', input: 'Should we ship weekly?' });
  assert.equal(j.status, 201);
  const desk = path.join(desks, 'qwen');
  assert.equal(fs.readFileSync(path.join(desk, 'in.md'), 'utf8'), 'Should we ship weekly?');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(desk, '.qwen', 'settings.json'), 'utf8')).permissions.allow, ['Edit(./*.answer.md)']);
  const r = await row('qwen');
  assert.equal(r.current.label, '01-positions');
  await sleep(1200);
  const sc = await screen(r.termId);
  assert.match(sc, /qwen -i "Read in\.md in this folder and follow it\. Save your full answer, and nothing else, to qwen\.answer\.md in this folder\."/);
  assert.doesNotMatch(sc, /not found/, 'typed, not run: nobody pressed Enter');
  assert.equal(sc.match(/\$ /g)?.length, 1, 'one shell prompt only: any Enter would show a second');
  fs.writeFileSync(path.join(desk, 'qwen.answer.md'), 'Weekly.');
  await until(async () => (await row('qwen')).lastFiled?.label === '01-positions');
  assert.equal(fs.readFileSync(path.join(runs, 'run-a', 'steps', '01-positions', 'qwen.md'), 'utf8'), 'Weekly.');
  assert.equal(fs.existsSync(path.join(desk, 'qwen.answer.md')), false);
  assert.equal(fs.existsSync(path.join(desk, 'in.md')), false);
  assert.equal((await row('qwen')).current, null);
});

test('queue: a second turn waits; "do this first" moves a waiting turn to the front', async () => {
  await post(`${D}/agy/turns`, { owner: 'run-b', label: '01-a', input: 'first' });
  await post(`${D}/agy/turns`, { owner: 'run-c', label: '01-b', input: 'second' });
  const third = (await post(`${D}/agy/turns`, { owner: 'run-d', label: '01-c', input: 'third' })).body.job;
  let r = await row('agy');
  assert.equal(r.current.label, '01-a');
  assert.deepEqual(r.queue.map((q: { label: string }) => q.label), ['01-b', '01-c']);
  assert.equal((await post(`${D}/agy/front`, { jobId: third.id })).body.moved, true);
  assert.deepEqual((await row('agy')).queue.map((q: { label: string }) => q.label), ['01-c', '01-b']);
  assert.equal((await post(`${D}/agy/front`, { jobId: 'nope' })).body.moved, false);
  await sleep(1200);
  const sa = await screen(r.termId);
  assert.match(sa, /agy --mode=accept-edits -i "Read in\.md/);
  assert.equal(sa.match(/\$ /g)?.length, 1, 'Antigravity: typed, never sent');
  fs.writeFileSync(path.join(desks, 'agy', 'agy.answer.md'), 'A');
  await until(async () => (await row('agy')).current?.label === '01-c');
  assert.equal(fs.readFileSync(path.join(desks, 'agy', 'in.md'), 'utf8'), 'third', 'the moved turn went next');
  r = await row('agy');
  assert.equal(r.lastFiled.owner, 'run-b');
});

test('Kimi: refused unless switched on; start command first, the pointer once it runs', async () => {
  assert.equal((await post(`${D}/kimi/turns`, { owner: 'run-k', label: '01-x', input: 'Q' })).status, 403);
  assert.equal((await post(`${D}/kimi/turns`, { owner: 'run-k', label: '01-x', input: 'Q', kimiOn: true })).status, 201);
  const r = await row('kimi');
  await sleep(1200);
  const sc = await screen(r.termId);
  assert.match(sc, /kimi/);
  assert.equal(sc.match(/\$ /g)?.length, 1, 'Kimi: start command typed, never sent');
  assert.doesNotMatch(sc, /Read in\.md/, 'not yet: Kimi has not been started');
  await post(`/api/v1/cli/terminals/${r.termId}/keys`, { data: '\u0015sleep 30\r' }); // the owner starts "Kimi" (a stand-in)
  await until(async () => /Read in\.md/.test(await screen(r.termId, 400)));
});

test('Claude: its desk may save only answer files; typed with the pointer; other providers unknown → 404', async () => {
  assert.equal((await post(`${D}/claude-code/turns`, { owner: 'run-c2', label: '01-y', input: 'Q' })).status, 201);
  const desk = path.join(desks, 'claude-code');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(desk, '.claude', 'settings.json'), 'utf8')), { permissions: { allow: ['Edit(./*.answer.md)'] } });
  await sleep(1200);
  const cc = await screen((await row('claude-code')).termId);
  assert.equal(cc.match(/\$ /g)?.length, 1, 'Claude: typed, never sent');
  assert.match(cc, /claude "Read in\.md in this folder and follow it\. Save your full answer, and nothing else, to claude-code\.answer\.md in this folder\."/);
  assert.equal((await post(`${D}/nobody/turns`, { owner: 'r', label: 'l', input: 'Q' })).status, 404);
  assert.equal((await post(`${D}/qwen/turns`, { owner: '../x', label: 'l', input: 'Q' })).status, 400, 'no paths in owner or label');
});
