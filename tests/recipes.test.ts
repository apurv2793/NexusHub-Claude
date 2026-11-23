import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';

// Studio v2 › Recipe studio (owner, 19 Nov): drafts with versions, ✓ Check (guardrails, loops need max rounds),
// Publish only after a clean check and a ★, "needs re-check" when a model a recipe uses changes, Retire to Trash.
const srv = testServer(3970);
// The real registry has no paid (cloud) model since the Alibaba trial was removed (owner, 20 Nov): this copy adds one,
// a candidate on a cloud provider, so the "paid API" check has something to flag.
before(() => {
  const reg = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'config/model-registry.json'), 'utf8'));
  reg.models['paid-stub'] = { label: 'Paid stub', status: 'candidate' };
  reg.deployments['seat.qwen'].candidates = [{ provider: 'kimi-cloud', model: 'paid-stub', stage: 'candidate' }];
  fs.writeFileSync(`${srv.db}.registry.json`, JSON.stringify(reg));
  return srv.start({ NEXUSHUB_MODEL_REGISTRY: `${srv.db}.registry.json` });
});
after(() => srv.stop());

const stage = (id: string, o: Record<string, unknown> = {}) => ({ id, kind: 'ai', name: id, ai: 'gemma4:31b', role: 'writes', gets: 'question', handsOn: 'plan', tools: [], timeLimitMin: 10, x: 0, y: 0, ...o });
const good = {
  title: 'Seed plan review',
  stages: [stage('a'), stage('b', { kind: 'you', ai: 'you', role: 'judge', tools: null })],
  links: [{ from: 'a', to: 'b', kind: 'hands on' }],
  chatView: { turn: 'one stage = one block', view: 'Stages', result: 'the Decide card', terminal: 'none' },
};

test('recipes: old templates are listed as recipes; YUGA models are never offered', async () => {
  const r = await call(srv.base, 'GET', '/api/v1/recipes');
  assert.ok(r.body.recipes.length > 0);
  assert.ok(r.body.recipes.every((x: { label: string }) => /^v\d/.test(x.label)));
  assert.ok(!r.body.ais.some((a: { key: string }) => /koinon/i.test(a.key)));
  assert.ok(r.body.ais.some((a: { key: string; kind: string }) => a.key === 'paid-stub' && a.kind === 'paid'));
});

test('recipes: save draft makes a version; a loop without max rounds is refused', async () => {
  const c = await call(srv.base, 'POST', '/api/v1/recipes', good);
  assert.equal(c.status, 201);
  assert.equal(c.body.recipe.draft, 1);
  const id = c.body.recipe.id;
  const s = await call(srv.base, 'PUT', `/api/v1/recipes/${id}`, { title: 'Seed plan review 2' });
  assert.equal(s.body.recipe.draft, 2);
  assert.equal(s.body.recipe.versions.length, 2);
  const loop = await call(srv.base, 'PUT', `/api/v1/recipes/${id}`, { links: [...good.links, { from: 'b', to: 'a', kind: 'send back' }] });
  assert.equal(loop.status, 400);
});

test('recipes: check flags missing tools, paid APIs and the chat view; guardrail lines are always there', async () => {
  const bad = { ...good, stages: [stage('a', { tools: null, ai: 'paid-stub' }), good.stages[1]], chatView: { turn: '', view: '', result: '', terminal: '' } };
  const lines = (await call(srv.base, 'POST', '/api/v1/recipes/check', bad)).body.lines as Array<{ s: string; t: string; fix?: object }>;
  assert.ok(lines.some((l) => l.s === 'n' && /no tools set/.test(l.t) && l.fix));
  assert.ok(lines.some((l) => l.s === 'n' && /paid API/.test(l.t)));
  assert.ok(lines.some((l) => l.s === 'n' && /Chat view/.test(l.t)));
  const ok = (await call(srv.base, 'POST', '/api/v1/recipes/check', good)).body.lines as Array<{ s: string; t: string }>;
  assert.ok(!ok.some((l) => l.s === 'n'));
  assert.ok(ok.some((l) => /Guardrails/.test(l.t)));
});

test('recipes: publish needs a clean check and a ★; then a model change flags it for re-check', async () => {
  const id = (await call(srv.base, 'POST', '/api/v1/recipes', good)).body.recipe.id;
  assert.equal((await call(srv.base, 'POST', `/api/v1/recipes/${id}/publish`)).status, 409, 'no ★ yet');
  assert.equal((await call(srv.base, 'POST', `/api/v1/recipes/${id}/rating`, { rating: 'good' })).status, 200);
  const p = await call(srv.base, 'POST', `/api/v1/recipes/${id}/publish`);
  assert.equal(p.status, 200);
  assert.equal(p.body.recipe.status, 'published');
  assert.equal(p.body.recipe.published, 1);
  const flag = async () => (await call(srv.base, 'GET', '/api/v1/recipes')).body.recipes.find((x: { id: string }) => x.id === id);
  assert.equal((await flag()).needsRecheck, false);
  assert.equal((await flag()).label, 'v1 · published');
  // Gemma now served from another machine: recipes that use it need Check and Test again.
  fs.writeFileSync(`${srv.db}.deployment-overrides.json`, JSON.stringify({ 'seat.laguna': { primary: { provider: 'lmstudio-macbook', model: 'poolside/laguna-s-2.1' }, fallbacks: [{ provider: 'ollama-macbook', model: 'gemma4:31b' }], stage: 'live' } }));
  assert.equal((await flag()).needsRecheck, true);
  fs.rmSync(`${srv.db}.deployment-overrides.json`);
});

test('recipes: retire puts a copy in the Trash and takes it off the list; built-ins stay', async () => {
  const id = (await call(srv.base, 'POST', '/api/v1/recipes', good)).body.recipe.id;
  assert.equal((await call(srv.base, 'POST', `/api/v1/recipes/${id}/retire`)).status, 200);
  assert.ok(fs.readdirSync(`${srv.db}.trash`).some((f) => f.includes(id)));
  assert.ok(!(await call(srv.base, 'GET', '/api/v1/recipes')).body.recipes.some((x: { id: string }) => x.id === id));
  const built = (await call(srv.base, 'GET', '/api/v1/recipes')).body.recipes.find((x: { builtIn: boolean }) => x.builtIn);
  assert.equal((await call(srv.base, 'POST', `/api/v1/recipes/${built.id}/retire`)).status, 403);
});
