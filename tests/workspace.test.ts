import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import { call, testServer, projectFolder } from './helpers.ts';

// Studio v2 › Workspace (spec 19 Nov): chats and projects are saved; a chat moves to a new or existing project or into
// a product (rules ticked first), nothing is deleted, and the last move can be undone. YUGA and Kimi are refused.
// The store never calls a model (the screen asks local models through /models/try), so this stays offline.
const srv = testServer(3972);
before(() => srv.start());
after(() => srv.stop());
const W = '/api/v1/workspace';
const local = (role = 'AI') => ({ role, key: 'local:ollama-macbook/stub-model', label: 'Stub', kind: 'local' });
const cloud = (role = 'B') => ({ role, key: 'cloud:alibaba', label: 'Qwen · Alibaba', kind: 'cloud' });

test('workspace: a chat is created, asked, answered and renamed', async () => {
  const r = await call(srv.base, 'POST', `${W}/chats`, { title: 'Seeds?', mode: 'duel', slots: [local('A'), cloud()] });
  assert.equal(r.status, 201);
  const id = r.body.chat.id;
  const e = await call(srv.base, 'POST', `${W}/chats/${id}/entries`, { q: '8 or 12 seeds?' });
  assert.deepEqual(e.body.chat.entries[0].answers.map((a: { state: string }) => a.state), ['pending', 'paste'], 'local waits to run, cloud waits for a paste');
  const put = await call(srv.base, 'PUT', `${W}/chats/${id}/entries/0/answers/0`, { state: 'done', text: '8.', by: 'model', ms: 1200, machine: 'Mac' });
  assert.equal(put.body.chat.entries[0].answers[0].text, '8.');
  assert.equal((await call(srv.base, 'PUT', `${W}/chats/${id}/entries/0/answers/1`, { state: 'done' })).status, 400, 'a done answer needs text');
  await call(srv.base, 'PUT', `${W}/chats/${id}/entries/0/answers/1`, { state: 'done', text: '12.', by: 'pasted', kept: true });
  await call(srv.base, 'PATCH', `${W}/chats/${id}`, { title: 'Stage 2 seeds' });
  const list = (await call(srv.base, 'GET', W)).body;
  const c = list.chats.find((x: { id: string }) => x.id === id);
  assert.equal(c.title, 'Stage 2 seeds');
  assert.equal(c.kept, 1);
  assert.equal(c.entries, undefined, 'the list stays small');
  assert.ok(fs.existsSync(`${srv.db}.workspace.json`), 'saved to the test file, never the real data/');
});

test('workspace: a debate gets a spot per side per round, plus the judge', async () => {
  const r = await call(srv.base, 'POST', `${W}/chats`, { title: 'Debate', mode: 'debate', rounds: 2, slots: [local('For'), cloud('Against')], judge: local('Judge') });
  const e = await call(srv.base, 'POST', `${W}/chats/${r.body.chat.id}/entries`, { q: 'Which?' });
  assert.deepEqual(e.body.chat.entries[0].answers.map((a: { role: string; round: number }) => `${a.role}${a.round}`), ['For1', 'Against1', 'For2', 'Against2', 'Judge2']);
});

test('workspace: YUGA and Kimi are refused; bad input is refused', async () => {
  const yuga = await call(srv.base, 'POST', `${W}/chats`, { title: 'x', mode: 'single', slots: [{ ...local(), key: 'local:ollama-macbook/qwen3-koinon-t1:latest' }] });
  assert.equal(yuga.status, 400);
  const kimi = await call(srv.base, 'POST', `${W}/chats`, { title: 'x', mode: 'single', slots: [{ role: 'AI', key: 'cloud:kimi', label: 'Kimi', kind: 'cloud' }] });
  assert.match(kimi.body.error, /Kimi is off/);
  assert.equal((await call(srv.base, 'POST', `${W}/chats`, { title: 'x', mode: 'duel', slots: [local()] })).status, 400, 'a duel needs two');
  assert.equal((await call(srv.base, 'POST', `${W}/move`, { kind: 'project', id: 'nope', product: 'YUGA' })).status, 400);
  assert.equal((await call(srv.base, 'GET', `${W}/chats/nope`)).status, 404);
});

test('workspace: move a chat to a new project, undo, then into a product (rules first)', async () => {
  const id = (await call(srv.base, 'POST', `${W}/chats`, { title: 'Upscaler', mode: 'single', slots: [local()] })).body.chat.id;
  const mv = await call(srv.base, 'POST', `${W}/move`, { kind: 'chat', id, to: 'new', name: 'Stage 1 study' });
  assert.equal(mv.status, 200);
  const p = mv.body.projects.find((x: { name: string }) => x.name === 'Stage 1 study');
  assert.equal(mv.body.chats.find((x: { id: string }) => x.id === id).projectId, p.id, 'the chat is now the project\'s first thread');
  assert.equal(p.runType, 'single');
  const un = await call(srv.base, 'POST', `${W}/undo`);
  assert.equal(un.body.chats.find((x: { id: string }) => x.id === id).projectId, null);
  assert.ok(!un.body.projects.some((x: { name: string }) => x.name === 'Stage 1 study'), 'the empty project the move made goes again');
  assert.equal((await call(srv.base, 'POST', `${W}/undo`)).status, 404, 'one undo per move');
  assert.equal((await call(srv.base, 'POST', `${W}/move`, { kind: 'chat', id, to: 'product', product: 'CineForge' })).status, 400, 'rules must be ticked');
  const ok = await call(srv.base, 'POST', `${W}/move`, { kind: 'chat', id, to: 'product', product: 'CineForge', ack: true });
  assert.equal(ok.body.dest, 'CineForge');
  assert.equal(ok.body.projects.find((x: { id: string }) => x.id === ok.body.fresh).product, 'CineForge');
});

test('workspace: a new project from the board, a thread in it, and the project into a product', async () => {
  assert.equal((await call(srv.base, 'POST', `${W}/projects`, { name: 'No goal' })).status, 400, 'name, goal and folder are needed');
  const p = (await call(srv.base, 'POST', `${W}/projects`, { name: 'Seed study v2', goal: 'Pick the seed count', folder: projectFolder(), team: [local()], runType: 'single', rules: ['Blind ratings'], machines: ['Mac'] })).body.project;
  assert.deepEqual(p.rules, ['Blind ratings']);
  const t = await call(srv.base, 'POST', `${W}/chats`, { title: 'Window check', mode: 'single', slots: [local()], projectId: p.id });
  assert.equal(t.body.chat.projectId, p.id);
  const mv = await call(srv.base, 'POST', `${W}/move`, { kind: 'project', id: p.id, product: 'Manifold', ack: true });
  assert.equal(mv.body.projects.find((x: { id: string }) => x.id === p.id).product, 'Manifold');
  assert.equal((await call(srv.base, 'POST', `${W}/move`, { kind: 'project', id: p.id, product: 'Greyspace', ack: true })).status, 409);
});

test('Ask all takes any number of AIs from 3 up (owner, 26 Nov: D-8); fewer than 3 is refused', async () => {
  const eight = Array.from({ length: 8 }, (_, i) => ({ role: String(i + 1), key: `local:ollama-macbook/stub-${i}`, label: `Stub ${i}`, kind: 'local' }));
  const r = await call(srv.base, 'POST', `${W}/chats`, { title: 'Ask everyone', mode: 'all', slots: eight });
  assert.equal(r.status, 201);
  assert.equal(r.body.chat.slots.length, 8);
  const two = await call(srv.base, 'POST', `${W}/chats`, { title: 'Too few', mode: 'all', slots: eight.slice(0, 2) });
  assert.equal(two.status, 400);
  assert.match(two.body.error, /at least 3/);
});
