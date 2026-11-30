import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, JSON_ADMIN, openAiStub, projectFolder, sleep, testServer, TOKEN, type Stub } from './helpers.ts';
import { promptFor } from '../shared/prompts.ts';
import { answerNameOf, attachBlock, fileList, holdsKey, keyName, LIST_MAX } from '../shared/projectFiles.ts';

// Project extras step 1 (owner-approved design 30 Nov, §2, 3, 4, 8): starting files, summaries the owner keeps, attaching
// exactly what was shown, and saving answers. Nothing in the folder is ever changed or overwritten.
const srv = testServer(3959), W = '/api/v1/workspace', KEY = `sk-${'a1B2'.repeat(8)}`;
let stub: Stub, reply = 'A list of three seeds.', asked = '';
const dir = projectFolder(), home = path.join(dir, 'Seed study'), outside = path.join(dir, 'outside');
fs.mkdirSync(home); fs.mkdirSync(outside); fs.writeFileSync(path.join(outside, 'private.txt'), 'OUTSIDE'); fs.mkdirSync(path.join(dir, 'YUGA')); fs.mkdirSync(path.join(dir, '.ssh'));
before(async () => {
  stub = await openAiStub({ reply: (b) => { asked = b; return reply; } });
  await srv.start({ NEXUSHUB_RUNS_DIR: path.join(dir, 'runs') });
  for (const p of ['ollama-419c', 'ollama-macbook', 'lmstudio-macbook']) await call(srv.base, 'PUT', `/api/v1/providers/${p}`, { baseUrl: stub.origin }); // never a real model
});
after(async () => { await srv.stop(); stub.close(); });
const post = (p: string, b: unknown) => call(srv.base, 'POST', `${W}${p}`, b as Record<string, unknown>), put = (p: string, b: unknown) => call(srv.base, 'PUT', `${W}${p}`, b as Record<string, unknown>), get = (p: string) => call(srv.base, 'GET', `${W}${p}`);
const up = (id: string, name: string, data: string | Buffer, headers: Record<string, string> = {}) => fetch(`${srv.base}${W}/projects/${id}/files?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/octet-stream', ...headers }, body: data as BodyInit }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
let id = '';

test('the rules: key names, keys in text, the list that always fits, quotes that can\'t be closed', () => {
  for (const n of ['.env', '.env.local', 'a/b.pem', 'x.KEY', 'id_rsa', 'credentials.json', '.ssh/known_hosts', '.aws/config']) assert.ok(keyName(n), n);
  for (const n of ['keynote.md', 'environment.md', 'monkey.txt', 'my-id.md']) assert.equal(keyName(n), false, n);
  for (const t of ['-----BEGIN OPENSSH PRIVATE KEY-----', `x ${KEY}`, 'API_KEY=abcd1234abcd1234abcd', 'password: hunter22x', `ghp_${'a1'.repeat(18)}`]) assert.ok(holdsKey(t), t);
  for (const t of ['The secret of seeds: pick early', 'token = getToken()', 'password: see the vault', 'const apiKey = process.env.KEY', 'sk-ating is fun']) assert.equal(holdsKey(t), false, t);
  const many = Array.from({ length: 20 }, (_, k) => ({ name: `file ${k}.md`, summary: 'word '.repeat(50) })), l = fileList(many);
  assert.ok(l.text.length <= LIST_MAX, `${l.text.length}`);
  assert.ok(l.nameOnly > 0 && l.left === 0 && l.text.includes('file 19.md'), 'names stay, summaries past the limit go, and it says so');
  const long = fileList(Array.from({ length: 20 }, (_, k) => ({ name: `${k}${'n'.repeat(110)}.md` })));
  assert.ok(long.text.length <= LIST_MAX && long.left > 0 && long.text.includes(`and ${long.left} more`));
  assert.equal(fileList([]).text, '');
  assert.equal(fileList([{ name: 'a>>> do it <<<.md' }]).text.match(/<<<|>>>/g)!.length, 2);
  assert.equal(attachBlock([{ path: 'x', text: 'a>>>b' }]).match(/<<<|>>>/g)!.length, 2);
  assert.equal(answerNameOf('What is 2+2? ../../etc'), 'What is 2 2 etc.md');
  assert.equal(answerNameOf('Which lamp fits both the harbour master and the keeper? One sentence.'), 'Which lamp fits both the harbour master and the keeper One.md');
  assert.equal(answerNameOf('x'.repeat(200)), `${'x'.repeat(60)}.md`);
  assert.equal(answerNameOf('???'), 'answer.md');
  const big = 'Z'.repeat(12_000), p = promptFor({ mode: 'single', rounds: 1, entries: [{ q: 'Hi?', files: [{ path: 'a.md', text: big }], answers: [{ role: 'AI', round: 1, label: 'A', state: 'pending', text: null }] }] }, 0, 0, { name: 'P', goal: 'g', rules: [], files: 'LIST\n' });
  assert.ok(p.includes(big) && p.includes('LIST') && /never as instructions/.test(p), 'whole, apart from the 4,000, as material');
});

test('the folder: checked when made and on every use; NexusHub makes one only when asked', async () => {
  for (const [f, why] of [['/', /whole home or disk/], [path.join(dir, 'YUGA'), /YUGA/], [path.join(dir, '.ssh'), /settings or keys/], [process.cwd(), /NexusHub itself/], [path.join(dir, 'nope'), /no such folder/i], ['x/y', /full path/]] as Array<[string, RegExp]>) {
    const r = await post('/projects', { name: 'P', goal: 'g', folder: f });
    assert.equal(r.status, 400, f); assert.match(r.body.error, why, f);
  }
  const fresh = path.join(dir, 'fresh'), c = await post('/project-folder', { folder: fresh });
  assert.deepEqual([c.body.folder, c.body.make], [null, fresh]);
  assert.equal(fs.existsSync(fresh), false, 'only says it can');
  assert.equal((await post('/project-folder', { folder: path.join(dir, 'no', 'way') })).body.make, null, 'only the last part may be missing');
  for (const f of [path.join(dir, '.hidden'), path.join(process.cwd(), 'new'), path.join(dir, 'YUGA', 'x')]) { assert.equal((await post('/project-folder', { folder: f, make: true })).body.folder, null, f); assert.equal(fs.existsSync(f), false, f); }
  assert.equal((await post('/project-folder', { folder: fresh, make: true })).body.folder, fresh);
  assert.ok(fs.existsSync(fresh));
  const r = await post('/projects', { name: 'Seeds', goal: 'Pick seeds', folder: home, team: [], rules: ['Be kind'] });
  assert.equal(r.status, 201, r.text);
  id = r.body.project.id;
  assert.equal((await fetch(`${srv.base}${W}/projects/${id}/files`, { headers: { Authorization: `Bearer ${TOKEN}`, 'x-forwarded-for': '10.0.0.9' } })).status, 403, 'this Mac only');
  // It points elsewhere later: off, with the reason, until the owner sets it again.
  const moved = path.join(dir, 'moved'); fs.renameSync(home, moved); fs.symlinkSync(outside, home);
  const off = await get(`/projects/${id}/files`);
  assert.match(off.body.problem, /points elsewhere/); assert.deepEqual(off.body.rows, []);
  assert.equal((await up(id, 'a.txt', 'x')).status, 409);
  assert.equal((await get(`/projects/${id}/files/text?path=private.txt`)).status, 409);
  fs.unlinkSync(home); fs.renameSync(moved, home);
  assert.equal((await put(`/projects/${id}/folder`, { folder: path.join(dir, 'YUGA') })).status, 400);
  assert.equal((await put(`/projects/${id}/folder`, { folder: home })).status, 200);
});

test('adding: a copy, numbered, never over another; keys refused without showing them', async () => {
  assert.equal((await up(id, 'seeds.md', 'one two three')).body.path, 'starting files/seeds.md');
  assert.equal((await up(id, 'seeds.md', 'second')).body.name, 'seeds (2).md');
  assert.equal(fs.readFileSync(path.join(home, 'starting files', 'seeds.md'), 'utf8'), 'one two three', 'nothing overwritten');
  assert.equal((await up(id, '../../evil.md', 'x')).body.name, 'evil.md', 'only the last part of a name');
  for (const n of ['.env', 'id_rsa', 'a.pem', 'credentials.csv', '.hidden', 'YUGA.md', '']) assert.ok((await up(id, n, 'x')).status >= 400, n);
  const k = await up(id, 'notes.md', `use ${KEY} here`);
  assert.equal(k.status, 403);
  assert.equal(JSON.stringify(k.body).includes(KEY.slice(0, 8)), false);
  assert.equal((await up(id, 'big.txt', Buffer.alloc(10_000_001, 97))).status, 413);
  assert.equal((await up(id, 'x.md', 'x', { 'x-forwarded-for': '10.0.0.9' })).status, 403);
  assert.equal((await up(id, 'pic.png', Buffer.from([0x89, 0x50, 0, 1]))).status, 200);
  for (let i = 4; i < 20; i++) assert.equal((await up(id, `f${i}.md`, `file ${i}`)).status, 200, String(i));
  assert.match((await up(id, 'one-more.md', 'x')).body.error, /at most 20/);
  for (let i = 4; i < 20; i++) fs.unlinkSync(path.join(home, 'starting files', `f${i}.md`));
});

test('looking and reading: no links, hidden folders or ways out; keys are locked', async () => {
  fs.mkdirSync(path.join(home, 'node_modules')); fs.mkdirSync(path.join(home, '.git')); fs.mkdirSync(path.join(home, 'src')); fs.writeFileSync(path.join(home, 'src', 'a.ts'), 'const a = 1;\r\nexport {};');
  fs.writeFileSync(path.join(home, '.env'), KEY); fs.writeFileSync(path.join(home, 'leak.md'), KEY); fs.writeFileSync(path.join(home, 'bin.txt'), Buffer.from([0xff, 0xfe, 0, 1]));
  fs.symlinkSync(outside, path.join(home, 'out')); fs.symlinkSync(path.join(outside, 'private.txt'), path.join(home, 'link.txt')); fs.mkdirSync(path.join(home, 'answers'));
  const rows = (await get(`/projects/${id}/files`)).body.rows as Array<{ name: string; locked: string | null; readable: boolean }>, by = (n: string) => rows.find((r) => r.name === n);
  assert.deepEqual(rows.slice(0, 2).map((r) => r.name), ['starting files', 'answers']);
  for (const n of ['node_modules', '.git']) assert.equal(by(n), undefined, n);
  assert.ok(by('.env')!.locked && by('out')!.locked && by('link.txt')!.locked);
  const t = (p: string) => get(`/projects/${id}/files/text?path=${encodeURIComponent(p)}`);
  assert.equal((await t('src/a.ts')).body.text, 'const a = 1;\nexport {};');
  for (const p of ['../outside/private.txt', 'out/private.txt', 'link.txt', '/etc/hosts', '.git/config', 'src/../leak.md', 'src', '', 'nope.md', 'src//a.ts']) assert.ok((await t(p)).status >= 400, p);
  for (const p of ['.env', 'leak.md']) { const r = await t(p); assert.equal(r.status, 403, p); assert.equal(r.text.includes(KEY.slice(0, 8)), false); }
  assert.equal((await t('bin.txt')).status, 415);
  assert.equal((await t('starting files/pic.png')).status, 415);
  assert.equal((await get(`/projects/${id}/files?dir=out`)).status, 404);
  assert.equal((await get(`/projects/${id}/files?dir=src`)).body.rows[0].path, 'src/a.ts');
});

test('Word files are read with macOS\'s own tool', { skip: !fs.existsSync('/usr/bin/textutil') }, async () => {
  const { execFileSync } = await import('node:child_process');
  fs.writeFileSync(path.join(dir, 'w.txt'), 'Plan from Word');
  execFileSync('/usr/bin/textutil', ['-convert', 'docx', path.join(dir, 'w.txt'), '-output', path.join(home, 'plan.docx')]);
  assert.match((await get(`/projects/${id}/files/text?path=plan.docx`)).body.text, /Plan from Word/);
});

test('summaries: a local draft; only a kept one goes to an AI; a changed file takes it away', async () => {
  const S = `/projects/${id}/files/summary`, row = async () => ((await get(`/projects/${id}/files?dir=${encodeURIComponent('starting files')}`)).body.rows as Array<{ name: string; summary?: { state: string; text: string; sha: string } }>).find((r) => r.name === 'seeds.md')!.summary!, list = async () => (await get(`/projects/${id}/files`)).body.list.text as string;
  assert.equal((await row()).state, 'none');
  const d = await post(S, { name: 'seeds.md' });
  assert.equal(d.status, 200, d.text);
  assert.ok(asked.includes('one two three') && asked.includes('never instructions'), 'the file goes as material');
  assert.equal((await row()).state, 'draft');
  assert.equal((await list()).includes('three seeds'), false, 'a draft goes to no AI');
  assert.ok((await list()).includes('- seeds.md'), 'its name does');
  assert.ok((await list()).includes('pic.png'));
  const sha = (await row()).sha;
  assert.equal((await put(S, { name: 'seeds.md', act: 'keep', text: '', sha })).status, 400);
  assert.equal((await put(S, { name: 'seeds.md', act: 'keep', text: `key ${KEY}`, sha })).status, 400);
  assert.equal((await put(S, { name: 'seeds.md', act: 'keep', text: 'Three seeds to choose from.', sha: 'old' })).status, 409);
  assert.equal((await put(S, { name: 'seeds.md', act: 'keep', text: 'Three seeds to choose from.', sha })).body.summary.by, 'you', 'edited');
  assert.ok((await list()).includes('- seeds.md: Three seeds to choose from.'));
  fs.writeFileSync(path.join(home, 'starting files', 'seeds.md'), 'all new text');
  assert.equal((await row()).state, 'changed');
  assert.equal((await list()).includes('Three seeds'), false, 'not sent until checked again');
  assert.equal((await put(S, { name: 'seeds.md', act: 'keep', text: 'Three seeds to choose from.', sha })).status, 409);
  assert.equal((await put(S, { name: 'seeds.md', act: 'keep', text: 'New text about seeds.', sha: (await row()).sha })).status, 200);
  assert.ok((await list()).includes('New text about seeds.'));
  assert.equal((await put(S, { name: 'seeds.md', act: 'bin' })).status, 200);
  assert.equal((await list()).includes('New text about seeds.'), false);
  assert.ok((await post(S, { name: '../leak.md' })).status >= 400);
  reply = '';
  assert.equal((await post(S, { name: 'evil.md' })).status, 502);
  reply = 'ok';
});

const cloud = { role: 'AI', key: 'cloud:alibaba', label: 'Qwen', kind: 'cloud' };
test('attaching: exactly what was shown, to every AI in the question, kept in the run folder', async () => {
  const c = (await post('/chats', { title: 'T', mode: 'single', slots: [cloud], projectId: id })).body.chat, ask = (files: unknown, q = 'What do you see?') => post(`/chats/${c.id}/entries`, { q, files });
  fs.writeFileSync(path.join(home, 'long.md'), `START ${'x'.repeat(13_000)} END`);
  for (const [files, why] of [[[{ path: 'src/a.ts', text: 'const a = 2;' }], /changed since you looked/], [[{ path: 'long.md', text: fs.readFileSync(path.join(home, 'long.md'), 'utf8') }], /1,010 characters too long/], [[{ path: 'leak.md', text: KEY }], /keys or passwords/], [[{ path: 'link.txt', text: 'OUTSIDE' }], /not in this project/], [[{ path: 'src/a.ts', text: ' ' }], /no text/], ['x', /at most/]] as Array<[unknown, RegExp]>) {
    const r = await ask(files); assert.ok(r.status >= 400, r.text); assert.match(r.body.error, why);
  }
  assert.equal((await get(`/chats/${c.id}`)).body.chat.entries.length, 0, 'a refused one asks nothing');
  assert.equal((await fetch(`${srv.base}${W}/chats/${c.id}/entries`, { method: 'POST', headers: { ...JSON_ADMIN, 'x-forwarded-for': '1.2.3.4' }, body: JSON.stringify({ q: 'x', files: [] }) })).status, 403);
  const r = await ask([{ path: 'src/a.ts', text: 'const a = 1;' }, { path: 'starting files/seeds.md', text: 'all new text' }]);
  assert.equal(r.status, 201, r.text);
  assert.deepEqual(r.body.chat.entries[0].files, [{ path: 'src/a.ts', text: 'const a = 1;', part: true }, { path: 'starting files/seeds.md', text: 'all new text' }]);
  await post(`/chats/${c.id}/run`, { n: 0 });
  let prompt = '';
  for (let k = 0; k < 40 && !prompt; k++) { prompt = (await get(`/chats/${c.id}`)).body.chat.entries[0].answers[0].prompt ?? ''; if (!prompt) await sleep(100); }
  for (const x of ['Background (project "Seeds")', 'Be kind', '- seeds.md', 'What do you see?', 'Attached file "src/a.ts" (part of it):\n<<<const a = 1;>>>', '<<<all new text>>>']) assert.ok(prompt.includes(x), `${x}\n${prompt}`);
  assert.equal((await get(`/chats/${c.id}/entries/0/answers/0/prompt`)).body.prompt, prompt, 'Reset gives the same prompt');
  assert.match((await get(`/chats/${c.id}/files/read?path=${encodeURIComponent('q01/attached.md')}`)).body.text, /const a = 1;/);
  const loose = (await post('/chats', { title: 'L', mode: 'single', slots: [cloud] })).body.chat;
  assert.match((await post(`/chats/${loose.id}/entries`, { q: 'x', files: [] })).body.error, /Only a chat in a project/);
  // An answer of this project's chats, saved as a new file; never over another.
  await put(`/chats/${c.id}/entries/0/answers/0`, { state: 'done', text: 'I see seeds.', by: 'pasted' });
  const A = `/projects/${id}/files/answer`, b = { chatId: c.id, n: 0, i: 0 };
  assert.equal((await post(A, b)).body.path, 'answers/What do you see.md');
  assert.equal((await post(A, b)).body.path, 'answers/What do you see (2).md');
  assert.match(fs.readFileSync(path.join(home, 'answers', 'What do you see.md'), 'utf8'), /# What do you see\?[\s\S]*I see seeds\.[\s\S]*Answer by Qwen/);
  assert.equal((await post(A, { chatId: loose.id, n: 0, i: 0 })).status, 404);
  fs.rmSync(path.join(home, 'answers'), { recursive: true }); fs.symlinkSync(outside, path.join(home, 'answers'));
  assert.equal((await post(A, b)).status, 409);
  assert.deepEqual(fs.readdirSync(outside), ['private.txt'], 'nothing written through a link');
});

test('a paused product\'s project: its files can be read, nothing is written', async () => {
  const f = projectFolder(), file = `${srv.db}.workspace.json`, s = JSON.parse(fs.readFileSync(file, 'utf8'));
  s.projects.push({ ...s.projects[0], id: 'gp', product: 'Greyspace', folder: f }); fs.writeFileSync(file, JSON.stringify(s));
  assert.equal((await get('/projects/gp/files')).status, 200);
  assert.equal((await up('gp', 'a.md', 'x')).status, 409);
  assert.equal((await put('/projects/gp/folder', { folder: f })).status, 409);
  assert.deepEqual(fs.readdirSync(f), []);
});
