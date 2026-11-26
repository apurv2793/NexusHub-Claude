import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, openAiStub, sleep, testServer, type Stub } from './helpers.ts';
import { lessonLine, lessonState, notHelping, parseLessons, type Lesson } from '../shared/memory.ts';

// Phase 7a (PJ-5 C, ST-2 A): lessons are drafted locally, kept by the owner, stored in plain files, and enter a prompt
// only when kept + switched on + still the model version they were kept on.
const L = (extra: Partial<Lesson> = {}): Lesson => ({ id: 'l1', text: 'Qwen drifts past 600 words --> give a limit', about: { kind: 'model', key: 'qwen3.8:27b', label: 'Qwen' }, at: '2026-11-01T00:00:00.000Z', src: 'chat-1/q01', fp: 'ollama:abc', on: true, provider: 'ollama-419c', ...extra });

test('when a lesson may enter a prompt; the plain-file line reads back; "not helping?"', () => {
  const now = Date.parse('2026-11-27T00:00:00.000Z');
  assert.deepEqual(lessonState(L(), 'ollama:abc', now), { use: true, check: null });
  assert.equal(lessonState(L({ on: false }), 'ollama:abc', now).use, false, 'switch off');
  assert.match(lessonState(L(), 'ollama:def', now).check ?? '', /changed version/);
  assert.equal(lessonState(L(), 'ollama:def', now).use, false);
  assert.equal(lessonState(L(), undefined, now).use, false, 'version unknown: fails closed');
  const cloud = L({ about: { kind: 'model', key: 'cloud:kimi', label: 'Kimi' }, fp: null, at: '2026-09-20T00:00:00.000Z' });
  assert.match(lessonState(cloud, null, now).check ?? '', /check it again/, 'cloud lesson over 60 days');
  assert.equal(lessonState({ ...cloud, at: '2026-11-20T00:00:00.000Z' }, null, now).use, true);
  const line = lessonLine(L());
  assert.match(line, /^- Qwen drifts past 600 words/);
  assert.deepEqual(parseLessons(`# x\n\n${line}\nnot a lesson\n`), [L()]);
  assert.equal(notHelping([3, 3, 3, 3], [4]), null, 'under 5 runs');
  assert.match(notHelping([3, 3, 3, 3, 3], [4, 4]) ?? '', /no gain/);
  assert.equal(notHelping([5, 5, 4, 5, 5], [3]), null);
});

// ---- server (stub local model and stub Ollama tags; no real AI)
const srv = testServer(3918);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-memory-'));
const runs = path.join(dir, 'runs'), mem = path.join(dir, 'memory'), trash = path.join(dir, 'trash');
const W = '/api/v1/workspace';
let stub: Stub, digest = 'sha256:aaaaaaaaaaaaaaaa';
before(async () => {
  stub = await openAiStub({ ps: [{ name: 'stub-model', size_vram: 1e9 }], digest: () => digest,
    reply: (b) => (b.includes('propose 0 to 3 lessons') ? JSON.stringify({ lessons: [{ about: 'stub-model', text: 'Stub answers in one word.' }, { about: 'nonsense', text: 'dropped' }] }) : 'ANSWER') });
  await srv.start({ NEXUSHUB_RUNS_DIR: runs, NEXUSHUB_WORKSPACE_FILE: path.join(dir, 'workspace.json'), NEXUSHUB_MEMORY_DIR: mem, NEXUSHUB_TRASH_DIR: trash, LOCAL_BRAIN_PROVIDER: 'ollama-macbook', LOCAL_BRAIN_MODEL: 'stub-model' });
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: stub.origin })).status, 200);
});
after(async () => { await srv.stop(); stub.close(); });

const local = { role: 'AI', key: 'local:ollama-macbook/stub-model', label: 'Stub', kind: 'local' };
let chatId = '';
async function ask(q: string) {
  const n = (await call(srv.base, 'POST', `${W}/chats/${chatId}/entries`, { q })).body.chat.entries.length - 1;
  const from = stub.bodies.length;
  await call(srv.base, 'POST', `${W}/chats/${chatId}/run`, { n });
  for (let k = 0; k < 80; k++, await sleep(100)) { const c = (await call(srv.base, 'GET', `${W}/chats/${chatId}`)).body.chat; if (c.entries[n].answers[0].state === 'done') return { a: c.entries[n].answers[0], sent: stub.bodies.slice(from).join('\n') }; }
  throw new Error('no answer');
}

test('draft → keep → switch on → in prompts; a model update takes it out until re-approved; remove goes to Trash', async () => {
  chatId = (await call(srv.base, 'POST', `${W}/chats`, { title: 'mem', mode: 'single', slots: [local] })).body.chat.id;
  await ask('First question?');
  await call(srv.base, 'PUT', `${W}/chats/${chatId}/entries/0/rating`, { rating: 2 });
  const d = await call(srv.base, 'POST', '/api/v1/memory/draft', { chatId, n: 0 });
  assert.equal(d.status, 200);
  assert.deepEqual(d.body.drafts.map((x: any) => [x.about.key, x.text]), [['stub-model', 'Stub answers in one word.']], 'an "about" outside this run is dropped');
  const r1 = await ask('Second question?');
  assert.ok(!r1.sent.includes('Stub answers in one word') && !r1.a.lessons, 'a draft never enters a prompt');

  const kept = await call(srv.base, 'POST', `/api/v1/memory/drafts/${d.body.drafts[0].id}/keep`, { text: 'Stub answers in one word: ask for three.' });
  assert.equal(kept.status, 201);
  const id = kept.body.lesson.id;
  assert.equal(kept.body.lesson.on, false, 'Your defaults: lessons start out of prompts');
  assert.equal(kept.body.lesson.fp, 'ollama:sha256:aaaaa');
  assert.match(fs.readFileSync(path.join(mem, 'models', 'stub-model.md'), 'utf8'), /^- Stub answers in one word: ask for three\. · \d{4}-\d\d-\d\d · from chat-/m);
  assert.equal((await call(srv.base, 'GET', '/api/v1/memory')).body.drafts.length, 0);
  assert.ok(!(await ask('Third?')).sent.includes('ask for three'), 'kept but switched off: not in prompts');

  await call(srv.base, 'PATCH', `/api/v1/memory/lessons/${id}`, { on: true });
  const r3 = await ask('Fourth?');
  assert.ok(r3.sent.includes('Lessons the owner approved for this work:\\n- Stub answers in one word: ask for three.'), 'kept + on: in the prompt');
  assert.deepEqual(r3.a.lessons.map((x: any) => x.id), [id]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(runs, chatId, 'run.json'), 'utf8')).lessons, [id], 'the run records the lessons it used');

  digest = 'sha256:bbbbbbbbbbbbbbbb'; // the model was updated (ollama pull)
  const after = (await call(srv.base, 'GET', '/api/v1/memory')).body.lessons.find((x: any) => x.id === id);
  assert.match(after.state.check, /changed version/);
  assert.ok(!(await ask('Fifth?')).sent.includes('ask for three'), 'check again: out of prompts');
  assert.equal((await call(srv.base, 'POST', `/api/v1/memory/lessons/${id}/reapprove`)).body.lesson.state.use, true);
  assert.ok((await ask('Sixth?')).sent.includes('ask for three'), 're-approved: back in prompts');

  assert.equal((await call(srv.base, 'POST', `/api/v1/memory/lessons/${id}/remove`)).status, 200);
  assert.ok(fs.readdirSync(trash).some((f) => f.startsWith('lesson-stub-model-')), 'a copy is in the Trash');
  assert.deepEqual((await call(srv.base, 'GET', '/api/v1/memory')).body.lessons, []);
});

test('bin a draft; nothing to learn from an unfinished question', async () => {
  const d = (await call(srv.base, 'POST', '/api/v1/memory/draft', { chatId, n: 0 })).body.drafts[0];
  assert.equal((await call(srv.base, 'POST', `/api/v1/memory/drafts/${d.id}/bin`)).status, 200);
  assert.equal((await call(srv.base, 'GET', '/api/v1/memory')).body.drafts.length, 0);
  await call(srv.base, 'POST', `${W}/chats/${chatId}/entries`, { q: 'not run' });
  const n = (await call(srv.base, 'GET', `${W}/chats/${chatId}`)).body.chat.entries.length - 1;
  assert.equal((await call(srv.base, 'POST', '/api/v1/memory/draft', { chatId, n })).status, 400);
});
