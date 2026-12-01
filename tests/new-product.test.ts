import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, openAiStub, sleep, testServer, type Stub, projectFolder } from './helpers.ts';
import { COLS, CORE, MODULES, packLayout, ROWS } from '../shared/productGrid.ts';
import { PRODUCT_LIST, productOf, setCustomProducts } from '../shared/products.ts';
import { LOCAL_ONLY_PRODUCTS } from '../shared/runPlan.ts';

// Product extras step 10 (owner-approved design 29 Nov, §6): making a product in five steps, or formalizing a project into
// one: checked before anything is written, served at once, undone for 10 minutes while nothing has used it. Stub models only.
const srv = testServer(3958);
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nx-np-'))), home = path.join(dir, 'ink-folder'), trash = path.join(dir, 'trash');
fs.mkdirSync(home);
const ENV = { NEXUSHUB_TRASH_DIR: trash };
let stub: Stub; const asked: string[] = [];
const P = '/api/v1/products', MODEL = { provider: '', model: '' }, OTHER = { provider: '', model: '' };
const use = (x: object = {}) => ({ slug: 'story_ideas', label: 'Story ideas from a theme', description: '', primary: MODEL, fallback: OTHER, deadlineSeconds: 60, ...x });
const ink = (x: object = {}) => ({ id: 'ink', name: 'Ink', what: 'Short stories', color: '#ff8fb1', locked: true, keepDays: 30, folder: home, useCases: [use()], modules: ['gal', 'req', 'rec'], toolbelt: 'pick', toolbeltItems: ['ad-abcd1234'], recipes: [], rules: ['Never use real people'], confirm: true, ...x });
const make = (x: object = {}) => call(srv.base, 'POST', P, ink(x));
const ids = async () => (await call(srv.base, 'GET', P)).body.products.map((p: { id: string }) => p.id) as string[];
const providers = async () => { for (const p of ['ollama-419c', 'ollama-macbook', 'lmstudio-macbook']) await call(srv.base, 'PUT', `/api/v1/providers/${p}`, { baseUrl: stub.origin, status: 'online', availableModels: ['poolside/laguna-s-2.1', 'qwen3.8:27b', 'ornith-1.5:35b'] }); };
before(async () => {
  stub = await openAiStub({ ps: ['poolside/laguna-s-2.1', 'qwen3.8:27b', 'ornith-1.5:35b'].map((name) => ({ name, size_vram: 1e9 })), reply: (b) => { asked.push(b); return 'an idea'; } });
  await srv.start(ENV); await providers();
  const o = (await call(srv.base, 'GET', `${P}/new/options`)).body;
  Object.assign(MODEL, { provider: o.models[0].provider, model: o.models[0].model }); const b = o.models.find((m: { model: string }) => m.model !== MODEL.model); Object.assign(OTHER, { provider: b.provider, model: b.model });
  assert.ok(!JSON.stringify(o.models).match(/koinon|30b-a3b|kimi|laya/i), 'only local models NexusHub serves, never YUGA’s');
});
after(async () => { await srv.stop(); stub.close(); });

test('everything is checked first; a refused product leaves nothing', async () => {
  const bad: Array<[object, RegExp]> = [[{ name: '' }, /name/], [{ id: 'In k' }, /short name/], [{ id: 'nexushub' }, /in use/], [{ id: 'manifold' }, /in use/], [{ id: 'seat' }, /in use/], [{ id: 'sideshow' }, /in use/], [{ name: 'CineForge' }, /already a product/], [{ name: 'Manifold Two' }, /reads as Manifold/], [{ id: 'ashbound2' }, /reads as Ashbound/],
    [{ name: 'Yuga Arts' }, /YUGA/], [{ id: 'yugax' }, /YUGA/], [{ what: '' }, /one line/], [{ color: 'red' }, /colour/], [{ keepDays: 5 }, /kept/], [{ locked: 'yes' }, /stays inside/], [{ rules: Array(21).fill('r') }, /rules/], [{ useCases: Array.from({ length: 11 }, (_, i) => use({ slug: `u_${i}` })) }, /At most 10/],
    [{ useCases: [use({ slug: 'Bad Slug' })] }, /short name/], [{ useCases: [use(), use()] }, /twice/], [{ useCases: [use({ label: 'For Greyspace' })] }, /reads as Greyspace/], [{ useCases: [use({ label: 'yuga' })] }, /YUGA/], [{ useCases: [use({ deadlineSeconds: 5 })] }, /time limit/], [{ useCases: [use({ primary: { provider: 'kimi-cloud', model: 'kimi-code/k3' } })] }, /from the list/],
    [{ useCases: [use({ primary: { provider: 'ollama-419c', model: 'qwen3-koinon-t1' } })] }, /from the list/], [{ useCases: [use({ fallback: MODEL })] }, /another one/], [{ folder: '/nope/x' }, /no such folder/i], [{ folder: process.cwd() }, /NexusHub itself/], [{ toolbeltItems: ['x'] }, /ids/], [{ recipes: ['nope'] }, /recipe/], [{ fromProject: 'nope' }, /No such project/], [{ confirm: false }, /Confirm/]];
  for (const [x, why] of bad) { const r = await make(x); assert.ok(r.status >= 400, `${JSON.stringify(x).slice(0, 80)} ${r.status}`); assert.match(r.body.error, why, JSON.stringify(x).slice(0, 80)); }
  assert.deepEqual(await ids(), ['manifold', 'ashbound', 'greyspace', 'cineforge', 'sideshow']);
  assert.equal(fs.existsSync(`${srv.db}.products.json`), false, 'nothing was written');
});

let key = '';
const ask = async (service: string, prompt: string, k = key) => { const r = await fetch(`${srv.base}/v1/services/${service}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': k }, body: JSON.stringify({ input: { prompt } }) }); return { status: r.status, body: await r.json() }; };
test('made: on the list, with its page, toolbelt, folder and use case, which answers at once and stays local', async () => {
  const r = await make();
  assert.equal(r.status, 201, r.text);
  const p = (await call(srv.base, 'GET', P)).body.products.at(-1);
  assert.deepEqual([p.id, p.custom, p.locked, p.pausable, p.settings.toolbelt, p.settings.toolbeltItems, p.settings.folder, p.rules], ['ink', true, true, true, 'pick', ['ad-abcd1234'], home, ['Never use real people']]);
  const lay = (await call(srv.base, 'GET', `${P}/layouts`)).body.layouts.ink;
  assert.deepEqual(lay.tiles.map((t: { m: string }) => t.m), ['over', 'uses', 'health', 'proj', 'rules', 'hist', 'req', 'gal', 'rec']);
  assert.equal((await call(srv.base, 'PUT', `${P}/ink/layout`, { tiles: lay.tiles })).status, 200, 'it fits the grid and can be edited');
  key = (await call(srv.base, 'POST', '/api/v1/services/ink.story_ideas/keys', { caller: 'ink-app' })).body.apiKey;
  const a = await ask('ink.story_ideas', 'A theme');
  assert.deepEqual([a.status, a.body.result?.text, a.body.provenance?.model], [200, 'an idea', MODEL.model], JSON.stringify(a.body));
  assert.equal((await call(srv.base, 'GET', `${P}/ink/gallery`)).body.answers.length, 1, 'kept 30 days, so its Gallery has it, though it stays inside');
  assert.equal((await fetch(`${srv.base}/v1/products/ink/requests`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key }, body: JSON.stringify({ what: 'More genres' }) })).status, 201, 'its ask address');
  assert.equal((await ask('manifold.supervisor', 'x')).status, 401, 'its key opens nothing else');
  const step = (await call(srv.base, 'GET', `${P}/ink/pipeline`)).body.steps.find((s: { useCase?: string }) => s.useCase === 'ink.story_ideas');
  assert.equal(step.today.calls, 1);
  const h = (await call(srv.base, 'GET', `${P}/ink/history`)).body;
  assert.ok(h.decisions.some((d: { what: string }) => d.what === 'Product made: 1 use case, stays inside NexusHub'));
  const pr = await call(srv.base, 'POST', '/api/v1/deployments/ink.story_ideas/promote', { provider: 'kimi-cloud', model: 'kimi-code/k3' });
  assert.equal(pr.status, 400, 'never a cloud model');
  assert.equal((await make()).status, 400, 'once');
  assert.equal((await make({ id: 'other', name: 'ink' })).status, 400);
});

test('its projects: local only, and their own rules stay their own', async () => {
  const W = '/api/v1/workspace', cloud = { role: 'AI', key: 'cloud:claude', label: 'Claude', kind: 'cloud', model: 'opus' };
  assert.equal((await call(srv.base, 'POST', `${W}/projects`, { name: 'N', goal: 'g', folder: projectFolder(), product: 'Ink', team: [cloud] })).status, 400, 'stays inside');
  const p = (await call(srv.base, 'POST', `${W}/projects`, { name: 'Novel', goal: 'g', folder: projectFolder(), product: 'Ink', rules: ['Own rule'] })).body.project;
  assert.equal((await call(srv.base, 'PATCH', `${W}/projects/${p.id}`, { staysInside: false })).status, 400);
  assert.deepEqual((await call(srv.base, 'GET', W)).body.projects.find((x: { id: string }) => x.id === p.id).rules, ['Own rule'], 'the project’s own rules are its own');
});

test('another use case later; built-in products keep theirs; a restart keeps everything', async () => {
  const add = (id: string, x: object) => call(srv.base, 'POST', `${P}/${id}/usecases`, use(x));
  assert.equal((await add('ink', {})).status, 400, 'there already');
  assert.equal((await add('ink', { slug: 'titles', label: 'Titles', fallback: null })).status, 201);
  assert.equal((await add('cineforge', { slug: 'x_y', label: 'X' })).status, 409);
  assert.equal((await add('nope', { slug: 'x_y', label: 'X' })).status, 404);
  await srv.stop(); await srv.start(ENV); await providers();
  assert.equal((await ids()).at(-1), 'ink');
  { const g = await ask('ink.story_ideas', 'again'); assert.equal(g.status, 200, JSON.stringify(g.body)); }
  const k2 = (await call(srv.base, 'POST', '/api/v1/services/ink.titles/keys', { caller: 'ink-app' })).body.apiKey;
  assert.equal((await ask('ink.titles', 't', k2)).body.result.text, 'an idea');
  assert.equal((await call(srv.base, 'POST', `${P}/ink/pause`)).status, 200);
  assert.equal((await add('ink', { slug: 'more_x', label: 'More' })).status, 409, 'paused is read-only');
  await call(srv.base, 'POST', `${P}/ink/resume`);
  assert.match((await call(srv.base, 'POST', `${P}/ink/undo-create`, { confirm: true })).body.error, /answered calls already/);
  assert.equal((await call(srv.base, 'POST', `${P}/cineforge/undo-create`, { confirm: true })).status, 404, 'a built-in product is never removed');
});

test('Formalize: the project with its chats becomes the first project; what it brings; undo puts everything back', async () => {
  const W = '/api/v1/workspace', local = { role: 'AI', key: `local:${MODEL.provider}/${MODEL.model}`, label: 'L', kind: 'local' };
  const rec = (await call(srv.base, 'POST', '/api/v1/recipes', { title: 'Loose recipe', stages: [{ id: 's', kind: 'ai', name: 'S', ai: 'qwen3.8:27b', role: 'S', gets: 'q', handsOn: 'a', tools: [], timeLimitMin: 10, x: 0, y: 0 }], links: [], chatView: { turn: 'one answer', view: 'Stages', result: 'the answer', terminal: 'none' } })).body.recipe;
  const p = (await call(srv.base, 'POST', `${W}/projects`, { name: 'Haiku club', goal: 'Daily haiku', folder: home, rules: ['5-7-5'], team: [local], toolbelt: 'pick', toolbeltItems: ['ad-zzzz9999'] })).body.project;
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: 'c', mode: 'single', projectId: p.id, slots: [local] })).body.chat;
  const o = (await call(srv.base, 'GET', `${P}/new/options?project=${p.id}`)).body;
  assert.deepEqual([o.project.name, o.project.goal, o.project.chats, o.project.rules, o.project.toolbeltItems, o.project.model?.model], ['Haiku club', 'Daily haiku', 1, ['5-7-5'], ['ad-zzzz9999'], MODEL.model]);
  assert.ok(o.recipes.some((r: { id: string }) => r.id === rec.id));
  const x = { id: 'haiku', name: 'Haiku', fromProject: p.id, recipes: [rec.id], useCases: [use({ slug: 'poem', label: 'A poem' })] };
  assert.equal((await make(x)).status, 201);
  const proj = async () => (await call(srv.base, 'GET', W)).body.projects.find((y: { id: string }) => y.id === p.id);
  assert.equal((await proj()).product, 'Haiku');
  assert.equal((await call(srv.base, 'GET', W)).body.chats.find((y: { id: string }) => y.id === c.id).projectId, p.id, 'its chats come along');
  assert.match((await make({ ...x, id: 'haikutwo', name: 'Haiku Two', recipes: [] })).body.error, /already inside Haiku/);
  assert.match((await make({ id: 'third', name: 'Third', recipes: [rec.id], useCases: [] })).body.error, /another product/);
  const k = (await call(srv.base, 'POST', '/api/v1/services/haiku.poem/keys', { caller: 'h' })).body.apiKey;
  assert.deepEqual([(await call(srv.base, 'GET', `${P}/haiku/undo-create`)).body.why], [null]);
  assert.match((await call(srv.base, 'POST', `${P}/haiku/undo-create`, {})).body.error, /1 key would stop working/);
  const u = await call(srv.base, 'POST', `${P}/haiku/undo-create`, { confirm: true });
  assert.deepEqual([u.status, u.body.keysRevoked], [200, 1], u.text);
  assert.equal((await proj()).product, null);
  assert.deepEqual([(await ids()).includes('haiku'), (await ask('haiku.poem', 'x', k)).status], [false, 404]);
  assert.equal((await call(srv.base, 'GET', '/api/v1/deployments')).body.deployments['haiku.poem'], undefined);
  assert.ok(fs.readdirSync(trash).some((f) => f.startsWith('product-haiku-')), 'a copy in the Trash');
  assert.equal((await make({ ...x, locked: false })).status, 201, 'the name, the recipe and the project are free again');
  // A turn whose prompt is built at once (the owner's own tool): it carries the product's rules, then the project's own.
  const t = (await call(srv.base, 'POST', `${W}/chats`, { title: 't', mode: 'single', projectId: p.id, slots: [{ role: 'AI', key: 'cloud:alibaba', label: 'Qwen', kind: 'cloud' }] })).body.chat;
  await call(srv.base, 'POST', `${W}/chats/${t.id}/entries`, { q: 'Write one' }); await call(srv.base, 'POST', `${W}/chats/${t.id}/run`, { n: 0 });
  let sent = ''; for (let i = 0; i < 40 && !sent; i++) { await sleep(50); sent = (await call(srv.base, 'GET', `${W}/chats/${t.id}`)).body.chat.entries[0].answers[0].prompt ?? ''; }
  assert.match(sent, /rules: Never use real people; 5-7-5/);
  const cloud = (await call(srv.base, 'POST', `${W}/projects`, { name: 'Cloudy', goal: 'g', folder: projectFolder(), team: [{ role: 'AI', key: 'cloud:claude', label: 'Claude', kind: 'cloud', model: 'opus' }] })).body.project;
  assert.match((await make({ id: 'cloudy', name: 'Cloudy', fromProject: cloud.id, useCases: [] })).body.error, /uses cloud AIs/);
  assert.equal((await make({ id: 'cloudy', name: 'Cloudy', fromProject: cloud.id, locked: false, useCases: [] })).status, 201);
  await call(srv.base, 'POST', `${W}/projects`, { name: 'Second', goal: 'g', folder: projectFolder(), product: 'Cloudy' });
  assert.match((await call(srv.base, 'POST', `${P}/cloudy/undo-create`, { confirm: true })).body.error, /another project/);
});

test('after 10 minutes it stays', async () => {
  const f = `${srv.db}.products.json`, s = JSON.parse(fs.readFileSync(f, 'utf8'));
  s.products.find((p: { id: string }) => p.id === 'haiku').createdAt = new Date(Date.now() - 11 * 60_000).toISOString(); fs.writeFileSync(f, JSON.stringify(s));
  assert.equal((await call(srv.base, 'GET', `${P}/haiku/undo-create`)).body.until, null);
  assert.match((await call(srv.base, 'POST', `${P}/haiku/undo-create`, { confirm: true })).body.error, /10 minutes ago/);
});

test('keeps nothing when told to', async () => {
  assert.equal((await make({ id: 'quiet', name: 'Quiet', keepDays: 0, locked: false })).status, 201);
  const k = (await call(srv.base, 'POST', '/api/v1/services/quiet.story_ideas/keys', { caller: 'q' })).body.apiKey;
  { const g = await ask('quiet.story_ideas', 'QUIET-WORDS', k); assert.equal(g.status, 200, JSON.stringify(g.body)); }
  assert.equal((await call(srv.base, 'GET', `${P}/quiet/gallery`)).body.answers.length, 0);
});

test('any picked boxes fill the grid exactly', () => {
  for (const n of [0, 1, 2, 3, 5, 8]) {
    const t = packLayout(MODULES.filter((m) => !CORE.includes(m)).slice(0, n)), cells = new Set(t.flatMap((x) => Array.from({ length: x.w * x.h }, (_, i) => `${x.x + (i % x.w)},${x.y + Math.floor(i / x.w)}`)));
    assert.deepEqual([t.length, cells.size, t.reduce((a, x) => a + x.w * x.h, 0)], [CORE.length + n, COLS * ROWS, COLS * ROWS], `${n}: no gap, no overlap`);
    assert.ok(t.every((x) => x.x + x.w <= COLS && x.y + x.h <= ROWS));
  }
});

test('the one list: made products after the five built in, found by short name only, gone when taken out', () => {
  const five = PRODUCT_LIST.map((p) => p.id);
  setCustomProducts([{ id: 'ink', name: 'Ink', what: 'w', color: '#ffffff', locked: true }]);
  assert.deepEqual(PRODUCT_LIST.map((p) => p.id), [...five, 'ink']);
  assert.equal(productOf('Ink')?.id, 'ink');
  assert.ok(LOCAL_ONLY_PRODUCTS.includes('Manifold') && LOCAL_ONLY_PRODUCTS.includes('Ink'));
  assert.deepEqual([PRODUCT_LIST.at(-1)!.match.test('ink.story'), PRODUCT_LIST.at(-1)!.match.test('a drink of ink')], [true, false]);
  setCustomProducts([]);
  assert.deepEqual([PRODUCT_LIST.map((p) => p.id), LOCAL_ONLY_PRODUCTS], [five, ['Manifold']]);
});
