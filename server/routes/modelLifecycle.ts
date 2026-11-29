import type { Express, Request, Response } from '../http.ts';
import { state } from '../state.ts';
import { productFor, recordDecision } from '../services/productHistory.ts';
import { assertLocalOnly, assertModelAllowed, assertNotExcluded, deployments, isYugaModel, modelRegistry, setFallback, setStatusOverride, statusOverrides } from '../modelRegistry.ts';

// Studio v2 › Models (spec: Models features, owner 19 Nov): promote a candidate as a backup for chosen use cases,
// take it out again, retire a model (refused while it is a main), bring it back. YUGA models are never touched.
const isYuga = isYugaModel;

export function registerModelLifecycleRoutes(app: Express) {
  app.post('/api/v1/deployments/:key/backup', (req: Request, res: Response) => {
    const { provider, model, remove } = (req.body ?? {}) as { provider?: unknown; model?: unknown; remove?: unknown };
    if (typeof provider !== 'string' || typeof model !== 'string' || !provider || !model) return void res.status(400).json({ error: 'Send { provider, model }.' });
    if (isYuga(model)) return void res.status(400).json({ error: 'YUGA models are never used for anything else.' });
    try {
      const key = String(req.params.key);
      const p = state.providers.find((x) => x.id === provider);
      assertLocalOnly(key, p); // a cloud model can never back up a manifold.* job
      assertLocalOnly(deployments()[key]?.useCase, p);
      assertModelAllowed(model, deployments()[key]?.useCase ?? key);
      if (remove !== true) assertNotExcluded(model, key, deployments()[key]?.useCase);
      const deployment = setFallback(key, { provider, model }, remove === true, state.providers.map((x) => x.id));
      recordDecision(productFor(deployments()[key]?.useCase ?? key), `${key}: ${model} ${remove === true ? 'taken off as' : 'added as'} a backup`, typeof req.body?.why === 'string' ? req.body.why : null);
      res.json({ key, deployment });
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });

  app.post('/api/v1/models/:id/retire', (req: Request, res: Response) => {
    const id = String(req.params.id);
    if (!modelRegistry().models[id]) return void res.status(404).json({ error: 'No such model in the register.' });
    if (isYuga(id)) return void res.status(400).json({ error: 'YUGA models are never touched.' });
    const deps = deployments();
    const mains = Object.entries(deps).filter(([, d]) => d.primary?.model === id).map(([k]) => k);
    if (mains.length) return void res.status(409).json({ error: `Not retired: it is the main for ${mains.join(', ')}. Change those on the use-case map first.` });
    const backups = Object.entries(deps).filter(([, d]) => d.fallbacks?.some((f) => f.model === id));
    for (const [key, d] of backups) for (const f of (d.fallbacks ?? []).filter((x) => x.model === id)) setFallback(key, f, true);
    for (const [key, d] of backups) recordDecision(productFor(d.useCase ?? key), `${key}: ${id} taken off as a backup (model retired)`);
    setStatusOverride(id, 'retired');
    res.json({ retired: id, removedAsBackupFrom: backups.map(([k]) => k) });
  });

  app.post('/api/v1/models/:id/restore', (req: Request, res: Response) => {
    const id = String(req.params.id);
    if (statusOverrides()[id] !== 'retired') return void res.status(404).json({ error: 'That model was not retired here.' });
    setStatusOverride(id, null);
    res.json({ restored: id, note: 'It is back in the register; add it as a backup again where you want it.' });
  });
}
