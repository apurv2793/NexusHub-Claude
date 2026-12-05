import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, deskShell, openAiStub, projectFolder, sleep, testServer, type Stub } from './helpers.ts';

// Chat redesign phase 5 (spec §5.2, §5.3): what the running page and the dock need from the server — summaries and
// digests by the local drafter, the countdown with Hold, follow-ups, swapping a busy AI, chaining, Trash, edited first
// turns, and the pane menu (last answer, desk, restart keeping memory).
const srv = testServer(3971), dir = projectFolder(), B = '/api/v1/blocks', D = '/api/v1/dock';
const runs = path.join(dir, 'runs'), desks = path.join(dir, 'desks'), trash = path.join(dir, 'trash');
const env = { NEXUSHUB_RUNS_DIR: runs, NEXUSHUB_DESKS_DIR: desks, NEXUSHUB_DOCK_FILE: path.join(dir, 'dock.json'), NEXUSHUB_DOCK_STATE: path.join(dir, 'dock-state.json'), NEXUSHUB_TERMINAL_SHELL: deskShell(dir), NEXUSHUB_DOCK_TICK_MS: '200', NEXUSHUB_BLOCK_RECIPES_FILE: path.join(dir, 'block-recipes.json'), NEXUSHUB_WORKSPACE_FILE: path.join(dir, 'workspace.json'), NEXUSHUB_TRASH_DIR: trash };
let stub: Stub;
before(async () => {
  stub = await openAiStub({ ps: [{ name: 'stub-model', size_vram: 1e9 }], reply: (b) => (/ONE line/.test(b) ? 'They agree on weekly; split on risk.' : 'Main point: weekly.\nVs others: first to answer') });
  await srv.start(env);
  for (const p of ['ollama-419c', 'ollama-macbook', 'lmstudio-macbook']) await call(srv.base, 'PUT', `/api/v1/providers/${p}`, { baseUrl: stub.origin });
});
after(async () => { await srv.stop(); stub.close(); });
const post = (p: string, b: object = {}) => call(srv.base, 'POST', p, b);
const run = async (id: string) => (await call(srv.base, 'GET', `${B}/chats/${id}`)).body.run;
const dock = async (ai: string) => (await call(srv.base, 'GET', D)).body.providers.find((p: { id: string }) => p.id === ai);
async function until(f: () => Promise<boolean>, what: string, ms = 12_000) { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return; await sleep(200); } throw new Error(`timed out: ${what}`); }
async function answerAs(ai: string, chat: string, label: string, text: string) {
  await until(async () => { const r = await dock(ai); return r.current?.owner === chat && r.current.label === label; }, `${ai} on ${label}`);
  const inMd = fs.readFileSync(path.join(desks, ai, 'in.md'), 'utf8');
  fs.writeFileSync(path.join(desks, ai, `${ai}.answer.md`), text);
  await until(async () => fs.existsSync(path.join(runs, chat, 'steps', label, `${ai}.md`)), `${ai} ${label} filed`);
  return inMd;
}

test('summaries and the step digest come from the local drafter; edited first turns reach in.md', async () => {
  const c = await post(`${B}/chats`, { recipeId: 'duel', question: 'Weekly?', ais: ['qwen', 'agy'], firstInputs: { qwen: 'EDITED FIRST TURN' } });
  const id = c.body.chat.id;
  assert.equal(await answerAs('qwen', id, '01-answers', 'Weekly is better.'), 'EDITED FIRST TURN');
  assert.match(await answerAs('agy', id, '01-answers', 'Monthly is safer.'), /# Question/);
  // memory for the chat = note only: Qwen starts without its own session (no --session-id)
  const m = await post(`${B}/chats`, { recipeId: 'single', question: 'Note only', ais: ['qwen'], memory: 'note' });
  await until(async () => (await dock('qwen')).current?.owner === m.body.chat.id, 'note-only turn out');
  assert.doesNotMatch((await dock('qwen')).current.typed, /--session-id/);
  await answerAs('qwen', m.body.chat.id, '01-answer', 'ok');
  assert.equal((await post(`${B}/chats`, { recipeId: 'single', question: 'Q', ais: ['qwen'], memory: 'magic' })).status, 400);
  await until(async () => !!(await run(id)).summaries?.['01-answers']?.agy, 'summaries');
  const r = await run(id);
  assert.match(r.summaries['01-answers'].qwen.text, /^Main point: weekly\./);
  assert.equal(r.summaries['01-answers'].qwen.by, 'stub-model');
  await until(async () => !!(await run(id)).digests?.['01-answers'], 'digest');
  assert.match((await run(id)).digests['01-answers'].text, /agree on weekly/);
});

test('countdown: the run goes on by itself; Hold stops it until Continue', async () => {
  const c = await post(`${B}/chats`, { recipeId: 'debate', question: 'Weekly?', ais: ['qwen', 'agy'], countdown: 1 });
  const id = c.body.chat.id;
  await answerAs('qwen', id, '01-openings', 'Q');
  await answerAs('agy', id, '01-openings', 'A');
  await until(async () => (await run(id)).waiting?.auto === true, 'counting down');
  await until(async () => (await dock('qwen')).current?.label === '02-rebuttals', 'went on by itself');
  await answerAs('qwen', id, '02-rebuttals', 'Q2');
  await answerAs('agy', id, '02-rebuttals', 'A2');
  assert.equal((await run(id)).waiting?.what, 'verdict', 'no countdown before an owner step');
  const d = await post(`${B}/chats`, { recipeId: 'debate', question: 'Hold?', ais: ['qwen', 'agy'], countdown: 2 });
  await answerAs('qwen', d.body.chat.id, '01-openings', 'Q');
  await answerAs('agy', d.body.chat.id, '01-openings', 'A');
  await until(async () => (await run(d.body.chat.id)).waiting?.auto === true, 'counting down');
  assert.equal((await post(`${B}/chats/${d.body.chat.id}/owner`, { act: 'hold' })).status, 200);
  await sleep(2800);
  assert.equal((await run(d.body.chat.id)).waiting?.what, 'continue', 'held: still waiting');
  await post(`${B}/chats/${d.body.chat.id}/owner`, { act: 'continue', note: 'After the hold.' });
  assert.match(await answerAs('qwen', d.body.chat.id, '02-rebuttals', 'Q2'), /After the hold\./);
  await answerAs('agy', d.body.chat.id, '02-rebuttals', 'A2'); // leave Antigravity free for the next tests
});

test('follow-up after the run, and ⛓ chaining: the new chat\'s first turns see this chat\'s results', async () => {
  const c = await post(`${B}/chats`, { recipeId: 'single', question: 'Name a risk.', ais: ['qwen'] });
  const id = c.body.chat.id;
  await answerAs('qwen', id, '01-answer', 'RISK: rollbacks');
  await until(async () => (await run(id)).status === 'done', 'single done');
  const f = await post(`${B}/chats/${id}/followup`, { text: 'And a fix?', to: 'qwen' });
  assert.equal(f.status, 200, JSON.stringify(f.body));
  assert.match(await answerAs('qwen', id, '02-followup-1', 'FIX: canary'), /RISK: rollbacks[\s\S]*And a fix\?/);
  const ch = await post(`${B}/chats/${id}/chain`, { recipeId: 'duel', ais: ['qwen', 'agy'] });
  assert.equal(ch.status, 201, JSON.stringify(ch.body));
  const inMd = await answerAs('agy', ch.body.chat.id, '01-answers', 'ok');
  assert.match(inMd, /# File earlier-chat\.md[\s\S]*RISK: rollbacks[\s\S]*FIX: canary/);
  assert.ok(fs.existsSync(path.join(runs, ch.body.chat.id, 'inputs', 'earlier-chat.md')));
  await answerAs('qwen', ch.body.chat.id, '01-answers', 'ok'); // leave Qwen free
});

test('swap: a busy AI\'s waiting turn goes to a free one; a typed turn cannot be swapped', async () => {
  const busy = await post(`${B}/chats`, { recipeId: 'single', question: 'Keep Antigravity busy', ais: ['agy'] });
  const c = await post(`${B}/chats`, { recipeId: 'duel', question: 'Swap me', ais: ['qwen', 'agy'] });
  const id = c.body.chat.id;
  await until(async () => (await dock('agy')).queue.some((q: { owner: string }) => q.owner === id), 'agy waits in line');
  assert.equal((await post(`${B}/chats/${id}/swap`, { from: 'qwen', to: 'claude-code' })).status, 409, "Qwen's turn is typed already");
  const s = await post(`${B}/chats/${id}/swap`, { from: 'agy', to: 'claude-code' });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.deepEqual(s.body.run.ctx.ais, ['qwen', 'claude-code']);
  assert.ok(!(await dock('agy')).queue.some((q: { owner: string }) => q.owner === id), "agy's waiting turn is gone");
  await answerAs('claude-code', id, '01-answers', 'Claude took it');
  await answerAs('qwen', id, '01-answers', 'Q');
  await until(async () => (await run(id)).waiting?.what === 'verdict', 'both answered');
  await answerAs('agy', busy.body.chat.id, '01-answer', 'done');
});

test('pane menu: last answer, the desk, restart keeping memory; ⋯ Trash moves the chat to the Trash', async () => {
  assert.match((await call(srv.base, 'GET', `${D}/agy/last`)).body.text, /done/);
  const desk = (await call(srv.base, 'GET', `${D}/qwen/desk`)).body;
  assert.equal(desk.folder, path.join(desks, 'qwen'));
  const c = await post(`${B}/chats`, { recipeId: 'single', question: 'Restart me', ais: ['qwen'] });
  await until(async () => (await dock('qwen')).current?.owner === c.body.chat.id, 'turn out');
  const before = (await dock('qwen')).termId;
  const r = await post(`${D}/qwen/restart`);
  assert.equal(r.status, 200);
  assert.notEqual(r.body.terminal.id, before);
  await until(async () => (await dock('qwen')).termId === r.body.terminal.id && !!(await dock('qwen')).current?.typed, 'typed again in the new terminal');
  const t = await post(`${B}/chats/${c.body.chat.id}/trash`);
  assert.equal(t.status, 200, JSON.stringify(t.body));
  assert.ok(!(await call(srv.base, 'GET', '/api/v1/workspace')).body.chats.some((x: { id: string }) => x.id === c.body.chat.id));
  assert.ok(fs.readdirSync(trash).some((f) => f.startsWith(`run-${c.body.chat.id}`)), 'its run folder is in the Trash');
  assert.ok(!fs.existsSync(path.join(runs, c.body.chat.id)));
});

test('stop: a local turn running or waiting in its machine\'s line is never filed', async () => {
  const slow = await openAiStub({ ps: [{ name: 'stub-model', size_vram: 1e9 }], delayMs: 2500, reply: 'SLOW' });
  await call(srv.base, 'PUT', '/api/v1/providers/lmstudio-macbook', { baseUrl: slow.origin });
  try {
    const a = await post(`${B}/chats`, { recipeId: 'single', question: 'Running when stopped', ais: ['local:lmstudio-macbook/stub-model'] });
    const b = await post(`${B}/chats`, { recipeId: 'single', question: 'Waiting when stopped', ais: ['local:lmstudio-macbook/stub-model'] });
    await sleep(500);
    await post(`${B}/chats/${b.body.chat.id}/owner`, { act: 'stop' });
    await post(`${B}/chats/${a.body.chat.id}/owner`, { act: 'stop' });
    await sleep(4000);
    for (const c of [a, b]) {
      assert.equal((await run(c.body.chat.id)).status, 'stopped');
      assert.ok(!fs.existsSync(path.join(runs, c.body.chat.id, 'steps', '01-answer')), 'nothing filed for a stopped chat');
    }
  } finally { slow.close(); await call(srv.base, 'PUT', '/api/v1/providers/lmstudio-macbook', { baseUrl: stub.origin }); }
});
