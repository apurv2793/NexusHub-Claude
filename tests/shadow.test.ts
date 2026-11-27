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

test('summary pairs each shadow answer with its real call; the promotion bar needs 20 clean pairs', async () => {
  const { shadowModelsSummary } = await import('../server/routes/training.ts');
  const base = { service: 'ashbound.engine_code', caller: 'x', callerRef: null, at: '', expiresAt: '', provider: 'p', usedFallback: false, input: { system: '', prompt: '' }, options: { json: false, temperature: null }, output: '' };
  const ok = { pass: true, compiles: true, rulesBroken: [] }, bad = { pass: false, compiles: false, rulesBroken: [] };
  const pairs = (n: number, shadowCheck: any) => Array.from({ length: n }, (_, i) => [
    { ...base, id: `r${i}`, model: 'laguna', latencyMs: 10, check: ok },
    { ...base, id: `s${i}`, shadowOf: `r${i}`, model: 'inkling', latencyMs: 30, check: shadowCheck },
  ]).flat();
  const few = shadowModelsSummary([...pairs(2, bad), { ...base, id: 'orphan', shadowOf: 'gone', model: 'inkling', latencyMs: 1 }] as any)['ashbound.engine_code'];
  assert.equal(few.pairs, 2, 'a shadow whose real call expired is not counted');
  assert.equal(few.main, 'laguna');
  assert.equal(few.models.laguna.passed, 2);
  assert.equal(few.models.inkling.passed, 0);
  assert.equal(few.models.inkling.medianMs, 30);
  assert.deepEqual(few.readyToPromote, []);
  assert.deepEqual(shadowModelsSummary(pairs(20, ok) as any)['ashbound.engine_code'].readyToPromote, ['inkling']);
  assert.deepEqual(shadowModelsSummary(pairs(20, { ...ok, rulesBroken: ['name in engine'] }) as any)['ashbound.engine_code'].readyToPromote, [], 'a rule break blocks it');
});

test('shadow: the candidate runs at its own thinking level (MD-2), recorded on the saved answer', async () => {
  const saved: any[] = [];
  let sent: string | undefined;
  await runShadow(job({ candidates: [{ provider: 'ollama-macbook', model: 'inkling-2-mini:latest', stage: 'shadow', think: 'medium' }] }),
    { ...deps(saved), complete: async (_p: string, _m: string, _s: string, _q: string, lvl?: string) => { sent = lvl; return 'S'; } });
  assert.equal(sent, 'medium');
  assert.equal(saved[0].options.think, 'medium');
});
