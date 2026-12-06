import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, deskShell, openAiStub, projectFolder, sleep, testServer, type Stub } from './helpers.ts';

// Chat redesign phase 5 (spec §5.2, §5.3): what the running page and the dock need from the server — summaries and
// digests by the local drafter, the countdown with Hold, follow-ups, swapping a busy AI, chaining, Trash, edited first
// turns, and the pane menu (last answer, desk, restart keeping memory).
const srv = testServer(3971), dir = projectFolder(), B = '/api/v1/blocks', D = '/api/v1/dock';
const runs = path.join(dir, 'runs'), desks = path.join(dir, 'desks'), trash = path.join(dir, 'trash');
const env = { NEXUSHUB_LOCAL_RETRY_MS: '300', NEXUSHUB_RUNS_DIR: runs, NEXUSHUB_DESKS_DIR: desks, NEXUSHUB_DOCK_FILE: path.join(dir, 'dock.json'), NEXUSHUB_DOCK_STATE: path.join(dir, 'dock-state.json'), NEXUSHUB_TERMINAL_SHELL: deskShell(dir), NEXUSHUB_DOCK_TICK_MS: '200', NEXUSHUB_BLOCK_RECIPES_FILE: path.join(dir, 'block-recipes.json'), NEXUSHUB_WORKSPACE_FILE: path.join(dir, 'workspace.json'), NEXUSHUB_TRASH_DIR: trash };
let stub: Stub;
before(async () => {
  stub = await openAiStub({ ps: [{ name: 'stub-model', size_vram: 1e9 }], reply: (b) => (/ONE line/.test(b) ? 'They agree on weekly; split on risk.' : 'Main point: weekly.\nVs others: first to answer') });
  await srv.start(env);
  for (const p of ['ollama-419c', 'ollama-macbook', 'lmstudio-macbook']) await call(srv.base, 'PUT', `/api/v1/providers/${p}`, { baseUrl: stub.origin });
});
after(async () => { await srv.stop(); stub.close(); });
const post = (p: string, b: object = {}) => call(srv.base, 'POST', p, b);
const run = async (id: string) => (await call(srv.base, 'GET', `${B}/chats/${id}`)).body.run;
const win = async (ai: string, chat: string) => (await call(srv.base, 'GET', D)).body.windows.find((w: { provider: string; chat: string }) => w.provider === ai && w.chat === chat);
async function until(f: () => Promise<boolean>, what: string, ms = 12_000) { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return; await sleep(200); } throw new Error(`timed out: ${what}`); }
async function answerAs(ai: string, chat: string, label: string, text: string) {
  await until(async () => (await win(ai, chat))?.current?.label === label, `${ai} on ${label}`);
  const inMd = fs.readFileSync(path.join(desks, ai, `in.${chat}.md`), 'utf8');
  fs.writeFileSync(path.join(desks, ai, `${ai}.${chat}.answer.md`), text);
  await until(async () => fs.existsSync(path.join(runs, chat, 'steps', label, `${ai}.md`)), `${ai} ${label} filed`);
  return inMd;
}

test('summaries and the step digest come from the local drafter; edited first turns reach in.md', async () => {
  const c = await post(`${B}/chats`, { recipeId: 'duel', question: 'Weekly?', ais: ['qwen', 'agy'], firstInputs: { qwen: 'EDITED FIRST TURN' } });
  const id = c.body.chat.id;
  assert.equal(await answerAs('qwen', id, '01-answers', 'Weekly is better.'), 'EDITED FIRST TURN');
  assert.match(await answerAs('agy', id, '01-answers', 'Monthly is safer.'), /# Question/);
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
  await until(async () => (await win('qwen', id))?.current?.label === '02-rebuttals', 'went on by itself');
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

test('swap: a waiting turn goes to another AI; a typed turn cannot be swapped', async () => {
  const c = await post(`${B}/chats`, { recipeId: 'duel', question: 'Swap me', ais: ['qwen', 'agy'] });
  const id = c.body.chat.id;
  await until(async () => !!(await win('qwen', id))?.current, 'qwen typed');
  assert.equal((await post(`${B}/chats/${id}/swap`, { from: 'qwen', to: 'claude-code' })).status, 409, "Qwen's turn is typed already");
  await answerAs('qwen', id, '01-answers', 'Q');
  await answerAs('agy', id, '01-answers', 'A');
  await until(async () => (await run(id)).waiting?.what === 'verdict', 'both answered');
  const s = await post(`${B}/chats/${id}/swap`, { from: 'agy', to: 'claude-code' });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.deepEqual(s.body.run.ctx.ais, ['qwen', 'claude-code'], 'Claude takes Antigravity\'s place from here on');
});

test('drop: an AI whose turn is typed leaves; the step finishes with the others and its window stops waiting', async () => {
  const c = await post(`${B}/chats`, { recipeId: 'ask-all', question: 'Drop me', ais: ['qwen', 'agy', 'claude-code'] });
  const id = c.body.chat.id;
  await answerAs('qwen', id, '01-answers', 'Q');
  await answerAs('claude-code', id, '01-answers', 'C');
  await until(async () => !!(await win('agy', id))?.current, 'agy typed');
  const d = await post(`${B}/chats/${id}/drop`, { ai: 'agy' });
  assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.deepEqual(d.body.run.ctx.ais, ['qwen', 'claude-code']);
  assert.equal((await win('agy', id)).current, null, 'its typed turn is no longer waited for');
  assert.equal(d.body.run.steps[0].done, true, 'the step finished with the two answers');
  assert.equal((await post(`${B}/chats/${id}/drop`, { ai: 'qwen' })).status, 409, 'the run has finished');
});

test('continue here: a finished chat runs on with another recipe, same chat, new AI list; New chat takes a tweaked recipe', async () => {
  const c = await post(`${B}/chats`, { recipeId: 'single', question: 'Go on', ais: ['qwen'] });
  const id = c.body.chat.id;
  assert.equal((await post(`${B}/chats/${id}/continue`, { recipeId: 'ask-all', ais: ['qwen', 'claude-code'] })).status, 409, 'not finished yet');
  await answerAs('qwen', id, '01-answer', 'Q1');
  await until(async () => (await call(srv.base, 'GET', `${B}/chats/${id}`)).body.run?.status === 'done', 'first recipe done');
  const r = await post(`${B}/chats/${id}/continue`, { recipeId: 'ask-all', ais: ['qwen', 'claude-code'], note: 'cheaper' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.run.status, r.body.run.ctx.ais], ['running', ['qwen', 'claude-code']]);
  await until(async () => !!(await win('claude-code', id))?.current, 'the new AI gets its turn in this chat');
  const tweaked = { id: 'mine', name: 'Mine', version: 0, blocks: [{ id: 'a', kind: 'ask', title: 'A', who: ['qwen'], task: 'Tweaked task' }] };
  const n = await post(`${B}/chats/${id}/chain`, { recipe: tweaked, ais: ['qwen'] });
  assert.equal(n.status, 201, JSON.stringify(n.body));
  assert.equal(n.body.run.recipe.blocks[0].task, 'Tweaked task');
});

test('window menu: last answer, the desk, restart keeping memory; close chat; ⋯ Trash closes its windows too', async () => {
  const c = await post(`${B}/chats`, { recipeId: 'single', question: 'Restart me', ais: ['qwen'] });
  const id = c.body.chat.id;
  await until(async () => !!(await win('qwen', id))?.current, 'turn out');
  const desk = (await call(srv.base, 'GET', `${D}/qwen/${id}/desk`)).body;
  assert.equal(desk.folder, path.join(desks, 'qwen'));
  assert.deepEqual(desk.files, [`in.${id}.md`]);
  assert.match(desk.inMd, /Restart me/);
  const before = (await win('qwen', id)).termId;
  const r = await post(`${D}/qwen/${id}/restart`);
  assert.equal(r.status, 200);
  assert.notEqual(r.body.terminal.id, before);
  await until(async () => (await win('qwen', id)).termId === r.body.terminal.id && !!(await win('qwen', id)).current?.typed, 'typed again in the new window');
  await answerAs('qwen', id, '01-answer', 'restarted fine');
  assert.match((await call(srv.base, 'GET', `${D}/qwen/${id}/last`)).body.text, /restarted fine/);
  assert.equal((await call(srv.base, 'GET', `${D}/agy/${id}/last`)).status, 404, 'no window for that AI in this chat');
  const t = await post(`${B}/chats/${id}/trash`);
  assert.equal(t.status, 200, JSON.stringify(t.body));
  assert.equal(await win('qwen', id), undefined, 'Trash closed its windows');
  assert.ok(!(await call(srv.base, 'GET', '/api/v1/workspace')).body.chats.some((x: { id: string }) => x.id === id));
  assert.ok(fs.readdirSync(trash).some((f) => f.startsWith(`run-${id}`)), 'its run folder is in the Trash');
  assert.ok(!fs.existsSync(path.join(runs, id)));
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

test('419c slow or away: a local turn is tried again until it answers (owner 6 Dec: they take part regardless of wait)', async () => {
  let calls = 0;
  const flaky = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/tags' || req.url === '/api/ps' || req.url === '/api/version') return void res.end(JSON.stringify({ version: 'x', models: [{ name: 'stub-model', model: 'stub-model', size: 1e9, size_vram: 1e9 }] }));
      if (++calls <= 2) { res.statusCode = 503; return void res.end('{}'); } // the link drops twice
      res.end(JSON.stringify({ message: { role: 'assistant', content: 'Late but here.' }, choices: [{ message: { role: 'assistant', content: 'Late but here.' } }], done: true }));
    });
  });
  await new Promise<void>((r) => flaky.listen(0, '127.0.0.1', () => r()));
  const origin = `http://127.0.0.1:${(flaky.address() as { port: number }).port}`;
  await call(srv.base, 'PUT', '/api/v1/providers/ollama-419c', { baseUrl: origin });
  await post('/api/v1/providers/ollama-419c/test');
  try {
    const c = await post(`${B}/chats`, { recipeId: 'single', question: 'Slow box', ais: ['local:ollama-419c/stub-model'] });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    const f = path.join(runs, c.body.chat.id, 'steps', '01-answer', 'local_ollama-419c_stub-model.md');
    await until(async () => fs.existsSync(f), 'the 419c answer filed after the link came back');
    assert.equal(fs.readFileSync(f, 'utf8'), 'Late but here.');
    assert.equal(calls, 3, 'two failed tries, then the answer');
    assert.ok((await run(c.body.chat.id)).log.some((l: string) => /slow to answer/.test(l)), 'the chat says it is trying again');
  } finally { flaky.close(); await call(srv.base, 'PUT', '/api/v1/providers/ollama-419c', { baseUrl: stub.origin }); }
});
