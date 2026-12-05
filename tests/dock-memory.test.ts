import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, deskShell, openAiStub, projectFolder, sleep, testServer, type Stub } from './helpers.ts';

// Window per chat (owner, 5 Dec): each chat's window keeps the tool running, so it remembers the chat by itself; after a
// NexusHub restart the window reopens and resumes the tool's own session for that chat, or (no sessions) gets the
// memory note. Chats never share a window. A turn can see a project's code (CodeGraph) and map (graphify), key-like
// lines removed.
const srv = testServer(3968), dir = projectFolder(), D = '/api/v1/dock';
const runs = path.join(dir, 'runs'), desks = path.join(dir, 'desks'), vault = path.join(dir, 'vault'), bins = path.join(dir, 'bins');
const standin = path.resolve('scripts/paste-standin.sh');
let stub: Stub, drafted = 'SHORT SUMMARY: PELICAN chosen, weekly shipping agreed.';
fs.mkdirSync(vault, { recursive: true });
fs.mkdirSync(bins, { recursive: true });
// Stand-in CodeGraph / graphify: print fixed text with one key-like line, and log how they were called.
const fake = (name: string, out: string) => { const f = path.join(bins, name); fs.writeFileSync(f, `#!/bin/sh\necho "$@" >> '${path.join(bins, `${name}.log`)}'\n[ "$1" = sync ] && exit 0\nprintf '%s\\n' ${out}\n`, { mode: 0o755 }); return f; };
const env = {
  NEXUSHUB_RUNS_DIR: runs, NEXUSHUB_DESKS_DIR: desks, NEXUSHUB_DOCK_FILE: path.join(dir, 'dock.json'), NEXUSHUB_DOCK_STATE: path.join(dir, 'dock-state.json'),
  NEXUSHUB_TERMINAL_SHELL: deskShell(dir), NEXUSHUB_DOCK_TICK_MS: '200', NEXUSHUB_VAULT_DIR: vault, NEXUSHUB_NOTE_MAX_WORDS: '60',
  NEXUSHUB_CLAUDE_CODE_CMD: standin, NEXUSHUB_QWEN_CMD: standin, NEXUSHUB_AGY_CMD: standin, PASTE_STANDIN_FULL: '1',
  NEXUSHUB_CODEGRAPH_BIN: fake('codegraph', "'fn dockQueue() {}' 'API_KEY=abcd1234abcd1234abcd' 'calls: pump'"),
  NEXUSHUB_GRAPHIFY_BIN: fake('graphify', "'Node: dock.ts' 'Connections (3)'"),
};
const startSrv = async () => {
  await srv.start(env);
  for (const p of ['ollama-419c', 'ollama-macbook', 'lmstudio-macbook']) await call(srv.base, 'PUT', `/api/v1/providers/${p}`, { baseUrl: stub.origin }); // never a real model
};
before(async () => { stub = await openAiStub({ reply: () => drafted }); await startSrv(); });
after(async () => { await srv.stop(); stub.close(); });
const post = (p: string, b: object = {}) => call(srv.base, 'POST', p, b);
const win = async (id: string, chat: string) => (await call(srv.base, 'GET', D)).body.windows.find((w: { provider: string; chat: string }) => w.provider === id && w.chat === chat);
async function until(f: () => Promise<boolean>, what: string, ms = 10_000) { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return; await sleep(200); } throw new Error(`timed out: ${what}`); }
/** What the terminal shows (escape codes and the shell's wrap removed). */
async function screen(term: string, ms = 400): Promise<string> {
  const ac = new AbortController(), res = await fetch(`${srv.base}/api/v1/cli/terminals/${term}/stream`, { headers: { Authorization: 'Bearer test-admin-token' }, signal: ac.signal });
  let text = '';
  const reader = res.body!.getReader(), t = setTimeout(() => ac.abort(), ms);
  try { for (;;) { const { done, value } = await reader.read(); if (done) break; text += new TextDecoder().decode(value); } } catch { /* aborted */ }
  clearTimeout(t);
  return text.split('\n').filter((l) => l.startsWith('data: ')).map((l) => Buffer.from(l.slice(6), 'base64').toString('utf8')).join('').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/ \r/g, '');
}
/** The owner presses Enter in that chat's window (stand-ins only), once the typed line is on the screen. */
async function enter(id: string, chat: string, keys = '\r') {
  const w = await win(id, chat), want = (w.current?.typed ?? '').slice(-30);
  if (keys === '\r' && want) await until(async () => (await screen(w.termId)).replace(/\s+/g, ' ').includes(want.replace(/\s+/g, ' ')), `"${want}" on ${id}'s screen`);
  return post(`/api/v1/cli/terminals/${w.termId}/keys`, { data: keys });
}
const filed = (owner: string, label: string, id: string) => path.join(runs, owner, 'steps', label, `${id}.md`);
const desk = (id: string, f: string) => fs.readFileSync(path.join(desks, id, f), 'utf8');
const typed = async (id: string, chat: string) => (await win(id, chat)).current?.typed as string;

test("Claude: each chat its own window and session; the window keeps the chat; chats never see each other's memory", async () => {
  assert.equal((await post(`${D}/claude-code/turns`, { owner: 'chat-a', label: '01-plant', input: 'Remember: the code word is PELICAN.' })).status, 201);
  const idA = (await typed('claude-code', 'chat-a')).match(/--session-id ([0-9a-f-]{36}) /)?.[1];
  assert.ok(idA, 'first start in chat A gives it its own session id');
  // Chat B at the same time: its own window, its own session, nothing of chat A.
  await post(`${D}/claude-code/turns`, { owner: 'chat-b', label: '01-other', input: 'A different question.' });
  const idB = (await typed('claude-code', 'chat-b')).match(/--session-id ([0-9a-f-]{36}) /)?.[1];
  assert.ok(idB && idB !== idA, 'two chats, two sessions');
  assert.notEqual((await win('claude-code', 'chat-a')).termId, (await win('claude-code', 'chat-b')).termId, 'two windows');
  assert.doesNotMatch(desk('claude-code', 'in.chat-b.md'), /PELICAN/);
  await sleep(800); await enter('claude-code', 'chat-a'); await enter('claude-code', 'chat-b');
  await until(async () => fs.existsSync(filed('chat-a', '01-plant', 'claude-code')) && fs.existsSync(filed('chat-b', '01-other', 'claude-code')), 'both filed');
  assert.doesNotMatch(fs.readFileSync(filed('chat-b', '01-other', 'claude-code'), 'utf8'), /PELICAN/, "chat B's answer saw nothing of chat A");
  await until(async () => fs.existsSync(path.join(runs, 'chat-a', 'memory', 'claude-code.md')), 'note written');
  assert.match(fs.readFileSync(path.join(runs, 'chat-a', 'memory', 'claude-code.md'), 'utf8'), /## 01-plant[\s\S]*PELICAN/);
  assert.match(fs.readFileSync(path.join(vault, 'NexusHub-Chats', 'chat-a', 'claude-code-memory.md'), 'utf8'), /PELICAN/, 'copied to the vault');

  // Same chat again: the tool still runs in chat A's window, so just the pointer, and no note (it remembers by itself).
  await post(`${D}/claude-code/turns`, { owner: 'chat-a', label: '02-recall', input: 'What was the code word?' });
  assert.match(await typed('claude-code', 'chat-a'), /^Read in\.chat-a\.md/);
  assert.doesNotMatch(desk('claude-code', 'in.chat-a.md'), /Your memory of this chat/);
  await enter('claude-code', 'chat-a');
  await until(async () => fs.existsSync(filed('chat-a', '02-recall', 'claude-code')), 'turn 2 filed');
});

test('restart: windows reopen; Claude resumes its own session for the chat (no note), Antigravity gets the note', async () => {
  await post(`${D}/agy/turns`, { owner: 'chat-a', label: '01-agy', input: 'Remember: the colour is TEAL.' });
  await sleep(800); await enter('agy', 'chat-a');
  await until(async () => fs.existsSync(filed('chat-a', '01-agy', 'agy')), 'agy turn 1 filed');
  await until(async () => fs.existsSync(path.join(runs, 'chat-a', 'memory', 'agy.md')), 'agy note written');
  const idA = JSON.parse(fs.readFileSync(env.NEXUSHUB_DOCK_STATE, 'utf8')).windows.find((w: { provider: string; chat: string }) => w.provider === 'claude-code' && w.chat === 'chat-a').session.id;
  await post(`${D}/claude-code/turns`, { owner: 'chat-a', label: '03-after', input: 'And after the restart?' });
  await post(`${D}/agy/turns`, { owner: 'chat-a', label: '02-agy', input: 'Which colour?' });
  await srv.stop();
  await startSrv();
  await until(async () => (await typed('claude-code', 'chat-a'))?.includes(`--resume ${idA} `), 'Claude resumed by the chat\'s id');
  assert.doesNotMatch(desk('claude-code', 'in.chat-a.md'), /Your memory of this chat/, 'its own session remembers');
  await until(async () => /--mode=accept-edits -i "Read in\.chat-a\.md/.test((await typed('agy', 'chat-a')) ?? ''), 'agy started again');
  assert.match(desk('agy', 'in.chat-a.md'), /# Your memory of this chat[\s\S]*TEAL[\s\S]*# This turn\n\nWhich colour\?/, 'no sessions: the note');
  await sleep(500); await enter('claude-code', 'chat-a'); await enter('agy', 'chat-a');
  await until(async () => fs.existsSync(filed('chat-a', '03-after', 'claude-code')) && fs.existsSync(filed('chat-a', '02-agy', 'agy')), 'both filed after the restart');
  assert.match(fs.readFileSync(filed('chat-a', '02-agy', 'agy'), 'utf8'), /TEAL/, 'the reopened window was given its memory');
});

test('memory note: shortened by the local AI past the limit; trimmed with a notice when it is out', async () => {
  const words = (n: number, w: string) => Array.from({ length: n }, () => w).join(' ');
  for (const [i, w] of [[1, 'alpha'], [2, 'bravo']] as const) {
    await post(`${D}/qwen/turns`, { owner: 'chat-n', label: `0${i}`, input: `turn ${i}` });
    fs.writeFileSync(path.join(desks, 'qwen', 'qwen.chat-n.answer.md'), words(40, w));
    await until(async () => fs.existsSync(filed('chat-n', `0${i}`, 'qwen')), `qwen ${i} filed`);
  }
  const note = () => fs.readFileSync(path.join(runs, 'chat-n', 'memory', 'qwen.md'), 'utf8');
  await until(async () => note().includes('SHORT SUMMARY'), 'shortened');
  assert.match(note(), /## Earlier answers, shortened by stub-model/);
  assert.doesNotMatch(note(), /alpha/, 'the older answer was shortened');
  assert.match(note(), /## 02\n\nbravo/, 'the newest answer is never shortened');
  drafted = ''; // the local AI gives nothing: trimming instead
  for (const [i, w] of [[3, 'charlie'], [4, 'delta']] as const) {
    await post(`${D}/qwen/turns`, { owner: 'chat-n', label: `0${i}`, input: `turn ${i}` });
    fs.writeFileSync(path.join(desks, 'qwen', 'qwen.chat-n.answer.md'), words(40, w));
    await until(async () => fs.existsSync(filed('chat-n', `0${i}`, 'qwen')), `qwen ${i} filed`);
  }
  // The step file can appear a moment before the note is appended (another process): wait for the note itself.
  await until(async () => /dropped to keep this note short/.test(note()) && /## 04\n\ndelta/.test(note()), 'trimmed with a notice, newest kept');
  assert.match(note(), /## 04\n\ndelta/);
  // An answer with its own "## " headings stays one entry: the shortening never cuts into it.
  drafted = 'SHORT SUMMARY again.';
  await post(`${D}/qwen/turns`, { owner: 'chat-n', label: '05', input: 'turn 5' });
  fs.writeFileSync(path.join(desks, 'qwen', 'qwen.chat-n.answer.md'), `## My plan\n\n${words(30, 'echo')}\n\n## Risks\n\n${words(30, 'foxtrot')}`);
  // Wait for the final state (an earlier shortening may still be finishing when the reply changes).
  const whole = /## 05\n\n## My plan\n\n(echo ){29}echo\n\n## Risks\n\n(foxtrot ){29}foxtrot\n*$/;
  await until(async () => note().includes('SHORT SUMMARY again.') && whole.test(note()), 'shortened again, newest whole');
  assert.match(note(), whole, 'the newest answer is whole, headings and all');
  await until(async () => (await win('qwen', 'chat-n')).current === null, 'qwen free for the next test');
  drafted = 'SHORT SUMMARY: PELICAN chosen, weekly shipping agreed.';
});

test('restart: an answer saved while NexusHub was down is filed; a pending turn is typed again in a fresh window', async () => {
  await post(`${D}/qwen/turns`, { owner: 'r-1', label: '01', input: 'Before the restart (answered while down).' });
  await post(`${D}/qwen/turns`, { owner: 'r-2', label: '01', input: 'Still pending.' });
  await srv.stop();
  fs.writeFileSync(path.join(desks, 'qwen', 'qwen.r-1.answer.md'), 'Answered while NexusHub was down.');
  fs.rmSync(path.join(desks, 'qwen', 'in.r-2.md'), { force: true });
  await startSrv();
  await until(async () => fs.existsSync(filed('r-1', '01', 'qwen')), 'filed after the restart');
  assert.equal(fs.readFileSync(filed('r-1', '01', 'qwen'), 'utf8'), 'Answered while NexusHub was down.');
  await until(async () => !!(await win('qwen', 'r-2'))?.termId, 'fresh window for r-2');
  assert.match(desk('qwen', 'in.r-2.md'), /Still pending\./);
  assert.match(await typed('qwen', 'r-2'), /--session-id [0-9a-f-]{36} -i "Read in\.r-2\.md/, 'never answered: its session starts again');
});

test('sees: code (CodeGraph) and project map (graphify) go into in.md, key-like lines removed; plain refusals', async () => {
  const folder = path.join(dir, 'proj'), bare = path.join(dir, 'bare');
  fs.mkdirSync(path.join(folder, '.codegraph'), { recursive: true });
  fs.mkdirSync(path.join(folder, 'graphify-out'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'graphify-out', 'graph.json'), '{}');
  fs.mkdirSync(bare, { recursive: true });
  const mk = async (name: string, f: string) => (await call(srv.base, 'POST', '/api/v1/workspace/projects', { name, goal: 'g', folder: f, team: [], rules: [] })).body.project.id as string;
  const p = await mk('Indexed', folder), q = await mk('Bare', bare);
  assert.equal((await post(`${D}/agy/turns`, { owner: 'k-1', label: '01', input: 'Review the dock.', sees: { project: p, code: 'dock queue', map: 'dock' } })).status, 201);
  const inK = desk('agy', 'in.k-1.md');
  assert.match(inK, /# Code \(CodeGraph\) for: dock queue\n\nfn dockQueue\(\) \{\}/);
  assert.match(inK, /\[line removed: it looked like a key\]/);
  assert.doesNotMatch(inK, /abcd1234abcd1234abcd/, 'no key reaches in.md');
  assert.match(inK, /# Project map \(graphify, built \d{4}-\d\d-\d\d\) for: dock\n\nNode: dock\.ts/);
  assert.ok(inK.trimEnd().endsWith('Review the dock.'));
  const log = fs.readFileSync(path.join(bins, 'codegraph.log'), 'utf8');
  assert.match(log, new RegExp(`^sync ${folder}$`, 'm'));
  assert.match(log, new RegExp(`^explore -p ${folder} --max-files 6 dock queue$`, 'm'));
  assert.deepEqual(fs.readdirSync(folder).sort(), ['.codegraph', 'graphify-out'], 'nothing written in the project folder');
  // A project with no index or map: a plain line instead, the turn still goes.
  assert.equal((await post(`${D}/qwen/turns`, { owner: 'k-2', label: '01', input: 'Q', sees: { project: q, code: 'x', map: 'y' } })).status, 201);
  assert.equal((await post(`${D}/qwen/turns`, { owner: 'k-3', label: '01', input: 'Q', sees: { project: 'nope', code: 'x' } })).status, 404);
  assert.equal((await post(`${D}/qwen/turns`, { owner: 'k-3', label: '01', input: 'Q', sees: { project: p, code: '--help' } })).status, 400, 'no options smuggled in');
  // The start screen's "+ Code & map": the same knowledge as bring-in files for a recipe chat.
  const k = await post('/api/v1/blocks/knowledge', { projectId: p, code: 'dock queue', map: 'dock' });
  assert.equal(k.status, 200, JSON.stringify(k.body));
  assert.deepEqual(Object.keys(k.body.files).sort(), ['code-dock-queue.md', 'map-dock.md']);
  assert.match(k.body.files['code-dock-queue.md'], /fn dockQueue\(\) \{\}[\s\S]*\[line removed: it looked like a key\]/);
  assert.doesNotMatch(JSON.stringify(k.body), /abcd1234abcd1234abcd/);
  assert.equal((await post('/api/v1/blocks/knowledge', { projectId: p })).status, 400);
  assert.equal((await post('/api/v1/blocks/knowledge', { projectId: 'nope', code: 'x' })).status, 404);
});
