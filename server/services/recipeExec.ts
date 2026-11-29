import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { state } from '../state.ts';
import { uid } from '../util.ts';
import { localComplete } from './brain.ts';
import { startRun, stopRun } from './cliTools.ts';
import { recipeForRun, stageSlot } from '../routes/recipes.ts';
import { isLocalOnlyUseCase } from '../modelRegistry.ts';
import { unattendedProblems } from '../../shared/recipeExec.ts';
import { runUnattended, type AskStage, type StageDone } from '../../shared/recipeExec.ts';
import type { RecipeBody } from '../../shared/recipes.ts';

// Product extras step 2 (design §2.1): the real AI calls behind shared/recipeExec.ts. Local stages answer on their
// machine (as product calls do: straight to the model, inside the call's time limit); a Claude stage runs
// `claude -p` and leaves nothing on disk (no files, session or add-ons). Nothing waits for a person.
// ponytail: Claude stages get no add-ons here yet (the product's Auto add-ons need a hand-off keyed by product, not chat).
const CLAUDE_MODEL = () => process.env.NEXUSHUB_RECIPE_CLAUDE_MODEL || 'sonnet';

export function liveAsk(useCase: string): AskStage {
  return async (ai, prompt, deadlineMs) => {
    if (ai === 'cloud:claude') {
      const r = startRun('claude', CLAUDE_MODEL(), prompt, `recipe-${useCase}-${uid('run')}`, 'stage', undefined, true);
      const until = Date.now() + deadlineMs;
      for (;;) {
        if (r.state === 'done' && r.answer) return { text: r.answer, by: `Claude · ${CLAUDE_MODEL()}` };
        if (r.state === 'error') throw new Error(r.error ?? 'Claude failed');
        if (Date.now() > until) { stopRun(r.id); throw new Error('Claude ran past the time limit'); }
        await new Promise((ok) => setTimeout(ok, 300));
      }
    }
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

/** Run a recipe body for one question, live. With `tag`, each stage's outcome goes to the stage log. */
export const runRecipeLive = (body: RecipeBody, question: string, deadlineMs: number, useCase: string, tag?: { recipeId: string; via: RunVia }) =>
  runUnattended(body, question, deadlineMs, liveAsk(useCase), undefined, tag ? logStage(tag.recipeId, useCase, tag.via) : undefined);

/** The published recipe, ready to run unattended for this use case, or the reason it can't. Claude only where the use
 *  case's data may leave the machine (never a manifold.* or other local-only use case). */
export function recipeFor(recipeId: string, useCase: string): { body: RecipeBody; title: string; label: string } | string {
  const r = recipeForRun(recipeId, false);
  if (typeof r === 'string') return r;
  const problems = unattendedProblems(r.body, !isLocalOnlyUseCase(useCase));
  return problems.length ? `${r.title} can't answer on its own: ${problems.join('; ')}.` : { body: r.body, title: r.title, label: r.label };
}
/** An exam case or a product call answered by the recipe: its final text. */
export async function recipeAnswer(recipeId: string, question: string, deadlineMs: number, useCase: string): Promise<string> {
  const r = recipeFor(recipeId, useCase);
  if (typeof r === 'string') throw new Error(r);
  return (await runRecipeLive(r.body, question, deadlineMs, useCase, { recipeId, via: 'exam' })).text;
}
