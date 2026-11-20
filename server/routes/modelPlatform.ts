import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Express, Request, Response } from '../http.ts';
import { ROOT_DIR } from '../config.ts';
import { state } from '../state.ts';
import { activeWindow, deployments, modelRegistry, resolveDeployment } from '../modelRegistry.ts';

// Read-only view of the model platform (docs/MODEL-PLATFORM.md, docs/USE-CASES.md):
// use cases, what serves each one right now, role locks, and trained layers.
// Changing a deployment stays an owner decision made in config/model-registry.json.

function trainedLayers() {
  const runs = path.join(ROOT_DIR, 'trainer', 'runs');
  const out: Array<Record<string, unknown>> = [];
  if (!fs.existsSync(runs)) return out;
  for (const useCase of fs.readdirSync(runs)) {
    const dir = path.join(runs, useCase);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const version of fs.readdirSync(dir)) {
      try {
        const meta = JSON.parse(fs.readFileSync(path.join(dir, version, 'meta.json'), 'utf8'));
        out.push({
          useCase,
          version,
          kind: 'laya-head',
          bytes: meta.head?.bytes,
          dataQuality: meta.data_quality,
          gate: meta.gate ? { passed: meta.gate.passed, base: meta.gate.base, head: meta.gate.head } : null,
          status: meta.status,
          created: meta.created,
        });
      } catch {
        /* incomplete run folder — skip */
      }
    }
  }
  return out;
}

/** LM Studio's API does not report a loaded model's size; its own `lms ps --json` does (bytes on disk, which is what
 *  sits in memory). Only for LM Studio on this Mac; {} when the tool is missing or slow (→ size stays unmeasured). */
export function lmsSizes(): Promise<Record<string, number>> {
  const bin = process.env.NEXUSHUB_LMS_BIN || path.join(os.homedir(), '.lmstudio', 'bin', 'lms');
  return new Promise((resolve) => execFile(bin, ['ps', '--json'], { timeout: 3000 }, (err, out) => {
    if (err) return resolve({});
    try {
      const sizes: Record<string, number> = {};
      for (const m of JSON.parse(out)) if (m.sizeBytes) for (const k of [m.identifier, m.modelKey]) if (k) sizes[k] = Math.round(m.sizeBytes / 1e8) / 10;
      resolve(sizes);
    } catch { resolve({}); }
  }));
}

/** What a machine has in memory right now (measured; null = could not ask). */
export async function loadedOn(baseUrl: string, type: string): Promise<Array<{ model: string; gb: number | null; unloadsAt: string | null }> | null> {
  try {
    if (type === 'ollama') {
      const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/api/ps`, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) return null;
      const d = await res.json();
      return (d.models ?? []).map((m: any) => ({ model: m.name, gb: m.size_vram ? Math.round(m.size_vram / 1e8) / 10 : null, unloadsAt: m.expires_at ?? null }));
    }
    if (type === 'lmstudio') {
      const res = await fetch(`${baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '')}/api/v0/models`, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) return null;
      const d = await res.json();
      const local = /^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(baseUrl);
      const loaded = (d.data ?? []).filter((m: any) => m.state === 'loaded');
      const sizes = local && loaded.length ? await lmsSizes() : {};
      return loaded.map((m: any) => ({ model: m.id, gb: sizes[m.id] ?? null, unloadsAt: null }));
    }
  } catch {
    /* machine unreachable → unmeasured */
  }
  return null;
}

function pct(sorted: number[], p: number): number | null {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : null;
}

/** Calls per (machine, model) over the last 24 h, from recorded debate turns. */
export function recentActivity(now = Date.now()) {
  const since = now - 24 * 3600_000;
  const by = new Map<string, { provider: string; model: string; ms: number[]; loads: number; loadMs: number }>();
  for (const w of state.workflows) {
    for (const r of w.rounds ?? []) {
      for (const t of r.turns ?? []) {
        if (!t.providerId || Date.parse(t.timestamp) < since) continue;
        const k = `${t.providerId}|${t.modelId}`;
        const e = by.get(k) ?? { provider: t.providerId, model: t.modelId, ms: [], loads: 0, loadMs: 0 };
        e.ms.push(t.executionTimeMs);
        if ((t.loadMs ?? 0) > 1000) {
          e.loads += 1;
          e.loadMs += t.loadMs!;
        }
        by.set(k, e);
      }
    }
  }
  return [...by.values()].map((e) => {
    const s = e.ms.sort((a, b) => a - b);
    return { provider: e.provider, model: e.model, calls: s.length, medianMs: pct(s, 0.5), p90Ms: pct(s, 0.9), modelLoads: e.loads, modelLoadSeconds: Math.round(e.loadMs / 1000) };
  }).sort((a, b) => b.calls - a.calls);
}

export function registerModelPlatformRoutes(app: Express) {
  // Read-only fleet load view (docs/OPERATING-MODEL.md §9 step 1): memory, loaded models,
  // reserved windows, and measured per-model activity. Nothing here changes a machine.
  app.get('/api/v1/fleet/load', async (_req: Request, res: Response) => {
    const hosts = modelRegistry().hosts ?? {};
    const machines = await Promise.all(
      Object.entries(hosts).map(async ([providerId, facts]) => {
        const p = state.providers.find((x) => x.id === providerId);
        // Only ask machines already known to be online (never poke an offline or unchecked host).
        const loaded = p?.status === 'online' ? await loadedOn(p.baseUrl, p.type) : null;
        const known = loaded?.filter((m) => m.gb != null) ?? [];
        return {
          providerId, ...facts,
          online: p?.status === 'online',
          loaded: loaded?.map((m) => ({ ...m, label: modelRegistry().models[m.model]?.label ?? null })) ?? null,
          loadedGb: loaded && known.length === loaded.length ? Math.round(known.reduce((n, m) => n + m.gb!, 0) * 10) / 10 : null,
          windowNow: activeWindow(facts),
        };
      }),
    );
    res.json({ machines, activity: recentActivity(), measuredAt: new Date().toISOString() });
  });

  app.get('/api/v1/model-platform', (_req: Request, res: Response) => {
    const reg = modelRegistry();
    const deps = deployments();
    const rows = Object.entries(deps).map(([key, d]) => {
      let serving: Record<string, unknown> | null = null;
      let problem: string | null = null;
      if (d.primary && !['laya', 'laya-heads'].includes(d.primary.provider)) {
        try {
          serving = resolveDeployment(key, state.providers) as unknown as Record<string, unknown>;
        } catch (e) {
          problem = e instanceof Error ? e.message : String(e);
        }
      }
      const lock = d.primary ? Object.entries(reg.models).find(([id]) => d.primary!.model.toLowerCase().startsWith(id.toLowerCase()))?.[1]?.roleLock : undefined;
      return { key, ...d, serving, problem, roleLock: lock ?? null };
    });
    res.json({
      useCases: reg.useCases,
      roleLocks: Object.fromEntries(Object.entries(reg.models).filter(([, m]) => m.roleLock).map(([id, m]) => [id, { roleLock: m.roleLock, label: m.label }])),
      deployments: rows,
      trainedLayers: trainedLayers(),
    });
  });
}
