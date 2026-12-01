import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { state } from '../state.ts';
import { localComplete } from './brain.ts';
import { lessonsFor } from './memory.ts';
import type { Answerer } from './productSettings.ts';
import { useCaseLessons } from './ratedExamples.ts';
import { recipeForRun, stageSlot } from '../routes/recipes.ts';
import { unattendedProblems } from '../../shared/recipeExec.ts';
import { runUnattended, type AskStage, type StageDone } from '../../shared/recipeExec.ts';
import type { RecipeBody } from '../../shared/recipes.ts';

// Product extras step 2 (design §2.1): the real AI calls behind shared/recipeExec.ts. Local stages answer on their
// machine (as product calls do: straight to the model, inside the call's time limit). Nothing waits for a person, and
// nothing runs on a subscription plan by itself: local models only (owner, 30 Nov).
export function liveAsk(useCase: string): AskStage {
  return async (ai, prompt, deadlineMs) => {
    const slot = stageSlot({ id: 's', kind: 'ai', name: 'stage', ai, role: '', gets: '', handsOn: '', tools: [], timeLimitMin: 10, x: 0, y: 0 });
    if (typeof slot === 'string') throw new Error(slot);
    if (slot.kind !== 'local') throw new Error(`${slot.label} can't answer on its own`);
    const [prov, ...rest] = slot.key.slice('local:'.length).split('/');
    const provider = state.providers.find((p) => p.id === prov);
    if (!provider) throw new Error(`no machine "${prov}"`);
    const model = rest.join('/');
    const text = await localComplete(provider, model, '', prompt, { useCase, timeoutMs: deadlineMs, maxTokens: 1500 })
      .catch((e) => { throw e instanceof SyntaxError ? new Error(`${provider.name} sent a reply NexusHub couldn't read`) : e; }); // a parse error quotes the reply
    return { text, by: `${slot.label} @ ${prov}` };
  };
}

// Product extras step 6 (design §4, W2): every stage a recipe runs unattended is logged (time, ok, who answered; never
// the text), so a product's Pipeline shows each stage's runs today. ponytail: one append-only file read whole; rotate
// like the call log if it passes a few MB.
export type StageRun = StageDone & { at: string; recipeId: string; useCase: string; via: RunVia };
export type RunVia = 'live' | 'ticket' | 'planner' | 'try' | 'exam';
const STAGE_FILE = () => process.env.NEXUSHUB_STAGE_RUNS_FILE || path.join(ROOT_DIR, 'data', 'recipe-stage-runs.jsonl');
const logStage = (recipeId: string, useCase: string, via: RunVia) => (s: StageDone) => {
  try { fs.appendFileSync(STAGE_FILE(), `${JSON.stringify({ at: new Date().toISOString(), recipeId, useCase, via, ...s })}\n`); } catch { /* never blocks the answer */ }
};
export function stageRuns(sinceMs: number, keep: (r: StageRun) => boolean): StageRun[] {
  let lines: string[] = [];
  try { lines = fs.readFileSync(STAGE_FILE(), 'utf8').split('\n'); } catch { return []; }
  return lines.flatMap((l) => { try { const r = JSON.parse(l) as StageRun; return Date.parse(r.at) >= sinceMs && keep(r) ? [r] : []; } catch { return []; } });
}

/** The lessons a run of this recipe for this use case would carry now: the recipe's own kept ones, then the use case's. */
export const lessonTexts = (recipeId: string | undefined, useCase: string): string[] => [...new Set([...(recipeId ? lessonsFor(`recipe:${recipeId}`) : []), ...useCaseLessons(useCase)].map((l) => l.text))];
/** Names a set of lessons, so an exam or a try says which ones it was run with. */
export const lessonSet = (texts: string[]) => crypto.createHash('sha1').update(JSON.stringify([...texts].sort())).digest('hex').slice(0, 12);

/** Run a recipe body for one question, live, with those lessons (by default, the ones it would carry now). With `tag`, each stage's outcome goes to the stage log. */
export const runRecipeLive = (body: RecipeBody, question: string, deadlineMs: number, useCase: string, tag?: { recipeId: string; via: RunVia }, lessons = lessonTexts(tag?.recipeId, useCase)) =>
  runUnattended(body, question, deadlineMs, liveAsk(useCase), undefined, tag ? logStage(tag.recipeId, useCase, tag.via) : undefined, lessons.map((text) => ({ text })));

/** The published recipe, ready to run unattended, or the reason it can't. */
export function recipeFor(recipeId: string): { body: RecipeBody; title: string; label: string } | string {
  const r = recipeForRun(recipeId, false);
  if (typeof r === 'string') return r;
  const problems = unattendedProblems(r.body);
  return problems.length ? `${r.title} can't answer on its own: ${problems.join('; ')}.` : { body: r.body, title: r.title, label: r.label };
}
/** What answers a use case: the version that was examined and approved, with the lessons approved with it. A newer version
 *  or a new lesson waits; a lesson switched off, removed or no longer backed by its rating stops at once. */
export function answering(a: Answerer, useCase: string): { body: RecipeBody; label: string; lessons: string[] } | string {
  const now = recipeForRun(a.recipeId, false);
  if (typeof now === 'string') return now; // retired or gone
  if (!a.body || !a.version) return `${a.title} was approved before NexusHub kept the approved version: approve it again.`;
  const problems = unattendedProblems(a.body), have = new Set(lessonTexts(a.recipeId, useCase));
  return problems.length ? `${a.title} can't answer on its own: ${problems.join('; ')}.` : { body: a.body, label: a.version, lessons: (a.lessons ?? []).filter((l) => have.has(l)) };
}
/** What waits for approval on an answering recipe: a newer published version, and lessons it doesn't carry yet. */
export function waitingFor(a: Answerer, useCase: string): { version: string | null; lessons: number } | null {
  const now = recipeForRun(a.recipeId, false);
  if (typeof now === 'string') return null;
  const version = now.label !== a.version ? now.label : null, lessons = lessonTexts(a.recipeId, useCase).filter((l) => !(a.lessons ?? []).includes(l)).length;
  return version || lessons ? { version, lessons } : null;
}
/** An exam holds one version and one set of lessons from its first case to its last, whatever changes meanwhile. */
export type Pinned = { recipeId: string; body: RecipeBody; title: string; label: string; lessons: string[] };
export function pinRecipe(recipeId: string, useCase: string): Pinned | string {
  const r = recipeFor(recipeId);
  return typeof r === 'string' ? r : { recipeId, ...r, lessons: lessonTexts(recipeId, useCase) };
}
export const pinnedAnswer = async (p: Pinned, question: string, deadlineMs: number, useCase: string) => (await runRecipeLive(p.body, question, deadlineMs, useCase, { recipeId: p.recipeId, via: 'exam' }, p.lessons)).text;
