// Product extras step 3 (owner-approved design 29 Nov, §3 "The execution planner"): which scheduled and on-demand
// jobs run when, on which machine. Pure: the server, the Planner page and the tests share it. Live product calls and
// open chats are not planned (they answer at once). Times are milliseconds; days are UAE days (UTC+4).
export const UAE_MS = 4 * 3600_000;
export const DAY = 86_400_000;
export const LEARN_RUNS = 3;
export const NEW_SLOT_MIN = 30;

export type Pattern = { every: 'day' | 'week'; at: string; weekday?: number } | null;
export interface Measure { at: string; ms: number; ok: boolean; model?: string | null }
export interface PlanJob {
  id: string; name: string; kind: 'exam' | 'recipe';
  exam?: { useCase: string; target: Record<string, unknown> };
  recipe?: { recipeId: string; question: string; useCase?: string };
  /** The machine lane it runs on (a provider id, e.g. ollama-419c) and the model it loads (for grouping). */
  provider: string; model: string | null;
  /** null = once, as soon as a free gap allows (on demand). */
  pattern: Pattern;
  /** You approved this pattern: it runs by itself. Any change sets it back to false. */
  approved: boolean;
  /** Chain: starts only after this job finished well the same day. */
  after: string | null;
  /** "HH:MM" (UAE) it must be done by, or null. */
  neededBy: string | null;
  runs: Measure[];
  createdAt: string;
  /** Step 4: a queued product call this job answers (approved by the owner's switch of the use case to the recipe). */
  ticket?: string;
}
export type SlotStatus = 'pattern' | 'new' | 'learning';
export interface Slot { jobId: string; provider: string; start: number; end: number; status: SlotStatus; note: string | null }

export const uaeDay = (ms: number) => Math.floor((ms + UAE_MS) / DAY);
export const dayStart = (day: number) => day * DAY - UAE_MS;
export const hm = (day: number, s: string) => dayStart(day) + (Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5))) * 60_000;
export const clock = (ms: number) => new Date(ms + UAE_MS).toISOString().slice(11, 16);
const isHm = (s: unknown) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export const validPattern = (p: unknown): p is Pattern => p === null || (!!p && typeof p === 'object' && ((p as { every: string }).every === 'day' || ((p as { every: string }).every === 'week' && Number.isInteger((p as { weekday?: number }).weekday) && (p as { weekday: number }).weekday >= 0 && (p as { weekday: number }).weekday <= 6)) && isHm((p as { at: string }).at));
export const validHm = isHm;

/** How long to plan for: learning for the first 3 good runs (a 30-min gap), then the slowest of the last 5 good runs
 *  +25%, or +50% when its times vary a lot (slowest > 1.5× fastest). Never a made-up time. */
export function sizeOf(j: Pick<PlanJob, 'runs'>): { ms: number; learning: boolean; from: string } {
  const ok = j.runs.filter((r) => r.ok).slice(-5);
  if (ok.length < LEARN_RUNS) return { ms: NEW_SLOT_MIN * 60_000, learning: true, from: `learning · ${LEARN_RUNS - ok.length} of ${LEARN_RUNS} runs left` };
  const max = Math.max(...ok.map((r) => r.ms)), min = Math.min(...ok.map((r) => r.ms));
  const varies = max > 1.5 * min, ms = Math.round(max * (varies ? 1.5 : 1.25));
  return { ms, learning: false, from: `${ok.length} runs · slowest ${Math.max(1, Math.round(max / 60_000))} min +${varies ? 50 : 25}%${varies ? ' (times vary)' : ''}` };
}

/** Is the job due on this UAE day? Once-jobs are due until they have run. */
export function dueOn(j: PlanJob, day: number): boolean {
  if (!j.pattern) return j.ticket ? true : !j.runs.length; // a ticket's job carries its recipe's past runs (sizing) and is due until answered
  if (j.pattern.every === 'day') return true;
  return new Date(dayStart(day) + UAE_MS).getUTCDay() === j.pattern.weekday;
}

/** Plan one UAE day. `blocked(provider, from, to)` gives the busy intervals (quiet hours, bookings, the GPU window);
 *  `fixed` are slots already running or done today (they stay where they are). Jobs that can't fit say why.
 *  Order: fixed times first (patterns), then once-jobs by model (so a model loads once), chains after their job. */
export function planDay(jobs: PlanJob[], day: number, blocked: (provider: string, from: number, to: number) => Array<[number, number]>, now: number, fixed: Slot[] = []) {
  const end = dayStart(day + 1), slots: Slot[] = [...fixed], unplaced: Array<{ jobId: string; why: string }> = [];
  const taken = (p: string) => [...blocked(p, dayStart(day), end + DAY), ...slots.filter((s) => s.provider === p).map((s) => [s.start, s.end] as [number, number])];
  const fit = (p: string, from: number, ms: number): number | null => {
    let t = from;
    for (let guard = 0; guard < 500; guard++) {
      const clash = taken(p).filter(([a, b]) => a < t + ms && t < b).sort((x, y) => y[1] - x[1])[0];
      if (!clash) return t + ms <= end + 6 * 3600_000 ? t : null; // may run past midnight a little, not into the next day's plan
      t = clash[1];
    }
    return null;
  };
  const done = new Set(fixed.map((s) => s.jobId));
  const due = jobs.filter((j) => !done.has(j.id) && dueOn(j, day));
  const byId = new Map(due.map((j) => [j.id, j]));
  const want = (j: PlanJob) => (j.pattern ? hm(day, j.pattern.at) : Math.max(now, dayStart(day)));
  const order = [...due].sort((a, b) => Number(!!b.pattern) - Number(!!a.pattern) || want(a) - want(b) || (a.model ?? '').localeCompare(b.model ?? '') || a.createdAt.localeCompare(b.createdAt));
  const placed = new Set<string>();
  const place = (j: PlanJob, depth = 0): void => {
    if (placed.has(j.id) || depth > 20) return;
    let from = Math.max(want(j), j.pattern ? 0 : now);
    if (j.after) {
      const parent = byId.get(j.after);
      if (parent && !placed.has(parent.id)) place(parent, depth + 1);
      const ps = slots.find((s) => s.jobId === j.after);
      if (!ps) { placed.add(j.id); unplaced.push({ jobId: j.id, why: `waits for ${jobs.find((x) => x.id === j.after)?.name ?? 'the job before it'}, which isn't planned today` }); return; }
      from = Math.max(from, ps.end);
      // Same model as the job before it: keep them back to back, so the model loads once.
    }
    const size = sizeOf(j), t = fit(j.provider, Math.max(from, now > dayStart(day) ? now : from), size.ms);
    placed.add(j.id);
    if (t === null) { unplaced.push({ jobId: j.id, why: 'no free window left today on its machine' }); return; }
    const late = j.neededBy && t + size.ms > hm(day, j.neededBy) ? `misses its needed-by ${j.neededBy}` : null;
    slots.push({ jobId: j.id, provider: j.provider, start: t, end: t + size.ms, status: size.learning ? 'learning' : j.pattern && j.approved ? 'pattern' : 'new', note: late });
  };
  for (const j of order) place(j);
  return { slots: slots.sort((a, b) => a.start - b.start), unplaced };
}

/** May this slot start now? Approved patterns run by themselves; anything new or changed waits for your OK (approved in
 *  the day's plan, or started by you with "Run now"); a chain waits until its job finished well. */
export function mayStart(s: Slot, j: PlanJob, approvedIds: string[], doneOk: (jobId: string) => boolean, now: number): { ok: boolean; why: string | null } {
  if (s.start > now) return { ok: false, why: `planned for ${clock(s.start)}` };
  if (!((j.pattern && j.approved && s.status === 'pattern') || j.ticket || approvedIds.includes(j.id))) return { ok: false, why: 'waits for your OK' };
  if (j.after && !doneOk(j.after)) return { ok: false, why: 'waits for the job before it to finish well' };
  return { ok: true, why: null };
}
