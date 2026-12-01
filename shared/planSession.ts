// Project extras step 3 (owner-approved design 30 Nov, §7): the planning session (thread 0). The AIs answer in one fixed
// shape; an answer that doesn't fit it is shown as text and left out, never guessed into a plan. Nothing is created until
// the owner presses Add to project.
import { cardState, circle, GOAL_MAX, type Passed, type PlanCard } from './projectPlan.ts';

export const SESSION_MAX = 12;
export const MERGE_MAX = 20_000;
export type PlanMode = 'single' | 'duel' | 'debate' | 'all';
export const MODE_WORDS: Record<PlanMode, string> = { single: 'Single', duel: 'Duel', debate: 'Debate', all: 'Ask all' };
const MODE_WHAT: Record<PlanMode, string> = { single: 'one AI answers', duel: 'two AIs answer side by side', debate: 'two AIs argue for and against', all: 'every AI answers' };
/** The plan as the session read it: thread `no` is the k-th of these (k from 1). `open` = it had not started. */
export interface BaseCard { id: string; name: string; open: boolean }
export interface Planning { projectId: string; base: BaseCard[]; modes: PlanMode[]; /** Team AIs that couldn't run, by name. */ left: string[]; /** What the AIs were asked (the shape). */ shape: string; added: { at: string; names: string[]; changed: string[] } | null }
export interface Proposed { no: number; change: boolean; name: string; goal: string; mode: PlanMode | null; needs: number[]; /** Merged plans: the proposals it comes from (1 = the first). */ from: number[] }
export interface ReadPlan { cards: Proposed[]; /** Why a thread was left out (it has started). */ refused: string[]; disagreed: string }

const quote = (s: string) => `<<<${s.replace(/<<<|>>>/g, '')}>>>`;
const short = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
export const baseOf = (plan: PlanCard[]): BaseCard[] => plan.map((c) => ({ id: c.id, name: c.name, open: !c.chatId }));
/** What each AI is asked to answer in, with the plan as it is (for Re-plan). */
export function shapeFor(plan: PlanCard[], modes: PlanMode[]): string {
  const k = plan.length, n = k + 1;
  const now = k ? `The plan as it is now:\n${quote(plan.map((c, i) => `Thread ${i + 1}: ${short(c.name, 80)} (${c.chatId ? `${cardState(c, plan)}, fixed` : 'not started'}) - ${short(c.goal, 150)}${c.needs.length ? ` - needs ${c.needs.map((x) => plan.findIndex((y) => y.id === x) + 1).join(', ')}` : ''}`).join('\n'))}\nPropose only what should change: new threads, numbered from ${n} on, and better versions of threads that have not started, under their own number. Leave fixed ones alone. If nothing should change, answer only: No changes\n` : '';
  return `${now}A thread is one separate chat with a clear question. At most ${SESSION_MAX} threads, fewer is better. Answer in exactly this shape, plain text, nothing before or after:
THREAD ${n}
Name: a short name
Goal: one or two sentences on one line: what this thread must answer
Run type: ${modes.map((m) => MODE_WORDS[m]).join(' or ')}
Needs: none, or the numbers of the threads that must be finished first
Then THREAD ${n + 1} in the same shape, and so on. Run types: ${modes.map((m) => `${MODE_WORDS[m]} = ${MODE_WHAT[m]}`).join('; ')}.`;
}
export const mergeShape = (shape: string) => `Merge the proposals above into one plan: keep what serves the goal, join what is the same, leave out what isn't needed. The proposals count the same, whatever their order: where two cover the same thing, take the better one, and take good threads only one of them has. ${shape}
Add one more line to every thread:
From: the numbers of the proposals it comes from
And after the last thread, one line:
Disagreed: where the proposals disagreed, in one or two sentences, or none`;

const bare = (s: string) => s.replace(/^[\s*_`]+|[\s*_`]+$/g, '');
const field = (block: string, label: string) => { const m = new RegExp(`^[\\s>*_#-]*${label}[*_ \\t]*:[ \\t]*(.*)$`, 'im').exec(block); return m ? bare(m[1]) : null; };
const nums = (s: string): number[] | null => (/^(none|no|nothing|-|–|—|n\/a)?\.?$/i.test(s) ? [] : /^(proposals?|threads?|\d+|and|&|,|;|\+|\s|\.)+$/i.test(s) && /\d/.test(s) ? [...new Set(s.match(/\d+/g)!.map(Number))] : null);
/** The plan in an AI's answer, or null when it doesn't fit the shape. `of` = how many proposals a merged plan is of. */
export function readPlan(text: string | null | undefined, p: Pick<Planning, 'base' | 'modes'>, of = 0): ReadPlan | null {
  const t = (text ?? '').replace(/\r/g, '').replace(/^```\w*$/gm, '').trim();
  const disagreed = of ? field(t, 'Disagreed') ?? '' : '';
  if (p.base.length && /^[\s*_]*no changes?\b/i.test(t) && !/^[\s>*_#-]*thread\s+\d/im.test(t)) return { cards: [], refused: [], disagreed };
  const at = [...t.matchAll(/^[\s>*_#-]*thread\s+(\d{1,3})\b[^\n]*$/gim)];
  if (!at.length || at.length > SESSION_MAX) return null;
  const all: Proposed[] = [];
  for (const [k, m] of at.entries()) {
    const block = t.slice(m.index + m[0].length, at[k + 1]?.index ?? t.length), no = Number(m[1]);
    const name = field(block, 'Name'), goal = field(block, 'Goal'), run = field(block, 'Run type'), needs = nums(field(block, 'Needs') ?? '?'), from = of ? nums(field(block, 'From') ?? '?') : [];
    const mode = (Object.keys(MODE_WORDS) as PlanMode[]).find((x) => MODE_WORDS[x].toLowerCase() === run?.replace(/[.*_]/g, '').trim().toLowerCase());
    if (!no || all.some((x) => x.no === no) || !name || name.length > 80 || !goal || goal.length > GOAL_MAX || !mode || !needs || !from) return null;
    if (of && (!from.length || from.some((x) => x < 1 || x > of))) return null;
    all.push({ no, change: no <= p.base.length, name, goal, mode: p.modes.includes(mode) ? mode : null, needs, from }); // a run type it may not use = the project's own
  }
  const known = new Set([...p.base.map((_, i) => i + 1), ...all.map((x) => x.no)]);
  if (all.some((x) => x.needs.some((n) => !known.has(n)))) return null;
  const refused = all.filter((x) => x.change && !p.base[x.no - 1].open), cards = all.filter((x) => !refused.includes(x));
  const graph = cards.map((x) => ({ id: String(x.no), needs: x.needs.map(String) }) as PlanCard);
  if (graph.some((c) => circle(graph, c.id, c.needs))) return null;
  return { cards, refused: refused.map((x) => `Thread ${x.no}, ${p.base[x.no - 1].name}, has started, so it stays as it is.`), disagreed };
}
/** One proposal, rewritten plainly for the merge (what was read, nothing else). */
const proposalText = (r: ReadPlan, goal: number) => (r.cards.length ? r.cards.map((c) => `THREAD ${c.no}\nName: ${c.name}\nGoal: ${short(c.goal, goal)}\nRun type: ${c.mode ? MODE_WORDS[c.mode] : 'any'}\nNeeds: ${c.needs.join(', ') || 'none'}`).join('\n\n') : 'No changes');
type A = { label: string; role: string; kind: string; state: string; text: string | null };
/** The proposals that fit the shape, in order: proposal 1, 2… */
export const proposalsOf = (answers: A[], p: Pick<Planning, 'base' | 'modes'>) => answers.flatMap((a, i) => { const r = a.state === 'done' ? readPlan(a.text, p) : null; return r ? [{ i, label: a.label, role: a.role, kind: a.kind, plan: r }] : []; });
/** What the merging AI is given: the proposals as material, with long goals shortened when all of it is too long. */
export function mergeMaterial(answers: A[], p: Planning, chatId: string): Passed[] {
  const make = (goal: number) => proposalsOf(answers, p).map((x, k): Passed => ({ chatId, n: 0, i: x.i, thread: `Proposal ${k + 1}`, label: x.label, role: x.role, kind: x.kind, text: proposalText(x.plan, goal) }));
  const full = make(GOAL_MAX);
  return full.reduce((t, x) => t + x.text.length, 0) > MERGE_MAX ? make(120) : full;
}
/** The first AI that runs by itself (one that answered, if any did); none = a local model has to merge. */
export function mergerOf<T extends { key: string; kind: string; seat?: string }>(slots: T[], answers: Array<{ seat?: string; state: string }>): T | null {
  const own = slots.filter((s) => s.kind === 'local' || s.key === 'cloud:claude');
  return own.find((s) => answers.some((a) => a.seat === s.seat && a.state === 'done')) ?? own[0] ?? null;
}
/** A suggested team: as many of the project's AIs as the run type takes; none when there are too few. */
export function teamFor<T>(mode: PlanMode | null, team: T[]): T[] {
  const [min, max] = mode === 'single' ? [1, 1] : mode === 'duel' || mode === 'debate' ? [2, 2] : mode === 'all' ? [3, 8] : [Infinity, 0];
  return team.length >= min ? team.slice(0, max) : [];
}
