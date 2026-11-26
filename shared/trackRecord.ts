// Phase 6c (RC-3, owner 25 Nov): a recipe's track record. Its runs are the chats that ran it (each keeps the version
// it started with); stats per version and two versions side by side. Pure: the page, the server and the tests share
// it. Unmeasured numbers stay "—", never guessed.
import { runRows, timeText, type CompareRow, type RunRow } from './history.ts';
import { scoreOf } from './recipeRun.ts';

type Chat = Parameters<typeof runRows>[0][number] & { recipe?: { id: string; label: string } };
export type TrackRun = RunRow & { version: string; test: boolean; score: number | null };
export type VersionStats = { runs: number; rated: number; stars: number | null; scored: number; score: number | null; measured: number; tokens: number | null; ms: number | null; flags: Record<string, number> };

const TEST = ' (test run)';
/** One row per question asked in a chat that ran this recipe, newest first. The score is the last "Score: N" (or a judge's). */
export function trackRuns(chats: Chat[], recipeId: string): TrackRun[] {
  const mine = chats.filter((c) => c.recipe?.id === recipeId);
  return runRows(mine).map((r) => {
    const c = mine.find((x) => x.id === r.chatId)!, label = c.recipe!.label;
    const scores = c.entries[r.n].answers.filter((a) => a.state === 'done').map((a) => scoreOf(a.text)).filter((s): s is number => s !== null);
    return { ...r, version: label.replace(TEST, ''), test: label.endsWith(TEST), score: r.verdict?.score ?? scores.at(-1) ?? null };
  });
}
const vnum = (v: string) => (/v(\d+)(?:\.(\d+))?/.exec(v) ?? []).slice(1).map((x) => Number(x ?? 0));
/** Version chips in order: v1, v1.2 draft, v2 … */
export const versionsOf = (runs: TrackRun[]) => [...new Set(runs.map((r) => r.version))].sort((a, b) => { const [x, y] = [vnum(a), vnum(b)]; return x[0] - y[0] || x[1] - y[1]; });

const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((t, x) => t + x, 0) / xs.length) * 10) / 10 : null);
export function versionStats(runs: TrackRun[]): VersionStats {
  const rated = runs.filter((r) => r.rating), scored = runs.filter((r) => r.score !== null), full = runs.filter((r) => r.tokens !== null && r.measured === r.turns && r.turns > 0);
  const flags: Record<string, number> = {};
  for (const r of runs) for (const f of r.flags) flags[f] = (flags[f] ?? 0) + 1;
  return { runs: runs.length, rated: rated.length, stars: avg(rated.map((r) => r.rating!)), scored: scored.length, score: avg(scored.map((r) => r.score!)),
    measured: full.length, tokens: avg(full.map((r) => r.tokens!)), ms: avg(runs.filter((r) => r.ms !== null).map((r) => r.ms!)), flags };
}
export const starsAvg = (s: VersionStats) => (s.stars === null ? 'not rated' : `★ ${s.stars} (${s.rated} rated)`);
export const scoreAvg = (s: VersionStats) => (s.score === null ? '—' : `${s.score}/100 (${s.scored} scored)`);
export const tokensPerRun = (s: VersionStats) => (s.tokens === null ? `— (0 of ${s.runs} runs measured)` : `${(s.tokens / 1000).toFixed(1)}k (${s.measured} of ${s.runs} runs measured)`);
export const flagsText = (s: VersionStats) => Object.entries(s.flags).map(([f, n]) => `${f} ×${n}`).join(' · ') || 'none';

/** Two versions row by row; "better" only when both sides have a number. */
export function compareVersions(a: VersionStats, b: VersionStats): CompareRow[] {
  const pick = (x: number | null, y: number | null, high: boolean) => (x !== null && y !== null && x !== y ? ((x > y) === high ? 'a' : 'b') : undefined);
  return [
    { label: 'Runs', a: String(a.runs), b: String(b.runs) },
    { label: 'Your rating', a: starsAvg(a), b: starsAvg(b), better: pick(a.stars, b.stars, true) },
    { label: 'AI score', a: scoreAvg(a), b: scoreAvg(b), better: pick(a.score, b.score, true) },
    { label: 'Tokens per run', a: tokensPerRun(a), b: tokensPerRun(b), better: pick(a.tokens, b.tokens, false) },
    { label: 'Time per run', a: timeText(a.ms), b: timeText(b.ms), better: pick(a.ms, b.ms, false) },
    { label: 'Flags', a: flagsText(a), b: flagsText(b) },
  ];
}
