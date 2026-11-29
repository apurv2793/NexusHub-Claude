import { deployments, modelRegistry } from '../modelRegistry.ts';
import { recipeForRun } from '../routes/recipes.ts';
import { productSettings } from './productSettings.ts';
import { callsOn } from './productHistory.ts';
import { readPlanner } from './planner.ts';
import { stageRuns, type StageRun } from './recipeExec.ts';

// Product extras step 6 (owner-approved design 29 Nov, §4 "Pipeline", W2 "Flow with stages inside"): the product's
// flow left to right. NexusHub's steps are its use cases (drawn at once); you add the product's own steps (Idea,
// Shoot, Edit…) around them. A use case a recipe answers shows the recipe's stages as chips with today's runs, time
// and failures, plus queued tickets waiting; a one-model use case is a single step. Measured only; none = "—".
const UAE = 4 * 3600_000;
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
export const uaeToday = () => new Date(Date.now() + UAE).toISOString().slice(0, 10);
const dayStartMs = (date: string) => Date.parse(`${date}T00:00:00Z`) - UAE;
/** The use case a call log or stage log entry belongs to (a service id names its deployment key). */
const keyOf = (serviceOrKey: string) => modelRegistry().services?.[serviceOrKey]?.deployment ?? serviceOrKey;

export const OWN_STEP = /^own:[^\n]{1,40}$/;
/** The flow's order: your saved order (use cases it no longer has dropped), then any new use case at the end. */
export function pipelineOrder(productId: string, keys: string[]): string[] {
  const saved = (productSettings(productId).pipeline ?? []).filter((x) => OWN_STEP.test(x) || (x.startsWith('uc:') && keys.includes(x.slice(3))));
  return [...saved, ...keys.map((k) => `uc:${k}`).filter((x) => !saved.includes(x))];
}

export function pipelineOf(productId: string, keys: string[]) {
  const s = productSettings(productId), today = uaeToday(), since = dayStartMs(today);
  const calls = callsOn(productId, today), tickets = Object.values(readPlanner().tickets ?? {});
  return pipelineOrder(productId, keys).map((id) => {
    if (id.startsWith('own:')) return { id, kind: 'own' as const, name: id.slice(4) };
    const key = id.slice(3), a = s.answers?.[key] ?? null, main = deployments()[key]?.primary ?? null;
    const mine = calls.filter((c) => keyOf(c.service) === key);
    let chips: Array<{ stage: string; name: string; ai: string; runs: number; failed: number; p50Ms: number | null }> | null = null;
    if (a) {
      const r = recipeForRun(a.recipeId, false), runs = stageRuns(since, (x) => x.recipeId === a.recipeId && keyOf(x.useCase) === key);
      chips = typeof r === 'string' ? [] : r.body.stages.map((st) => {
        const its = runs.filter((x) => x.stage === st.id);
        return { stage: st.id, name: st.name || st.id, ai: st.ai ?? '', runs: its.length, failed: its.filter((x) => !x.ok).length, p50Ms: median(its.filter((x) => x.ok).map((x) => x.ms)) };
      });
    }
    return {
      id, kind: 'nexushub' as const, useCase: key, what: modelRegistry().useCases?.[key]?.description ?? null,
      answerer: a ? { recipeId: a.recipeId, title: a.title, mode: a.mode ?? 'live' } : null, model: main ? `${main.model} @ ${main.provider}` : null,
      today: { calls: mine.filter((c) => c.outcome !== 'queued').length, errors: mine.filter((c) => !['ok', 'queued'].includes(c.outcome)).length, p50Ms: median(mine.filter((c) => c.outcome === 'ok').map((c) => c.latencyMs)) },
      waiting: tickets.filter((t) => keyOf(t.deployment) === key && (t.status === 'waiting' || t.status === 'running')).length,
      chips,
    };
  });
}

/** A chip's runs: that stage of the use case's current recipe, newest first, last 7 days (at most 100). Never the text. */
export function chipRuns(productId: string, key: string, stage: string): StageRun[] {
  const a = productSettings(productId).answers?.[key];
  if (!a) return [];
  return stageRuns(Date.now() - 7 * 86_400_000, (x) => x.recipeId === a.recipeId && keyOf(x.useCase) === key && x.stage === stage).reverse().slice(0, 100);
}
/** A one-model step's calls today (the History day, narrowed to this use case). */
export const stepCalls = (productId: string, key: string) => callsOn(productId, uaeToday()).filter((c) => keyOf(c.service) === key);
