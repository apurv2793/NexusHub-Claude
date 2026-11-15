import type { Express, Request, Response } from '../http.ts';
import { config } from '../config.ts';
import { state } from '../state.ts';
import { activeWindow, modelRegistry, resolveDeployment } from '../modelRegistry.ts';
import { examCases, loadExams } from '../exams/runner.ts';
import { readTimings } from '../services/liveMetrics.ts';
import { activeCalls } from '../services/activeWork.ts';
import { redactProvider } from '../services/providerService.ts';
import { needsYou, recentResults, workNow, type TodayInput } from '../services/today.ts';
import { machineState } from '../../shared/machines.ts';
import { loadedOn } from './modelPlatform.ts';

// Today page (docs/UI-AUDIT-2026-11.md, redesign item 2). Admin, read-only apart from "seen":
//   GET  /api/v1/today            machines now (loaded models + running work), needs you, recent results
//   POST /api/v1/today/reviewed   {kind: 'debate'|'exam', id} — the owner has seen a failed run; it leaves "Needs you"

function input(now: number): TodayInput {
  const reg = modelRegistry();
  return {
    now,
    workflows: state.workflows,
    examRuns: state.examRuns,
    providers: state.providers.map(redactProvider),
    services: reg.services ?? {},
    serviceKeys: state.serviceKeys,
    models: reg.models,
    exams: loadExams().map((e) => ({ useCase: e.useCase, title: e.title, kind: e.kind, cases: examCases(e).length })),
    timings: readTimings(new Date(now - 86_400_000).toISOString()),
    activeCalls: activeCalls(),
    seatProvider: (a) => {
      if (!a.deployment) return a.providerId ?? null;
      try {
        return resolveDeployment(a.deployment, state.providers).provider;
      } catch {
        return null;
      }
    },
  };
}

export function registerTodayRoutes(app: Express) {
  app.get('/api/v1/today', async (_req: Request, res: Response) => {
    const now = Date.now();
    const inp = input(now);
    const hosts = modelRegistry().hosts ?? {};
    const work = workNow(inp, Object.keys(hosts));
    const machines = await Promise.all(
      Object.entries(hosts).map(async ([providerId, facts]) => {
        const p = state.providers.find((x) => x.id === providerId);
        const st = p ? machineState(p, config.localOnly).state : 'not_checked';
        // Only machines already known to be online are asked (never poke an offline or unchecked host).
        const loaded = p?.status === 'online' && p.enabled !== false ? await loadedOn(p.baseUrl, p.type) : null;
        return {
          providerId, label: facts.label, memoryGb: facts.memoryGb ?? null, state: st,
          loaded: loaded?.map((m) => ({ ...m, label: inp.models[m.model]?.label ?? null })) ?? null,
          windowNow: activeWindow(facts),
          work: work.byMachine[providerId] ?? [],
        };
      }),
    );
    res.json({ generatedAt: new Date(now).toISOString(), localOnly: config.localOnly, machines, elsewhere: work.elsewhere, needsYou: needsYou(inp), recent: recentResults(inp) });
  });

  app.post('/api/v1/today/reviewed', (req: Request, res: Response) => {
    const { kind, id } = req.body ?? {};
    const item = kind === 'debate' ? state.workflows.find((w) => w.id === id) : kind === 'exam' ? state.examRuns.find((r) => r.id === id) : undefined;
    if (kind !== 'debate' && kind !== 'exam') return void res.status(400).json({ error: 'kind must be "debate" or "exam"' });
    if (!item) return void res.status(404).json({ error: `No such ${kind}` });
    item.reviewedAt = new Date().toISOString();
    res.json({ id, reviewedAt: item.reviewedAt });
  });
}
