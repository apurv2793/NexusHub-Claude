import { state } from '../state.ts';
import { uid } from '../util.ts';
import { localComplete } from './brain.ts';
import { getRun, startRun, stopRun } from './cliTools.ts';
import { recipeForRun, stageSlot } from '../routes/recipes.ts';
import { isLocalOnlyUseCase } from '../modelRegistry.ts';
import { unattendedProblems } from '../../shared/recipeExec.ts';
import { runUnattended, type AskStage } from '../../shared/recipeExec.ts';
import type { RecipeBody } from '../../shared/recipes.ts';

// Product extras step 2 (design §2.1): the real AI calls behind shared/recipeExec.ts. Local stages answer on their
// machine (as product calls do: straight to the model, inside the call's time limit); a Claude stage runs
// `claude -p` like a chat turn, in its own task folder. Nothing waits for a person.
// ponytail: Claude stages get no add-ons here yet (the product's Auto add-ons need a hand-off keyed by product, not chat).
const CLAUDE_MODEL = () => process.env.NEXUSHUB_RECIPE_CLAUDE_MODEL || 'sonnet';

export function liveAsk(useCase: string): AskStage {
  return async (ai, prompt, deadlineMs) => {
    if (ai === 'cloud:claude') {
      const r = startRun('claude', CLAUDE_MODEL(), prompt, `recipe-${useCase}-${uid('run')}`, 'stage');
      const until = Date.now() + deadlineMs;
      for (;;) {
        const now = getRun(r.id);
        if (!now) throw new Error('the Claude run went missing');
        if (now.state === 'done' && now.answer) return { text: now.answer, by: `Claude · ${CLAUDE_MODEL()}` };
        if (now.state === 'error') throw new Error(now.error ?? 'Claude failed');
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
    const text = await localComplete(provider, model, '', prompt, { useCase, timeoutMs: deadlineMs, maxTokens: 1500 });
    return { text, by: `${slot.label} @ ${prov}` };
  };
}

/** Run a recipe body for one question, live. */
export const runRecipeLive = (body: RecipeBody, question: string, deadlineMs: number, useCase: string) => runUnattended(body, question, deadlineMs, liveAsk(useCase));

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
  return (await runRecipeLive(r.body, question, deadlineMs, useCase)).text;
}
