// Phase 5b (EC-4, owner 24 Nov): one scoring sheet for every judged debate. Four criteria × 25 = 100, sign-off 70.
// Standard: a short score per side after each round from round 2 on; Thorough: points per criterion after every round.
// The end verdict scores the last round. A reply that does not fit the sheet is shown as text, never guessed into a score.
export type Judging = 'standard' | 'thorough';
export const CRITERIA = ['answers the question', 'evidence', 'reasoning', 'handles the other side'] as const;
export const SIGN_OFF = 70;
export const judgingOf = (c: { judging?: string }): Judging => (c.judging === 'thorough' ? 'thorough' : 'standard');

/** The rounds that get a round-score turn of their own (the verdict covers the last round). */
export const scoredRounds = (level: Judging, rounds: number) =>
  Array.from({ length: Math.max(0, rounds - 1) }, (_, k) => k + 1).filter((r) => level === 'thorough' || r >= 2);

/** The answer format the judge is asked for. */
export function sheetFor(level: Judging, roles: string[], verdict: boolean): string {
  const parts = verdict || level === 'thorough';
  const line = (r: string) => (parts ? `${r}: answers N, evidence N, reasoning N, other side N` : `${r}: N`);
  return [
    parts
      ? `Score each side on four criteria, 0–25 each: ${CRITERIA.join(' · ')}.`
      : 'Give each side one score out of 100 (answers the question, evidence, reasoning, handles the other side).',
    'Answer in exactly this format, one line each:',
    ...(verdict ? [`Winner: ${[...roles, 'Draw'].join(' or ')}`] : []),
    ...roles.map(line),
    `Why: ${verdict ? 'two or three sentences' : 'one line'}`,
  ].join('\n');
}

export type SideScore = { total: number; parts?: number[] };
export type Scores = { winner?: string; sides: Record<string, SideScore>; why: string };
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const line = (text: string, label: string) =>
  new RegExp(`^[\\s>*_#-]*${esc(label)}[*_\\s]*[:=–-]\\s*(.+)$`, 'im').exec(text)?.[1]?.trim();

/** The scores in a judge's reply, or null when it does not fit the sheet (a side missing, a number out of range, a
 *  verdict without a winner). Four numbers on a side's line are the criteria (the total is their sum, whatever the
 *  judge added up); one number is a total out of 100. */
export function readScores(text: string | null | undefined, roles: string[], verdict: boolean): Scores | null {
  if (!text) return null;
  const sides: Record<string, SideScore> = {};
  for (const r of roles) {
    const v = line(text, r);
    if (!v) return null;
    const n = (v.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
    if (n.length >= 4 && n.slice(0, 4).every((x) => x >= 0 && x <= 25)) sides[r] = { total: n.slice(0, 4).reduce((a, b) => a + b, 0), parts: n.slice(0, 4) };
    else if (n.length >= 1 && n.length < 4 && n[0] >= 0 && n[0] <= 100) sides[r] = { total: n[0] };
    else return null;
  }
  let winner: string | undefined;
  if (verdict) {
    const w = line(text, 'Winner')?.replace(/[*_.]/g, '').trim().toLowerCase();
    winner = [...roles, 'Draw'].find((r) => w === r.toLowerCase() || w?.startsWith(`${r.toLowerCase()} `));
    if (!winner) return null;
  }
  return { ...(winner ? { winner } : {}), sides, why: line(text, 'Why') ?? '' };
}

/** "For 74 · Against 63" */
export const totalsLine = (s: Scores) => Object.entries(s.sides).map(([r, x]) => `${r} ${x.total}`).join(' · ');
