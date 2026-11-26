import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, openAiStub, sleep, testServer, type Stub } from './helpers.ts';

// Phase 4 (RC-2 A): each chat's later turns see earlier answers whole, as labelled local summaries, or not at all.
const srv = testServer(3908);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-ctx-'));
const runs = path.join(dir, 'runs');
const W = '/api/v1/workspace';
let stub: Stub;
const local = (role: string) => ({ role, key: 'local:ollama-macbook/stub-model', label: `Stub ${role}`, kind: 'local' });

before(async () => {
  // Debaters and the summariser (the local brain) are the same stub machine.
  stub = await openAiStub({ ps: [{ name: 'stub-model', size_vram: 1e9 }], reply: (b) => (b.includes('Summarise this answer') ? '<think>\nLet me plan the bullets.\n</think>\nSUMMARY: short' : b.includes('[Debate · Against') ? 'AGAINST-FULL-TEXT long reasoning' : 'FOR-FULL-TEXT long reasoning') });
  await srv.start({ NEXUSHUB_RUNS_DIR: runs, NEXUSHUB_WORKSPACE_FILE: path.join(dir, 'workspace.json'), LOCAL_BRAIN_PROVIDER: 'ollama-macbook', LOCAL_BRAIN_MODEL: 'stub-model' });
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: stub.origin })).status, 200);
});
after(async () => { await srv.stop(); stub.close(); });

async function debate(context?: string) {
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: `ctx ${context ?? 'default'}`, mode: 'debate', rounds: 2, review: 'auto', ...(context ? { context } : {}), slots: [local('For'), local('Against')] })).body.chat;
  await call(srv.base, 'POST', `${W}/chats/${c.id}/entries`, { q: 'Ship weekly?' });
  const from = stub.bodies.length;
  await call(srv.base, 'POST', `${W}/chats/${c.id}/run`, { n: 0 });
  for (const t0 = Date.now(); Date.now() - t0 < 15_000; await sleep(150)) {
    const chat = (await call(srv.base, 'GET', `${W}/chats/${c.id}`)).body.chat;
    if (chat.entries[0].answers.every((a: any) => a.state === 'done')) {
      // the round-2 For prompt is the request carrying "[Debate · For · round 2"
      const r2 = stub.bodies.slice(from).find((b) => b.includes('[Debate · For · round 2')) ?? '';
      return { chat, r2 };
    }
  }
  throw new Error('debate did not finish');
}

test('summary: round 2 quotes a labelled local summary of round 1, not the whole answer; the summary is kept', async () => {
  const { chat, r2 } = await debate('summary');
  assert.match(r2, /SUMMARY: short/);
  assert.match(r2, /summary by stub-model/);
  assert.doesNotMatch(r2, /AGAINST-FULL-TEXT/);
  const against = chat.entries[0].answers[1];
  assert.equal(against.summary.by, 'stub-model');
  assert.equal(against.summary.text, 'SUMMARY: short', 'the summariser\'s thinking is never kept');
  assert.doesNotMatch(r2, /Let me plan/);
  assert.ok(fs.readdirSync(path.join(runs, chat.id, 'seats', 's2')).some((f) => f.endsWith('.summary.md')), 'summary file in the run folder');
});

test('none: later turns get only the question', async () => {
  const { r2 } = await debate('none');
  assert.doesNotMatch(r2, /<<</);
  assert.doesNotMatch(r2, /AGAINST-FULL-TEXT/);
});

test('full (default): round 2 quotes the whole answer, and no summary is made', async () => {
  const before = stub.bodies.filter((b) => b.includes('Summarise this answer')).length;
  const { r2 } = await debate();
  assert.match(r2, /AGAINST-FULL-TEXT/);
  assert.equal(stub.bodies.filter((b) => b.includes('Summarise this answer')).length, before);
});

test('the setting can be changed on a chat; anything else is refused', async () => {
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: 'set', mode: 'single', slots: [local('AI')] })).body.chat;
  assert.equal((await call(srv.base, 'PATCH', `${W}/chats/${c.id}`, { context: 'summary' })).body.chat.context, 'summary');
  assert.equal((await call(srv.base, 'PATCH', `${W}/chats/${c.id}`, { context: 'everything' })).status, 400);
  assert.equal((await call(srv.base, 'GET', `${W}/chats/${c.id}`)).body.chat.title, 'set', 'title kept');
});
