import type { Express, Request, Response } from '../http.ts';
import fs from 'fs';
import path from 'path';
import { ROOT_DIR } from '../config.ts';
import { REFEREE_CONFIRMS } from '../engine/converge.ts';
import { assertLocalOnly, assertModelAllowed, assertNotExcluded, deployments, isYugaModel, modelRegistry, promoteDeployment, rollbackDeployment } from '../modelRegistry.ts';
import { promoteBlock, trialJobs } from '../services/trial.ts';
import { state } from '../state.ts';
import { productFor, recordDecision } from '../services/productHistory.ts';
import { calendarSnapshot } from './services.ts';
import type { ShadowCall } from '../services/shadow.ts';
import type { ServiceCall } from '../services/retention.ts';

// Training & versions + Calendar screens (docs/UI-MERGE-PLAN.md): read what training produced,
// what runs in shadow, and let the owner promote or roll back a deployment (docs/MODEL-LIFECYCLE.md §3).

const TRAINER = process.env.NEXUSHUB_TRAINER_DIR || path.join(ROOT_DIR, 'trainer');

const readJson = (p: string) => {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
};

/** Every trained version under trainer/runs/<use case>[.<base>]/<version>/ with its meta and held-out result. */
export function trainedVersions() {
  const runs = path.join(TRAINER, 'runs');
  if (!fs.existsSync(runs)) return [];
  return fs.readdirSync(runs).flatMap((folder) =>
    fs.readdirSync(path.join(runs, folder)).filter((v) => v.startsWith('v')).map((version) => {
      const dir = path.join(runs, folder, version);
      const meta = readJson(path.join(dir, 'meta.json')) ?? {};
      const held = readJson(path.join(dir, 'eval-heldout.json'));
      return {
        folder,
        version,
        useCase: meta.use_case ?? folder,
        base: meta.base ?? null,
        kind: meta.kind ?? 'laya head',
        status: meta.status ?? 'trained',
        created: meta.created ?? null,
        trainRows: typeof meta.data?.train === 'number' ? meta.data.train : meta.data?.train?.rows ?? null,
        dataQuality: meta.data_quality ?? null,
        heldout: held?.overall ?? null,
        decisionThreshold: meta.decision_threshold?.value ?? null,
        ownerExam: meta.owner_exam ?? null,
        gatePassed: meta.gate?.passed ?? null,
      };
    }),
  ).sort((a, b) => b.version.localeCompare(a.version));
}

/** Shadow candidates' answers on real debate turns, against the live referee's (Laya, p >= REFEREE_CONFIRMS). */
export function shadowSummary() {
  type ByVote = Record<string, { turns: number; yes: number }>;
  const per = new Map<string, { name: string; version?: string; turns: number; endorses: number; errors: number; agreesWithLive: number; comparable: number; byVote: ByVote }>();
  // The live referee's answers split the same way, so the two can be compared per vote. A vote word is not the truth:
  // AMEND can be a minor tweak (still endorses) or a precondition (does not) — the owner labels the disagreements.
  const live: { byVote: ByVote } = { byVote: {} };
  const bump = (b: ByVote, vote: string, yes: boolean) => {
    b[vote] ??= { turns: 0, yes: 0 };
    b[vote].turns++;
    if (yes) b[vote].yes++;
  };
  let turns = 0;
  for (const wf of state.workflows) {
    for (const round of wf.rounds ?? []) {
      const rat = round.ratification;
      for (const t of rat?.refereeShadow ?? []) {
        turns++;
        const liveP = rat?.referee?.find((r) => r.agentId === t.agentId);
        const vote = rat?.votes?.find((v) => v.agentId === t.agentId)?.vote ?? 'none';
        if (liveP && t.shadow?.length) bump(live.byVote, vote, liveP.p >= REFEREE_CONFIRMS);
        for (const s of t.shadow ?? []) {
          const row = per.get(s.name) ?? { name: s.name, version: s.version, turns: 0, endorses: 0, errors: 0, agreesWithLive: 0, comparable: 0, byVote: {} };
          row.turns++;
          if (s.error || typeof s.p !== 'number') row.errors++;
          else {
            const endorses = s.p >= (s.threshold ?? 0.5);
            if (endorses) row.endorses++;
            bump(row.byVote, vote, endorses);
            if (liveP) {
              row.comparable++;
              if (endorses === liveP.p >= REFEREE_CONFIRMS) row.agreesWithLive++;
            }
          }
          per.set(s.name, row);
        }
      }
    }
  }
  return { turns, live, candidates: [...per.values()], config: readJson(path.join(TRAINER, 'shadow.json')) };
}

/** Owner, 25 Nov 2026 (G-2): a shadow model may be promoted after this many real requests, passing the check at least
 *  as often as the main model, with no engine-rule breaks. The owner still presses Promote. */
export const SHADOW_PROMOTE_MIN_PAIRS = 20;
type ShadowTally = { pairs: number; measured: number; passed: number; mainPassed: number; rulesBroken: number; notMeasured: number; skippedBusy: number; medianMs: number | null; mainMedianMs: number | null };
const mid = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : null);

/** Shadow answers vs the real ones, per service and candidate (each thinking level is its own row). A pair counts only
 *  when BOTH answers were really checked and the real one came from the job's current main model. `skippedBusy` and
 *  `notMeasured` show what was lost. Measured counts only; null = not measured. */
export function shadowModelsSummary(calls: ServiceCall[] = state.serviceCalls, shadows: ShadowCall[] = state.shadowCalls,
  mainOf: (service: string) => string | null = (s) => deployments()[modelRegistry().services?.[s]?.deployment ?? '']?.primary?.model ?? null) {
  const byId = new Map(calls.map((c) => [c.id, c]));
  const out: Record<string, { main: string | null; models: Record<string, ShadowTally>; readyToPromote: string[] }> = {};
  const times = new Map<ShadowTally, { own: number[]; main: number[] }>();
  for (const sh of shadows) {
    const o = (out[sh.service] ??= { main: mainOf(sh.service), models: {}, readyToPromote: [] });
    const real = byId.get(sh.shadowOf);
    if (!sh.skipped && real?.model !== o.main) continue; // its real call expired, or another model was main then
    const key = sh.options.think == null ? sh.model : `${sh.model} (thinking: ${sh.options.think})`;
    const m = (o.models[key] ??= { pairs: 0, measured: 0, passed: 0, mainPassed: 0, rulesBroken: 0, notMeasured: 0, skippedBusy: 0, medianMs: null, mainMedianMs: null });
    if (sh.skipped) { m.skippedBusy++; continue; }
    m.pairs++;
    if (sh.check?.rulesBroken.length) m.rulesBroken++;
    if (typeof sh.check?.pass === 'boolean' && typeof real!.check?.pass === 'boolean') {
      m.measured++;
      if (sh.check.pass) m.passed++;
      if (real!.check.pass) m.mainPassed++;
    } else m.notMeasured++;
    const t = times.get(m) ?? { own: [], main: [] };
    times.set(m, t);
    if (sh.output) { t.own.push(sh.latencyMs); t.main.push(real!.latencyMs); }
  }
  for (const [m, t] of times) Object.assign(m, { medianMs: mid(t.own), mainMedianMs: mid(t.main) });
  for (const o of Object.values(out)) {
    o.readyToPromote = Object.entries(o.models)
      .filter(([, m]) => m.measured >= SHADOW_PROMOTE_MIN_PAIRS && m.rulesBroken === 0 && m.passed >= m.mainPassed)
      .map(([k]) => k);
  }
  return out;
}

export function registerTrainingRoutes(app: Express) {
  app.get('/api/v1/training/shadow-models', (_req: Request, res: Response) => {
    res.json({ bar: { minPairs: SHADOW_PROMOTE_MIN_PAIRS }, services: shadowModelsSummary() });
  });

  app.get('/api/v1/training/versions', (_req: Request, res: Response) => {
    res.json({ versions: trainedVersions() });
  });

  app.get('/api/v1/training/shadow', (_req: Request, res: Response) => {
    res.json(shadowSummary());
  });

  app.get('/api/v1/calendar', (_req: Request, res: Response) => {
    res.json(calendarSnapshot());
  });

  app.get('/api/v1/deployments', (_req: Request, res: Response) => {
    res.json({ deployments: deployments() });
  });

  // Phase 8b (MD-1 A): the trial lane for one candidate row (model + level): every job beside its current main.
  app.get('/api/v1/deployments/trial', (req: Request, res: Response) => {
    const model = String(req.query.model ?? ''), think = req.query.think ? String(req.query.think) : undefined;
    if (!model) return void res.status(400).json({ error: 'Send ?model= (and &think= for a level).' });
    if (isYugaModel(model)) return void res.status(400).json({ error: 'YUGA models are never offered.' });
    res.json({ model, think: think ?? null, jobs: trialJobs({ model, think }) });
  });

  app.post('/api/v1/deployments/:key/promote', (req: Request, res: Response) => {
    const { provider, model, think } = req.body ?? {};
    if (typeof provider !== 'string' || typeof model !== 'string' || !provider || !model || (think !== undefined && typeof think !== 'string')) {
      res.status(400).json({ error: 'Send { provider, model } for the version to promote.' });
      return;
    }
    try {
      const key = String(req.params.key);
      const p = state.providers.find((x) => x.id === provider);
      assertLocalOnly(key, p); // W6: a cloud provider can never be promoted into a manifold.* deployment
      assertLocalOnly(deployments()[key]?.useCase, p);
      // Phase 8b (MD-1): YUGA's models never serve another job; role locks hold; the level must be one the model takes;
      // and a model that scores lower than the current main on the job's exam is refused.
      if (isYugaModel(model)) throw new Error('YUGA models are never used for anything else.');
      assertModelAllowed(model, deployments()[key]?.useCase ?? key);
      assertNotExcluded(model, key, deployments()[key]?.useCase);
      const levels = modelRegistry().models[model]?.thinkLevels ?? [];
      if (think !== undefined && !levels.includes(think)) throw new Error(`"${think}" is not one of ${model}'s thinking levels (${levels.join(', ') || 'none'}).`);
      const target = { provider, model, ...(think ? { think } : {}) };
      const block = promoteBlock(key, target);
      if (block) throw new Error(block);
      const deployment = promoteDeployment(key, target, state.providers.map((p) => p.id));
      recordDecision(productFor(deployments()[key]?.useCase ?? key), `${key}: main model is now ${model}${think ? ` (${think})` : ''} on ${provider}`, typeof req.body?.why === 'string' ? req.body.why : null);
      res.json({ key: req.params.key, deployment });
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });

  app.post('/api/v1/deployments/:key/rollback', (req: Request, res: Response) => {
    try {
      const key = String(req.params.key), deployment = rollbackDeployment(key, state.providers.map((p) => p.id));
      recordDecision(productFor(deployments()[key]?.useCase ?? key), `${key}: rolled back to ${deployment.primary?.model ?? 'the previous main'}`, typeof req.body?.why === 'string' ? req.body.why : null);
      res.json({ key, deployment });
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });
}
