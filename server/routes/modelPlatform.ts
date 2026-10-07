import fs from 'fs';
import path from 'path';
import type { Express, Request, Response } from 'express';
import { ROOT_DIR } from '../config.ts';
import { state } from '../state.ts';
import { deployments, modelRegistry, resolveDeployment } from '../modelRegistry.ts';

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

export function registerModelPlatformRoutes(app: Express) {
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
