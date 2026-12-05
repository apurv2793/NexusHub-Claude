import { type Action, begin, type Block, type BlockKind, type Ctx, onAnswer, onOwner, type Recipe, type RunState } from './engine.ts';

// Chat redesign phase 8 (owner-approved parts 16–19, 5 Dec): the recipe builder's words. Each block reads as one plain
// sentence (its parts are the clickable bits on the card), the whole recipe reads back in plain words, and a test run
// walks the recipe with made-up answers — no AI, no Enter — to catch hand-offs with nothing to hand and loops that
// can never end early.
export const KINDS: Array<{ kind: BlockKind; name: string; means: string }> = [
  { kind: 'ask', name: 'Ask', means: 'One AI answers.' },
  { kind: 'askMany', name: 'Ask many', means: 'Several AIs answer the same task.' },
  { kind: 'round', name: 'Round', means: "Each AI sees the others' last answers and replies." },
  { kind: 'check', name: 'Check', means: 'Yes: go on. No: go back to a step you name (with a round limit).' },
  { kind: 'pause', name: 'Pause', means: 'Waits for your note or file.' },
  { kind: 'tally', name: 'Tally', means: 'Counts the points each AI accepted from the others (no AI turn).' },
  { kind: 'verdict', name: 'Verdict', means: 'You, a judge AI or a vote picks the best.' },
];
export const ROLE_WORDS: Record<string, string> = { everyone: 'everyone', drafters: 'the drafters', drafter: 'the winning drafter', others: 'everyone but the drafter', judge: 'the judge', owner: 'you' };
export const SEES_WORDS: Record<string, string> = { question: 'the question', last: 'the step before', all: 'every answer so far', 'others-last': "the others' latest answers", tally: 'the accepted points', objections: 'the objections' };
const nameOf = (names: Record<string, string>, w: string) => ROLE_WORDS[w] ?? names[w] ?? w;
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
export const whoWords = (b: Block, names: Record<string, string>) => list((b.who ?? (b.kind === 'ask' ? ['the first AI'] : ['everyone'])).map((w) => nameOf(names, w)));
export function seesWords(b: Block, r?: Recipe) {
  return list((b.sees ?? ['question']).map((s) => SEES_WORDS[s] ?? (s.startsWith('file:') ? `the file ${s.slice(5)}` : s.startsWith('step:') ? `step "${r?.blocks.find((x) => x.id === s.slice(5))?.title ?? s.slice(5)}"` : s)));
}
const titleOf = (r: Recipe | undefined, id?: string) => r?.blocks.find((x) => x.id === id)?.title ?? id ?? '';

/** One block as one plain sentence (the card's text; its parts are clickable on the card). */
export function sentenceOf(b: Block, names: Record<string, string> = {}, r?: Recipe): string {
  const task = (b.task ?? '').trim().replace(/\s+/g, ' ');
  const t = task ? (task.length > 140 ? `${task.slice(0, 140)}…` : task) : '';
  const loop = b.back ? ` If not, back to "${titleOf(r, b.back)}" (at most ${b.max ?? 5} rounds).` : '';
  switch (b.kind) {
    case 'ask': return `${whoWords(b, names)}, seeing ${seesWords(b, r)}, will ${t ? lower(t) : 'answer'}`;
    case 'askMany': return `${whoWords(b, names)} each, seeing ${seesWords(b, r)}, will ${t ? lower(t) : 'answer the same task'}`;
    case 'round': return `${whoWords(b, names)} reply to each other, seeing ${seesWords(b, r)}${t ? `: ${t}` : ''}`;
    case 'check':
      if (b.rule === 'owner') return `You decide: ${t || 'go on?'}${loop}`;
      if (b.rule === 'ai') return `${nameOf(names, b.judge ?? 'judge')} says YES or NO${t ? ` to "${t}"` : ''}.${loop}`;
      if (b.rule === 'sign') return `Everyone signs (yes · yes with an objection · no); objections get one fix pass, two or more "no" go back to "${titleOf(r, b.back)}".`;
      return `Did everyone end ${b.of ? `"${titleOf(r, b.of)}"` : 'the step before'} with READY?${loop}`;
    case 'pause': return `Pause for your note${t ? `: ${t}` : ''}`;
    case 'tally': return `Count the points each AI accepted from the others${b.drafts ? `; every AI with ${b.drafts.threshold}+ points drafts (${b.drafts.min}–${b.drafts.max} drafters)` : ''}`;
    case 'verdict':
      if (b.by === 'vote') return 'Everyone votes for the best draft (never their own); a tie goes to you';
      if (b.by === 'judge') return `${nameOf(names, b.judge ?? 'judge')} judges; you confirm or overrule`;
      if (b.by === 'accept') return 'You accept the result as it is, or edit it first';
      return 'You pick the best answer';
  }
}
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const ENDING_WORDS: Record<string, string> = { ready: 'end with READY / NOT YET', vote: 'end with a VOTE line', sign: 'end with a SIGN line', yesno: 'end with YES or NO' };
/** The extras under More ▾, in words. */
export const extrasWords = (b: Block) => [b.words ? `under ${b.words} words` : '', b.ending ? (ENDING_WORDS[b.ending] ?? `end with "${b.ending}"`) : '', b.when === 'objections' ? 'only when there are objections' : ''].filter(Boolean);
/** The whole recipe in plain words, written from the blocks (never from the helper's own words). */
export function readBack(r: Recipe, names: Record<string, string> = {}): string {
  const fields = (r.fields ?? []).map((f) => f.label).filter(Boolean);
  return [`${r.name}${fields.length ? ` (asks you first: ${list(fields)})` : ''}:`, ...r.blocks.map((b, i) => { const x = extrasWords(b); return `${i + 1}. ${b.title}: ${sentenceOf(b, names, r)}${x.length ? ` (${x.join(', ')})` : ''}.`.replace(/\.\.$/, '.').replace(/\?\.$/, '?'); })].join('\n');
}

/** ⟲ Test run: the recipe walked with made-up answers in the right form. No AI, no Enter. */
export function dryRun(r: Recipe, ais: string[] = ['ai-1', 'ai-2', 'ai-3']): { ok: boolean; trail: string[]; problems: string[] } {
  const problems: string[] = [], trail: string[] = [];
  const names = Object.fromEntries(ais.map((a, i) => [a, `AI ${i + 1}`]));
  r.blocks.forEach((b, i) => {
    if (i === 0 && (b.sees ?? []).some((s) => s === 'last' || s === 'others-last')) problems.push(`"${b.title}" is the first step: there is no step before it to hand anything on.`);
    if (b.kind === 'check' && (b.rule ?? 'ready') === 'ready') { const of = r.blocks.find((x) => x.id === (b.of ?? r.blocks[i - 1]?.id)); if (of && of.ending !== 'ready') problems.push(`"${b.title}" waits for READY, but "${of.title}" never asks for it: the loop can only end at its round limit.`); }
    if ((b.who ?? []).includes('drafters') && !r.blocks.slice(0, i).some((x) => x.kind === 'tally' && x.drafts)) problems.push(`"${b.title}" is for the drafters, but no Tally before it picks any.`);
    if ((b.who ?? []).some((w) => w === 'drafter' || w === 'others') && !r.blocks.slice(0, i).some((x) => x.kind === 'verdict' && x.by === 'vote')) problems.push(`"${b.title}" needs a winning draft, but no vote comes before it.`);
  });
  let o: { state: RunState; actions: Action[] };
  try { o = begin(r, { question: 'Test question', ais, names } as Ctx); } catch (e) { return { ok: false, trail, problems: [e instanceof Error ? e.message : String(e), ...problems] }; }
  const say = (ai: string, input: string) => {
    if (/READY or NOT YET/.test(input)) return `${ais.filter((a) => a !== ai).map((a) => `I accept: ${names[a]} – a point`).join('\n')}\nREADY – fine`;
    if (/VOTE: <draft letter>/.test(input)) { const own = input.match(new RegExp(`## Draft ([A-Z]) \\(by ${names[ai]}\\)`))?.[1]; return `VOTE: ${own === 'A' ? 'B' : 'A'}`; }
    if (/SIGN: yes/.test(input)) return 'SIGN: yes';
    if (/YES or NO/.test(input)) return 'YES';
    return 'A test answer.';
  };
  for (let guard = 0; o.state.status !== 'done' && o.state.status !== 'stopped' && guard < 300; guard++) {
    const turns = o.actions.filter((a): a is Extract<Action, { do: 'turn' }> => a.do === 'turn');
    if (o.state.status === 'owner') {
      const w = o.state.waiting!;
      trail.push(`you: ${w.what}`);
      o = onOwner(o.state, w.what === 'check' ? { act: 'yes' } : w.what === 'continue' || w.what === 'pause' ? { act: 'continue' } : { act: 'pick', pick: w.options?.[0] });
      continue;
    }
    if (!turns.length) { problems.push('The run stopped with nothing to do (a step had nobody to ask).'); break; }
    let next = o;
    for (const t of turns) { trail.push(`${t.label}: ${names[t.ai] ?? t.ai}`); next = onAnswer(next.state, t.label, t.ai, say(t.ai, t.input)); }
    o = { state: next.state, actions: next.actions };
  }
  for (const s of o.state.steps) if (/round limit/.test(s.outcome ?? '')) problems.push(`The loop at "${r.blocks[s.index].title}" ran to its round limit even with every AI agreeing: check what it waits for.`);
  if (o.state.status !== 'done') problems.push('The test run did not reach the end within 300 turns.');
  for (const l of o.state.log) if (/nobody to ask/.test(l)) problems.push(`A step was skipped: ${l}.`);
  return { ok: !problems.length, trail, problems: [...new Set(problems)] };
}
