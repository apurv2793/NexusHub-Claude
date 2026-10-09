// Service call retention + caller feedback rules (docs/SERVICES.md; owner, 2026-10-07):
//  - call text is kept `retainDays` (30); only calls the caller marks verified are kept past that;
//  - verification levels follow the caller's spec (Manifold: nexushub_verified_strategy_call.v1);
//  - training export: VERIFIED → format training; BACKTESTED → quality, OUT-OF-SAMPLE results only
//    (owner rule: never train on in-sample backtest numbers).
// Pure functions only — no state import, so tests can load this file directly.

export type FeedbackLevel = 'VERIFIED' | 'BACKTESTED' | 'NOT_VERIFIED';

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
  options: { json: boolean; temperature: number | null };
  output: string;
  latencyMs: number;
  feedback?: { level: FeedbackLevel; failedCheck: string | null; runId: string | null; outOfSample: unknown; at: string };
}

/** Validate a caller's feedback; returns an error message or null. */
export function feedbackProblem(body: any): string | null {
  const level = body?.level;
  if (!['VERIFIED', 'BACKTESTED', 'NOT_VERIFIED'].includes(level)) return 'level must be VERIFIED, BACKTESTED or NOT_VERIFIED';
  if (typeof body?.requestId !== 'string' || !body.requestId) return 'requestId is required';
  if (level === 'NOT_VERIFIED' && !body.failedCheck) return 'NOT_VERIFIED needs failedCheck (the id of the check that failed)';
  if (level !== 'NOT_VERIFIED' && body.failedCheck) return `${level} cannot have a failedCheck`;
  if (level === 'BACKTESTED' && !body.runId) return 'BACKTESTED needs the backtest runId';
  return null;
}

export const isVerified = (c: ServiceCall) => c.feedback?.level === 'VERIFIED' || c.feedback?.level === 'BACKTESTED';

/** Calls past their retention date that were never verified — these are deleted. */
/** Owner, 2026-10-09: checker services also keep NOT_VERIFIED calls — they are the negatives a checker must learn. */
export const keptForTraining = (c: ServiceCall, keepNegatives: (service: string) => boolean) =>
  isVerified(c) || (c.feedback?.level === 'NOT_VERIFIED' && keepNegatives(c.service));

export function expired(calls: ServiceCall[], now: Date, keepNegatives: (service: string) => boolean = () => false): ServiceCall[] {
  return calls.filter((c) => !keptForTraining(c, keepNegatives) && Date.parse(c.expiresAt) <= now.getTime());
}

/** Training rows. BACKTESTED rows carry only out-of-sample results; in-sample numbers never leave. */
export function trainingRows(calls: ServiceCall[], level: 'VERIFIED' | 'BACKTESTED' | 'NOT_VERIFIED') {
  return calls
    .filter((c) => (level === 'VERIFIED' ? isVerified(c) : c.feedback?.level === level))
    .map((c) => ({
      requestId: c.id,
      service: c.service,
      model: c.model,
      usedFallback: c.usedFallback,
      system: c.input.system,
      prompt: c.input.prompt,
      output: c.output,
      level: c.feedback!.level,
      failedCheck: (c.feedback as any)?.failedCheck ?? null,
      ...(level === 'BACKTESTED' ? { runId: c.feedback!.runId, outOfSample: c.feedback!.outOfSample ?? null } : {}),
    }));
}
