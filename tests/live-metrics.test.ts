import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { readTimings, windowStats } from '../server/services/liveMetrics.ts';
import { rotateTimingLog } from '../server/routes/services.ts';
import { testServer, TOKEN } from './helpers.ts';

// Live dashboard + timing-log rotation (owner, 25 Oct).
const srv = testServer(3987);
before(() => srv.start());
after(() => srv.stop());

test('live metrics: measured only — failures by outcome, percentiles of answered calls, null when nothing answered', () => {
  const at = new Date().toISOString();
  const row = (outcome: string, latencyMs: number) => ({ at, service: 's', model: 'm', provider: 'p', outcome, latencyMs });
  const w = windowStats([row('ok', 100), row('ok', 300), row('timeout', 900_000), row('unavailable', 0)]);
  assert.deepEqual([w.calls, w.ok, w.failures, w.p50Ms], [4, 2, { timeout: 1, unavailable: 1 }, 300]);
  assert.deepEqual(windowStats([row('error', 5)]), { calls: 1, ok: 0, failures: { error: 1 }, p50Ms: null, p95Ms: null });
});

test('timing log: rotates at the size limit, readers still see both parts, test calls left out', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-timings-'));
  const file = path.join(dir, 'service-timings.jsonl');
  const at = new Date().toISOString();
  fs.writeFileSync(file, JSON.stringify({ at, service: 'a', outcome: 'ok', latencyMs: 1 }) + '\n');
  assert.equal(rotateTimingLog(file, 10_000), null, 'under the limit: untouched');
  assert.match(rotateTimingLog(file, 10, '2026-10-25')!, /service-timings-2026-10-25\.jsonl$/);
  fs.writeFileSync(file, JSON.stringify({ at, service: 'b', outcome: 'ok', latencyMs: 2 }) + '\n' + JSON.stringify({ at, service: 'c', outcome: 'ok', latencyMs: 3, callerRef: 'x:test:y' }) + '\n');
  assert.deepEqual(readTimings(new Date(Date.now() - 60_000).toISOString(), dir).map((r) => r.service).sort(), ['a', 'b']);
});

test('live metrics routes: JSON for the Studio screen, Prometheus text for monitoring tools', async () => {
  const auth = { Authorization: `Bearer ${TOKEN}` };
  const live = await (await fetch(`${srv.base}/api/v1/metrics/live`, { headers: auth })).json();
  assert.ok(live.hour && live.day && Array.isArray(live.machines) && 'serviceCalls' in live.busy && 'at' in live.backup);
  const prom = await fetch(`${srv.base}/api/v1/metrics`, { headers: auth });
  assert.match(prom.headers.get('content-type') ?? '', /text\/plain/);
  assert.match(await prom.text(), /# TYPE nexushub_machine_up gauge/);
});
