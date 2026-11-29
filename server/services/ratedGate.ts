import { deployments, modelRegistry } from '../modelRegistry.ts';
import type { ExamRun, ExamTarget } from '../exams/runner.ts';
import type { summariseRated } from '../exams/rated.ts';
import { state } from '../state.ts';
import { levelOf } from '../../shared/thinkLevels.ts';
import { GATE_FROM, ratedExamFor, setOf } from './ratedExamples.ts';

// What the "rated" exam decides: from GATE_FROM examples on, a new model or recipe must not do worse than the current
// model on either score (good examples matched, mistakes avoided), both measured on today's examples, every case answered.
export type Rated = { runId: string; at: string | null; good: { n: number; ok: number }; avoid: { n: number; ok: number }; judge: string | null; overruled: number };
const bare = (m: string) => m.replace(/:latest$/, '');
export const isModel = (m: { provider?: string; model: string; think?: string }) => (t: ExamTarget): boolean => {
  const e = modelRegistry().models[m.model] ?? modelRegistry().models[bare(m.model)];
  return t.kind === 'model' && bare(t.model) === bare(m.model) && levelOf(t, e) === levelOf(m, e);
};
type Match = (t: ExamTarget, r?: ExamRun) => boolean;
/** This exact version of the recipe, with exactly these lessons. */
export const isRecipe = (id: string, title: string, lessons: string): Match => (t, r) => t.kind === 'recipe' && t.recipeId === id && t.title === title && r?.lessons === lessons;
export function ratedResult(key: string, match: Match): Rated | null {
  const def = ratedExamFor(key);
  if (!def) return null;
  const set = setOf(def), r = state.examRuns.find((x: ExamRun) => x.useCase === def.useCase && x.status === 'done' && x.set === set && match(x.target, x));
  if (!r?.summary) return null;
  const s = r.summary as ReturnType<typeof summariseRated>;
  return s.errors || s.cases !== def.cases!.length ? null : { runId: r.id, at: r.finishedAt ?? null, good: s.good, avoid: s.avoid, judge: r.judge ? `${r.judge.model} @ ${r.judge.provider}` : null, overruled: s.overruled };
}
/** Why it may not take over from the current model, or null. */
export function ratedBlock(key: string, name: string, match: Match): string | null {
  const def = ratedExamFor(key), main = deployments()[key]?.primary;
  if (!def || def.cases!.length < GATE_FROM || !main) return null;
  if (match({ kind: 'model', provider: main.provider, model: main.model, ...(main.think ? { think: main.think } : {}) })) return null;
  const now = ratedResult(key, isModel(main)), cand = ratedResult(key, match);
  if (!cand) return `Run the "${def.title}" exam on ${name} first (its ${def.cases!.length} examples as they are now).`;
  if (!now) return `Run the "${def.title}" exam on the current model (${main.model}) first, so the two can be compared.`;
  if (cand.good.ok < now.good.ok) return `${name} matches ${cand.good.ok} of ${cand.good.n} good examples, the current model ${now.good.ok}: it must not do worse.`;
  if (cand.avoid.ok < now.avoid.ok) return `${name} avoids ${cand.avoid.ok} of ${cand.avoid.n} mistakes, the current model ${now.avoid.ok}: it must not do worse.`;
  return null;
}
