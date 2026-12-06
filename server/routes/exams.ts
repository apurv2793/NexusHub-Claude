import { levelOf, levelRows } from '../../shared/thinkLevels.ts';
import type { Express, Request, Response } from '../http.ts';
import { state } from '../state.ts';
import { deployments, modelRegistry, statusOverrides } from '../modelRegistry.ts';
import { headlineFor } from '../exams/headline.ts';
import { enqueueExam, examCases, leaderboard, loadExams, type ExamTarget } from '../exams/runner.ts';

// Exam board + model register (docs/STRATEGY.md phase 1, §6a). Admin routes (/api).
//   GET  /api/v1/exams                 exams, case counts, leaderboard (latest run per model)
//   POST /api/v1/exams/:useCase/runs   queue a run {target}
//   GET  /api/v1/exams/runs/:id        one run with every case
//   GET  /api/v1/model-register        every model: curated facts + what the machines report + use + exam scores

/** One headline number per exam kind, for tables. */
function headline(useCase: string, s: Record<string, any> | null): { name: string; value: number | null } {
  return headlineFor(loadExams().find((e) => e.useCase === useCase)?.kind, s);
}

/** What a machine reports about its models (measured; null = could not ask). */
// A machine on a slow link (419c over Tailscale took 1.3–5 s on 6 Dec) answers late: wait up to 6 s, and when it still
// does not answer use its last report, so its models do not vanish from the pickers.
// ponytail: in-memory, lost on restart; the first check after a restart still has to succeed.
const lastReport = new Map<string, unknown[]>();
type Machine = { id: string; type: string; baseUrl: string; availableModels?: string[]; resources?: { loadedModelNames?: string[] } };
async function machineModels(p: Machine) {
  const r = await askMachine(p);
  if (r) lastReport.set(p.id, r);
  return r ?? lastKnown(p);
}
/** Last report, else what the watchdog last discovered (kept across restarts). */
function lastKnown(p: Machine): unknown[] | null {
  const loaded = new Set(p.resources?.loadedModelNames ?? []);
  return lastReport.get(p.id) ?? (p.availableModels?.length ? p.availableModels.map((model) => ({ model, provider: p.id, sizeGb: null, params: null, quant: null, arch: null, loaded: loaded.has(model) })) : null);
}
async function askMachine(p: { id: string; type: string; baseUrl: string }): Promise<unknown[] | null> {
  try {
    const base = p.baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '');
    if (p.type === 'ollama') {
      const [tags, ps] = await Promise.all([
        fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(6000) }).then((r) => r.json()),
        fetch(`${base}/api/ps`, { signal: AbortSignal.timeout(6000) }).then((r) => r.json()).catch(() => ({ models: [] })),
      ]);
      const loaded = new Set((ps.models ?? []).map((m: any) => m.name));
      return (tags.models ?? []).map((m: any) => ({
        model: m.name, provider: p.id, sizeGb: m.size ? Math.round(m.size / 1e8) / 10 : null,
        params: m.details?.parameter_size ?? null, quant: m.details?.quantization_level ?? null,
        arch: m.details?.family ?? null, loaded: loaded.has(m.name),
      }));
    }
    if (p.type === 'lmstudio') {
      const d = await fetch(`${base}/api/v0/models`, { signal: AbortSignal.timeout(6000) }).then((r) => r.json());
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
        useCase: e.useCase, title: e.title, kind: e.kind, about: e.about, cases: examCases(e).length, stale: e.stale ?? null,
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
    // A machine the watchdog last saw offline keeps its last report (its models stay listed; the pickers grey them out).
    const machines = state.providers.filter((p) => p.enabled && ['ollama', 'lmstudio'].includes(p.type));
    const reported = (await Promise.all(machines.map((p) => (p.status === 'online' ? machineModels(p) : lastKnown(p))))).flatMap((x) => (x ?? []) as any[]);
    const deps = deployments();
    const board = leaderboard();
    // Ollama reports "name:latest"; the register may hold the bare name (the same model).
    const same = (a: string, b: string) => a.replace(/:latest$/, '') === b.replace(/:latest$/, '');
    const ids = [...new Set([...Object.keys(curated), ...reported.map((r: any) => r.model as string).filter((m) => !Object.keys(curated).some((k) => same(k, m)))])];
    // Phase 8a (MD-2 A): a model with thinking levels has one row per level, scored and used separately.
    const models = ids.flatMap((id) => {
      const c = curated[id] ?? {};
      return levelRows(id, c).map(({ rowId, think, suffix }) => {
        const at = (t: { model: string; think?: string }) => same(t.model, id) && levelOf(t, c) === think;
        const usedBy = Object.entries(deps).flatMap(([key, d]) => [
          ...(d.primary && at(d.primary) ? [{ key, as: 'primary' }] : []),
          ...(d.fallbacks ?? []).filter(at).map(() => ({ key, as: 'fallback' })),
        ]);
        const exams = board
          .filter((r) => (r.target.kind === 'model' && at(r.target)) || (r.target.kind === 'laya' && id.startsWith('laya-english')))
          .map((r) => ({ useCase: r.useCase, ...headline(r.useCase, r.summary), status: r.status, finishedAt: r.finishedAt, runId: r.id }));
        return {
          id: rowId, model: id, think, label: (c.label ?? id) + suffix, family: c.family ?? null, status: statusOverrides()[id] ?? c.status ?? 'unregistered', license: c.license ?? null,
          notes: c.notes ?? null, roleLock: c.roleLock ?? null, verdict: c.verdict ?? null,
          where: reported.filter((r: any) => same(r.model, id)), usedBy, exams,
        };
      });
    });
    const order = ['live', 'candidate', 'reserved', 'utility', 'watch', 'retired', 'rejected', 'unregistered'];
    models.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.id.localeCompare(b.id));
    res.json({ models, measuredAt: new Date().toISOString() });
  });
}
