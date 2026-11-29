/**
 * Live dashboard (owner, 25 Oct): what NexusHub's model services did in the last hour and day, from the timing log
 * (every call, ok or not), plus the machines, what is running now and the last backup. Feeds the Studio "Live"
 * screen (GET /api/v1/metrics/live) and a Prometheus text page (GET /api/v1/metrics) for any monitoring tool.
 * Only measured numbers: a window with no calls reports null, never 0 ms.
 */
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT_DIR } from '../config.ts';
import { state } from '../state.ts';
import { modelRegistry } from '../modelRegistry.ts';

export interface TimingRow { at: string; service: string; model: string | null; provider: string | null; outcome: string; latencyMs: number; think?: boolean | string | null; callerRef?: string | null; /** a recipe's failed try before the model answered */ attempt?: boolean }
export interface WindowStats { calls: number; ok: number; failures: Record<string, number>; p50Ms: number | null; p95Ms: number | null }

const DATA_DIR = () => path.dirname(config.dbPath);

/** Every row from the live timing log and its rotated parts newer than `sinceIso` (test calls left out). */
export function readTimings(sinceIso: string, dir = DATA_DIR()): TimingRow[] {
  let files: string[] = [];
  try { files = fs.readdirSync(dir).filter((f) => f.startsWith('service-timings') && f.endsWith('.jsonl')); } catch { return []; }
  const rows: TimingRow[] = [];
  for (const f of files) {
    const full = path.join(dir, f);
    try { if (fs.statSync(full).mtimeMs < Date.parse(sinceIso)) continue; } catch { continue; }
    for (const line of fs.readFileSync(full, 'utf8').split('\n')) {
      if (!line) continue;
      try {
        const r = JSON.parse(line) as TimingRow;
        // One row per call: a queued ticket is counted when it is answered, a recipe's failed try not on its own.
        if (r.at >= sinceIso && r.outcome !== 'queued' && !r.attempt && !(r.callerRef ?? '').includes(':test:')) rows.push(r);
      } catch { /* a half-written last line */ }
    }
  }
  return rows;
}

const pct = (xs: number[], q: number) => (xs.length ? xs[Math.min(xs.length - 1, Math.floor(q * xs.length))] : null);

/** Pure: calls, successes, failures by outcome and answered-call latency percentiles. */
export function windowStats(rows: TimingRow[]): WindowStats {
  const failures: Record<string, number> = {};
  const lat: number[] = [];
  for (const r of rows) {
    if (r.outcome === 'ok') lat.push(r.latencyMs);
    else failures[r.outcome] = (failures[r.outcome] ?? 0) + 1;
  }
  lat.sort((a, b) => a - b);
  return { calls: rows.length, ok: lat.length, failures, p50Ms: pct(lat, 0.5), p95Ms: pct(lat, 0.95) };
}

function group<T extends string>(rows: TimingRow[], key: (r: TimingRow) => T) {
  const m = new Map<T, TimingRow[]>();
  for (const r of rows) m.set(key(r), [...(m.get(key(r)) ?? []), r]);
  return [...m.entries()].map(([k, rs]) => ({ key: k, ...windowStats(rs) })).sort((a, b) => b.calls - a.calls);
}

function lastBackup(): { at: string | null; line: string | null } {
  try {
    const lines = fs.readFileSync(process.env.NEXUSHUB_BACKUP_LOG || path.join(ROOT_DIR, 'data', 'backup.log'), 'utf8').trim().split('\n');
    const ok = [...lines].reverse().find((l) => l.includes('backed up to') && l.includes('integrity ok'));
    return { at: ok ? ok.slice(0, 19) : null, line: (lines.at(-1) ?? '').slice(0, 160) || null };
  } catch {
    return { at: null, line: null };
  }
}

let cache: { at: number; body: ReturnType<typeof build> } | null = null;

function build(now: number, busy: Record<string, unknown>) {
  const dayRows = readTimings(new Date(now - 24 * 3600_000).toISOString());
  const hourIso = new Date(now - 3600_000).toISOString();
  const hourRows = dayRows.filter((r) => r.at >= hourIso);
  return {
    generatedAt: new Date(now).toISOString(),
    hour: { total: windowStats(hourRows), byService: group(hourRows, (r) => r.service) },
    day: { total: windowStats(dayRows), byService: group(dayRows, (r) => r.service), byModel: group(dayRows, (r) => r.model ?? 'none') },
    machines: state.providers.filter((p) => p.enabled !== false).map((p) => ({ id: p.id, name: p.name, status: p.status, latencyMs: p.latencyMs ?? null })),
    busy,
    backup: lastBackup(),
    // Friendly names for the ids above (UI audit T1): the screen shows these, with the id on hover.
    names: names(),
  };
}

function names() {
  const reg = modelRegistry();
  return {
    services: Object.fromEntries(Object.entries(reg.services ?? {}).map(([id, c]) => [id, c.label])),
    models: Object.fromEntries(Object.entries(reg.models).filter(([, m]) => m.label).map(([id, m]) => [id, m.label!])),
  };
}

/** Cached for 10 s: the screen polls every 15 s and the log is read whole. */
export function liveMetrics(busy: Record<string, unknown>, now = Date.now()) {
  if (!cache || now - cache.at > 10_000) cache = { at: now, body: build(now, busy) };
  return cache.body;
}

/** Prometheus text exposition of the same numbers (last 24 h and last hour), for Grafana or any scraper. */
export function prometheusText(m: ReturnType<typeof liveMetrics>): string {
  const out: string[] = [];
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const emit = (name: string, help: string, type: string, rows: Array<[Record<string, string>, number | null]>) => {
    out.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`);
    for (const [labels, v] of rows) {
      if (v === null) continue;
      const l = Object.entries(labels).map(([k, val]) => `${k}="${esc(val)}"`).join(',');
      out.push(`${name}{${l}} ${v}`);
    }
  };
  for (const [win, w] of [['1h', m.hour], ['24h', m.day]] as const) {
    emit(`nexushub_service_calls_${win}`, `Model-service calls in the last ${win}`, 'gauge', w.byService.map((s) => [{ service: s.key }, s.calls]));
    emit(`nexushub_service_failures_${win}`, `Failed model-service calls in the last ${win}`, 'gauge', w.byService.flatMap((s) => Object.entries(s.failures).map(([o, n]) => [{ service: s.key, outcome: o }, n] as [Record<string, string>, number])));
    emit(`nexushub_service_latency_p50_ms_${win}`, `Median answered-call time in the last ${win}`, 'gauge', w.byService.map((s) => [{ service: s.key }, s.p50Ms]));
  }
  emit('nexushub_machine_up', 'Machine (provider) online: 1, otherwise 0', 'gauge', m.machines.map((p) => [{ machine: p.id }, p.status === 'online' ? 1 : 0]));
  emit('nexushub_busy', 'Work running now', 'gauge', Object.entries(m.busy).filter(([, v]) => typeof v === 'number').map(([k, v]) => [{ kind: k }, v as number]));
  return out.join('\n') + '\n';
}
