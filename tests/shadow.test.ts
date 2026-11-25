import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runShadow, type ShadowJob } from '../server/services/shadow.ts';

// Shadow answers (owner, 25 Nov 2026): a candidate answers the same real game-code request after the caller has the
// main model's answer; recorded and checked beside it, never used. Manifold is never shadowed.
const job = (over: Partial<ShadowJob> = {}): ShadowJob => ({
  serviceId: 'ashbound.engine_code', deploymentKey: 'ashbound.engine_code', primaryId: 'req-1', primaryOutput: 'P',
  system: 's', prompt: 'p', retainDays: 90, candidates: [{ provider: 'ollama-macbook', model: 'inkling-2-mini:latest', stage: 'shadow' }],
  ...over,
});
const deps = (saved: any[], busy = 0) => ({
  complete: async () => 'S', save: (c: any) => saved.push(c), busy: () => busy, cloud: () => false,
  check: async (t: string) => ({ pass: t === 'S', compiles: true, rulesBroken: [] }),
});

test('shadow: saves the candidate answer linked to the real call, both checked', async () => {
  const saved: any[] = [];
  const out = await runShadow(job(), deps(saved));
  assert.equal(out.ran, 1);
  assert.equal(saved[0].shadowOf, 'req-1');
  assert.equal(saved[0].model, 'inkling-2-mini:latest');
  assert.equal(saved[0].caller, 'shadow');
  assert.equal(saved[0].feedback, undefined); // no feedback = never in a training export
  assert.deepEqual(saved[0].check, { pass: true, compiles: true, rulesBroken: [] });
  assert.equal(out.primaryCheck?.pass, false);
});

test('shadow: never for Manifold, never while live work runs, never on a cloud provider', async () => {
  const saved: any[] = [];
  assert.equal((await runShadow(job({ serviceId: 'manifold.supervisor' }), deps(saved))).skipped, 'manifold');
  assert.equal((await runShadow(job({ deploymentKey: 'manifold.supervisor' }), deps(saved))).skipped, 'manifold');
  assert.equal((await runShadow(job(), deps(saved, 1))).skipped, 'busy');
  assert.equal((await runShadow(job(), { ...deps(saved), cloud: () => true })).ran, 0);
  assert.equal((await runShadow(job({ candidates: [{ provider: 'x', model: 'y', stage: 'canary' }] }), deps(saved))).ran, 0);
  assert.equal(saved.length, 0);
});

test('shadow: a failing candidate is recorded as a failed shadow, never thrown', async () => {
  const saved: any[] = [];
  const out = await runShadow(job(), { ...deps(saved), complete: async () => { throw new Error('timeout'); } });
  assert.equal(out.ran, 1);
  assert.equal(saved[0].output, '');
  assert.equal(saved[0].check.pass, false);
});
