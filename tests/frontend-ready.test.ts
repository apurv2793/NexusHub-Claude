import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { scrub } from '../scripts/ui-fixtures.ts';
import { ADMIN, JSON_ADMIN, testServer } from './helpers.ts';

// The merged app's backend (docs/UI-MERGE-PLAN.md): Training & versions, Calendar, promote/rollback,
// and the prototype slot that lets any front end run against the real API.

const srv = testServer(3998);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-fe-'));
const registry = path.join(tmp, 'model-registry.json');
const trainer = path.join(tmp, 'trainer');

before(async () => {
  fs.copyFileSync('config/model-registry.json', registry);
  const run = path.join(trainer, 'runs', 'nexushub.referee.endorse', 'v20261009-120245');
  fs.mkdirSync(run, { recursive: true });
  fs.writeFileSync(path.join(run, 'meta.json'), JSON.stringify({
    use_case: 'nexushub.referee.endorse', base: 'laya', status: 'trained — not deployed', data: { train: { rows: 573 } },
    decision_threshold: { value: 0.08 }, owner_exam: 'exam 37/44',
  }));
  fs.writeFileSync(path.join(run, 'eval-heldout.json'), JSON.stringify({ overall: { accuracy: 0.84 } }));
  fs.writeFileSync(path.join(trainer, 'shadow.json'), JSON.stringify({ 'nexushub.referee.endorse': [{ name: 'laya-unfrozen4' }] }));
  await srv.start({ NEXUSHUB_MODEL_REGISTRY: registry, NEXUSHUB_TRAINER_DIR: trainer });
});
after(() => srv.stop());

const get = async (p: string) => (await fetch(srv.base + p, { headers: ADMIN })).json();
const post = (p: string, body: unknown = {}) => fetch(srv.base + p, { method: 'POST', headers: JSON_ADMIN, body: JSON.stringify(body) });

test('training: lists trained versions with their tuned line and owner-exam result', async () => {
  const { versions } = await get('/api/v1/training/versions');
  const v = versions.find((x: { version: string }) => x.version === 'v20261009-120245');
  assert.equal(v.trainRows, 573);
  assert.equal(v.decisionThreshold, 0.08);
  assert.equal(v.ownerExam, 'exam 37/44');
  assert.equal(v.heldout.accuracy, 0.84);
});

test('training: shadow summary is honest when no debate has run (0 turns, config shown)', async () => {
  const s = await get('/api/v1/training/shadow');
  assert.equal(s.turns, 0);
  assert.deepEqual(s.candidates, []);
  assert.equal(s.config['nexushub.referee.endorse'][0].name, 'laya-unfrozen4');
});

test('calendar: the admin screen gets the same calendar callers see', async () => {
  const c = await get('/api/v1/calendar');
  assert.equal(c.timezone, 'Asia/Dubai');
  assert.ok(Array.isArray(c.recurring) && c.recurring.length > 0);
});

test('deployments: promote moves the old primary to fallbacks[0]; rollback swaps it back', async () => {
  const key = 'greyspace.unity_code';
  const before = (await get('/api/v1/deployments')).deployments[key];
  const old = before.primary;
  const next = before.fallbacks[0];
  const p = await (await post(`/api/v1/deployments/${key}/promote`, next)).json();
  assert.deepEqual([p.deployment.primary.model, p.deployment.fallbacks[0].model], [next.model, old.model]);
  // NH-2: the promotion lands in the data/ overlay (written atomically); the git-tracked registry is untouched.
  assert.equal(JSON.parse(fs.readFileSync(registry, 'utf8')).deployments[key].primary.model, old.model);
  assert.equal((await get('/api/v1/deployments')).deployments[key].primary.model, next.model);
  const r = await (await post(`/api/v1/deployments/${key}/rollback`)).json();
  assert.equal(r.deployment.primary.model, old.model);
});

test('deployments: promote refuses unknown models, missing fields and unknown deployments', async () => {
  assert.equal((await post('/api/v1/deployments/greyspace.unity_code/promote', { provider: 'ollama-419c', model: 'not-a-model' })).status, 400);
  assert.equal((await post('/api/v1/deployments/greyspace.unity_code/promote', {})).status, 400);
  assert.equal((await post('/api/v1/deployments/no.such/rollback')).status, 400);
  const ghost = await post('/api/v1/deployments/greyspace.unity_code/promote', { provider: 'no-such-provider', model: 'gemma4:31b' });
  assert.equal(ghost.status, 400, 'NH-2: the provider must exist');
  assert.match((await ghost.json()).error, /Unknown provider/);
});

test('prototype slot: /proto lists prototypes and serves them with the shared data layer', async () => {
  const list = await (await fetch(srv.base + '/proto')).text();
  assert.match(list, /href="\/proto\/starter\/"/);
  assert.doesNotMatch(list, /_shared/);
  const page = await fetch(srv.base + '/proto/starter/');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /_shared\/nx\.js/);
  assert.match(await (await fetch(srv.base + '/proto/_shared/nx.js')).text(), /window\.nx =/);
});

test('fixtures: secrets are removed before sample data leaves the server', () => {
  const out = scrub({ apiKeyHash: 'abc', token: 'x', apiKeyPrefix: 'nx_live_ab12', nested: [{ secret: 's', note: 'key nx_live_ABCDEFGHIJKLMNOP' }], count: 3 }) as Record<string, unknown>;
  assert.equal(out.apiKeyHash, undefined);
  assert.equal(out.token, undefined);
  assert.equal(out.apiKeyPrefix, 'nx_live_ab12');
  assert.deepEqual(out.nested, [{ note: 'key nx_live_••••' }]);
  assert.equal(out.count, 3);
});

test('old prototype: archived — not type-checked, not served, tagged in git', () => {
  assert.equal(fs.existsSync('src'), false);
  assert.ok(fs.existsSync('archive/legacy-prototype/src/App.tsx'));
  assert.ok(!JSON.parse(fs.readFileSync('tsconfig.json', 'utf8')).include.includes('src'));
  assert.doesNotMatch(fs.readFileSync('server/index.ts', 'utf8'), /createViteServer/);
});
