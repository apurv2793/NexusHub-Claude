import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, openAiStub, testServer, type Stub, projectFolder } from './helpers.ts';

// Product extras step 8 (owner-approved design 29 Nov, §5): requests a product sends (its own key), NexusHub notices
// (call log) or you write; Accept picks where the work goes; nothing starts by itself. Stub models only.
const srv = testServer(3954);
let stub: Stub;
const P = '/api/v1/products', R = (id: string) => `${P}/${id}/requests`;
before(async () => {
  stub = await openAiStub({ ps: [{ name: 'poolside/laguna-s-2.1', size_vram: 1e9 }], reply: () => 'ok' });
  await srv.start();
  for (const p of ['ollama-419c', 'ollama-macbook', 'lmstudio-macbook']) await call(srv.base, 'PUT', `/api/v1/providers/${p}`, { baseUrl: stub.origin });
});
after(async () => { await srv.stop(); stub.close(); });
type Req = { id: string; source: string; what: string; status: string; from: string | null; byWhen: string | null; progress: string | null; note: string | null; key?: string };
const list = async (id: string) => (await call(srv.base, 'GET', R(id))).body.requests as Req[];
const keyFor = async (service: string, caller: string) => (await call(srv.base, 'POST', `/api/v1/services/${service}/keys`, { caller })).body.apiKey as string;
const send = (id: string, key: string, body: unknown) => fetch(`${srv.base}/v1/products/${id}/requests`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key }, body: JSON.stringify(body) });
const need = async (id: string) => (await call(srv.base, 'GET', '/api/v1/needs')).body.items.find((x: { key: string }) => x.key === `requests:${id}`);
const what = async (id: string) => (await call(srv.base, 'GET', `${P}/${id}/history`)).body.decisions.map((d: { what: string }) => d.what) as string[];
let cine = '';

test('a product asks with its own key; checked; shown once; Home says so', async () => {
  cine = await keyFor('nexushub.screenplay', 'cineforge-app');
  assert.equal((await send('cineforge', 'nope', { what: 'x' })).status, 401);
  assert.equal((await send('cineforge', await keyFor('manifold.supervisor', 'manifold'), { what: 'x' })).status, 401, 'another product\'s key');
  for (const bad of [{}, { what: ' ' }, { what: 'x'.repeat(4001) }, { what: 'x', byWhen: 'soon' }, { what: 'x', byWhen: '2026-13-45' }]) assert.equal((await send('cineforge', cine, bad)).status, 400, JSON.stringify(bad).slice(0, 60));
  assert.equal((await send('greyspace', await keyFor('greyspace.unity_code', 'gs'), { what: 'x' })).status, 409, 'paused');
  const a = await send('cineforge', cine, { what: 'Faster storyboards', byWhen: '2026-12-15', from: 'someone else' });
  assert.equal(a.status, 201);
  const b = await (await send('cineforge', cine, { what: 'Faster storyboards', byWhen: '2026-12-15' })).json();
  assert.equal(b.id, (await a.json()).id, 'sent twice: one request');
  const rs = await list('cineforge');
  assert.deepEqual(rs.map((r) => [r.source, r.what, r.status, r.from, r.byWhen]), [['sent', 'Faster storyboards', 'new', 'cineforge-app', '2026-12-15']], 'who sent it is the key\'s caller, not what it claims');
  const n = await need('cineforge');
  assert.match(n.title, /CineForge: 1 request waits for your answer/);
  assert.equal(n.why, '1 sent by CineForge');
  assert.equal(n.stops, false);
});

test('written here; later, decline, reopen; wrong steps are refused', async () => {
  assert.equal((await call(srv.base, 'POST', R('cineforge'), { what: '' })).status, 400);
  assert.equal((await call(srv.base, 'POST', R('greyspace'), { what: 'x' })).status, 409, 'paused is read-only');
  const r = (await call(srv.base, 'POST', R('cineforge'), { what: 'A poster exporter', byWhen: '2026-12-20', from: 'session 4' })).body.request as Req;
  assert.deepEqual([r.source, r.from, r.status], ['written', 'session 4', 'new']);
  const act = async (a: string, b: unknown = {}) => (await call(srv.base, 'POST', `${R('cineforge')}/${r.id}/${a}`, b)).status;
  assert.equal(await act('done'), 409, 'not accepted yet');
  assert.equal(await act('later'), 200);
  assert.match((await need('cineforge')).title, /1 request/, 'put off: not counted');
  assert.equal(await act('decline'), 200);
  assert.equal(await act('accept', { route: 'session' }), 409, 'declined');
  assert.equal(await act('reopen'), 200);
  assert.equal(await act('accept', {}), 400, 'where does it go?');
  assert.equal(await act('accept', { route: 'elsewhere' }), 400);
  assert.equal(await act('nonsense'), 404);
  assert.equal((await call(srv.base, 'POST', `${R('ashbound')}/${r.id}/later`)).status, 404, 'another product\'s');
  assert.deepEqual((await what('cineforge')).filter((w) => /poster/.test(w)), ['Request reopened: A poster exporter', 'Request declined: A poster exporter']);
});

test('Accept · the session: a note to copy; given; done', async () => {
  const r = (await list('cineforge')).find((x) => x.what === 'A poster exporter')!, url = `${R('cineforge')}/${r.id}`;
  const a = (await call(srv.base, 'POST', `${url}/accept`, { route: 'session' })).body.request as Req;
  assert.match(a.note!, /^Request for CineForge \(from session 4\), accepted in NexusHub on \d{4}-\d\d-\d\d, wanted by 2026-12-20:\n\nA poster exporter/);
  assert.ok(a.note!.includes(`on ${new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 10)},`), 'the UAE date');
  assert.match(a.progress!, /note waits/);
  assert.equal((await call(srv.base, 'PUT', `${url}/route`, { chatId: 'x' })).status, 400, 'not the chat route');
  assert.equal((await call(srv.base, 'PUT', `${url}/route`, {})).body.request.progress, 'given to the session');
  assert.equal((await call(srv.base, 'POST', `${url}/done`)).body.request.status, 'done');
  assert.ok((await what('cineforge')).includes('Request accepted (hand to the product\'s session): A poster exporter'));
});

test('Accept · here: only in the product\'s own project; the chat is linked and its progress read', async () => {
  const proj = async (name: string, product: string | null) => (await call(srv.base, 'POST', '/api/v1/workspace/projects', { name, goal: 'g', folder: projectFolder(), product })).body.project;
  const mine = await proj('Boards', 'CineForge'), other = await proj('Engine', 'Ashbound');
  const r = (await list('cineforge')).find((x) => x.what === 'Faster storyboards')!, url = `${R('cineforge')}/${r.id}`;
  assert.equal((await call(srv.base, 'POST', `${url}/accept`, { route: 'here', projectId: other.id })).status, 400, 'another product\'s project');
  assert.equal((await call(srv.base, 'POST', `${url}/accept`, { route: 'here' })).status, 400);
  assert.equal((await call(srv.base, 'POST', `${url}/accept`, { route: 'here', projectId: mine.id })).body.request.progress, 'chat not started yet');
  const chat = async (projectId: string) => (await call(srv.base, 'POST', '/api/v1/workspace/chats', { title: 'c', mode: 'single', projectId, slots: [{ role: 'AI', key: 'local:lmstudio-macbook/poolside/laguna-s-2.1', label: 'Laguna', kind: 'local' }] })).body.chat;
  assert.equal((await call(srv.base, 'PUT', `${url}/route`, { chatId: (await chat(other.id)).id })).status, 400, 'a chat elsewhere');
  const c = await chat(mine.id);
  assert.equal((await call(srv.base, 'PUT', `${url}/route`, { chatId: c.id })).body.request.progress, 'chat open, nothing asked yet');
  await call(srv.base, 'POST', `/api/v1/workspace/chats/${c.id}/entries`, { q: 'Faster storyboards' });
  assert.match((await list('cineforge')).find((x) => x.id === r.id)!.progress!, /chat (running|answered)/);
});

test('Accept · planner: the job must exist; its progress is read from the planner', async () => {
  const rec = (await call(srv.base, 'POST', '/api/v1/recipes', { title: 'Nightly', stages: [{ id: 'd', kind: 'ai', name: 'Draft', ai: 'poolside/laguna-s-2.1', role: 'Draft', gets: 'q', handsOn: 'a', tools: [], timeLimitMin: 10, x: 0, y: 0 }], links: [], chatView: { turn: 'one answer', view: 'Stages', result: 'the answer', terminal: 'none' } })).body.recipe;
  await call(srv.base, 'POST', `/api/v1/recipes/${rec.id}/rating`, { rating: 'good' });
  await call(srv.base, 'POST', `/api/v1/recipes/${rec.id}/publish`);
  const r = (await call(srv.base, 'POST', R('ashbound'), { what: 'Review the parser tonight' })).body.request as Req, url = `${R('ashbound')}/${r.id}`;
  assert.equal((await call(srv.base, 'POST', `${url}/accept`, { route: 'planner', jobId: 'job-nope' })).status, 400);
  const job = (await call(srv.base, 'POST', '/api/v1/planner/jobs', { kind: 'recipe', name: 'Ashbound: review', recipe: { recipeId: rec.id, question: r.what } })).body.job;
  assert.equal((await call(srv.base, 'POST', `${url}/accept`, { route: 'planner', jobId: job.id })).body.request.progress, 'planner job waits for its time (or your OK)');
  assert.equal((await call(srv.base, 'GET', '/api/v1/planner')).body.jobs.find((j: { id: string }) => j.id === job.id).approved, false, 'accepting a request approves no plan');
  await call(srv.base, 'DELETE', `/api/v1/planner/jobs/${job.id}`);
  assert.equal((await list('ashbound'))[0].progress, 'its planner job is gone');
});

test('Manifold\'s own words stay out of History', async () => {
  const r = (await call(srv.base, 'POST', R('manifold'), { what: 'MANIFOLD-WORDS' })).body.request as Req;
  await call(srv.base, 'POST', `${R('manifold')}/${r.id}/decline`);
  const h = await call(srv.base, 'GET', `${P}/manifold/history`);
  assert.ok(h.body.decisions.some((d: { what: string }) => d.what === 'Request declined'));
  assert.equal(h.text.includes('MANIFOLD-WORDS'), false);
});

test('noticed: an unknown use case, with a valid key only; dismissed = never again', async () => {
  const ask = (service: string, key: string) => fetch(`${srv.base}/v1/services/${service}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key }, body: JSON.stringify({ input: { prompt: 'x' } }) });
  assert.equal((await ask('nexushub.storyboard', 'guess')).status, 404);
  assert.equal((await list('cineforge')).some((r) => r.source === 'noticed'), false, 'a stranger\'s guess is not noticed');
  for (let i = 0; i < 2; i++) assert.equal((await ask('nexushub.storyboard', cine)).status, 404);
  await ask('bad%20name%21', cine); await ask('yuga.x', cine);
  const n = (await list('cineforge')).filter((r) => r.source === 'noticed');
  assert.deepEqual(n.map((r) => r.what), ['cineforge-app calls "nexushub.storyboard", a use case NexusHub doesn\'t have.']);
  assert.equal((await call(srv.base, 'POST', `${R('cineforge')}/${n[0].id}/decline`)).status, 200);
  await ask('nexushub.storyboard', cine);
  assert.deepEqual((await list('cineforge')).filter((r) => r.source === 'noticed').map((r) => r.status), ['declined']);
  for (let i = 0; i < 30; i++) await ask(`nexushub.guess${i}`, cine);
  assert.equal((await list('cineforge')).filter((r) => r.source === 'noticed').length, 20, 'guessing names can\'t fill the list');
});

test('the list is limited: the product is told to wait', async () => {
  const key = await keyFor('sideshow.unity_code', 'side');
  for (let i = 0; i < 100; i++) assert.equal((await send('sideshow', key, { what: `ask ${i}` })).status, 201);
  const r = await send('sideshow', key, { what: 'one more' });
  assert.equal(r.status, 429);
  assert.match(JSON.stringify(await r.json()), /100 requests already wait/);
  assert.equal((await list('sideshow')).filter((x) => x.status === 'new').length, 100);
});

test('noticed from the call log: repeated errors and a big slowdown, measured', async () => {
  const dir = fs.mkdtempSync(path.join(path.dirname(srv.db), 'log-'));
  process.env.NEXUSHUB_DB = path.join(dir, 't.db'); process.env.NEXUSHUB_PRODUCT_REQUESTS_FILE = path.join(dir, 'r.json');
  process.env.NEXUSHUB_PRODUCT_HISTORY_FILE = path.join(dir, 'h.jsonl'); process.env.NEXUSHUB_TRASH_DIR = path.join(dir, 'trash'); process.env.NEXUSHUB_PRODUCT_STATE_FILE = path.join(dir, 's.json'); process.env.NEXUSHUB_PLANNER_FILE = path.join(dir, 'p.json');
  const { sweepNoticed, requestsOf, decide } = await import('../server/services/productRequests.ts');
  const now = Date.parse('2026-11-30T12:00:00Z'), H = 3600_000;
  const log = (rows: Array<[number, string, string, number, object?]>) => fs.writeFileSync(path.join(dir, 'service-timings.jsonl'), rows.map(([agoH, service, outcome, latencyMs, x]) => JSON.stringify({ at: new Date(now - agoH * H).toISOString(), service, model: 'm', caller: 'c', outcome, latencyMs, ...x })).join('\n'));
  const many = (n: number, agoH: number, s: string, o: string, ms: number, x?: object) => Array.from({ length: n }, (): [number, string, string, number, object?] => [agoH, s, o, ms, x]);
  const S = 'manifold.supervisor', A = 'ashbound.engine_code', found = (p: string) => requestsOf(p).map((r) => r.key!).sort();
  // Not enough: 4 errors; 1 in 6; queued lines and a recipe's failed try are not errors; a slow day with too few answers; slow but under 2 s more.
  log([...many(4, 2, S, 'error', 10), ...many(5, 2, A, 'error', 10), ...many(26, 2, A, 'ok', 10), ...many(9, 2, S, 'queued', 0), ...many(9, 2, S, 'error', 5, { attempt: true }), ...many(20, 48, S, 'ok', 100), ...many(4, 1, S, 'ok', 90_000), ...many(16, 1, S, 'ok', 100), ...many(25, 48, A, 'ok', 5)]);
  sweepNoticed(now);
  assert.deepEqual([found('manifold'), found('ashbound')], [[], []]);
  log([...many(5, 2, S, 'timeout', 10), ...many(6, 2, S, 'ok', 8000), ...many(20, 48, S, 'ok', 2000), ...many(50, 24 * 9, S, 'ok', 60_000), ...many(5, 1, 'greyspace.unity_code', 'error', 1), ...many(5, 1, 'yuga.x', 'error', 1)]);
  sweepNoticed(now);
  assert.deepEqual(found('manifold'), [`errors:${S}`, `slow:${S}`]);
  assert.deepEqual(found('greyspace'), [], 'paused');
  const by = (k: string) => requestsOf('manifold').find((r) => r.key === `${k}:${S}`)!;
  assert.match(by('errors').what, /5 of 11 calls were not answered in the last 24 hours \(45%\)/);
  assert.match(by('slow').what, /8\.0 s \(median of 6 in the last 24 hours\), up from 2\.0 s \(median of 20 in the 7 days before\)/);
  sweepNoticed(now);
  assert.equal(requestsOf('manifold').length, 2, 'not raised twice');
  decide('manifold', by('slow').id, 'decline');
  sweepNoticed(now);
  assert.equal(by('slow').status, 'declined');
  assert.equal(requestsOf('manifold').length, 2, 'dismissed: not raised again');
});
