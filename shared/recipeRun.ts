// Phase 6a (RC-4, RC-5, owner 25 Nov): a recipe drives a chat. After each finished turn the next stages are worked out
// from the answers so far, so branches and loops follow what the AIs (and you) actually said. Pure: the runner, the
// screen and the tests share it.
import type { Link, RecipeBody, Stage } from './recipes.ts';

export type When = { score: '>=' | '<'; n: number };
export const MAX_TURNS = 40;
/** Stages that become seats: AI, merge, decision and You stages. Notes are skipped; tool stages can't run in chats yet. */
export const runnable = (b: RecipeBody) => b.stages.filter((s) => s.kind !== 'note' && s.kind !== 'tool');
export const ownerStage = (s: Stage) => s.kind === 'you' || s.ai === 'you' || (s.kind === 'decision' && !s.ai);
/** The first stage: the first one nothing (but a loop) points into. */
export function firstStage(b: RecipeBody): Stage | undefined {
  const st = runnable(b);
  return st.find((s) => !b.links.some((l) => l.to === s.id && l.kind !== 'send back' && st.some((x) => x.id === l.from))) ?? st[0];
}
/** "Score: 84" (or "score 84/100") anywhere in the answer; the last one counts. */
export function scoreOf(text: string | null | undefined): number | null {
  const all = [...(text ?? '').matchAll(/score\s*[:=]?\s*\**\s*(\d{1,3})(?:\s*\/\s*100)?/gi)].map((m) => Number(m[1])).filter((n) => n >= 0 && n <= 100);
  return all.length ? all[all.length - 1] : null;
}
export const yesNo = (text: string | null | undefined): 'yes' | 'no' | null => {
  const w = /^[\s*_#>"'-]*(yes|no)\b/i.exec(text ?? '')?.[1]?.toLowerCase();
  return w === 'yes' || w === 'no' ? w : null;
};
export const whenText = (w: When) => `score ${w.score === '>=' ? '≥' : '<'} ${w.n}`;
const holds = (w: When, text: string | null): boolean | null => { const s = scoreOf(text); return s === null ? null : w.score === '>=' ? s >= w.n : s < w.n; };

type A = { stage?: string; state: string; text: string | null; skipped?: boolean; from?: number | null; via?: number | null };
export type Spot = { stage: string; from: number; via: number };
/** The turns to add now, or a note saying why the run waits for you. */
export function nextSpots(b: RecipeBody, answers: A[]): { spots: Spot[]; wait?: string } {
  const byId = (id?: string) => b.stages.find((s) => s.id === id);
  if (answers.length >= MAX_TURNS) return { spots: [], wait: `This run reached ${MAX_TURNS} turns, the most a recipe run may take.` };
  const expanded = new Set(answers.map((a) => a.from).filter((x): x is number => typeof x === 'number'));
  const open = (id: string) => answers.some((a) => a.stage === id && a.state !== 'done' && !a.skipped && a.state !== 'error');
  const used = (k: number) => answers.filter((a) => a.via === k).length;
  const spots: Spot[] = [];
  let wait: string | undefined;
  answers.forEach((a, i) => {
    if (expanded.has(i) || !(a.state === 'done' || a.skipped)) return;
    const s = byId(a.stage);
    if (!s) return;
    const outs = b.links.map((l, k) => ({ l, k })).filter(({ l }) => l.from === s.id && runnable(b).some((x) => x.id === l.to));
    let take: Array<{ l: Link; k: number }> = [];
    if (a.skipped) take = outs.filter(({ l }) => l.kind !== 'send back' && l.kind !== 'yes' && l.kind !== 'no' && !l.when);
    else if (s.kind === 'decision') {
      const yn = yesNo(a.text);
      if (!yn) { wait = `${s.name || 'The decision'} must answer "yes" or "no" first. ✎ Fix capture to correct it.`; return; }
      take = outs.filter(({ l }) => l.kind === yn);
    } else {
      const loop = outs.find(({ l, k }) => l.kind === 'send back' && used(k) < (Number(l.maxRounds) || 0) && (!l.when || holds(l.when, a.text) === true));
      if (loop) take = [loop];
      else take = outs.filter(({ l }) => l.kind !== 'send back' && (!l.when || holds(l.when, a.text) === true));
      if (!take.length && outs.some(({ l }) => l.when) && scoreOf(a.text) === null) wait = `${s.name || 'This stage'}'s answer has no "Score: N" line, so the next step can't be picked. ✎ Fix capture to add it.`;
    }
    for (const { l, k } of take) if (!open(l.to) && !spots.some((x) => x.stage === l.to)) spots.push({ stage: l.to, from: i, via: k });
  });
  return { spots: spots.slice(0, MAX_TURNS - answers.length), ...(wait && !spots.length ? { wait } : {}) };
}
