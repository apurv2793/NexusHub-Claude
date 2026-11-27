// Phase 8b (MD-1 A, owner 25 Nov): the trial lane. A candidate row (model + thinking level) beside each job's current
// main on the job's exam. Promote is refused where it scores lower (the server checks too); a job without an exam is the
// owner's call. Pure: server, page, tests. Scores are the exam headline rates (higher is better); unmeasured is null.
export type Verdict = 'current' | 'no-exam' | 'unmeasured' | 'no-main-score' | 'lower' | 'equal' | 'better';

export function trialVerdict(o: { current: boolean; exam: string | null; main: number | null; cand: number | null }): Verdict {
  if (o.current) return 'current';
  if (!o.exam) return 'no-exam';
  if (o.cand === null) return 'unmeasured';
  if (o.main === null) return 'no-main-score';
  return o.cand < o.main ? 'lower' : o.cand === o.main ? 'equal' : 'better';
}
/** Whether the lane offers Promote. The server only refuses "lower"; the lane also waits for the candidate's exam. */
export const canPromote = (v: Verdict) => v !== 'lower' && v !== 'unmeasured' && v !== 'current';
export const VERDICT_WORDS: Record<Verdict, string> = {
  current: 'already the main', 'no-exam': 'no exam for this job yet: your call', unmeasured: 'run its exam first',
  'no-main-score': 'the main has no score on this exam', lower: 'scores lower: blocked', equal: 'scores the same', better: 'scores higher',
};
