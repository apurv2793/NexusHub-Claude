import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';
import { state } from '../state.ts';
import { toTrash } from '../trash.ts';
import { uid } from '../util.ts';
import { busyIn } from '../routes/machines.ts';
import { enqueueExam, type ExamTarget } from '../exams/runner.ts';
import { answererFor } from './productSettings.ts';
import { answering, recipeFor, runRecipeLive } from './recipeExec.ts';
import { mayStart, planDay, sizeOf, uaeDay, type Measure, type PlanJob, type Slot } from '../../shared/planner.ts';
import { assertLocalOnly, modelRegistry, resolveDeployment, withMode } from '../modelRegistry.ts';
import { localComplete } from './brain.ts';
import { logTiming } from '../routes/services.ts';

// Product extras step 3 (owner-approved design 29 Nov, §3): the execution planner. It keeps the jobs (exams and recipe
// runs, scheduled or on demand), plans each UAE day around quiet hours and bookings, and starts what may start:
// approved patterns by themselves, anything new or changed only after the owner's OK. It measures every run (time,
// model) so a new job learns its size. Live product calls and open chats are never planned.
type DayRun = { start: number; slotEnd: number; end?: number; ok?: boolean; error?: string; result?: string };
type Day = { approved: string[]; approvedAt: string | null; snapshot: Slot[] | null; runs: Record<string, DayRun>; /** "Run now": started by you, in the next free gap. */ now?: string[] };
/** Step 4 (§2.1 queued): a product call answered later. The product collects it at /v1/services/<id>/jobs/<ticket>. */
export type Ticket = { id: string; service: string; deployment: string; caller: string; product: string; recipeId: string; title: string; system: string; prompt: string; createdAt: string; deadlineSeconds?: number;
  status: 'waiting' | 'running' | 'done' | 'failed'; startedAt?: string; finishedAt?: string; text?: string; error?: string; usedFallback?: boolean; reason?: string | null; model?: string; writtenBy?: string[]; recipeLabel?: string; /** when the model stood in: its machine and its own time */ provider?: string; modelMs?: number; jobId: string };
export type PlannerFile = { jobs: PlanJob[]; days: Record<string, Day>; log: Array<{ at: string; what: string }>; tickets?: Record<string, Ticket>; /** per recipe: how long its tickets took (sizing) */ ticketRuns?: Record<string, Measure[]> };
const DAY_MS = 86_400_000;
const FILE = () => process.env.NEXUSHUB_PLANNER_FILE || path.join(ROOT_DIR, 'data', 'planner.json');
export const readPlanner = (): PlannerFile => { try { return { jobs: [], days: {}, log: [], ...JSON.parse(fs.readFileSync(FILE(), 'utf8')) }; } catch { return { jobs: [], days: {}, log: [] }; } };
export const savePlanner = (p: PlannerFile, what?: string) => {
  if (what) p.log = [...p.log, { at: new Date().toISOString(), what }].slice(-300);
  const keep = String(uaeDay(Date.now()) - 14); // two weeks of days
  const week = new Date(Date.now() - 7 * DAY_MS).toISOString();
  if (p.tickets) p.tickets = Object.fromEntries(Object.entries(p.tickets).filter(([, t]) => t.createdAt >= week)); // tickets are kept a week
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

// A queued call's text is in ONE place, its ticket: the question until it is answered, the answer until HOLD_MS after
// that (so the product can collect it). Jobs, day records and the Trash never hold it. A ticket nobody answered in a week fails.
export const HOLD_MS = DAY_MS;
/** Drop every piece of queued text that is no longer needed. True when something changed. */
export function sweepTickets(p: PlannerFile, now = Date.now()): boolean {
  const before = JSON.stringify(p);
  for (const t of Object.values(p.tickets ?? {})) {
    if ((t.status === 'waiting' || t.status === 'running') && now - Date.parse(t.createdAt) >= 7 * DAY_MS) Object.assign(t, { status: 'failed', error: 'not answered within 7 days', finishedAt: new Date(now).toISOString() });
    if (t.finishedAt) { t.system = ''; t.prompt = ''; p.jobs = p.jobs.filter((j) => j.ticket !== t.id); }
    if (t.text !== undefined && t.finishedAt && now - Date.parse(t.finishedAt) >= HOLD_MS) delete t.text;
  }
  p.jobs = p.jobs.filter((j) => !j.ticket || p.tickets?.[j.ticket]); // a job whose ticket is gone has nothing to answer
  for (const j of p.jobs) if (j.ticket && j.recipe) j.recipe.question = '';
  const ours = new Set(Object.values(p.tickets ?? {}).map((t) => t.jobId));
  for (const d of Object.values(p.days)) for (const [id, r] of Object.entries(d.runs)) if (r.result !== undefined && ours.has(id)) delete r.result; // never a result of your own jobs
  return JSON.stringify(p) !== before;
}
/** After a restart: a ticket that was being answered goes back in the queue (its run record is cleared). */
export function recoverTickets(p: PlannerFile): boolean {
  let any = false;
  for (const t of Object.values(p.tickets ?? {})) if (t.status === 'running') { t.status = 'waiting'; delete t.startedAt; for (const d of Object.values(p.days)) if (d.runs[t.jobId]?.end === undefined) delete d.runs[t.jobId]; any = true; }
  return any;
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
  let ok = false, error: string | undefined, result: string | undefined, made: Pick<Ticket, 'writtenBy' | 'recipeLabel'> | undefined;
  try {
    if (j.kind === 'exam' && j.exam) {
      const run = enqueueExam(j.exam.useCase, j.exam.target as ExamTarget);
      for (;;) {
        await new Promise((r) => setTimeout(r, 5000));
        const r = state.examRuns.find((x) => x.id === run.id);
        if (!r || r.status === 'done' || r.status === 'failed' || r.status === 'stopped') { ok = r?.status === 'done'; error = r?.error ?? (r ? undefined : 'the exam run went missing'); break; }
      }
    } else if (j.kind === 'recipe' && j.recipe) {
      if (j.ticket) setTicket(j.ticket, { status: 'running', startedAt: new Date().toISOString() });
      const tk = j.ticket ? readPlanner().tickets?.[j.ticket] : null;
      if (j.ticket && !tk) throw new Error('its ticket is gone');
      // A product's ticket: what is approved for its use case now, never a newer version. Your own job: the recipe as published.
      const ans = tk ? answererFor(tk.deployment)?.a : undefined;
      if (tk && ans?.recipeId !== tk.recipeId) throw new Error('the recipe was switched off meanwhile');
      const rec = ans ? answering(ans, tk!.deployment) : recipeFor(j.recipe.recipeId);
      if (typeof rec === 'string') throw new Error(rec);
      const out = await runRecipeLive(rec.body, tk ? (tk.system ? `${tk.system}\n\n${tk.prompt}` : tk.prompt) : j.recipe.question, 2 * 3600_000, j.recipe.useCase ?? 'planner', { recipeId: j.recipe.recipeId, via: j.ticket ? 'ticket' : 'planner' }, 'lessons' in rec ? rec.lessons : undefined);
      result = out.text.slice(0, j.ticket ? 200_000 : 4000);
      made = { writtenBy: [...new Set(out.stages.map((s) => s.by ?? 'unknown'))], recipeLabel: rec.label };
      ok = true;
    } else throw new Error('the job has nothing to run');
  } catch (e) { error = e instanceof Error ? e.message : String(e); }
  if (j.ticket) await finishTicket(j, ok, result, error, made);
  running.delete(jobId);
  p = readPlanner(); // read again: the owner may have changed things meanwhile
  const end = Date.now(), r = dayOf(p, day).runs[jobId];
  if (r) Object.assign(r, { end, ok, ...(error ? { error: error.slice(0, 300) } : {}), ...(result && !j.ticket ? { result } : {}) });
  const jj = p.jobs.find((x) => x.id === jobId), m: Measure = { at: new Date(now).toISOString(), ms: end - now, ok, model: jj?.model ?? null };
  if (jj?.ticket && jj.recipe) {
    // A ticket's job is done once answered: its measure goes to the recipe (so the next ticket is sized), the job goes.
    p.ticketRuns = { ...(p.ticketRuns ?? {}), [jj.recipe.recipeId]: [...(p.ticketRuns?.[jj.recipe.recipeId] ?? []), m].slice(-10) };
    p.jobs = p.jobs.filter((x) => x.id !== jobId);
  } else if (jj) jj.runs = [...jj.runs, m].slice(-10);
  savePlanner(p, `${ok ? 'Finished' : 'Failed'} ${j.name}${error ? `: ${error.slice(0, 120)}` : ''}`);
}

/** One pass: start every slot that may start now. Exported for tests (they call it through "Run now"). */
export function tick(now = Date.now()) {
  const p = readPlanner();
  if (sweepTickets(p, now)) savePlanner(p);
  const day = uaeDay(now), d = dayOf(p, day);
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
  try { const p = readPlanner(), back = recoverTickets(p); if (sweepTickets(p) || back) savePlanner(p, back ? 'Restarted: queued answers in progress go again' : undefined); } catch { /* the loop tries again */ }
  if (process.env.NEXUSHUB_PLANNER_TICK === 'off') return;
  setInterval(() => { try { tick(); } catch { /* a bad read never stops the loop */ } }, 30_000).unref();
}

export const newJobId = () => uid('job');
export function retireJob(id: string) {
  const p = readPlanner(), j = p.jobs.find((x) => x.id === id);
  if (!j) return false;
  const t = j.ticket ? p.tickets?.[j.ticket] : undefined;
  if (t && (t.status === 'waiting' || t.status === 'running')) { Object.assign(t, { status: 'failed', error: 'its planner job was removed', finishedAt: new Date().toISOString() }); t.system = ''; t.prompt = ''; }
  toTrash('planner-job', id, j.ticket && j.recipe ? { ...j, recipe: { ...j.recipe, question: '' } } : j);
  p.jobs = p.jobs.filter((x) => x.id !== id);
  for (const x of p.jobs) if (x.after === id) x.after = null; // its chain now starts on its own time
  savePlanner(p, `Removed ${j.name} (copy in the Trash)`);
  return true;
}

// ---- Step 4 (design §2.1, queued): tickets for product calls that a recipe answers later.
function setTicket(id: string, patch: Partial<Ticket>) {
  const p = readPlanner(), t = p.tickets?.[id];
  if (!t) return;
  if (t.status === 'failed') return; // removed or timed out meanwhile: nothing is stored for it any more
  Object.assign(t, patch);
  if (patch.finishedAt && t.status === 'done' && t.text) keepTicketAnswer(t); // before the question is dropped
  if (patch.finishedAt) { t.system = ''; t.prompt = ''; } // answered: the question is no longer needed
  savePlanner(p);
  // A finished ticket is the call's real outcome: the call log gets how long the answer took, and apart from that how
  // long it waited for its slot. When the model stood in, the recipe's failed try is `beforeMs` (not the model's time).
  if (patch.finishedAt) {
    const began = Date.parse(t.startedAt ?? t.createdAt), spent = Date.parse(patch.finishedAt) - began, modelMs = t.usedFallback && t.modelMs !== undefined ? t.modelMs : null;
    logTiming({ service: t.service, model: t.usedFallback ? t.model ?? null : `recipe:${t.recipeId}`, provider: t.usedFallback ? t.provider ?? null : 'recipe', caller: t.caller, callerRef: null, pinned: false,
      outcome: t.status === 'done' ? 'ok' : 'error', latencyMs: modelMs ?? spent, ...(modelMs === null ? {} : { beforeMs: Math.max(0, spent - modelMs) }), waitMs: Math.max(0, began - Date.parse(t.createdAt)), deadlineSeconds: t.deadlineSeconds ?? 0,
      ...(t.usedFallback ? { reason: t.reason ?? undefined } : {}), answeredBy: 'recipe' });
  }
}
/** Step 7: a finished ticket's answer is kept like a live call's: only if the service keeps calls, for its retainDays. */
function keepTicketAnswer(t: Ticket) {
  const days = modelRegistry().services?.[t.service]?.retainDays;
  if (!days || state.serviceCalls.some((c) => c.id === t.id)) return;
  const at = new Date(t.finishedAt ?? Date.now());
  state.serviceCalls.push({ id: t.id, service: t.service, caller: t.caller, callerRef: null, at: at.toISOString(), expiresAt: new Date(at.getTime() + days * 86_400_000).toISOString(),
    model: t.usedFallback ? t.model ?? 'model' : `recipe:${t.recipeId}`, provider: t.usedFallback ? t.provider ?? '—' : 'recipe', usedFallback: !!t.usedFallback, input: { system: t.system, prompt: t.prompt },
    options: { json: false, temperature: null, think: null }, output: t.text ?? '', latencyMs: t.modelMs ?? at.getTime() - Date.parse(t.startedAt ?? t.createdAt), ...(t.usedFallback ? {} : { recipeLabel: t.recipeLabel, writtenBy: t.writtenBy }) });
}
/** The recipe answered, or the use case's model answers instead (marked as a fallback); else the ticket failed. */
async function finishTicket(j: PlanJob, ok: boolean, text: string | undefined, error: string | undefined, made?: Pick<Ticket, 'writtenBy' | 'recipeLabel'>) {
  const t = readPlanner().tickets?.[j.ticket!];
  if (!t) return;
  if (ok && text) return setTicket(t.id, { status: 'done', text, finishedAt: new Date().toISOString(), usedFallback: false, reason: null, model: `⛓ ${t.title}`, ...made });
  const reason = `the recipe ${t.title} did not answer (${(error ?? 'no answer').slice(0, 160)}), so the use case's model answered`;
  try {
    const r = resolveDeployment(t.deployment, state.providers, t.service);
    const provider = state.providers.find((x) => x.id === r.provider)!;
    assertLocalOnly(t.service, provider);
    const asked = Date.now();
    const answer = await localComplete(provider, r.model, t.system || 'You are a helpful assistant.', withMode(r.model, r.modeTag, t.prompt), { useCase: t.service, timeoutMs: 600_000 });
    setTicket(t.id, { status: 'done', text: answer, finishedAt: new Date().toISOString(), usedFallback: true, reason, model: r.model, provider: r.provider, modelMs: Date.now() - asked });
  } catch (e) {
    setTicket(t.id, { status: 'failed', error: `${reason.replace(/, so .*$/, '')}; the model failed too: ${e instanceof Error ? e.message : String(e)}`, finishedAt: new Date().toISOString() });
  }
}
/** A queued product call: a ticket now, and a one-off planner job for the next free window on its recipe's machine. */
export function createTicket(x: { service: string; deployment: string; caller: string; product: string; recipeId: string; title: string; system: string; prompt: string; deadlineSeconds?: number; lane: { provider: string; model: string | null } }): Ticket {
  const p = readPlanner(), id = uid('ticket'), jobId = newJobId(), now = new Date().toISOString();
  const t: Ticket = { id, service: x.service, deployment: x.deployment, caller: x.caller, product: x.product, recipeId: x.recipeId, title: x.title, system: x.system, prompt: x.prompt, createdAt: now, deadlineSeconds: x.deadlineSeconds, status: 'waiting', jobId };
  p.tickets = { ...(p.tickets ?? {}), [id]: t };
  p.jobs.push({ id: jobId, name: `⧗ ${x.product} ticket · ${x.service}`, kind: 'recipe', recipe: { recipeId: x.recipeId, question: '', useCase: x.service },
    ...x.lane, pattern: null, approved: true, after: null, neededBy: null, runs: [...(p.ticketRuns?.[x.recipeId] ?? [])], createdAt: now, ticket: id });
  savePlanner(p, `Ticket for ${x.product} (${x.service}) queued`);
  try { tick(); } catch { /* the 30-second loop will try again */ }
  return t;
}
export const ticketOf = (id: string) => readPlanner().tickets?.[id];
