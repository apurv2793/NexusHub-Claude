// Phase 5e (PJ-2 A, PJ-3 A, owner 25 Nov): a project's runs as history rows (one per question asked in its threads),
// and two runs side by side. Pure: the page and the tests share it. Unmeasured numbers stay "—", never guessed.
import { readScores } from './judging.ts';
import { isJudgeTurn } from './prompts.ts';

type A = { role: string; label: string; state: string; text: string | null; kept?: boolean; tokens?: number | null; tokensIn?: number | null; ms?: number | null; error?: string | null; restartAt?: string | null; skipped?: boolean };
type C = { id: string; title: string; mode: string; rounds: number; judging?: string; mixedLineup?: boolean; slots: Array<{ label: string; model?: string }>; judge: { label: string; model?: string } | null;
  entries: Array<{ q: string; at: string; answers: A[]; rating?: number | null }> };
export type RunRow = { chatId: string; n: number; mode: string; q: string; thread: string; at: string; rating: number | null; tokens: number | null; measured: number; turns: number;
  ms: number | null; flags: string[]; verdict: { winner: string; score: number } | null; final: string; seats: string; rounds: number; judging: string | null };

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const seatName = (s: { label: string; model?: string }) => `${s.label}${s.model && !s.label.includes(s.model) ? ` ${s.model.replace(/^token-plan\//, '')}` : ''}`;

export function runRows(chats: C[]): RunRow[] {
  return chats.flatMap((c) => c.entries.map((e, n): RunRow => {
    const done = e.answers.filter((a) => a.state === 'done');
    const metered = e.answers.filter((a) => num(a.tokens) || num(a.tokensIn));
    const timed = e.answers.filter((a) => num(a.ms));
    const roles = [...new Set(e.answers.filter((a) => !isJudgeTurn(a)).map((a) => a.role))];
    const j = e.answers.find((a) => a.role === 'Judge' && a.state === 'done');
    const v = j ? readScores(j.text, roles, true) : null;
    const score = v ? (v.winner && v.winner !== 'Draw' ? v.sides[v.winner].total : Math.max(...Object.values(v.sides).map((x) => x.total))) : 0;
    const pick = e.answers.find((a) => a.kept && a.text) ?? [...done].reverse().find((a) => !isJudgeTurn(a) && a.text);
    return {
      chatId: c.id, n, mode: c.mode, q: e.q, thread: c.title, at: e.at, rating: e.rating ?? null,
      tokens: metered.length ? metered.reduce((t, a) => t + (num(a.tokens) ? a.tokens : 0) + (num(a.tokensIn) ? a.tokensIn : 0), 0) : null,
      measured: metered.length, turns: done.length, ms: timed.length ? timed.reduce((t, a) => t + (a.ms as number), 0) : null,
      flags: [...(e.answers.some((a) => a.error?.startsWith('stopped by you')) ? ['stopped turn'] : []), ...(e.answers.some((a) => a.skipped) ? ['skipped seat'] : []),
        ...(e.answers.some((a) => a.restartAt) ? ['restart'] : []), ...(c.mixedLineup ? ['mixed line-up'] : [])],
      verdict: v?.winner ? { winner: v.winner, score } : null,
      final: cut(c.mode === 'debate' && j ? (v?.why || j.text || '') : pick?.text ?? '', 300),
      seats: [...c.slots.map(seatName), ...(c.judge ? [`judge ${seatName(c.judge)}`] : [])].join(' · '), rounds: c.rounds,
      judging: c.mode === 'debate' && c.judge ? (c.judging === 'thorough' ? 'Thorough' : 'Standard') : null,
    };
  })).sort((a, b) => b.at.localeCompare(a.at));
}

export const starsText = (r: number | null) => (r ? `${'★'.repeat(r)}${'☆'.repeat(5 - r)}` : 'not rated');
export const tokensText = (r: RunRow) => (r.tokens === null ? '—' : `${(r.tokens / 1000).toFixed(1)}k${r.measured < r.turns ? ` (${r.measured} of ${r.turns} turns measured)` : ''}`);
export const timeText = (ms: number | null) => (ms === null ? '—' : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 60_000)} min`);

export type CompareRow = { label: string; a: string; b: string; better?: 'a' | 'b' };
/** Two runs row by row. "better" only when both sides have a real number (fully measured tokens). */
export function compareRows(a: RunRow, b: RunRow): CompareRow[] {
  const hi = (x: number | null | undefined, y: number | null | undefined) => (num(x) && num(y) && x !== y ? (x > y ? 'a' : 'b') : undefined);
  const lo = (x: number | null | undefined, y: number | null | undefined) => (num(x) && num(y) && x !== y ? (x < y ? 'a' : 'b') : undefined);
  const full = (r: RunRow) => (r.tokens !== null && r.measured === r.turns ? r.tokens : null);
  const verdict = (r: RunRow) => (r.verdict ? `${r.verdict.winner === 'Draw' ? 'Draw' : `${r.verdict.winner} wins`} · ${r.verdict.score}/100` : '—');
  return [
    { label: 'Question', a: a.q, b: b.q },
    { label: 'Thread', a: a.thread, b: b.thread },
    { label: 'Seats', a: a.seats, b: b.seats },
    { label: 'Rounds', a: String(a.rounds), b: String(b.rounds) },
    { label: 'Judging', a: a.judging ?? '—', b: b.judging ?? '—' },
    { label: 'Verdict', a: verdict(a), b: verdict(b), better: hi(a.verdict?.score, b.verdict?.score) },
    { label: 'Your rating', a: starsText(a.rating), b: starsText(b.rating), better: hi(a.rating, b.rating) },
    { label: 'Tokens', a: tokensText(a), b: tokensText(b), better: lo(full(a), full(b)) },
    { label: 'Time', a: timeText(a.ms), b: timeText(b.ms), better: lo(a.ms, b.ms) },
    { label: 'Flags', a: a.flags.join(' · ') || '—', b: b.flags.join(' · ') || '—' },
    { label: 'Final answer', a: a.final || '—', b: b.final || '—' },
  ];
}
