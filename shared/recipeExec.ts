// Product extras step 2 (owner-approved design 29 Nov, §2.1): a recipe answering a product's call or sitting an exam,
// with nobody watching. It walks the same stages, links, decisions and loops as a recipe chat (shared/recipeRun.ts)
// and fills the same prompts (shared/recipes.ts); the AI calls are handed in, so this file stays pure and testable.
import { answerLayout, fillPrompt, type RecipeBody } from './recipes.ts';
import { lessonsBlock } from './memory.ts';
import { firstStage, nextSpots, ownerStage, runnable } from './recipeRun.ts';

export type HAnswer = { stage: string; state: 'pending' | 'done' | 'error'; text: string | null; from: number | null; via: number | null; ms?: number; by?: string };
/** Calls one stage's AI; `ai` is a local model's name. Throws on failure. */
export type AskStage = (ai: string, prompt: string, deadlineMs: number) => Promise<{ text: string; by: string }>;

/** Why a recipe can't answer on its own (empty = it can). Never Claude (owner, 30 Nov): the Claude plan is for the owner's
 *  own use, not for answering products, tickets, exams or planned jobs by itself. Claude stages run in chats only. */
export function unattendedProblems(b: RecipeBody): string[] {
  const out: string[] = [];
  if (!firstStage(b)) out.push('it has no stages');
  if (b.stages.some((s) => s.kind === 'tool')) out.push('it has a tool stage, which can only run in a chat');
  for (const s of runnable(b)) {
    const nm = s.name || 'a stage';
    if (ownerStage(s)) out.push(`${nm} is your own turn, and nobody is there to answer it`);
    else if (!s.ai) out.push(`${nm} has no AI`);
    else if (s.ai.startsWith('cloud:') && s.ai !== 'cloud:claude') out.push(`${nm} uses ${s.ai.slice(6)}, which you drive by hand`);
    else if (s.ai === 'cloud:claude') out.push(`${nm} uses Claude, which answers only in your own chats`);
  }
  return out;
}

/** One stage's prompt, filled as a recipe chat would (no project brief or steer when unattended). Lessons go where the
 *  stage's prompt has a place for them, else at its end. */
export function stagePrompt(b: RecipeBody, answers: HAnswer[], i: number, question: string, lessons: Array<{ text: string }> = []): string {
  const a = answers[i], st = b.stages.find((s) => s.id === a.stage);
  const link = a.via !== null ? b.links[a.via] : undefined, src = a.from !== null ? answers[a.from] : undefined;
  const srcName = b.stages.find((s) => s.id === src?.stage)?.name;
  const sees = link?.sees ?? 'full';
  const prev = () => (src?.state === 'done' && src.text && sees !== 'none'
    ? `${link?.kind === 'send back' ? `The ${srcName ?? 'next'} stage sent this back to you` : `The ${srcName ?? 'previous'} stage wrote`}:\n${sees === 'summary' ? src.text.slice(0, 600) : src.text.slice(0, 6000)}`
    : '');
  const earlier = answers.filter((x, k) => k < i && x.state === 'done' && x.text);
  const taught = lessonsBlock(lessons);
  let placed = false;
  const out = fillPrompt(st, {
    question: () => question, brief: () => '', previous: prev, opponent: prev, steer: () => '', lessons: () => { placed = true; return taught; },
    summary: () => earlier.map((x) => `${b.stages.find((s) => s.id === x.stage)?.name ?? 'Stage'}: ${(x.text ?? '').slice(0, 400)}`).join('\n'),
  });
  return out + (taught && !placed ? `\n\n${taught}` : '') + answerLayout(b, st);
}

/** The answer of a run: the last finished stage that hands nothing on (else the last finished one). */
export function finalText(b: RecipeBody, answers: HAnswer[]): string | null {
  const done = answers.filter((a) => a.state === 'done' && a.text);
  const ends = done.filter((a) => !b.links.some((l) => l.from === a.stage && l.kind !== 'send back'));
  return (ends.at(-1) ?? done.at(-1))?.text ?? null;
}

/** Run the recipe once, stage by stage, inside `deadlineMs` overall. Throws (with the reason) if a stage fails, the
 *  run must wait for someone, or time runs out; the caller then falls back to the use case's model. */
/** One stage's outcome, for the product Pipeline's chips (step 6). */
export type StageDone = { stage: string; name: string; ms: number; ok: boolean; by: string | null; error?: string };
export async function runUnattended(b: RecipeBody, question: string, deadlineMs: number, ask: AskStage, now = () => Date.now(), onStage?: (s: StageDone) => void, lessons: Array<{ text: string }> = []) {
  const start = now(), first = firstStage(b);
  if (!first) throw new Error('the recipe has no stages');
  const answers: HAnswer[] = [{ stage: first.id, state: 'pending', text: null, from: null, via: null }];
  for (let i = 0; i < answers.length; i++) {
    const left = deadlineMs - (now() - start);
    if (left <= 0) throw new Error(`ran past its ${Math.round(deadlineMs / 1000)} s limit`);
    const st = b.stages.find((s) => s.id === answers[i].stage)!;
    const t0 = now();
    try {
      const r = await ask(st.ai, stagePrompt(b, answers, i, question, lessons), left);
      answers[i] = { ...answers[i], state: 'done', text: r.text, by: r.by, ms: now() - t0 };
      onStage?.({ stage: st.id, name: st.name, ms: now() - t0, ok: true, by: r.by });
    } catch (e) {
      onStage?.({ stage: st.id, name: st.name, ms: now() - t0, ok: false, by: null, error: (e instanceof Error ? e.message : String(e)).slice(0, 200) });
      throw new Error(`${st.name || 'a stage'} failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    const next = nextSpots(b, answers);
    if (next.wait) throw new Error(next.wait.replace(/ ✎ Fix capture.*$/, ''));
    for (const sp of next.spots) answers.push({ stage: sp.stage, state: 'pending', text: null, from: sp.from, via: sp.via });
  }
  const text = finalText(b, answers);
  if (!text) throw new Error('no stage gave an answer');
  return { text, ms: now() - start, stages: answers.map((a) => ({ stage: b.stages.find((s) => s.id === a.stage)?.name ?? a.stage, by: a.by ?? null, ms: a.ms ?? null })) };
}
