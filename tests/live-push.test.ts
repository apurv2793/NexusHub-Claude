import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, readFor, sleep, testServer } from './helpers.ts';

// Phase 3c (owner-approved design 26 Nov 2026): the open chat is pushed to the page as it changes; a deploy never kills
// a terminal the owner is driving mid-turn; after a restart a typed turn says its terminal ended.
const srv = testServer(3907);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-push-'));
const wsFile = path.join(dir, 'workspace.json');
const qwen = { role: 'AI', key: 'cloud:alibaba', label: 'Qwen', kind: 'cloud' };
fs.writeFileSync(wsFile, JSON.stringify({ chats: [{ id: 'chat-typed-old', title: 'Old', mode: 'single', slots: [qwen], rounds: 1, judge: null, projectId: null, movedAt: null, createdAt: '2026-11-26T00:00:00.000Z', updatedAt: '2026-11-26T00:00:00.000Z',
  entries: [{ q: 'Q?', at: '2026-11-26T00:00:00.000Z', answers: [{ ...qwen, seat: 's1', round: 1, state: 'paste', prompt: 'P', sentAt: '2026-11-26T00:00:05.000Z', text: null, by: null, ms: null, machine: null, error: null, kept: false }] }] }], projects: [], undo: null }));
const W = '/api/v1/workspace';
before(() => srv.start({ NEXUSHUB_WORKSPACE_FILE: wsFile, NEXUSHUB_RUNS_DIR: path.join(dir, 'runs'), NEXUSHUB_TERMINAL_SHELL: '/bin/sh' }));
after(() => srv.stop());

test('after a restart a typed turn keeps waiting for its file and says its terminal ended; typing again clears it', async () => {
  const a = (await call(srv.base, 'GET', `${W}/chats/chat-typed-old`)).body.chat.entries[0].answers[0];
  assert.equal(a.state, 'paste');
  assert.equal(a.sentAt, '2026-11-26T00:00:05.000Z');
  assert.match(a.error, /terminal ended in a NexusHub restart/);
  const again = (await call(srv.base, 'PUT', `${W}/chats/chat-typed-old/entries/0/answers/0`, { sentAt: new Date().toISOString() })).body.chat.entries[0].answers[0];
  assert.equal(again.error, null);
});

test('the open chat is pushed as it changes', async () => {
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: 'push', mode: 'single', slots: [qwen] })).body.chat;
  await call(srv.base, 'POST', `${W}/chats/${c.id}/entries`, { q: 'Ship?' });
  const res = await fetch(`${srv.base}${W}/chats/${c.id}/stream`, { headers: { Authorization: 'Bearer test-admin-token' } });
  assert.equal(res.status, 200);
  setTimeout(() => { void call(srv.base, 'PUT', `${W}/chats/${c.id}/entries/0/answers/0`, { state: 'done', text: 'Pushed answer.', by: 'pasted' }); }, 400);
  const text = await readFor(res, 1500);
  const events = text.split('\n\n').filter((e) => e.startsWith('event: chat'));
  assert.ok(events.length >= 2, `snapshot then a change (got ${events.length})`);
  assert.match(events.at(-1) ?? '', /Pushed answer\./);
  assert.equal((await fetch(`${srv.base}${W}/chats/nope/stream`, { headers: { Authorization: 'Bearer test-admin-token' } })).status, 404);
});

test("a typed turn in an open terminal holds deploys (busy.ownerTurns); once the terminal is closed it doesn't", async () => {
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: 'hold', mode: 'single', slots: [qwen] })).body.chat;
  await call(srv.base, 'POST', `${W}/chats/${c.id}/entries`, { q: 'Ship?' });
  await call(srv.base, 'POST', `${W}/chats/${c.id}/run`, { n: 0 });
  const t = (await call(srv.base, 'POST', '/api/v1/cli/terminals', { chatId: c.id, tool: 'qwen', seat: 's1' })).body.terminal;
  await call(srv.base, 'PUT', `${W}/chats/${c.id}/entries/0/answers/0`, { sentAt: new Date().toISOString() });
  const busy = async () => (await call(srv.base, 'GET', '/api/v1/system/health')).body.busy.ownerTurns;
  assert.equal(await busy(), 1);
  await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/close`);
  for (let i = 0; i < 30 && (await busy()) !== 0; i++) await sleep(100);
  assert.equal(await busy(), 0);
});
