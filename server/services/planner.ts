import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';
import { state } from '../state.ts';
import { toTrash } from '../trash.ts';
import { uid } from '../util.ts';
import { busyIn } from '../routes/machines.ts';
import { enqueueExam, type ExamTarget } from '../exams/runner.ts';
import { recipeFor, runRecipeLive } from './recipeExec.ts';
import { mayStart, planDay, sizeOf, uaeDay, type PlanJob, type Slot } from '../../shared/planner.ts';

// Product extras step 3 (owner-approved design 29 Nov, §3): the execution planner. It keeps the jobs (exams and recipe
// runs, scheduled or on demand), plans each UAE day around quiet hours and bookings, and starts what may start:
// approved patterns by themselves, anything new or changed only after the owner's OK. It measures every run (time,
// model) so a new job learns its size. Live product calls and open chats are never planned.
type DayRun = { start: number; slotEnd: number; end?: number; ok?: boolean; error?: string; result?: string };
type Day = { approved: string[]; approvedAt: string | null; snapshot: Slot[] | null; runs: Record<string, DayRun>; /** "Run now": started by you, in the next free gap. */ now?: string[] };
export type PlannerFile = { jobs: PlanJob[]; days: Record<string, Day>; log: Array<{ at: string; what: string }> };
const FILE = () => process.env.NEXUSHUB_PLANNER_FILE || path.join(ROOT_DIR, 'data', 'planner.json');
export const readPlanner = (): PlannerFile => { try { return { jobs: [], days: {}, log: [], ...JSON.parse(fs.readFileSync(FILE(), 'utf8')) }; } catch { return { jobs: [], days: {}, log: [] }; } };
export const savePlanner = (p: PlannerFile, what?: string) => {
  if (what) p.log = [...p.log, { at: new Date().toISOString(), what }].slice(-300);
  const keep = String(uaeDay(Date.now()) - 14); // two weeks of days
  p.days = Object.fromEntries(Object.entries(p.days).filter(([d]) => d >= keep));
  writeJsonAtomic(FILE(), p);
};
export const dayOf = (p: PlannerFile, day: number): Day => (p.days[day] ??= { approved: [], approvedAt: null, snapshot: null, runs: {} });

/** Today's slots that are running or done stay where they are; a running one that went long holds its machine. */
export function fixedSlots(p: PlannerFile, day: number, now: number): Slot[] {
  return Object.entries(dayOf(p, day).runs).map(([jobId, r]) => {
    const j = p.jobs.find((x) => x.id === jobId);
    return { jobId, provider: j?.provider ?? '?', start: r.start, end: r.end ?? Math.max(r.slotEnd, now + 60_000), status: 'pattern' as const, note: r.end ? null : 'running' };
  });
}
export function planFor(p: PlannerFile, day: number, now = Date.now()) {
  return planDay(p.jobs, day, busyIn, now, day === uaeDay(now) ? fixedSlots(p, day, now) : []);
}

const running = new Set<string>();
/** Start one job and record how it went. Exams wait for their run to finish; recipe runs answer their question. */
async function start(jobId: string, slot: Slot) {
  const now = Date.now(), day = uaeDay(now);
  let p = readPlanner();
  const j = p.jobs.find((x) => x.id === jobId);
  if (!j || running.has(jobId)) return;
  running.add(jobId);
  dayOf(p, day).runs[jobId] = { start: now, slotEnd: slot.end };
  savePlanner(p, `Started ${j.name}`);
  let ok = false, error: string | undefined, result: string | undefined;
  try {
    if (j.kind === 'exam' && j.exam) {
      const run = enqueueExam(j.exam.useCase, j.exam.target as ExamTarget);
      for (;;) {
        await new Promise((r) => setTimeout(r, 5000));
        const r = state.examRuns.find((x) => x.id === run.id);
        if (!r || r.status === 'done' || r.status === 'failed' || r.status === 'stopped') { ok = r?.status === 'done'; error = r?.error ?? (r ? undefined : 'the exam run went missing'); break; }
      }
    } else if (j.kind === 'recipe' && j.recipe) {
      const rec = recipeFor(j.recipe.recipeId, j.recipe.useCase ?? 'planner');
      if (typeof rec === 'string') throw new Error(rec);
      result = (await runRecipeLive(rec.body, j.recipe.question, 2 * 3600_000, j.recipe.useCase ?? 'planner')).text.slice(0, 4000);
      ok = true;
    } else throw new Error('the job has nothing to run');
  } catch (e) { error = e instanceof Error ? e.message : String(e); }
  running.delete(jobId);
  p = readPlanner(); // read again: the owner may have changed things meanwhile
  const end = Date.now(), r = dayOf(p, day).runs[jobId];
  if (r) Object.assign(r, { end, ok, ...(error ? { error: error.slice(0, 300) } : {}), ...(result ? { result } : {}) });
  const jj = p.jobs.find((x) => x.id === jobId);
  if (jj) jj.runs = [...jj.runs, { at: new Date(now).toISOString(), ms: end - now, ok, model: jj.model }].slice(-10);
  savePlanner(p, `${ok ? 'Finished' : 'Failed'} ${j.name}${error ? `: ${error.slice(0, 120)}` : ''}`);
}

/** One pass: start every slot that may start now. Exported for tests (they call it through "Run now"). */
export function tick(now = Date.now()) {
  const p = readPlanner(), day = uaeDay(now), d = dayOf(p, day);
  const { slots } = planFor(p, day, now);
  const doneOk = (id: string) => d.runs[id]?.ok === true;
  // "Run now" (on demand): as soon as its machine has a free gap — not in quiet hours, a booking or another job.
  const fixed = fixedSlots(p, day, now);
  for (const id of d.now ?? []) {
    const j = p.jobs.find((x) => x.id === id);
    if (!j || d.runs[id] || running.has(id) || (j.after && !doneOk(j.after))) continue;
    const ms = sizeOf(j).ms, busy = [...busyIn(j.provider, now, now + ms), ...fixed.filter((s) => s.provider === j.provider).map((s) => [s.start, s.end] as [number, number])];
    if (!busy.some(([a, b]) => a < now + ms && now < b)) void start(id, { jobId: id, provider: j.provider, start: now, end: now + ms, status: 'new', note: 'run now' });
  }
  for (const s of slots) {
    if (d.runs[s.jobId] || running.has(s.jobId)) continue;
    const j = p.jobs.find((x) => x.id === s.jobId);
    if (j && mayStart(s, j, d.approved, doneOk, now).ok) void start(j.id, s);
  }
}
export function startPlanner() {
  if (process.env.NEXUSHUB_PLANNER_TICK === 'off') return;
  setInterval(() => { try { tick(); } catch { /* a bad read never stops the loop */ } }, 30_000).unref();
}

export const newJobId = () => uid('job');
export function retireJob(id: string) {
  const p = readPlanner(), j = p.jobs.find((x) => x.id === id);
  if (!j) return false;
  toTrash('planner-job', id, j);
  p.jobs = p.jobs.filter((x) => x.id !== id);
  for (const x of p.jobs) if (x.after === id) x.after = null; // its chain now starts on its own time
  savePlanner(p, `Removed ${j.name} (copy in the Trash)`);
  return true;
}
