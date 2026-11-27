import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';
import { PRODUCT_LIST, productOf } from '../shared/products.ts';

// Phase 9 (PR-1 A, PR-2 A, PR-3 B, owner 25 Nov): one product list. Manifold is locked to stay inside NexusHub;
// Greyspace is paused (read-only: its projects, runs and stale Unity exam kept; nothing new); Ashbound is new, with
// the Ashbound engine code exam. A model the owner keeps off a product's jobs (Inkling off Manifold) is refused there.
test('the product list', () => {
  assert.deepEqual(PRODUCT_LIST.map((p) => p.id), ['manifold', 'ashbound', 'greyspace', 'cineforge', 'sideshow']);
  assert.equal(productOf('Greyspace')?.pausedByDefault, true);
  assert.equal(productOf('manifold')?.locked, true);
  assert.equal(PRODUCT_LIST.filter((p) => p.locked).length, 1, 'only Manifold is locked (PR-2 A)');
  assert.deepEqual(productOf('ashbound')?.exams, ['ashbound.engine_code']);
});

const srv = testServer(3922);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-products-'));
const AT = '2026-11-01T00:00:00.000Z';
before(async () => {
  const gp = { id: 'gp', name: 'Old Unity work', goal: 'g', done: '', deadline: '', team: [], runType: 'single', machines: [], toolbelt: 'all', folder: '', rules: [], product: 'Greyspace', movedAt: null, createdAt: AT, updatedAt: AT };
  const gc = { id: 'gc', title: 'Unity question', mode: 'single', slots: [{ role: 'AI', key: 'local:ollama-macbook/x', label: 'X', kind: 'local' }], rounds: 1, judge: null, projectId: 'gp', movedAt: null, createdAt: AT, updatedAt: AT,
    entries: [{ q: 'Old question?', at: AT, answers: [{ seat: 's1', role: 'AI', round: 1, key: 'local:ollama-macbook/x', label: 'X', kind: 'local', state: 'done', prompt: 'P', text: 'old answer', by: 'model', ms: 1, machine: null, error: null, kept: false }], rating: 4 }] };
  fs.writeFileSync(path.join(dir, 'workspace.json'), JSON.stringify({ undo: null, projects: [gp], chats: [gc] }));
  await srv.start({ NEXUSHUB_WORKSPACE_FILE: path.join(dir, 'workspace.json'), NEXUSHUB_RUNS_DIR: path.join(dir, 'runs') });
});
after(() => srv.stop());
const W = '/api/v1/workspace';

test('products: Manifold locked, Greyspace paused with its exam stale, Ashbound with its exam', async () => {
  const ps = (await call(srv.base, 'GET', '/api/v1/products')).body.products;
  const by = (id: string) => ps.find((p: any) => p.id === id);
  assert.equal(by('manifold').locked, true);
  assert.equal(by('greyspace').paused, true);
  assert.deepEqual(by('greyspace').exams.map((e: any) => [e.useCase, !!e.stale]), [['greyspace.unity_code', true]]);
  assert.deepEqual(by('ashbound').exams.map((e: any) => [e.useCase, !!e.stale]), [['ashbound.engine_code', false]]);
  const run = await call(srv.base, 'POST', '/api/v1/exams/greyspace.unity_code/runs', { target: { kind: 'model', provider: 'ollama-macbook', model: 'x' } });
  assert.equal(run.status, 400);
  assert.match(run.body.error, /stale/i, 'a stale exam is not offered to run');
  assert.ok((await call(srv.base, 'GET', '/api/v1/exams')).body.exams.find((e: any) => e.useCase === 'greyspace.unity_code').stale);
});

test('a paused product is read-only: history intact, nothing new (server refuses), Resume opens it again', async () => {
  const old = await call(srv.base, 'GET', `${W}/chats/gc`);
  assert.equal(old.status, 200);
  assert.equal(old.body.chat.entries[0].answers[0].text, 'old answer', 'history intact');
  const refused = [
    await call(srv.base, 'POST', `${W}/projects`, { name: 'New', product: 'Greyspace' }),
    await call(srv.base, 'POST', `${W}/chats`, { title: 'n', mode: 'single', projectId: 'gp', slots: [{ role: 'AI', key: 'local:ollama-macbook/x', label: 'X', kind: 'local' }] }),
    await call(srv.base, 'POST', `${W}/chats/gc/entries`, { q: 'New question?' }),
    await call(srv.base, 'POST', `${W}/chats/gc/run`, { n: 0 }),
    await call(srv.base, 'PUT', `${W}/chats/gc/entries/0/rating`, { rating: 2 }),
  ];
  for (const r of refused) { assert.equal(r.status, 409, r.text); assert.match(r.body.error, /Greyspace is paused/); }
  const loose = (await call(srv.base, 'POST', `${W}/chats`, { title: 'loose', mode: 'single', slots: [{ role: 'AI', key: 'local:ollama-macbook/x', label: 'X', kind: 'local' }] })).body.chat.id;
  const move = await call(srv.base, 'POST', `${W}/move`, { kind: 'chat', id: loose, to: 'project', projectId: 'gp' });
  assert.equal(move.status, 409, 'nothing moves into a paused product');

  assert.equal((await call(srv.base, 'POST', '/api/v1/products/greyspace/resume')).status, 200);
  assert.equal((await call(srv.base, 'GET', '/api/v1/products')).body.products.find((p: any) => p.id === 'greyspace').paused, false);
  assert.equal((await call(srv.base, 'POST', `${W}/chats/gc/entries`, { q: 'Resumed?' })).status, 201);
  assert.equal((await call(srv.base, 'POST', '/api/v1/products/greyspace/pause')).status, 200);
  assert.equal((await call(srv.base, 'POST', '/api/v1/products/manifold/pause')).status, 400, 'only a product the owner chose can be paused');
});

test('a model kept off a product\'s jobs is refused there (Inkling off Manifold), exams still allowed', async () => {
  const p = await call(srv.base, 'POST', '/api/v1/deployments/manifold.supervisor_check/promote', { provider: 'ollama-macbook', model: 'inkling-2-mini', think: 'medium' });
  assert.equal(p.status, 400);
  assert.match(p.body.error, /keeps Inkling 2 Mini off manifold\.\* jobs/);
  const b = await call(srv.base, 'POST', '/api/v1/deployments/manifold.learning/backup', { provider: 'ollama-macbook', model: 'inkling-2-mini' });
  assert.equal(b.status, 400);
  const lane = (await call(srv.base, 'GET', '/api/v1/deployments/trial?model=inkling-2-mini&think=medium')).body.jobs;
  assert.ok(!lane.some((j: any) => j.key.startsWith('manifold.')), 'the trial lane leaves those jobs out');
  assert.ok(lane.some((j: any) => j.key === 'greyspace.unity_code'));
});
