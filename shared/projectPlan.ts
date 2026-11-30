// Project extras step 2 (owner-approved design 30 Nov, §5, 6): a project's planned threads. One copy of the rules for the
// screen, the server and the tests. Nothing starts or finishes by itself: the owner presses Start and Finished.
import { ATTACH_MAX, attachSize } from './projectFiles.ts';

export const PLAN_MAX = 40;
export const GOAL_MAX = 1000;
export const PASS_MAX = 20;
export interface PlanSlot { role: string; key: string; label: string; kind: 'cloud' | 'local' | 'you'; model?: string }
/** `from` = the answer it was spun off; `chatId` = the thread that runs it; what it needs = other cards' ids. */
export interface PlanCard { id: string; name: string; goal: string; mode: 'single' | 'duel' | 'debate' | 'all' | 'recipe' | null; team: PlanSlot[]; needs: string[]; from: { chatId: string; n: number; i: number } | null; chatId: string | null; startedAt: string | null; finishedAt: string | null; createdAt: string }
export type CardState = 'planned' | 'ready' | 'running' | 'finished';
/** An answer passed on to a thread, exactly as the owner was shown it. */
export interface Passed { chatId: string; n: number; i: number; thread: string; label: string; role: string; kind: string; text: string }

export const cardState = (c: PlanCard, plan: PlanCard[]): CardState => (c.finishedAt ? 'finished' : c.chatId ? 'running' : c.needs.every((id) => plan.find((x) => x.id === id)?.finishedAt) ? 'ready' : 'planned');
/** Would `id` needing these make a circle (a card that, in the end, needs itself)? */
export function circle(plan: PlanCard[], id: string, needs: string[]): boolean {
  const seen = new Set<string>(), todo = [...needs];
  for (let x = todo.pop(); x; x = todo.pop()) {
    if (x === id) return true;
    if (!seen.has(x)) { seen.add(x); todo.push(...(plan.find((c) => c.id === x)?.needs ?? [])); }
  }
  return false;
}

interface FromChat { id: string; title: string; projectId: string | null; entries: Array<{ answers: Array<{ label: string; role: string; kind: string; state: string; text: string | null; kept: boolean }> }> }
/** What a card can be given before it starts: the ★ answers of the threads it needs, and the answer it was spun off.
 *  `empty` = needed cards with nothing starred; `gone` = ones whose thread is not in this project now. */
export function passable(plan: PlanCard[], card: PlanCard, chats: FromChat[], projectId: string): { items: Passed[]; empty: string[]; gone: string[] } {
  const items: Passed[] = [], empty: string[] = [], gone: string[] = [];
  const add = (c: FromChat, n: number, i: number) => {
    const a = c.entries[n]?.answers[i];
    if (a?.state === 'done' && a.text && !items.some((x) => x.chatId === c.id && x.n === n && x.i === i)) items.push({ chatId: c.id, n, i, thread: c.title, label: a.label, role: a.role, kind: a.kind, text: a.text });
  };
  const open = (id: string | null) => chats.find((c) => c.id === id && c.projectId === projectId);
  for (const id of card.needs) {
    const need = plan.find((x) => x.id === id), c = open(need?.chatId ?? null), had = items.length;
    if (!need) continue;
    if (!c) { gone.push(need.name); continue; }
    c.entries.forEach((e, n) => e.answers.forEach((a, i) => { if (a.kept) add(c, n, i); }));
    if (items.length === had) empty.push(need.name);
  }
  const f = card.from;
  if (f) {
    const c = open(f.chatId);
    if (c) add(c, f.n, f.i);
    if (!items.some((x) => x.chatId === f.chatId && x.n === f.n && x.i === f.i)) gone.push('the answer it was spun off');
  }
  return { items, empty, gone };
}
const tidy = (s: string) => s.replace(/<<<|>>>/g, '').replace(/\s+/g, ' ').trim();
/** In the prompt: quoted as material, word for word (an answer can't close its own quote). */
export const passedBlock = (xs: Passed[] | undefined) => (xs ?? []).map((x) => `From the thread "${tidy(x.thread)}", ${tidy(x.label)} (${tidy(x.role)}):\n<<<${x.text.replace(/<<<|>>>/g, '')}>>>\n`).join('');
/** Passed-on answers and attached files share one limit. */
export const sizeOf = (files: Array<{ text: string }>, passed: Passed[]) => attachSize(files) + passedBlock(passed).length;
export const overBy = (files: Array<{ text: string }>, passed: Passed[]) => Math.max(0, sizeOf(files, passed) - ATTACH_MAX);
/** How much of the plan is done. */
export const planCount = (plan: PlanCard[] | undefined) => ({ all: plan?.length ?? 0, done: plan?.filter((c) => c.finishedAt).length ?? 0 });
