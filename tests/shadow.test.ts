import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { runShadow, shadowsRunning, type ShadowDeps, type ShadowJob } from '../server/services/shadow.ts';

process.env.NEXUSHUB_DB = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nx-shadow-')), 't.db'); // never the real data

// Shadow answers (owner, 25 Nov 2026): a candidate answers the same real game-code request after the caller has the
// main model's answer; recorded and checked beside it, never used. Manifold is never shadowed.
const target = { provider: 'ollama-macbook', model: 'inkling-2-mini:latest', stage: 'shadow' };
const job = (over: Partial<ShadowJob> = {}): ShadowJob => ({
  serviceId: 'ashbound.engine_code', deploymentKey: 'ashbound.engine_code', primaryId: 'req-1', primaryOutput: 'P',
  system: 's', prompt: 'p', retainDays: 90, json: false, temperature: null, targets: [target], ...over,
});
const deps = (saved: any[], over: Partial<ShadowDeps> = {}): ShadowDeps => ({
  complete: async () => 'S', save: (c) => saved.push(c), busy: () => 0, pollMs: 5,
  check: async (t) => ({ pass: t === 'S', compiles: true, rulesBroken: [] }), ...over,
});
/** Runs until told to stop, like a model call or a type check that honours its abort signal. */
const untilStopped = (signal: AbortSignal) => new Promise<never>((_, no) => signal.addEventListener('abort', () => no(new Error('aborted'))));

test('shadow: saves the candidate answer linked to the real call, both checked', async () => {
  const saved: any[] = [];
  const out = await runShadow(job({ temperature: 0.7 }), deps(saved));
  assert.equal(out.ran, 1);
  assert.equal(saved[0].shadowOf, 'req-1');
  assert.equal(saved[0].model, 'inkling-2-mini:latest');
  assert.equal(saved[0].options.temperature, 0.7);
  assert.deepEqual(saved[0].check, { pass: true, compiles: true, rulesBroken: [] });
  assert.equal(out.primaryCheck?.pass, false);
  assert.equal(shadowsRunning(), 0);
});

test('shadow: never for Manifold (service, deployment or use case); nothing that is not a shadow candidate', async () => {
  const saved: any[] = [];
  for (const over of [{ serviceId: 'manifold.x' }, { deploymentKey: 'manifold.x' }, { useCase: 'manifold.x' }]) assert.equal((await runShadow(job(over), deps(saved))).skipped, 'manifold');
  assert.equal((await runShadow(job({ targets: [{ ...target, stage: 'canary' }] }), deps(saved))).ran, 0);
  assert.equal(saved.length, 0);
});

test('shadow: busy at the start is a kept skip with no call text', async () => {
  const saved: any[] = [];
  assert.equal((await runShadow(job(), deps(saved, { busy: () => 1 }))).skipped, 'busy');
  assert.equal(saved[0].skipped, 'busy');
  assert.deepEqual(saved[0].input, { system: '', prompt: '' });
});

test('shadow: live work arriving mid-answer stops the model call; only the skip is kept', { timeout: 5000 }, async () => {
  const saved: any[] = [];
  let live = 0, stopped = false;
  const out = await runShadow(job(), deps(saved, { busy: () => live, complete: (_t, signal) => { setTimeout(() => { live = 1; }, 10); return untilStopped(signal).catch((e) => { stopped = true; throw e; }); } }));
  assert.equal(stopped, true, 'the model call itself was cut off');
  assert.equal(out.skipped, 'busy');
  assert.equal(out.primaryCheck, undefined);
  assert.deepEqual(saved.map((s) => [s.skipped, s.output, s.check]), [['busy', '', undefined]]);
  assert.equal(shadowsRunning(), 0);
});

test('shadow: live work arriving during a check stops it too; the model is then never asked', { timeout: 5000 }, async () => {
  const saved: any[] = [];
  let live = 0, asked = 0;
  await runShadow(job(), deps(saved, { busy: () => live, complete: async () => { asked++; return 'S'; }, check: (_t, signal) => { setTimeout(() => { live = 1; }, 10); return untilStopped(signal); } }));
  assert.equal(asked, 0);
  assert.deepEqual(saved.map((s) => s.skipped), ['busy']);
});

test('shadow: no answer from the model is a failure; a machine or checker problem is not measured', async () => {
  const run = async (over: Partial<ShadowDeps>) => { const s: any[] = []; const o = await runShadow(job(), deps(s, over)); return { row: s[0], o }; };
  const throwing = (e: Error) => ({ complete: async () => { throw e; } });
  assert.equal((await run(throwing(new DOMException('late', 'TimeoutError')))).row.check.pass, false);
  assert.equal((await run(throwing(new Error('Ollama (m) returned an empty completion')))).row.check.pass, false);
  const down = (await run(throwing(new TypeError('fetch failed')))).row;
  assert.equal(down.check, undefined);
  assert.match(down.error, /fetch failed/);
  const crash = await run({ check: async () => { throw new Error('tsc crashed'); } });
  assert.equal(crash.row.check, undefined);
  assert.equal(crash.row.output, 'S', 'the answer itself is kept');
  assert.equal(crash.o.primaryCheck, undefined);
});

test('shadow: the saved time is the model\'s own, without the check', async () => {
  const saved: any[] = [];
  await runShadow(job(), deps(saved, { check: async () => { await new Promise((r) => setTimeout(r, 300)); return { pass: true, compiles: true, rulesBroken: [] }; } }));
  assert.ok(saved[0].latencyMs < 250, String(saved[0].latencyMs));
});

test('shadow: the candidate runs at its own thinking level (MD-2), recorded on the saved answer', async () => {
  const saved: any[] = [];
  let sent: unknown;
  await runShadow(job({ targets: [{ ...target, think: 'medium' }] }), deps(saved, { complete: async (t) => { sent = t.think; return 'S'; } }));
  assert.equal(sent, 'medium');
  assert.equal(saved[0].options.think, 'medium');
});

test('any model call counts as live work while it runs; a shadow answer\'s own call does not', async () => {
  const { localCallsInFlight, localComplete } = await import('../server/services/brain.ts');
  const seen: number[] = [];
  const stub = http.createServer((_req, res) => { seen.push(localCallsInFlight()); res.end(JSON.stringify({ choices: [{ message: { content: 'hi' } }] })); });
  await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r));
  const p = { id: 'p', name: 'p', type: 'lmstudio', baseUrl: `http://127.0.0.1:${(stub.address() as AddressInfo).port}` } as any;
  await localComplete(p, 'm', '', 'q');
  await localComplete(p, 'm', '', 'q', { background: true });
  stub.close();
  await assert.rejects(localComplete({ ...p, baseUrl: 'http://127.0.0.1:1' }, 'm', '', 'q'));
  assert.deepEqual([...seen, localCallsInFlight()], [1, 0, 0]);
});

// ---- the summary and the promotion bar
const base = { service: 'ashbound.engine_code', caller: 'x', callerRef: null, at: '', expiresAt: '', provider: 'p', usedFallback: false, input: { system: '', prompt: '' }, options: { json: false, temperature: null }, output: 'o' };
const ok = { pass: true, compiles: true, rulesBroken: [] as string[] }, bad = { ...ok, pass: false }, none = { ...ok, pass: null, compiles: null };
const summary = async (n: number, shadowCheck: any, realCheck: any = ok, over: { real?: object; shadow?: object; extra?: object[] } = {}) => {
  const { shadowModelsSummary } = await import('../server/routes/training.ts');
  const ids = Array.from({ length: n }, (_, i) => i);
  return shadowModelsSummary(ids.map((i) => ({ ...base, id: `r${i}`, model: 'laguna', latencyMs: 10, check: realCheck, ...over.real })) as any,
    [...ids.map((i) => ({ ...base, id: `s${i}`, shadowOf: `r${i}`, model: 'inkling', latencyMs: 30, check: shadowCheck, ...over.shadow })), ...(over.extra ?? [])] as any, () => 'laguna')['ashbound.engine_code'];
};

test('summary: pairs, medians and skips; a pair whose real call expired is not counted', async () => {
  const s = await summary(2, bad, ok, { extra: [{ ...base, id: 'o', shadowOf: 'gone', model: 'inkling', latencyMs: 1 }, { ...base, id: 'k', shadowOf: 'gone', model: 'inkling', latencyMs: 0, skipped: 'busy' }] });
  assert.equal(s.main, 'laguna');
  assert.deepEqual(s.models.inkling, { pairs: 2, measured: 2, passed: 0, mainPassed: 2, rulesBroken: 0, notMeasured: 0, skippedBusy: 1, medianMs: 30, mainMedianMs: 10 });
});

test('promotion bar: 20 measured pairs, at least as good, no rule broken', async () => {
  assert.deepEqual((await summary(20, ok)).readyToPromote, ['inkling']);
  assert.deepEqual((await summary(19, ok)).readyToPromote, []);
  assert.deepEqual((await summary(20, bad)).readyToPromote, []);
  assert.deepEqual((await summary(20, bad, bad)).readyToPromote, ['inkling'], 'as good as the main model');
  assert.deepEqual((await summary(20, { ...ok, rulesBroken: ['name in engine'] })).readyToPromote, [], 'a rule break blocks it');
});

test('promotion bar: an unmeasured answer, on either side, never counts as a pass', async () => {
  for (const s of [await summary(20, none), await summary(20, undefined), await summary(20, ok, none), await summary(20, ok, null)]) {
    assert.deepEqual(s.readyToPromote, []);
    assert.deepEqual([s.models.inkling.measured, s.models.inkling.passed, s.models.inkling.notMeasured], [0, 0, 20]);
  }
});

test('summary: answers beside another main model do not count, and thinking levels are never mixed', async () => {
  assert.deepEqual(await summary(20, ok, ok, { real: { model: 'ornith' } }), { main: 'laguna', models: {}, readyToPromote: [] });
  const s = await summary(19, ok, ok, { shadow: { options: { think: 'high' } }, extra: [{ ...base, id: 'm', shadowOf: 'r0', model: 'inkling', latencyMs: 1, check: ok, options: { think: 'medium' } }] });
  assert.deepEqual(Object.keys(s.models).sort(), ['inkling (thinking: high)', 'inkling (thinking: medium)']);
  assert.deepEqual(s.readyToPromote, []);
});
