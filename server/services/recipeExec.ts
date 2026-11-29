import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { state } from '../state.ts';
import { localComplete } from './brain.ts';
import { lessonsFor } from './memory.ts';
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

/** Run a recipe body for one question, live, with the owner's kept lessons for that recipe and that use case. With `tag`, each stage's outcome goes to the stage log. */
export const runRecipeLive = (body: RecipeBody, question: string, deadlineMs: number, useCase: string, tag?: { recipeId: string; via: RunVia }) =>
  runUnattended(body, question, deadlineMs, liveAsk(useCase), undefined, tag ? logStage(tag.recipeId, useCase, tag.via) : undefined, [...(tag ? lessonsFor(`recipe:${tag.recipeId}`) : []), ...useCaseLessons(useCase)]);

/** The published recipe, ready to run unattended, or the reason it can't. */
export function recipeFor(recipeId: string): { body: RecipeBody; title: string; label: string } | string {
  const r = recipeForRun(recipeId, false);
  if (typeof r === 'string') return r;
  const problems = unattendedProblems(r.body);
  return problems.length ? `${r.title} can't answer on its own: ${problems.join('; ')}.` : { body: r.body, title: r.title, label: r.label };
}
/** An exam case or a product call answered by the recipe: its final text. */
export async function recipeAnswer(recipeId: string, question: string, deadlineMs: number, useCase: string): Promise<string> {
  const r = recipeFor(recipeId);
  if (typeof r === 'string') throw new Error(r);
  return (await runRecipeLive(r.body, question, deadlineMs, useCase, { recipeId, via: 'exam' })).text;
}
