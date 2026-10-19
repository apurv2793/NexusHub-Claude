import type { Express, Request, Response } from '../http.ts';
import { state } from '../state.ts';
import { deployments, modelRegistry } from '../modelRegistry.ts';
import { enqueueExam, examCases, leaderboard, loadExams, type ExamTarget } from '../exams/runner.ts';

// Exam board + model register (docs/STRATEGY.md phase 1, §6a). Admin routes (/api).
//   GET  /api/v1/exams                 exams, case counts, leaderboard (latest run per model)
//   POST /api/v1/exams/:useCase/runs   queue a run {target}
//   GET  /api/v1/exams/runs/:id        one run with every case
//   GET  /api/v1/model-register        every model: curated facts + what the machines report + use + exam scores

/** One headline number per exam kind, for tables. */
function headline(useCase: string, s: Record<string, any> | null): { name: string; value: number | null } {
  const kind = loadExams().find((e) => e.useCase === useCase)?.kind;
  if (kind === 'strategy-format' || kind === 'recipe-format') return { name: 'passes Manifold checks', value: s?.passAll ?? null };
  if (kind === 'yes-no') return { name: 'accuracy', value: s?.accuracy ?? null };
  if (kind === 'manifold-supervisor') return { name: 'passes Manifold checks', value: s?.passAll ?? null };
  if (kind === 'heartbeat') return { name: 'passes heartbeat checks', value: s?.passAll ?? null };
  if (kind === 'checker') return { name: 'passes checker cases', value: s?.passAll ?? null };
  if (kind === 'label') return { name: 'balanced accuracy', value: s?.balancedAccuracy ?? null };
  if (kind === 'code-static') return { name: 'compiles + passes house rules & spec', value: s?.passAll ?? null };
  return { name: 'signed off', value: s?.signedOff ?? null };
}

/** What a machine reports about its models (measured; null = could not ask). */
async function machineModels(p: { id: string; type: string; baseUrl: string }) {
  try {
    const base = p.baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '');
    if (p.type === 'ollama') {
      const [tags, ps] = await Promise.all([
        fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(3000) }).then((r) => r.json()),
        fetch(`${base}/api/ps`, { signal: AbortSignal.timeout(3000) }).then((r) => r.json()).catch(() => ({ models: [] })),
      ]);
      const loaded = new Set((ps.models ?? []).map((m: any) => m.name));
      return (tags.models ?? []).map((m: any) => ({
        model: m.name, provider: p.id, sizeGb: m.size ? Math.round(m.size / 1e8) / 10 : null,
        params: m.details?.parameter_size ?? null, quant: m.details?.quantization_level ?? null,
        arch: m.details?.family ?? null, loaded: loaded.has(m.name),
      }));
    }
    if (p.type === 'lmstudio') {
      const d = await fetch(`${base}/api/v0/models`, { signal: AbortSignal.timeout(3000) }).then((r) => r.json());
      return (d.data ?? []).map((m: any) => ({
        model: m.id, provider: p.id, sizeGb: null, params: null, quant: m.quantization ?? null, arch: m.arch ?? null, loaded: m.state === 'loaded',
      }));
    }
  } catch {
    /* unreachable machine → nothing measured */
  }
  return null;
}

export function registerExamRoutes(app: Express) {
  app.get('/api/v1/exams', (_req: Request, res: Response) => {
    const board = leaderboard();
    res.json({
      exams: loadExams().map((e) => ({
        useCase: e.useCase, title: e.title, kind: e.kind, about: e.about, cases: examCases(e).length,
        results: board.filter((r) => r.useCase === e.useCase).map((r) => ({
          runId: r.id, label: r.label, target: r.target, status: r.status, finishedAt: r.finishedAt, summary: r.summary, headline: headline(e.useCase, r.summary),
        })),
      })),
      running: state.examRuns.filter((r) => r.status === 'running' || r.status === 'queued').map((r) => ({ runId: r.id, useCase: r.useCase, label: r.label, status: r.status, done: r.cases.length, total: r.total })),
    });
  });

  app.post('/api/v1/exams/:useCase/runs', (req: Request, res: Response) => {
    try {
      const run = enqueueExam(req.params.useCase, req.body?.target as ExamTarget);
      res.status(202).json({ runId: run.id, label: run.label, total: run.total, status: run.status });
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });

  app.get('/api/v1/exams/runs/:id', (req: Request, res: Response) => {
    const run = state.examRuns.find((r) => r.id === req.params.id);
    if (!run) return void res.status(404).json({ error: 'No such exam run' });
    res.json({ run });
  });

  app.get('/api/v1/model-register', async (_req: Request, res: Response) => {
    const curated = modelRegistry().models;
    const online = state.providers.filter((p) => p.status === 'online' && ['ollama', 'lmstudio'].includes(p.type));
    const reported = (await Promise.all(online.map(machineModels))).flatMap((x) => x ?? []);
    const deps = deployments();
    const board = leaderboard();
    const ids = [...new Set([...Object.keys(curated), ...reported.map((r: any) => r.model)])];
    const models = ids.map((id) => {
      const c = curated[id] ?? {};
      const usedBy = Object.entries(deps).flatMap(([key, d]) => [
        ...(d.primary?.model === id ? [{ key, as: 'primary' }] : []),
        ...(d.fallbacks ?? []).filter((f) => f.model === id).map(() => ({ key, as: 'fallback' })),
      ]);
      const exams = board
        .filter((r) => (r.target.kind === 'model' && r.target.model === id) || (r.target.kind === 'laya' && id.startsWith('laya-english')))
        .map((r) => ({ useCase: r.useCase, ...headline(r.useCase, r.summary), status: r.status, finishedAt: r.finishedAt, runId: r.id }));
      return {
        id, label: c.label ?? id, family: c.family ?? null, status: c.status ?? 'unregistered', license: c.license ?? null,
        notes: c.notes ?? null, roleLock: c.roleLock ?? null, verdict: c.verdict ?? null,
        where: reported.filter((r: any) => r.model === id), usedBy, exams,
      };
    });
    const order = ['live', 'candidate', 'reserved', 'utility', 'watch', 'retired', 'rejected', 'unregistered'];
    models.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.id.localeCompare(b.id));
    res.json({ models, measuredAt: new Date().toISOString() });
  });
}
