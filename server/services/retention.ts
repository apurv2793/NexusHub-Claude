// Service call retention + caller feedback rules (docs/SERVICES.md; owner, 2026-10-07):
//  - call text is kept `retainDays` (30); only calls the caller marks verified are kept past that;
//  - verification levels follow the caller's spec (Manifold: nexushub_verified_strategy_call.v1);
//  - training export: VERIFIED → format training; BACKTESTED → quality, OUT-OF-SAMPLE results only
//    (owner rule: never train on in-sample backtest numbers);
//  - owner, 2026-10-13: PAPER_HELD (the idea's paper book still active after 28 days) and GRADUATED (owner confirmed
//    it under the 182-day rule) follow BACKTESTED. A call's level only moves up; each upgrade keeps the earlier results.
// Pure functions only — no state import, so tests can load this file directly.

export type FeedbackLevel = 'VERIFIED' | 'BACKTESTED' | 'PAPER_HELD' | 'GRADUATED' | 'NOT_VERIFIED';

/** Positive levels in order of strength; NOT_VERIFIED sits outside the ladder. */
export const LADDER = ['VERIFIED', 'BACKTESTED', 'PAPER_HELD', 'GRADUATED'] as const;
const rank = (l: string | undefined) => LADDER.indexOf(l as (typeof LADDER)[number]);

export interface PaperResult { paperFrom: string; paperTo: string; perYearPct: number; maxDrawdownPct: number }

export interface ServiceCall {
  id: string; // = requestId returned to the caller
  service: string;
  caller: string;
  callerRef: string | null;
  at: string;
  expiresAt: string;
  model: string;
  provider: string;
  usedFallback: boolean;
  input: { system: string; prompt: string };
  options: { json: boolean; temperature: number | null; think?: boolean | string | null };
  output: string;
  latencyMs: number;
  /** Shadow answers (owner, 25 Nov 2026): the real call this one shadows. Never returned to a caller, never trained on. */
  shadowOf?: string;
  /** The service's own check on this answer (e.g. ashbound.check): pass, type check, engine rules broken. */
  check?: { pass: boolean; compiles: boolean | null; rulesBroken: string[] };
  /** Product extras step 7: the recipe version that answered ("v2 · published"), for its track record. */
  recipeLabel?: string;
  writtenBy?: string[]; // a recipe's answer: every AI that wrote a stage of it (e.g. "Claude · sonnet")
  feedback?: { level: FeedbackLevel; failedCheck: string | null; runId: string | null; outOfSample: unknown; paper?: PaperResult | null; at: string };
}

/** Validate a caller's feedback; returns an error message or null. */
export function feedbackProblem(body: any, current?: FeedbackLevel): string | null {
  const level = body?.level;
  if (!['NOT_VERIFIED', ...LADDER].includes(level)) return 'level must be VERIFIED, BACKTESTED, PAPER_HELD, GRADUATED or NOT_VERIFIED';
  if (typeof body?.requestId !== 'string' || !body.requestId) return 'requestId is required';
  if (level === 'NOT_VERIFIED' && !body.failedCheck) return 'NOT_VERIFIED needs failedCheck (the id of the check that failed)';
  if (level !== 'NOT_VERIFIED' && body.failedCheck) return `${level} cannot have a failedCheck`;
  if (rank(level) >= 1 && !body.runId) return `${level} needs the backtest runId`;
  if (level === 'PAPER_HELD' || level === 'GRADUATED') {
    const p = body.paper;
    const day = (x: unknown) => typeof x === 'string' && !Number.isNaN(Date.parse(x));
    if (!p || !day(p.paperFrom) || !day(p.paperTo) || !Number.isFinite(p.perYearPct) || !Number.isFinite(p.maxDrawdownPct)) {
      return `${level} needs paper: { paperFrom, paperTo (dates), perYearPct, maxDrawdownPct (numbers) }`;
    }
    if (Date.parse(p.paperTo) < Date.parse(p.paperFrom)) return 'paper.paperTo is before paper.paperFrom';
  }
  // One level per call, upgraded over time: never down, never from a positive level to NOT_VERIFIED.
  if (current && current !== 'NOT_VERIFIED' && (level === 'NOT_VERIFIED' || rank(level) < rank(current))) {
    return `this call is already ${current}; a level only moves up (${LADDER.join(' → ')})`;
  }
  return null;
}

export const isVerified = (c: ServiceCall) => rank(c.feedback?.level) >= 0;

/** Calls past their retention date that were never verified — these are deleted. */
/** Owner, 2026-10-09: checker services also keep NOT_VERIFIED calls — they are the negatives a checker must learn. */
export const keptForTraining = (c: ServiceCall, keepNegatives: (service: string) => boolean) =>
  isVerified(c) || (c.feedback?.level === 'NOT_VERIFIED' && keepNegatives(c.service));

export function expired(calls: ServiceCall[], now: Date, keepNegatives: (service: string) => boolean = () => false): ServiceCall[] {
  return calls.filter((c) => !keptForTraining(c, keepNegatives) && Date.parse(c.expiresAt) <= now.getTime());
}

/** Owner, 29-30 Nov: Claude's and Kimi's answers stay out of training (both makers' terms restrict it). A recipe answer
 *  counts as theirs if they wrote any stage, or if who wrote it was not recorded. Rows already exported are kept, for the
 *  yes/no referees only. */
export const barredFromTraining = (by: string) => /claude|anthropic|kimi|moonshot/i.test(by);
export const notForTraining = (c: Pick<ServiceCall, 'model' | 'writtenBy'>) =>
  barredFromTraining(c.model) || (c.writtenBy ?? []).some(barredFromTraining) || (c.model.startsWith('recipe:') && !c.writtenBy?.length);

/** Training rows (never Claude's or Kimi's): a level exports every call at that level or above. Quality rows carry only out-of-sample
 *  backtest results and paper results; in-sample numbers never leave. */
export function trainingRows(calls: ServiceCall[], level: FeedbackLevel) {
  return calls
    .filter((c) => !notForTraining(c) && (level === 'NOT_VERIFIED' ? c.feedback?.level === 'NOT_VERIFIED' : rank(c.feedback?.level) >= rank(level)))
    .map((c) => ({
      requestId: c.id,
      service: c.service,
      model: c.model,
      usedFallback: c.usedFallback,
      ...(c.writtenBy ? { writtenBy: c.writtenBy } : {}),
      system: c.input.system,
      prompt: c.input.prompt,
      output: c.output,
      level: c.feedback!.level,
      failedCheck: (c.feedback as any)?.failedCheck ?? null,
      ...(rank(level) >= 1 ? { runId: c.feedback!.runId, outOfSample: c.feedback!.outOfSample ?? null } : {}),
      ...(rank(level) >= 2 ? { paper: c.feedback!.paper ?? null } : {}),
    }));
}
