import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expired, feedbackProblem, trainingRows, type ServiceCall } from '../server/services/retention.ts';

// Owner rules (2026-10-07): keep call text 30 days; keep verified calls longer; train only on
// verified calls; BACKTESTED quality rows carry out-of-sample results only.

const call = (id: string, expiresAt: string, feedback?: ServiceCall['feedback']): ServiceCall => ({
  id, service: 's', caller: 'manifold', callerRef: null, at: '2026-10-01T00:00:00Z', expiresAt,
  model: 'ornith-1.5:35b', provider: 'ollama-419c', usedFallback: false,
  input: { system: 'sys', prompt: 'p' }, options: { json: true, temperature: 0.65 }, output: '{}', latencyMs: 1, feedback,
});
const fb = (level: any, extra: any = {}) => ({ level, failedCheck: null, runId: null, outOfSample: null, at: 'x', ...extra });

test('retention: only unverified calls past their date are deleted', () => {
  const now = new Date('2026-11-01T00:00:00Z');
  const calls = [
    call('old-unchecked', '2026-10-31T00:00:00Z'),
    call('old-rejected', '2026-10-31T00:00:00Z', fb('NOT_VERIFIED', { failedCheck: 'V5_SCHEMA' })),
    call('old-verified', '2026-10-31T00:00:00Z', fb('VERIFIED')),
    call('old-backtested', '2026-10-31T00:00:00Z', fb('BACKTESTED', { runId: 'r1' })),
    call('fresh', '2026-11-30T00:00:00Z'),
  ];
  assert.deepEqual(expired(calls, now).map((c) => c.id), ['old-unchecked', 'old-rejected']);
});

test('feedback: each level needs exactly its own fields', () => {
  assert.equal(feedbackProblem({ requestId: 'r', level: 'VERIFIED' }), null);
  assert.equal(feedbackProblem({ requestId: 'r', level: 'BACKTESTED', runId: 'run-1' }), null);
  assert.equal(feedbackProblem({ requestId: 'r', level: 'NOT_VERIFIED', failedCheck: 'V5_SCHEMA' }), null);
  assert.match(feedbackProblem({ requestId: 'r', level: 'NOT_VERIFIED' })!, /failedCheck/);
  assert.match(feedbackProblem({ requestId: 'r', level: 'BACKTESTED' })!, /runId/);
  assert.match(feedbackProblem({ requestId: 'r', level: 'VERIFIED', failedCheck: 'V2' })!, /cannot/);
  assert.match(feedbackProblem({ requestId: 'r', level: 'GREAT' })!, /level/);
  assert.match(feedbackProblem({ level: 'VERIFIED' })!, /requestId/);
});

test('training export: verified only; backtested rows carry out-of-sample results only', () => {
  const calls = [
    call('a', 'x', fb('VERIFIED')),
    call('b', 'x', fb('BACKTESTED', { runId: 'r1', outOfSample: { sharpe: 0.4 } })),
    call('c', 'x', fb('NOT_VERIFIED', { failedCheck: 'V3_NAME' })),
    call('d', 'x'),
  ];
  assert.deepEqual(trainingRows(calls, 'VERIFIED').map((r) => r.requestId), ['a', 'b']);
  const q = trainingRows(calls, 'BACKTESTED');
  assert.deepEqual(q.map((r) => r.requestId), ['b']);
  assert.deepEqual((q[0] as any).outOfSample, { sharpe: 0.4 });
  assert.ok(!JSON.stringify(q).includes('inSample'));
});

test('retention: checker services also keep NOT_VERIFIED calls as negatives (owner, 2026-10-09)', () => {
  const now = new Date('2026-11-01T00:00:00Z');
  const neg = { ...call('chk-neg', '2026-10-31T00:00:00Z', fb('NOT_VERIFIED', { failedCheck: 'RISK_GATE:ORDER_NOTIONAL_CAP' })), service: 'manifold.supervisor_check' };
  const strat = { ...call('strat-neg', '2026-10-31T00:00:00Z', fb('NOT_VERIFIED', { failedCheck: 'V5_SCHEMA' })), service: 'manifold.strategy_generation' };
  const keep = (s: string) => s === 'manifold.supervisor_check';
  assert.deepEqual(expired([neg, strat], now, keep).map((c) => c.id), ['strat-neg'], 'strategy keeps the original rule');
  const rows = trainingRows([neg], 'NOT_VERIFIED');
  assert.equal(rows[0].failedCheck, 'RISK_GATE:ORDER_NOTIONAL_CAP');
});

test('training export: never a Claude or Kimi answer, nor a recipe answer whose writers are unknown (owner, 29 Nov)', () => {
  const by = (id: string, model: string, writtenBy?: string[]) => ({ ...call(id, 'x', fb('VERIFIED')), model, writtenBy });
  const rows = trainingRows([by('local', 'recipe:r', ['Laguna @ mac']), by('claude', 'recipe:r', ['Claude · sonnet', 'Laguna @ mac']), by('unknown', 'recipe:r'), by('direct', 'claude-sonnet-5'), by('kimi', 'kimi-code/k3'), by('kimi-stage', 'recipe:r', ['Kimi · k3']), by('model', 'qwen3.8:27b')], 'VERIFIED');
  assert.deepEqual(rows.map((r) => r.requestId), ['local', 'model']);
  const neg = { ...by('neg', 'recipe:r', ['Claude · sonnet']), feedback: fb('NOT_VERIFIED', { failedCheck: 'X' }) };
  assert.deepEqual(trainingRows([neg], 'NOT_VERIFIED'), []);
});
