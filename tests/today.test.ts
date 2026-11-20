import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { countMachines } from '../shared/machines.ts';
import { studioRedirect } from '../shared/paths.ts';
import { activeCalls, beginCall, endCall } from '../server/services/activeWork.ts';
import { needsYou, recentResults, workNow, type TodayInput } from '../server/services/today.ts';
import { call, testServer } from './helpers.ts';

// W7 phase 1 (docs/UI-AUDIT-2026-11.md): one machine count everywhere (H2), the Today page (D4, H1, H3), and Studio
// moving from /studio to / (D1).
const srv = testServer(3982);
before(() => srv.start());
after(() => srv.stop());

const p = (id: string, type: string, status: string, enabled?: boolean) => ({ id, name: id, type, status, enabled }) as any;

test('H2: one machine count — Kimi switched off in local-only mode is "switched off", never down or counted', () => {
  const fleet = [
    p('ollama-419c', 'ollama', 'online'), p('ollama-macbook', 'ollama', 'online'), p('lmstudio-macbook', 'lmstudio', 'online'),
    p('kimi-cloud', 'kimi', 'offline'), p('spare-box', 'custom_openai', 'untested', false), p('simulation-dryrun', 'simulation', 'online'),
  ];
  const c = countMachines(fleet, true);
  assert.deepEqual([c.online, c.counted], [3, 3], 'the audit saw "3 of 4" and "4 of 5" for this fleet');
  assert.deepEqual(c.down, [], 'nothing is down');
  assert.deepEqual(c.switchedOff.map((r) => [r.id, r.offBecause]), [['kimi-cloud', 'local_only'], ['spare-box', 'disabled']]);
  assert.ok(!c.rows.some((r) => r.id === 'simulation-dryrun'), 'the simulator is not a machine');
  // Without local-only mode an offline Kimi really is down.
  const open = countMachines(fleet, false);
  assert.deepEqual([open.online, open.counted, open.down.map((r) => r.id)], [3, 4, ['kimi-cloud']]);
  // Struggling counts as not answering; never-checked is neither online nor down.
  const mixed = countMachines([p('a', 'ollama', 'degraded'), p('b', 'ollama', 'untested')]);
  assert.deepEqual([mixed.online, mixed.counted, mixed.down.map((r) => r.state)], [0, 2, ['struggling']]);
});

test('D1: old /studio addresses map to the same page at /, and never to another site', () => {
  assert.equal(studioRedirect('/studio'), '/');
  assert.equal(studioRedirect('/studio/'), '/');
  assert.equal(studioRedirect('/studio/runs/wf-1'), '/runs/wf-1');
  assert.equal(studioRedirect('/studio/runs?show=done'), '/runs?show=done');
  assert.equal(studioRedirect('/studio?panel=tpl-1'), '/?panel=tpl-1');
  assert.equal(studioRedirect('/studio//evil.example/x'), '/evil.example/x');
  assert.equal(studioRedirect('/studio/\\evil.example'), '/evil.example');
});

test('D1: the server redirects /studio/* bookmarks to their new address', async () => {
  for (const [from, to] of [['/studio', '/'], ['/studio/runs/wf-1?x=1', '/runs/wf-1?x=1'], ['/studio/fleet', '/fleet'], ['/studio//evil.example', '/evil.example']]) {
    const res = await fetch(srv.base + from, { redirect: 'manual' });
    assert.equal(res.status, 302, from);
    assert.equal(res.headers.get('location'), to, from);
  }
});

test('H1: in-flight calls are tracked with their machine and model until they end', () => {
  const id = beginCall('local.chat', 'ollama-419c', 'qwen3.8:27b');
  assert.ok(activeCalls().some((c) => c.id === id && c.provider === 'ollama-419c' && c.model === 'qwen3.8:27b'));
  endCall(id);
  assert.ok(!activeCalls().some((c) => c.id === id));
});

const NOW = Date.parse('2026-11-15T15:00:00Z');
const ago = (h: number) => new Date(NOW - h * 3600_000).toISOString();
const wf = (id: string, status: string, extra: Record<string, unknown> = {}) => ({
  id, title: `debate ${id}`, status, agents: [{ providerId: 'ollama-419c' }], currentRound: 2, maxRounds: 3, updatedAt: ago(1),
  logs: [{ level: 'error', message: 'fetch failed' }], ...extra,
}) as any;
const run = (id: string, status: string, extra: Record<string, unknown> = {}) => ({
  id, useCase: 'manifold.validator', target: { kind: 'model', provider: 'ollama-419c', model: 'qwen3.8:27b' }, label: 'qwen3.8:27b @ ollama-419c',
  status, queuedAt: ago(3), startedAt: ago(3), finishedAt: ago(2), total: 10, cases: Array.from({ length: 4 }, () => ({ ok: true })), summary: { balancedAccuracy: 0.9 }, ...extra,
}) as any;

function input(over: Partial<TodayInput> = {}): TodayInput {
  return {
    now: NOW,
    workflows: [],
    examRuns: [],
    providers: [p('ollama-419c', 'ollama', 'online'), { ...p('spare-box', 'custom_openai', 'untested', false), hasApiKey: false, apiKeyFile: 'data/provider-keys/spare.key' }],
    services: {
      'manifold.supervisor': { label: 'Manifold supervisor', kind: 'model', stage: 'live', deadlineSeconds: 60, dataRule: '' },
      'sideshow.unity_code': { label: 'Sideshow C# draft', kind: 'model', stage: 'live', deadlineSeconds: 60, dataRule: '' },
      'nexushub.decide': { label: 'Think Tank', kind: 'workflow', stage: 'live', deadlineSeconds: 60, dataRule: '' },
      'nexushub.content_video': { label: 'Video clips', kind: 'content', stage: 'planned', deadlineSeconds: 60, dataRule: '' },
    },
    serviceKeys: [{ service: 'manifold.supervisor' }],
    models: { 'qwen3.8:27b': { label: 'Qwen3.8 27B', status: 'live' }, 'kolibri-1': { label: 'Kolibri-1', status: 'candidate' } },
    exams: [{ useCase: 'manifold.validator', title: 'Manifold validator', kind: 'label' }],
    timings: [],
    activeCalls: [],
    seatProvider: (a) => a.providerId,
    ...over,
  };
}

test('Today · machines now: exams in progress with case progress, debates, service and doorway calls, each on its machine', () => {
  const w = workNow(input({
    workflows: [wf('wf-1', 'running'), wf('wf-2', 'completed')],
    examRuns: [run('exam-1', 'running'), run('exam-2', 'queued', { cases: [] }), run('exam-3', 'running', { target: { kind: 'laya' }, label: 'Laya' })],
    activeCalls: [
      { id: 'c1', service: 'manifold.supervisor', provider: 'ollama-419c', model: 'qwen3.8:27b', startedAt: ago(0) },
      { id: 'c2', service: 'local.chat', provider: 'ollama-419c', model: 'qwen3.8:27b', startedAt: ago(0) },
    ],
  }), ['ollama-419c', 'ollama-macbook']);
  const on419 = w.byMachine['ollama-419c'];
  assert.deepEqual(on419.map((x) => `${x.kind}:${x.id}`).sort(), ['debate:wf-1', 'doorway:c2', 'exam:exam-1', 'exam:exam-2', 'service:c1']);
  const exam = on419.find((x) => x.id === 'exam-1')!;
  assert.deepEqual([exam.progress, exam.modelLabel, exam.waiting], [{ done: 4, total: 10, unit: 'case' }, 'Qwen3.8 27B', false]);
  assert.equal(on419.find((x) => x.id === 'exam-2')!.waiting, true);
  assert.deepEqual(on419.find((x) => x.id === 'wf-1')!.progress, { done: 1, total: 3, unit: 'round' });
  assert.deepEqual(w.byMachine['ollama-macbook'], []);
  assert.deepEqual(w.elsewhere.map((x) => x.id), ['exam-3'], 'a referee exam is not on one of the three machines');
});

test('Today · needs you: each item from a record; seen, superseded and old items drop out; Kimi is not listed', () => {
  const items = needsYou(input({
    workflows: [
      wf('wf-q', 'awaiting_input', { clarifications: [{ questions: ['a?', 'b?'] }] }),
      wf('wf-f', 'failed'), wf('wf-seen', 'failed', { reviewedAt: ago(0) }), wf('wf-old', 'failed', { updatedAt: ago(24 * 9) }),
    ],
    examRuns: [
      run('exam-stopped', 'stopped', { error: 'NexusHub restarted during this run.' }),
      run('exam-redone-old', 'stopped', { useCase: 'manifold.supervisor', queuedAt: ago(5) }), run('exam-redone-new', 'done', { useCase: 'manifold.supervisor', queuedAt: ago(4) }),
      run('exam-kolibri', 'done', { target: { kind: 'model', provider: 'ollama-419c', model: 'kolibri-1' }, label: 'kolibri' }),
    ],
    providers: [...input().providers, p('kimi-cloud', 'kimi', 'offline'), p('simulation-dryrun', 'simulation', 'online', false)],
  }));
  const keys = items.map((i) => i.key);
  assert.deepEqual(keys, ['q:wf-q', 'exam:exam-stopped', 'cand:kolibri-1', 'fail:wf-f', 'prov:spare-box', 'key:sideshow.unity_code']);
  const stopped = items.find((i) => i.kind === 'exam_stopped')!;
  assert.ok(stopped.kind === 'exam_stopped' && stopped.done === 4 && stopped.total === 10 && stopped.modelLabel === 'Qwen3.8 27B');
  const off = items.find((i) => i.kind === 'provider_off')!;
  assert.ok(off.kind === 'provider_off' && off.hasKey === false && off.keyFile === 'data/provider-keys/spare.key');
  const failed = items.find((i) => i.kind === 'failed_debate')!;
  assert.ok(failed.kind === 'failed_debate' && failed.error === 'fetch failed');
});

test('Today · recent results: exams with their headline number, debates with score source, service failures from the timing log', () => {
  const rows = recentResults(input({
    workflows: [wf('wf-done', 'completed', { updatedAt: ago(5), consensusReport: { status: 'reached', finalScore: 82, scoringSource: 'laya' } }), wf('wf-ancient', 'completed', { updatedAt: ago(24 * 30) })],
    examRuns: [run('exam-done', 'done')],
    timings: [
      { at: ago(0.5), service: 'manifold.supervisor', model: 'm', provider: 'p', outcome: 'timeout', latencyMs: 1 },
      { at: ago(0.7), service: 'manifold.supervisor', model: 'm', provider: 'p', outcome: 'ok', latencyMs: 1 },
      { at: ago(0.6), service: 'local.chat', model: 'm', provider: 'p', outcome: 'ok', latencyMs: 1 },
    ],
  }));
  assert.deepEqual(rows.map((r) => r.key), ['svc:manifold.supervisor', 'exam:exam-done', 'wf:wf-done'], 'newest first; a service with no failures is not a "failure"');
  const exam = rows.find((r) => r.kind === 'exam')!;
  assert.ok(exam.kind === 'exam' && exam.value === 0.9 && exam.metric === 'balanced accuracy' && exam.modelLabel === 'Qwen3.8 27B');
  const svc = rows[0];
  assert.ok(svc.kind === 'service_failures' && svc.calls === 2 && svc.failed === 1 && svc.byOutcome.timeout === 1 && svc.label === 'Manifold supervisor');
  const deb = rows.find((r) => r.kind === 'debate')!;
  assert.ok(deb.kind === 'debate' && deb.score === 82 && deb.scoringSource === 'laya');
});

test('Today endpoint: the three machines, honest "—" for anything not asked, and a switched-off provider in "needs you"', async () => {
  // Offline: the machines point at a dead port, so nothing real is asked what it has loaded.
  for (const id of ['ollama-419c', 'ollama-macbook', 'lmstudio-macbook']) {
    assert.equal((await call(srv.base, 'PUT', `/api/v1/providers/${id}`, { baseUrl: 'http://127.0.0.1:1' })).status, 200);
  }
  const spare = await call(srv.base, 'POST', '/api/v1/providers', { name: 'Spare box', type: 'custom_openai', baseUrl: 'http://127.0.0.1:1' });
  assert.equal((await call(srv.base, 'PUT', `/api/v1/providers/${spare.body.provider.id}`, { enabled: false })).status, 200);
  const r = await call(srv.base, 'GET', '/api/v1/today');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.machines.map((m: any) => m.providerId).sort(), ['lmstudio-macbook', 'ollama-419c', 'ollama-macbook']);
  for (const m of r.body.machines) {
    assert.equal(m.loaded, null, 'unreachable or not known to be online: not measured, never an empty list');
    assert.deepEqual(m.work, []);
  }
  const keys = r.body.needsYou.map((n: any) => n.key);
  assert.ok(keys.includes(`prov:${spare.body.provider.id}`), 'a provider set up but switched off');
  assert.ok(!keys.includes('prov:alibaba-intl'), 'the removed Alibaba trial is gone');
  assert.ok(!keys.includes('prov:kimi-cloud'));
  assert.ok(keys.includes('key:sideshow.unity_code'), 'SS-01: a live service with no caller key');
  assert.ok(Array.isArray(r.body.recent) && Array.isArray(r.body.elsewhere));
});

test('Today: "mark as seen" records it on the debate; bad requests get a plain reason', async () => {
  const wfs = (await call(srv.base, 'GET', '/api/v1/workflows')).body.workflows;
  const ok = await call(srv.base, 'POST', '/api/v1/today/reviewed', { kind: 'debate', id: wfs[0].id });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.reviewedAt);
  assert.ok((await call(srv.base, 'GET', `/api/v1/workflows/${wfs[0].id}`)).body.workflow.reviewedAt);
  assert.equal((await call(srv.base, 'POST', '/api/v1/today/reviewed', { kind: 'exam', id: 'nope' })).status, 404);
  assert.equal((await call(srv.base, 'POST', '/api/v1/today/reviewed', { kind: 'provider', id: 'x' })).status, 400);
  assert.equal((await fetch(`${srv.base}/api/v1/today`)).status, 401, 'admin only');
});
