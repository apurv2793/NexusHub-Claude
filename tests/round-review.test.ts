import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, openAiStub, sleep, testServer, type Stub, projectFolder } from './helpers.ts';

// Phase 5a (EC-3 B, EC-7 B): a debate pauses after each round for the owner's review: edit an answer (original kept),
// a note for the next round, and line-up changes for the rounds still to come.
const srv = testServer(3909);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-review-'));
const W = '/api/v1/workspace';
let stub: Stub;
const local = (role: string, model = 'stub-model') => ({ role, key: `local:ollama-macbook/${model}`, label: `Stub ${role}`, kind: 'local' });

before(async () => {
  stub = await openAiStub({ ps: [{ name: 'stub-model', size_vram: 1e9 }, { name: 'other-model', size_vram: 1e9 }], reply: (b) => (b.includes('[Debate · Against') ? 'AGAINST answer' : 'FOR answer') });
  await srv.start({ NEXUSHUB_RUNS_DIR: path.join(dir, 'runs'), NEXUSHUB_WORKSPACE_FILE: path.join(dir, 'workspace.json') });
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: stub.origin })).status, 200);
});
after(async () => { await srv.stop(); stub.close(); });

const chatOf = async (id: string) => (await call(srv.base, 'GET', `${W}/chats/${id}`)).body.chat;
async function until(id: string, ok: (c: any) => boolean, ms = 10_000) {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(120)) { const c = await chatOf(id); if (ok(c)) return c; }
  throw new Error(`not reached: ${JSON.stringify((await chatOf(id)).entries[0].answers.map((a: any) => [a.round, a.role, a.state]))}`);
}
async function debate(extra: Record<string, unknown> = {}) {
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: 'rr', mode: 'debate', rounds: 2, slots: [local('For'), local('Against')], ...extra })).body.chat;
  await call(srv.base, 'POST', `${W}/chats/${c.id}/entries`, { q: 'Ship weekly?' });
  await call(srv.base, 'POST', `${W}/chats/${c.id}/run`, { n: 0 });
  return c.id as string;
}
const r1done = (c: any) => c.entries[0].answers.filter((a: any) => a.round === 1).every((a: any) => a.state === 'done');

test('a debate pauses after round 1; Continue with a note runs round 2 with the note; an edit keeps the original', async () => {
  const id = await debate();
  await until(id, r1done);
  await sleep(500);
  assert.ok((await chatOf(id)).entries[0].answers.filter((a: any) => a.round === 2).every((a: any) => a.state === 'pending'), 'round 2 waits for the review');
  const edited = (await call(srv.base, 'PUT', `${W}/chats/${id}/entries/0/answers/1`, { text: 'AGAINST answer, edited by the owner' })).body.chat.entries[0].answers[1];
  assert.equal(edited.original, 'AGAINST answer');
  const from = stub.bodies.length;
  assert.equal((await call(srv.base, 'POST', `${W}/chats/${id}/entries/0/review`, { round: 1, steer: 'focus on the cost of a bad release' })).status, 200);
  await until(id, (c) => c.entries[0].answers.every((a: any) => a.state === 'done'));
  const r2 = stub.bodies.slice(from).find((b) => b.includes('[Debate · For · round 2')) ?? '';
  assert.match(r2, /The owner's note for this round: focus on the cost of a bad release/);
  assert.match(r2, /edited by the owner/, 'the next speaker sees the edited answer');
});

test('line-up change at review: swap a model and add a seat for later rounds; mixed line-up; stays-inside refuses cloud', async () => {
  const id = await debate();
  await until(id, r1done);
  const c = (await call(srv.base, 'POST', `${W}/chats/${id}/entries/0/review`, { round: 1, swap: [{ seat: 's2', slot: local('Against', 'other-model') }], add: [local('For')] })).body.chat;
  assert.equal(c.mixedLineup, true);
  assert.deepEqual(c.slots.map((s: any) => [s.seat, s.key.split('/')[1]]), [['s1', 'stub-model'], ['s2', 'other-model'], ['s3', 'stub-model']]);
  assert.deepEqual(c.entries[0].answers.filter((a: any) => a.round === 2).map((a: any) => a.seat), ['s1', 's2', 's3']);
  await until(id, (x) => x.entries[0].answers.every((a: any) => a.state === 'done'));
  const proj = (await call(srv.base, 'POST', `${W}/projects`, { name: 'M', goal: 'g', folder: projectFolder(), product: 'Manifold' })).body.project;
  const m = (await call(srv.base, 'POST', `${W}/chats`, { title: 'm', mode: 'debate', rounds: 2, projectId: proj.id, slots: [local('For'), local('Against')] })).body.chat;
  await call(srv.base, 'POST', `${W}/chats/${m.id}/entries`, { q: 'Q?' });
  await call(srv.base, 'POST', `${W}/chats/${m.id}/run`, { n: 0 });
  await until(m.id, r1done);
  const refused = await call(srv.base, 'POST', `${W}/chats/${m.id}/entries/0/review`, { round: 1, add: [{ role: 'For', key: 'cloud:claude', label: 'Claude', kind: 'cloud', model: 'opus' }] });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /stays on your machines/);
});

test('review "auto": no pause between rounds', async () => {
  const id = await debate({ review: 'auto' });
  await until(id, (c) => c.entries[0].answers.every((a: any) => a.state === 'done'));
});
