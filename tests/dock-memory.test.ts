import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, deskShell, openAiStub, projectFolder, sleep, testServer, type Stub } from './helpers.ts';

// Chat redesign phase 2 (owner, 5 Dec, spec §4.1): nothing is lost on a restart, each AI gets its memory of each chat
// back (memory note always; its own session where the card says so), a running tool never carries one chat's memory
// into another, and a turn can see a project's code (CodeGraph) and map (graphify) with key-like lines removed.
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
const row = async (id: string) => (await call(srv.base, 'GET', D)).body.providers.find((p: { id: string }) => p.id === id);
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
/** The owner presses Enter in that provider's terminal (stand-ins only), once the typed line is on the screen. */
async function enter(id: string, keys = '\r') {
  const r = await row(id), want = (r.current?.typed ?? '').slice(-30);
  if (keys === '\r' && want) await until(async () => (await screen(r.termId)).replace(/\s+/g, ' ').includes(want.replace(/\s+/g, ' ')), `"${want}" on ${id}'s screen`);
  return post(`/api/v1/cli/terminals/${r.termId}/keys`, { data: keys });
}
const filed = (owner: string, label: string, id: string) => path.join(runs, owner, 'steps', label, `${id}.md`);
const desk = (id: string, f: string) => fs.readFileSync(path.join(desks, id, f), 'utf8');
const typed = async (id: string) => (await row(id)).current?.typed as string;

test('Claude: own session per chat + memory note; moving to another chat quits first; back again resumes', async () => {
  assert.equal((await post(`${D}/claude-code/turns`, { owner: 'chat-a', label: '01-plant', input: 'Remember: the code word is PELICAN.' })).status, 201);
  const idA = (await typed('claude-code')).match(/--session-id ([0-9a-f-]{36}) /)?.[1];
  assert.ok(idA, 'first start in chat A gives it its own session id');
  await sleep(800); await enter('claude-code');
  await until(async () => fs.existsSync(filed('chat-a', '01-plant', 'claude-code')), 'turn 1 filed');
  await until(async () => fs.existsSync(path.join(runs, 'chat-a', 'memory', 'claude-code.md')), 'note written');
  assert.match(fs.readFileSync(path.join(runs, 'chat-a', 'memory', 'claude-code.md'), 'utf8'), /## 01-plant[\s\S]*PELICAN/);
  assert.match(fs.readFileSync(path.join(vault, 'NexusHub-Chats', 'chat-a', 'claude-code-memory.md'), 'utf8'), /PELICAN/, 'copied to the vault');

  // Same chat, tool still running: just the pointer; the memory note is at the top of in.md.
  await post(`${D}/claude-code/turns`, { owner: 'chat-a', label: '02-recall', input: 'What was the code word?' });
  assert.match(await typed('claude-code'), /^Read in\.md/);
  const inA = desk('claude-code', 'in.md');
  assert.ok(inA.indexOf('# Your memory of this chat') < inA.indexOf('PELICAN') && inA.indexOf('PELICAN') < inA.indexOf('# This turn'));
  await enter('claude-code');
  await until(async () => fs.existsSync(filed('chat-a', '02-recall', 'claude-code')), 'turn 2 filed');

  // Another chat: the tool is quit first (its card's /exit), then started on chat B with B's own id; no PELICAN in B.
  await post(`${D}/claude-code/turns`, { owner: 'chat-b', label: '01-other', input: 'A different question.' });
  assert.equal(await typed('claude-code'), '/exit');
  assert.equal((await row('claude-code')).phase, 'quitting');
  assert.doesNotMatch(desk('claude-code', 'in.md'), /PELICAN/, "chat B never sees chat A's memory");
  await enter('claude-code');
  await until(async () => /--session-id/.test(await typed('claude-code')), 'chat B started after the quit');
  const idB = (await typed('claude-code')).match(/--session-id ([0-9a-f-]{36}) /)?.[1];
  assert.ok(idB && idB !== idA, 'two chats, two sessions');
  assert.equal((await row('claude-code')).loaded, 'chat-b');
  await sleep(500); await enter('claude-code');
  await until(async () => fs.existsSync(filed('chat-b', '01-other', 'claude-code')), 'chat B filed');

  // Back to chat A: quit, then resume A's own session.
  await post(`${D}/claude-code/turns`, { owner: 'chat-a', label: '03-back', input: 'And now?' });
  await enter('claude-code');
  await until(async () => (await typed('claude-code')).includes(`--resume ${idA} `), 'chat A resumed by its id');
  await sleep(500); await enter('claude-code');
  await until(async () => fs.existsSync(filed('chat-a', '03-back', 'claude-code')), 'chat A turn 3 filed');
});

test('a card with no quit command waits for the owner to quit the tool by hand', async () => {
  await post(`${D}/agy/turns`, { owner: 'w-1', label: '01', input: 'First chat.' });
  await sleep(800); await enter('agy');
  await until(async () => fs.existsSync(filed('w-1', '01', 'agy')), 'agy turn 1 filed');
  await post(`${D}/agy/turns`, { owner: 'w-2', label: '01', input: 'Second chat.' });
  const r = await row('agy');
  assert.equal(r.phase, 'waiting-for-quit');
  assert.match(r.says, /quit it by hand/);
  assert.equal(r.current.typed, '', 'nothing typed into the running tool');
  await enter('agy', '/exit\r'); // the owner quits it
  await until(async () => /--mode=accept-edits -i "Read in\.md/.test(await typed('agy')), 'started on chat 2');
});

test('memory note: shortened by the local AI past the limit; trimmed with a notice when it is out', async () => {
  const words = (n: number, w: string) => Array.from({ length: n }, () => w).join(' ');
  for (const [i, w] of [[1, 'alpha'], [2, 'bravo']] as const) {
    await post(`${D}/qwen/turns`, { owner: 'chat-n', label: `0${i}`, input: `turn ${i}` });
    fs.writeFileSync(path.join(desks, 'qwen', 'qwen.answer.md'), words(40, w));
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
    fs.writeFileSync(path.join(desks, 'qwen', 'qwen.answer.md'), words(40, w));
    await until(async () => fs.existsSync(filed('chat-n', `0${i}`, 'qwen')), `qwen ${i} filed`);
  }
  // The step file can appear a moment before the note is appended (another process): wait for the note itself.
  await until(async () => /dropped to keep this note short/.test(note()) && /## 04\n\ndelta/.test(note()), 'trimmed with a notice, newest kept');
  assert.match(note(), /## 04\n\ndelta/);
  // An answer with its own "## " headings stays one entry: the shortening never cuts into it.
  drafted = 'SHORT SUMMARY again.';
  await post(`${D}/qwen/turns`, { owner: 'chat-n', label: '05', input: 'turn 5' });
  fs.writeFileSync(path.join(desks, 'qwen', 'qwen.answer.md'), `## My plan\n\n${words(30, 'echo')}\n\n## Risks\n\n${words(30, 'foxtrot')}`);
  // Wait for the final state (an earlier shortening may still be finishing when the reply changes).
  const whole = /## 05\n\n## My plan\n\n(echo ){29}echo\n\n## Risks\n\n(foxtrot ){29}foxtrot\n*$/;
  await until(async () => note().includes('SHORT SUMMARY again.') && whole.test(note()), 'shortened again, newest whole');
  assert.match(note(), whole, 'the newest answer is whole, headings and all');
  await until(async () => (await row('qwen')).current === null, 'qwen free for the next test');
  drafted = 'SHORT SUMMARY: PELICAN chosen, weekly shipping agreed.';
});

test('restart: the waiting line comes back; an answer saved while NexusHub was down is filed; a pending turn is re-typed', async () => {
  await post(`${D}/qwen/turns`, { owner: 'r-1', label: '01', input: 'Before the restart (answered while down).' });
  await post(`${D}/qwen/turns`, { owner: 'r-2', label: '01', input: 'Waiting in line.' });
  assert.deepEqual((await row('qwen')).queue.map((q: { owner: string }) => q.owner), ['r-2']);
  await srv.stop();
  fs.writeFileSync(path.join(desks, 'qwen', 'qwen.answer.md'), 'Answered while NexusHub was down.');
  await startSrv();
  await until(async () => fs.existsSync(filed('r-1', '01', 'qwen')), 'filed after the restart');
  assert.equal(fs.readFileSync(filed('r-1', '01', 'qwen'), 'utf8'), 'Answered while NexusHub was down.');
  await until(async () => (await row('qwen')).current?.owner === 'r-2', 'the waiting turn went next');
  assert.match(desk('qwen', 'in.md'), /Waiting in line\./);
  // Restart again with r-2 still pending: in.md rewritten and its line typed into a fresh terminal.
  const before = (await row('qwen')).termId;
  await srv.stop();
  fs.rmSync(path.join(desks, 'qwen', 'in.md'), { force: true });
  await startSrv();
  await until(async () => (await row('qwen')).termId && (await row('qwen')).termId !== before, 'fresh desk terminal');
  assert.match(desk('qwen', 'in.md'), /Waiting in line\./);
  assert.match(await typed('qwen'), /--session-id [0-9a-f-]{36} -i "Read in\.md/);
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
  // agy is still on w-2 from the test above: its answer arrives, then k-1 is delivered with the code and the map.
  fs.writeFileSync(path.join(desks, 'agy', 'agy.answer.md'), 'done');
  await until(async () => (await row('agy')).current?.owner === 'k-1', 'k-1 delivered');
  const inK = desk('agy', 'in.md');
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
  assert.equal((await post(`${D}/qwen/turns`, { owner: 'k-3', label: '01', input: 'Q', memory: 'magic' })).status, 400);
  // The start screen's "+ Code & map": the same knowledge as bring-in files for a recipe chat.
  const k = await post('/api/v1/blocks/knowledge', { projectId: p, code: 'dock queue', map: 'dock' });
  assert.equal(k.status, 200, JSON.stringify(k.body));
  assert.deepEqual(Object.keys(k.body.files).sort(), ['code-dock-queue.md', 'map-dock.md']);
  assert.match(k.body.files['code-dock-queue.md'], /fn dockQueue\(\) \{\}[\s\S]*\[line removed: it looked like a key\]/);
  assert.doesNotMatch(JSON.stringify(k.body), /abcd1234abcd1234abcd/);
  assert.equal((await post('/api/v1/blocks/knowledge', { projectId: p })).status, 400);
  assert.equal((await post('/api/v1/blocks/knowledge', { projectId: 'nope', code: 'x' })).status, 404);
});
