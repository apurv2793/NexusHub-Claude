import type { Express, Request, Response } from '../http.ts';
import { state } from '../state.ts';
import { loadExams } from '../exams/runner.ts';
import { recipeFor } from '../services/recipeExec.ts';
import type { RecipeBody } from '../../shared/recipes.ts';
import { stageSlot } from './recipes.ts';
import { busyIn } from './machines.ts';
const LANES = ['ollama-419c', 'ollama-macbook', 'lmstudio-macbook'];
import { dayOf, newJobId, planFor, readPlanner, retireJob, savePlanner, tick } from '../services/planner.ts';
import { dayStart, sizeOf, uaeDay, validHm, validPattern, type PlanJob } from '../../shared/planner.ts';
import { productFor, recordDecision } from '../services/productHistory.ts';
import { recipeOwner } from '../services/productSettings.ts';

/** A plan approval goes in the History of each product whose jobs it covers. */
const jobProduct = (j: PlanJob) => (j.exam ? productFor(j.exam.useCase) : j.recipe ? productFor(j.recipe.useCase) ?? recipeOwner(j.recipe.recipeId) : null);
function recordPlan(jobs: PlanJob[], what: string) {
  for (const prod of new Set(jobs.map(jobProduct))) recordDecision(prod, `${what}: ${jobs.filter((j) => jobProduct(j) === prod).map((j) => j.name).join(', ')}`);
}

// Product extras step 3 (owner-approved design 29 Nov, §3): Machines › Planner. Jobs (exams and recipe runs, once or
// daily/weekly), today's and tomorrow's plan, approving it, and "Run now" for on-demand work in the next free gap.
class Bad extends Error { constructor(msg: string, public status = 400) { super(msg); } }
const route = (fn: (req: Request) => unknown) => (req: Request, res: Response) => {
  try { res.json(fn(req)); } catch (e) { res.status(e instanceof Bad ? e.status : 500).json({ error: e instanceof Error ? e.message : String(e) }); }
};
const text = (v: unknown, what: string, max: number) => { if (typeof v !== 'string' || !v.trim() || v.length > max) throw new Bad(`${what} is needed, at most ${max} characters.`); return v.trim(); };

/** Where a job runs and what it loads: an exam's model, or a recipe's first local stage. */
export function laneOf(kind: 'exam' | 'recipe', b: Record<string, any>): { provider: string; model: string | null } {
  if (kind === 'exam' && b.exam?.target?.kind === 'model') return { provider: String(b.exam.target.provider), model: String(b.exam.target.model) };
  const rid = kind === 'exam' ? b.exam?.target?.recipeId : b.recipe?.recipeId;
  const r = b.body ? { body: b.body as RecipeBody } : rid ? recipeFor(String(rid)) : null; // an approved version, or the recipe as published
  if (r && typeof r !== 'string') for (const st of r.body.stages) {
    const s = st.ai && !st.ai.startsWith('cloud:') ? stageSlot(st) : null;
    if (s && typeof s !== 'string' && s.kind === 'local') { const [prov, ...m] = s.key.slice('local:'.length).split('/'); return { provider: prov, model: m.join('/') }; }
  }
  return { provider: 'ollama-419c', model: null };
}
function checkJob(b: Record<string, any>, jobs: PlanJob[], self?: string) {
  if (!validPattern(b.pattern ?? null)) throw new Bad('Repeat is once, every day at HH:MM, or every week on a day at HH:MM.');
  if (b.neededBy != null && b.neededBy !== '' && !validHm(b.neededBy)) throw new Bad('"Needed by" is a time like 09:00.');
  if (b.after != null && b.after !== '' && (b.after === self || !jobs.some((j) => j.id === b.after))) throw new Bad('"After" must name another job.');
}

export function registerPlannerRoutes(app: Express) {
  const view = (day: number) => {
    const p = readPlanner(), d = dayOf(p, day), { slots, unplaced } = planFor(p, day);
    return { day, date: new Date(dayStart(day) + 4 * 3600_000).toISOString().slice(0, 10), slots, unplaced, approved: d.approved, approvedAt: d.approvedAt,
      runs: Object.fromEntries(Object.entries(d.runs).map(([k, r]) => [k, { start: r.start, end: r.end ?? null, ok: r.ok ?? null, error: r.error ?? null }])),
      waiting: slots.filter((s) => s.status !== 'pattern' && !d.approved.includes(s.jobId) && !d.runs[s.jobId]).length,
      // What the page shades: each machine's quiet hours and bookings that day.
      busy: Object.fromEntries(LANES.map((pr) => [pr, busyIn(pr, dayStart(day), dayStart(day + 1))])) };
  };
  app.get('/api/v1/planner', route(() => {
    const p = readPlanner(), today = uaeDay(Date.now());
    return { jobs: p.jobs.map((j) => ({ ...j, size: sizeOf(j) })), today: view(today), tomorrow: view(today + 1), log: p.log.slice(-30) };
  }));

  app.post('/api/v1/planner/jobs', route((req) => {
    const b = req.body ?? {}, p = readPlanner();
    const kind = b.kind === 'recipe' ? 'recipe' : b.kind === 'exam' ? 'exam' : null;
    if (!kind) throw new Bad('A job is an exam or a recipe run.');
    checkJob(b, p.jobs);
    let exam: PlanJob['exam'], recipe: PlanJob['recipe'];
    if (kind === 'exam') {
      const uc = text(b.exam?.useCase, 'The exam', 120), def = loadExams().find((e) => e.useCase === uc);
      if (!def || def.stale) throw new Bad(`No exam to run for "${uc}".`);
      const t = b.exam?.target ?? {};
      if (t.kind === 'model') { if (!state.providers.some((x) => x.id === t.provider) || typeof t.model !== 'string' || !t.model) throw new Bad('Pick the machine and model the exam runs on.'); exam = { useCase: uc, target: { kind: 'model', provider: t.provider, model: t.model } }; }
      else if (t.kind === 'recipe') { const r = recipeFor(String(t.recipeId ?? '')); if (typeof r === 'string') throw new Bad(r); exam = { useCase: uc, target: { kind: 'recipe', recipeId: String(t.recipeId) } }; }
      else throw new Bad('An exam runs on a model or a recipe.');
    } else {
      const rid = text(b.recipe?.recipeId, 'The recipe', 120), uc = b.recipe?.useCase ? String(b.recipe.useCase) : undefined;
      const r = recipeFor(rid);
      if (typeof r === 'string') throw new Bad(r);
      recipe = { recipeId: rid, question: text(b.recipe?.question, 'The question', 4000), ...(uc ? { useCase: uc } : {}) };
    }
    const j: PlanJob = { id: newJobId(), name: text(b.name, 'A name', 80), kind, ...(exam ? { exam } : {}), ...(recipe ? { recipe } : {}), ...laneOf(kind, b),
      pattern: b.pattern ?? null, approved: false, after: b.after || null, neededBy: b.neededBy || null, runs: [], createdAt: new Date().toISOString() };
    p.jobs.push(j);
    savePlanner(p, `Added ${j.name}`);
    return { job: j };
  }));

  app.put('/api/v1/planner/jobs/:id', route((req) => {
    const p = readPlanner(), j = p.jobs.find((x) => x.id === req.params.id), b = req.body ?? {};
    if (!j) throw new Bad('No such job.', 404);
    checkJob({ pattern: j.pattern, after: j.after, neededBy: j.neededBy, ...b }, p.jobs, j.id);
    if (b.name !== undefined) j.name = text(b.name, 'A name', 80);
    if (b.pattern !== undefined) j.pattern = b.pattern;
    if (b.after !== undefined) j.after = b.after || null;
    if (b.neededBy !== undefined) j.neededBy = b.neededBy || null;
    j.approved = false; // a changed job waits for your OK again
    savePlanner(p, `Changed ${j.name}: waits for your OK`);
    return { job: j };
  }));

  app.delete('/api/v1/planner/jobs/:id', route((req) => { if (!retireJob(String(req.params.id))) throw new Bad('No such job.', 404); return { ok: true }; }));

  // Approve a day's plan: all of it, or the jobs named. Approving a pattern makes it repeat by itself.
  app.post('/api/v1/planner/days/:which/approve', route((req) => {
    const which = req.params.which, today = uaeDay(Date.now());
    if (which !== 'today' && which !== 'tomorrow') throw new Bad('Approve "today" or "tomorrow".');
    const day = which === 'today' ? today : today + 1, p = readPlanner(), d = dayOf(p, day), { slots } = planFor(p, day);
    const ids: string[] = Array.isArray(req.body?.jobIds) ? req.body.jobIds.map(String) : slots.map((s) => s.jobId);
    if (ids.some((id) => !p.jobs.some((j) => j.id === id))) throw new Bad('Approve only jobs in the plan.');
    d.approved = [...new Set([...d.approved, ...ids])];
    d.approvedAt = new Date().toISOString();
    d.snapshot = slots;
    for (const j of p.jobs) if (ids.includes(j.id) && j.pattern) j.approved = true;
    savePlanner(p, `Approved ${ids.length} job${ids.length === 1 ? '' : 's'} for ${which}`);
    recordPlan(p.jobs.filter((j) => ids.includes(j.id) && !j.ticket), `Plan approved for ${which}`);
    return view(day);
  }));

  // On demand: you start it yourself; it goes in the next free gap on its machine (now, if the machine is free).
  app.post('/api/v1/planner/jobs/:id/run-now', route((req) => {
    const p = readPlanner(), j = p.jobs.find((x) => x.id === req.params.id), day = uaeDay(Date.now());
    if (!j) throw new Bad('No such job.', 404);
    const d = dayOf(p, day);
    if (d.runs[j.id] && d.runs[j.id].end === undefined) throw new Bad(`${j.name} is already running.`, 409);
    delete d.runs[j.id]; // a second run today replaces the first one's record (its measure is kept on the job)
    d.approved = [...new Set([...d.approved, j.id])];
    d.now = [...new Set([...(d.now ?? []), j.id])];
    savePlanner(p, `Run now: ${j.name}`);
    recordPlan([j], 'Run now');
    tick();
    return view(day);
  }));
}
export const plannerWaiting = () => {
  const p = readPlanner(), day = uaeDay(Date.now()) + 1, d = dayOf(p, day), { slots } = planFor(p, day);
  return slots.filter((s) => s.status !== 'pattern' && !d.approved.includes(s.jobId)).length;
};
export const plannerMoved = () => {
  const p = readPlanner(), day = uaeDay(Date.now()), d = dayOf(p, day);
  if (!d.snapshot) return 0;
  const { slots } = planFor(p, day);
  return slots.filter((s) => !d.runs[s.jobId] && Math.abs((d.snapshot!.find((x) => x.jobId === s.jobId)?.start ?? s.start) - s.start) > 10 * 60_000).length;
};
