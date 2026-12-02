import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, openAiStub, projectFolder, sleep, testServer, type Stub } from './helpers.ts';
import { cloudQuestion, linksIn, type Need } from '../shared/scout.ts';

// Toolbelt scouts step 2 (owner-approved design 2 Dec 2026, §4): the cloud half. A scouting chat after each local run,
// waiting on Home; Deep look any time. Nothing is sent to a cloud AI before the owner's ▶ Send or Enter.
const N = (id: string, text: string, kind: Need['kind'], local = false): Need => ({ id, text, kind, label: id, ...(local ? { local } : {}) });

test('the question: wishes and needs that may leave this Mac, the week\'s finds; links read from an answer', () => {
  const q = cloudQuestion([N('w', 'read PDF files', 'wish'), N('p', 'MANIFOLD SECRET GOAL', 'project', true), N('r', 'track gold prices', 'project')], [{ name: 'pdfops', from: 'https://github.com/x/pdfops' }]);
  assert.ok(q.includes('- read PDF files') && q.includes('- track gold prices') && q.includes('pdfops: https://github.com/x/pdfops'), q);
  assert.ok(!q.includes('MANIFOLD'), 'a project that stays inside NexusHub is never in a cloud question');
  const deep = cloudQuestion([N('w', 'read PDF files', 'wish')], [{ name: 'pdfops', from: 'x' }], 'a calendar connector');
  assert.match(deep, /^I'm looking for add-ons .*: a calendar connector/);
  assert.ok(!/PDF|pdfops/.test(deep), 'a Deep look asks only about its own need');
  assert.deepEqual(linksIn('See https://github.com/a/b. Also (https://x.dev/y), **https://github.com/a/b** and http://z.io/p?q=1, not ftp://no'), ['https://github.com/a/b', 'https://x.dev/y', 'http://z.io/p?q=1']);
});

const srv = testServer(3965), dir = projectFolder(), T = '/api/v1/toolbelt';
let stub: Stub, lists: http.Server, base = '';
before(async () => {
  lists = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url?.startsWith('/v0/servers')) return void res.end(JSON.stringify({ servers: [{ server: { name: 'p', title: 'pdfops', description: 'read pdf files', repository: { url: `${base}/x/pdfops` } } }] }));
    if (req.url === '/plugins.json') return void res.end(JSON.stringify({ plugins: [] }));
    if (req.url?.startsWith('/users/')) return void res.end('[]');
    res.setHeader('Content-Type', 'text/plain'); res.end('A tool that reads PDF files.');
  });
  await new Promise<void>((r) => lists.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(lists.address() as AddressInfo).port}`;
  stub = await openAiStub({ ps: [{ name: 'stub-model', size_vram: 1e9 }], reply: (b) => (b.includes('how well it serves a need') ? '1 | 9 | N1 | reads PDFs' : '{"kind":"connector","reaches":"files","cost":"free"}') });
  await srv.start({ NEXUSHUB_RUNS_DIR: path.join(dir, 'runs'), LOCAL_BRAIN_PROVIDER: 'ollama-macbook', LOCAL_BRAIN_MODEL: 'stub-model', NEXUSHUB_SCOUT_REGISTRY_URL: base, NEXUSHUB_SCOUT_PLUGINS_URL: `${base}/plugins.json`, NEXUSHUB_SCOUT_GITHUB_URL: base });
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: stub.origin })).status, 200);
});
after(async () => { await srv.stop(); stub.close(); lists.close(); });
const scout = async () => (await call(srv.base, 'GET', `${T}/scout`)).body;
const runIt = async () => { assert.equal((await call(srv.base, 'POST', `${T}/scout/run`)).status, 202); for (let k = 0; k < 100 && (await scout()).running; k++) await sleep(100); };
const chat = async (id: string) => (await call(srv.base, 'GET', `/api/v1/workspace/chats/${id}`)).body.chat;
const homeItem = async () => (await call(srv.base, 'GET', '/api/v1/needs')).body.items.find((x: { key: string }) => x.key === 'scout_chat');

test('only a project that stays inside: no scouting chat is made', async () => {
  await call(srv.base, 'POST', '/api/v1/workspace/projects', { name: 'Inside', goal: 'read pdf files for the vault', folder: dir, rules: [], team: [], staysInside: true });
  await runIt();
  assert.equal((await scout()).chat, null);
  assert.equal(await homeItem(), undefined);
});

test('after a run: a scouting chat with Claude waits on Home, its prompt built, nothing sent; Skip this week', async () => {
  await call(srv.base, 'POST', `${T}/scout/wish`, { text: 'read PDF files' });
  const s0 = await scout();
  assert.deepEqual(s0.seats, ['cloud:claude'], 'Claude by default');
  await runIt();
  const s = await scout(), c = await chat(s.chat.id);
  assert.equal(c.scout, true);
  assert.deepEqual(c.slots.map((x: { key: string; model: string }) => [x.key, x.model]), [['cloud:claude', 'opus']]);
  assert.match(c.entries[0].q, /read PDF files/);
  assert.ok(!/read pdf files for the vault/.test(c.entries[0].q), 'the stay-inside project is not in it');
  for (let k = 0; k < 40 && !(await chat(s.chat.id)).entries[0].answers[0].prompt; k++) await sleep(100);
  const a = (await chat(s.chat.id)).entries[0].answers[0];
  assert.ok(a.prompt, 'its prompt is ready to read');
  assert.deepEqual([a.state, !!a.approved, !!a.sentAt], ['paste', false, false], 'Claude waits for ▶ Send');
  const items = (await call(srv.base, 'GET', '/api/v1/needs')).body.items;
  assert.ok(!items.some((x: { chatId?: string; stops: boolean }) => x.chatId === s.chat.id && x.stops), 'never a stopping item');
  const item = await homeItem();
  assert.deepEqual([item.stops, item.link], [false, `/chats/c/${s.chat.id}`]);
  assert.equal((await call(srv.base, 'POST', `${T}/scout/chat/skip`)).status, 200);
  assert.equal(await homeItem(), undefined, 'skipped: off Home');
  // next week's run makes a new one; once you press ▶ Send it leaves Home too
  await runIt();
  const next = (await scout()).chat;
  assert.notEqual(next.id, s.chat.id);
  assert.ok(await homeItem());
  await call(srv.base, 'POST', `/api/v1/workspace/chats/${next.id}/entries/0/answers/0/send`);
  assert.equal(await homeItem(), undefined, 'sent: off Home');
});

test('who it asks: Claude, Qwen, Antigravity, never Kimi or none; a Deep look opens a chat with them', async () => {
  for (const seats of [[], ['cloud:kimi'], ['cloud:claude', 'local:x'], 'cloud:claude']) assert.equal((await call(srv.base, 'PUT', `${T}/scout/seats`, { seats })).status, 400, JSON.stringify(seats));
  assert.deepEqual((await call(srv.base, 'PUT', `${T}/scout/seats`, { seats: ['cloud:claude', 'cloud:alibaba', 'cloud:claude'] })).body.seats, ['cloud:claude', 'cloud:alibaba']);
  for (const say of ['', 'x'.repeat(601)]) assert.equal((await call(srv.base, 'POST', `${T}/scout/deep`, { say })).status, 400);
  const r = await call(srv.base, 'POST', `${T}/scout/deep`, { say: '  a connector   for my calendar ' });
  assert.equal(r.status, 201);
  const c = await chat(r.body.chatId);
  assert.deepEqual([c.title, c.mode, c.scout, c.slots.map((x: { key: string }) => x.key)], ['Deep look: a connector for my calendar', 'all', true, ['cloud:claude', 'cloud:alibaba']]);
  assert.match(c.slots[1].model, /^token-plan\//);
  assert.match(c.entries[0].q, /^I'm looking for add-ons .*: a connector for my calendar/);
  for (let k = 0; k < 40 && !(await chat(r.body.chatId)).entries[0].answers.every((a: { prompt: string | null }) => a.prompt); k++) await sleep(100);
  const as = (await chat(r.body.chatId)).entries[0].answers;
  assert.deepEqual(as.map((a: { state: string; sentAt?: string }) => [a.state, !!a.sentAt]), [['paste', false], ['paste', false]], 'Claude waits for ▶ Send, Qwen for your Enter');
});
