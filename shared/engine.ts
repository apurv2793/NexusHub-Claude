// Chat redesign phase 3 (owner, 5 Dec; spec §3): the blocks engine. Pure and deterministic: it takes the run's state
// and an event (start, an answer filed, an owner decision) and returns the new state plus what to do next (turns to
// queue, files to write, a question for the owner). The server (server/services/engine.ts) carries the actions out;
// the start screen uses the same code to preview each AI's first in.md.
import { readyOf, signOf, stepKey, tally, type Tally, voteOf } from './blocks.ts';

export type BlockKind = 'ask' | 'askMany' | 'round' | 'check' | 'pause' | 'tally' | 'verdict';
/** What a step's AIs see besides the question: the last step, every step so far, the others' latest answers, a step by id, a brought-in file. */
export type Sees = 'question' | 'last' | 'all' | 'others-last' | 'tally' | 'objections' | `step:${string}` | `file:${string}`;
/** Who answers: dock provider ids, or roles filled in while running. */
export type WhoRole = 'everyone' | 'drafters' | 'drafter' | 'others' | 'judge';
export type Ending = 'ready' | 'vote' | 'sign' | 'yesno' | string;

export interface Block {
  id: string; // a-z, 0-9, dashes; unique in the recipe
  kind: BlockKind;
  title: string;
  who?: Array<string | WhoRole>; // ask: one; askMany / round: several; default everyone
  sees?: Sees[]; // default question
  task?: string;
  // More ▾ extras
  words?: number; // word limit
  ending?: Ending; // required answer ending
  // check
  rule?: 'ready' | 'owner' | 'ai' | 'sign'; // ready: every AI ended READY · owner decides · one AI (judge) says YES / NO · sign: Standoff signatures
  of?: string; // the step it checks / tallies (block id); default the one before
  back?: string; // block id to go back to on "no"
  max?: number; // most rounds through the loop (cap), default 5
  // verdict
  by?: 'owner' | 'judge' | 'vote' | 'accept'; // accept: the owner accepts (or edits) the treaty → final.md
  when?: 'objections'; // run this step only when the signatures carried objections (the fix pass)
  judge?: string; // provider id for rule ai / by judge
  // tally → drafters
  drafts?: { threshold: number; min: number; max: number };
}
export interface Field { name: string; label: string; value?: string }
export interface Recipe { id: string; name: string; version: number; builtIn?: boolean; blurb?: string; fields?: Field[]; blocks: Block[] }

export interface Ctx {
  question: string;
  fields?: Record<string, string>;
  files?: Record<string, string>; // brought-in files: name → text (read-only copies in inputs/)
  ais: string[]; // the chat's AIs (dock ids), in order
  names: Record<string, string>; // id → display name
  pauseBetween?: boolean; // wait for the owner (note, Continue) after each step
  countdown?: number; // when not pausing: seconds of "next step in…" with ✋ Hold (0 = straight on)
  earlier?: 'full' | 'summary'; // earlier answers handed on in full, or as the local AI's two-line summaries where they exist
}
export interface Step { key: string; block: string; index: number; round: number; who: string[]; answers: Record<string, string>; inputs: Record<string, string>; done: boolean; outcome?: string }
export type Waiting = { what: 'continue' | 'check' | 'pause' | 'verdict' | 'tie' | 'accept'; step: string; options?: string[]; picked?: string | null; says: string; /** countdown: goes on by itself unless held */ auto?: boolean };
export interface RunState {
  recipe: Recipe; ctx: Ctx; steps: Step[];
  at: number; // block index now
  rounds: Record<number, number>; // block index → round (loops)
  status: 'running' | 'owner' | 'done' | 'stopped';
  waiting?: Waiting; note?: string; next?: number; // where to go after the owner's Continue
  tally?: Tally; drafters?: string[]; drafts?: Record<string, string>; winner?: string | null; final?: string; log: string[];
  kept?: Record<string, { kept: number; of: number }>; objections?: string;
  summaries?: Record<string, Record<string, { text: string; by: string }>>; // by step key and AI (written by the server)
}
export type Action =
  | { do: 'turn'; ai: string; label: string; input: string }
  | { do: 'file'; path: string; text: string }
  | { do: 'owner'; waiting: Waiting }
  | { do: 'done' };
type Out = { state: RunState; actions: Action[] };

const ENDINGS: Record<string, (ctx: Ctx) => string> = {
  ready: (c) => `Before your ending, add one line "I accept: <AI> – <point>" for each point of another AI you accept (AIs: ${c.ais.map((a) => c.names[a] ?? a).join(', ')}). Then end your answer with one line: READY or NOT YET, a dash, and one line why.`,
  vote: () => 'End your answer with one line: VOTE: <draft letter>. You may not vote for your own draft.',
  sign: () => 'End your answer with one line: SIGN: yes · or SIGN: yes with objection — <one line> · or SIGN: no.',
  yesno: () => 'End your answer with one line: YES or NO.',
};
const name = (c: Ctx, id: string) => c.names[id] ?? id;
const blockIndex = (r: Recipe, id: string) => r.blocks.findIndex((b) => b.id === id);
const latest = (s: RunState, blockId: string) => [...s.steps].reverse().find((x) => x.block === blockId && x.done);
const answered = (s: RunState) => s.steps.filter((x) => x.done && Object.keys(x.answers).length);

/** Check a recipe before it runs: ids, kinds, loops that can end, who. null when fine. */
export function checkRecipe(r: Recipe): string | null {
  if (!r || !Array.isArray(r.blocks) || !r.blocks.length) return 'A recipe has at least one step.';
  const ids = new Set<string>();
  for (const [i, b] of r.blocks.entries()) {
    if (!/^[a-z][a-z0-9-]{0,30}$/.test(b.id ?? '')) return `Step ${i + 1}: its id is lowercase letters, digits and dashes.`;
    if (ids.has(b.id)) return `Step ${i + 1}: the id "${b.id}" is used twice.`;
    ids.add(b.id);
    if (!['ask', 'askMany', 'round', 'check', 'pause', 'tally', 'verdict'].includes(b.kind)) return `Step ${i + 1}: unknown block "${b.kind}".`;
    // Shapes (5 Dec, found when a local model sent "sees": "last"): lists are lists of words, texts are texts.
    const words = (v: unknown) => v === undefined || (Array.isArray(v) && v.every((x) => typeof x === 'string' && x.length <= 120));
    if (!words(b.who) || !words(b.sees)) return `Step ${i + 1}: "who" and "sees" are lists.`;
    if ((b.sees ?? []).some((x) => !['question', 'last', 'all', 'others-last', 'tally', 'objections'].includes(x) && !/^(file|step):[\w .-]{1,80}$/.test(x))) return `Step ${i + 1}: it sees something NexusHub does not know.`;
    if (typeof b.title !== 'string' || !b.title.trim() || b.title.length > 60) return `Step ${i + 1}: its title is 1–60 characters.`;
    for (const k of ['task', 'ending', 'judge', 'of', 'back'] as const) if (b[k] !== undefined && typeof b[k] !== 'string') return `Step ${i + 1}: "${k}" is text.`;
    for (const k of ['words', 'max'] as const) if (b[k] !== undefined && typeof b[k] !== 'number') return `Step ${i + 1}: "${k}" is a number.`;
    if (b.kind === 'check') {
      const back = b.back ? blockIndex(r, b.back) : -1;
      if (b.back !== undefined && (back < 0 || back >= i)) return `Step ${i + 1}: it goes back to "${b.back}", which must be an earlier step.`;
      if (b.back !== undefined && !(b.max && b.max >= 1 && b.max <= 20)) return `Step ${i + 1}: a loop needs a round limit (1–20), or it could go on for ever.`;
      if ((b.rule === 'ai') && !b.judge) return `Step ${i + 1}: an AI check needs its judge.`;
    }
    if (b.kind === 'verdict' && b.by === 'judge' && !b.judge) return `Step ${i + 1}: a judged verdict needs its judge.`;
    if (b.kind === 'ask' && b.who && b.who.length !== 1) return `Step ${i + 1}: Ask is for one AI (use Ask many for several).`;
    if (b.words !== undefined && !(b.words >= 20 && b.words <= 5000)) return `Step ${i + 1}: the word limit is 20–5,000.`;
  }
  return null;
}

/** The brief every turn starts from: the question, the recipe's own fields, the brought-in files' names. */
function brief(c: Ctx): string {
  const parts = [`# Question\n\n${c.question.trim()}`];
  for (const [k, v] of Object.entries(c.fields ?? {})) if (v.trim()) parts.push(`## ${k}\n\n${v.trim()}`);
  return parts.join('\n\n');
}
const block = (title: string, answers: Record<string, string>, c: Ctx, skip?: string) =>
  `# ${title}\n\n${Object.entries(answers).filter(([id]) => id !== skip).map(([id, t]) => `## ${name(c, id)}\n\n${t.trim()}`).join('\n\n')}`;
/** A step's answers as handed on: in full, or (setting "earlier answers: summary") the local AI's summary where there is one. */
const handed = (s: RunState, st: Step) => (s.ctx.earlier !== 'summary' ? st.answers : Object.fromEntries(Object.entries(st.answers).map(([id, t]) => [id, s.summaries?.[st.key]?.[id] ? `(summary) ${s.summaries[st.key][id].text}` : t])));

/** What one AI gets for one step (its in.md before the dock adds its memory note and any code / project map). */
export function compose(s: RunState, b: Block, ai: string): string {
  const c = s.ctx, parts = [brief(c)];
  const done = answered(s), last = done[done.length - 1];
  for (const see of b.sees ?? ['question']) {
    if (see === 'last' && last) parts.push(block(`From the step before (${titleOf(s, last)})`, handed(s, last), c));
    if (see === 'all') for (const st of done) parts.push(block(titleOf(s, st), handed(s, st), c));
    if (see === 'others-last') {
      const others: Record<string, string> = {};
      for (const st of done) for (const [id, t] of Object.entries(handed(s, st))) if (id !== ai) others[id] = t; // each one's latest
      if (Object.keys(others).length) parts.push(block("The others' latest answers", others, c));
    }
    if (see === 'tally' && s.tally) {
      const lines = Object.entries(s.tally.points).flatMap(([id, ps]) => ps.map((p) => `- ${p.point} (${name(c, id)}'s point, accepted by ${p.by.map((x) => name(c, x)).join(', ')})`));
      parts.push(`# Accepted points\n\n${lines.length ? lines.join('\n') : '(No point was accepted by another AI.)'}`);
    }
    if (see === 'objections' && s.objections) parts.push(`# Objections\n\n${s.objections}`);
    if (see.startsWith('step:')) { const st = latest(s, see.slice(5)); if (st) parts.push(block(titleOf(s, st), st.answers, c)); }
    if (see.startsWith('file:')) { const f = see.slice(5), t = c.files?.[f]; parts.push(t === undefined ? `# File ${f}\n\n(This file was not brought in.)` : `# File ${f}\n\n${t}`); }
  }
  // Brought-in files (and a chained chat's results) reach the first step by default; later steps see a file only by name.
  if (b === s.recipe.blocks[0] && (s.rounds[0] ?? 1) === 1) for (const [f, t] of Object.entries(c.files ?? {})) if (!(b.sees ?? []).includes(`file:${f}`)) parts.push(`# File ${f}\n\n${t}`);
  if (s.drafts && (b.ending === 'vote' || b.who?.includes('others') || b.who?.includes('drafter') || b.ending === 'sign')) {
    const shown = b.ending === 'vote' ? s.drafts : s.winner ? { [s.winner]: s.final ?? s.drafts[s.winner] } : {};
    const letters = Object.keys(s.drafts);
    parts.push(`# Drafts\n\n${Object.entries(shown).map(([id, t]) => `## Draft ${String.fromCharCode(65 + letters.indexOf(id))} (by ${name(c, id)})\n\n${t.trim()}`).join('\n\n')}`);
  }
  if (s.note?.trim()) parts.push(`# Note from the owner\n\n${s.note.trim()}`);
  const task = [b.task?.trim() || defaultTask(b)];
  if (b.words) task.push(`Keep it under ${b.words} words.`);
  if (b.ending) task.push((ENDINGS[b.ending] ?? (() => `End your answer with: ${b.ending}`))(c));
  parts.push(`# Your task: ${b.title}\n\n${task.join('\n\n')}`);
  return `${parts.join('\n\n---\n\n')}\n`;
}
const defaultTask = (b: Block) => ({ ask: 'Answer the question.', askMany: 'Answer the question.', round: "Reply to the others' answers: say where you agree, where you don't and why.", check: 'Has the step before done its job?', pause: '', tally: '', verdict: 'Pick the best answer and say why.' }[b.kind]);
const titleOf = (s: RunState, st: Step) => { const b = s.recipe.blocks[st.index]; return `${b.title}${st.round > 1 ? ` (round ${st.round})` : ''}`; };

function resolveWho(s: RunState, b: Block): string[] {
  const out: string[] = [];
  const winnerBy = s.winner ?? null;
  for (const w of b.who ?? (b.kind === 'ask' ? [s.ctx.ais[0]] : ['everyone'])) {
    if (w === 'everyone') out.push(...s.ctx.ais);
    else if (w === 'drafters') out.push(...(s.drafters ?? []));
    else if (w === 'drafter') { if (winnerBy) out.push(winnerBy); }
    else if (w === 'others') out.push(...s.ctx.ais.filter((a) => a !== winnerBy));
    else if (w === 'judge') { if (b.judge) out.push(b.judge); }
    else out.push(w);
  }
  return [...new Set(out)];
}

const owner = (s: RunState, w: Waiting): Out => { s.status = 'owner'; s.waiting = w; return { state: s, actions: [{ do: 'owner', waiting: w }] }; };

/** Start a run: the first step's turns. */
export function begin(recipe: Recipe, ctx: Ctx): Out {
  const e = checkRecipe(recipe);
  if (e) throw new Error(e);
  const s: RunState = { recipe, ctx, steps: [], at: 0, rounds: {}, status: 'running', log: [] };
  return enter(s, 0);
}

/** Enter block i (the round number is already set for loops). */
function enter(s: RunState, i: number): Out {
  s.at = i;
  s.status = 'running';
  s.waiting = undefined;
  const b = s.recipe.blocks[i];
  if (!b) { s.status = 'done'; s.log.push('done'); return { state: s, actions: [{ do: 'done' }] }; }
  if (b.when === 'objections' && !s.objections) { s.log.push(`${b.title}: no objections, skipped`); return enter(s, i + 1); }
  const round = s.rounds[i] ?? 1, key = stepKey(i, b.id, round);
  const newStep = (who: string[]): Step => { const st: Step = { key, block: b.id, index: i, round, who, answers: {}, inputs: {}, done: false }; s.steps.push(st); return st; };
  if (b.kind === 'ask' || b.kind === 'askMany' || b.kind === 'round' || (b.kind === 'verdict' && (b.by === 'vote' || b.by === 'judge')) || (b.kind === 'check' && b.rule === 'ai') || (b.kind === 'check' && b.rule === 'sign')) {
    if (b.kind === 'check' && b.rule === 'sign') return settleSign(s, b, i, newStep);
    const who = b.kind === 'check' || (b.kind === 'verdict' && b.by === 'judge') ? [b.judge!] : resolveWho(s, b);
    if (!who.length) { s.log.push(`${key}: nobody to ask, skipped`); return enter(s, i + 1); }
    const st = newStep(who);
    const vb: Block = b.kind === 'verdict' && b.by === 'vote' ? { ...b, ending: 'vote' } : b.kind === 'check' ? { ...b, ending: 'yesno' } : b;
    const actions: Action[] = who.map((ai) => { const input = compose(s, vb, ai); st.inputs[ai] = input; return { do: 'turn', ai, label: key, input }; });
    s.note = undefined; // an owner note goes to one step only
    return { state: s, actions };
  }
  if (b.kind === 'check' && (b.rule ?? 'ready') === 'ready') {
    const of = latest(s, b.of ?? s.recipe.blocks[i - 1]?.id ?? '');
    const st = newStep([]);
    const all = of ? Object.entries(of.answers).map(([id, t]) => ({ id, r: readyOf(t) })) : [];
    const ready = all.length > 0 && all.every((x) => x.r?.ready);
    st.done = true;
    st.outcome = ready ? 'all READY' : `not ready: ${all.filter((x) => !x.r?.ready).map((x) => name(s.ctx, x.id)).join(', ')}`;
    return loopOrOn(s, b, i, ready, st);
  }
  if (b.kind === 'check') { newStep([]); return owner(s, { what: 'check', step: key, options: ['yes', 'no'], says: b.task ?? 'Go on, or go back?' }); }
  if (b.kind === 'pause') { newStep([]); return owner(s, { what: 'pause', step: key, says: b.task || 'Add a note or a file for the next step, then Continue.' }); }
  if (b.kind === 'tally') {
    const st = newStep([]);
    const from = s.steps.filter((x) => x.block === (b.of ?? s.recipe.blocks[i - 1]?.id) && x.done);
    const merged: Record<string, string> = {};
    for (const x of from) for (const [id, t] of Object.entries(x.answers)) merged[id] = `${merged[id] ?? ''}\n${t}`;
    s.tally = tally(merged, Object.fromEntries(s.ctx.ais.map((a) => [a, name(s.ctx, a)])));
    if (b.drafts) { s.drafters = pickDrafters(s.tally, s.ctx.ais, b.drafts); s.drafts = undefined; s.winner = undefined; s.final = undefined; s.kept = undefined; s.objections = undefined; }
    st.done = true;
    st.outcome = Object.entries(s.tally.count).map(([id, n]) => `${name(s.ctx, id)} ${n}`).join(' · ');
    return withFiles(enter(s, i + 1), [{ do: 'file', path: 'treaty/tally.json', text: `${JSON.stringify({ ...s.tally, drafters: s.drafters ?? null }, null, 2)}\n` }]);
  }
  if (b.kind === 'verdict' && b.by === 'accept') { newStep([]); return owner(s, { what: 'accept', step: key, options: ['accept'], says: b.task ?? 'Accept the treaty as it is, or edit it and accept.' }); }
  if (b.kind === 'verdict') { newStep([]); return owner(s, { what: 'verdict', step: key, options: s.ctx.ais, picked: null, says: b.task ?? 'Pick the best answer.' }); }
  throw new Error(`Unknown block ${b.kind}`);
}
const withFiles = (o: Out, files: Action[]): Out => ({ state: o.state, actions: [...files, ...o.actions] });

/** Drafters: every AI at or above the threshold, never fewer than min (top by count), never more than max. */
export function pickDrafters(t: Tally, ais: string[], d: { threshold: number; min: number; max: number }): string[] {
  const ranked = [...ais].sort((a, b) => (t.count[b] ?? 0) - (t.count[a] ?? 0) || ais.indexOf(a) - ais.indexOf(b));
  const over = ranked.filter((a) => (t.count[a] ?? 0) >= d.threshold);
  return ranked.slice(0, Math.min(d.max, Math.max(d.min, over.length), ais.length));
}

function loopOrOn(s: RunState, b: Block, i: number, yes: boolean, st: Step): Out {
  if (yes || b.back === undefined) return afterStep(s, i, st);
  const back = blockIndex(s.recipe, b.back), round = s.rounds[back] ?? 1;
  if (round >= (b.max ?? 5)) { st.outcome = `${st.outcome} — round limit (${b.max ?? 5}) reached, going on`; return afterStep(s, i, st); }
  for (let k = back; k <= i; k++) s.rounds[k] = round + 1;
  st.outcome = `${st.outcome} — back to ${s.recipe.blocks[back].title}, round ${round + 1}`;
  return afterStep(s, back - 1, st);
}

/** After a step: straight on, or wait for the owner's Continue (pause between steps). `to` is the block index done. */
function afterStep(s: RunState, to: number, st: Step): Out {
  st.done = true;
  if (s.ctx.pauseBetween && s.recipe.blocks[to + 1]) { s.next = to + 1; return owner(s, { what: 'continue', step: st.key, says: 'Add a note for the next step (optional), then Continue.' }); }
  const nb = s.recipe.blocks[to + 1];
  if (s.ctx.countdown && nb && !['check', 'tally', 'pause', 'verdict'].includes(nb.kind)) { s.next = to + 1; return owner(s, { what: 'continue', step: st.key, auto: true, says: `Next: ${nb.title}. Hold to add a note or swap an AI.` }); }
  return enter(s, to + 1);
}

/** An answer was filed for a step. */
export function onAnswer(s: RunState, label: string, ai: string, text: string): Out {
  const st = s.steps.find((x) => x.key === label && !x.done);
  if (!st || !st.who.includes(ai)) return { state: s, actions: [] }; // not ours (or late): ignored
  st.answers[ai] = text;
  if (st.who.some((w) => !(w in st.answers))) return { state: s, actions: [] };
  const b = s.recipe.blocks[st.index];
  if (b.kind === 'check' && b.rule === 'ai') { const yes = /\bYES\b\s*$/i.test(text.trim()) || /^\W*YES\b/im.test(text.split('\n').pop() ?? ''); st.outcome = yes ? 'YES' : 'NO'; return loopOrOn(s, b, st.index, yes, st); }
  if (b.kind === 'check' && b.rule === 'sign') return settleSigns(s, b, st);
  if (b.kind === 'verdict' && b.by === 'judge') { st.done = true; return owner(s, { what: 'verdict', step: st.key, options: s.ctx.ais, picked: s.ctx.ais.find((a) => new RegExp(`\\b${name(s.ctx, a)}\\b`, 'i').test(text.split('\n').slice(-3).join(' '))) ?? null, says: `${name(s.ctx, ai)} judged. Confirm or overrule.` }); }
  if (b.kind === 'verdict' && b.by === 'vote') return settleVote(s, st);
  const files: Action[] = [];
  if (s.drafters && b.who?.includes('drafters')) {
    s.drafts = Object.fromEntries(s.drafters.filter((d) => st.answers[d]).map((d) => [d, st.answers[d]]));
    const of = Object.values(s.tally?.points ?? {}).reduce((n, l) => n + l.length, 0);
    s.kept = Object.fromEntries(Object.entries(s.drafts).map(([d, t]) => [d, { kept: Math.max(0, of - [...t.matchAll(/^\W*DROPPED:/gim)].length), of }]));
    st.outcome = Object.entries(s.kept).map(([d, k]) => `${name(s.ctx, d)}: ${k.kept} of ${k.of} points kept`).join(' · ');
    for (const [d, t] of Object.entries(s.drafts)) files.push({ do: 'file', path: `treaty/drafts/${d}${st.round > 1 ? `-r${st.round}` : ''}.md`, text: `${t.trim()}\n` });
  }
  if (b.who?.includes('others') && s.winner) files.push({ do: 'file', path: 'treaty/amendments.md', text: `# Amendments to ${name(s.ctx, s.winner)}'s draft\n\n${Object.entries(st.answers).map(([a, t]) => `## ${name(s.ctx, a)}\n\n${t.trim()}`).join('\n\n')}\n` });
  if (b.who?.includes('drafter') && s.winner && st.answers[s.winner]) {
    s.final = st.answers[s.winner];
    const acc = [...s.final.matchAll(/^\W*ACCEPT\b/gim)].length, rej = [...s.final.matchAll(/^\W*REJECT\b/gim)].length;
    if (b.when === 'objections') { st.outcome = 'fix pass done'; files.push({ do: 'file', path: 'treaty/fix-pass.md', text: `# Fix pass by ${name(s.ctx, s.winner)}\n\n## Objections\n\n${s.objections ?? ''}\n\n## Treaty after the fix\n\n${s.final.trim()}\n` }); }
    else if (acc + rej) {
      st.outcome = `amendments: ${acc} accepted · ${rej} rejected`;
      const am = [...s.steps].reverse().find((x) => x.done && s.recipe.blocks[x.index]?.who?.includes('others'));
      files.push({ do: 'file', path: 'treaty/amendments.md', text: `# Amendments to ${name(s.ctx, s.winner)}'s draft\n\n${Object.entries(am?.answers ?? {}).map(([a, t]) => `## ${name(s.ctx, a)}\n\n${t.trim()}`).join('\n\n')}\n\n## ${name(s.ctx, s.winner)} replies\n\n${s.final.trim()}\n` });
    }
  }
  return withFiles(afterStep(s, st.index, st), files);
}

function settleVote(s: RunState, st: Step): Out {
  const letters = Object.keys(s.drafts ?? Object.fromEntries(s.ctx.ais.map((a) => [a, '']))), labels = letters.map((_, k) => String.fromCharCode(65 + k));
  const votes: Record<string, number> = {}, cast: Record<string, string | null> = {};
  for (const [ai, t] of Object.entries(st.answers)) {
    const v = voteOf(t, labels), target = v ? letters[labels.indexOf(v)] : null;
    cast[ai] = target && target !== ai ? target : null; // never one's own draft
    if (cast[ai]) votes[cast[ai]!] = (votes[cast[ai]!] ?? 0) + 1;
  }
  const top = Math.max(0, ...Object.values(votes)), best = Object.keys(votes).filter((k) => votes[k] === top);
  st.outcome = Object.entries(votes).map(([id, n]) => `${name(s.ctx, id)} ${n}`).join(' · ') || 'no valid votes';
  const file: Action = { do: 'file', path: 'treaty/votes.json', text: `${JSON.stringify({ cast, votes }, null, 2)}\n` };
  if (best.length === 1) { s.winner = best[0]; return withFiles(afterStep(s, st.index, st), [file]); }
  st.done = true;
  return withFiles(owner(s, { what: 'tie', step: st.key, options: best.length ? best : letters, says: 'The vote is tied. Pick the winning draft.' }), [file]);
}

// ---- Standoff signatures (spec §3.2 step 8): yes · yes with objection · no ----
function settleSign(s: RunState, b: Block, _i: number, newStep: (who: string[]) => Step): Out {
  const who = resolveWho(s, { ...b, who: b.who ?? ['everyone'] }), st = newStep(who);
  const sb: Block = { ...b, ending: 'sign' };
  const actions: Action[] = who.map((ai) => { const input = compose(s, sb, ai); st.inputs[ai] = input; return { do: 'turn', ai, label: st.key, input }; });
  return { state: s, actions };
}
function settleSigns(s: RunState, b: Block, st: Step): Out {
  s.objections = undefined;
  const signs = Object.fromEntries(Object.entries(st.answers).map(([ai, t]) => [ai, signOf(t) ?? { sign: 'no' as const, objection: '(no SIGN line: counted as no)' }]));
  const no = Object.values(signs).filter((x) => x.sign === 'no').length, objections = Object.entries(signs).filter(([, x]) => x.sign === 'objection');
  st.outcome = `yes ${Object.values(signs).filter((x) => x.sign === 'yes').length} · with objection ${objections.length} · no ${no}`;
  const file: Action = { do: 'file', path: 'treaty/signatures.json', text: `${JSON.stringify(signs, null, 2)}\n` };
  if (no >= 2) return withFiles(loopOrOn(s, b, st.index, false, st), [file]);
  s.log.push(objections.length ? `${st.key}: ${objections.length} objection(s) → fix pass` : `${st.key}: signed`);
  s.objections = objections.map(([ai, x]) => `- ${name(s.ctx, ai)}: ${x.objection}`).join('\n') || undefined;
  return withFiles(afterStep(s, st.index, st), [file]);
}

/** The owner decided something the run was waiting for. */
export function onOwner(s: RunState, d: { act: 'continue' | 'yes' | 'no' | 'pick' | 'stop' | 'jump' | 'hold'; note?: string; pick?: string; to?: string }): Out {
  if (d.act === 'hold') { if (s.waiting?.what !== 'continue' || !s.waiting.auto) throw new Error('Nothing is counting down.'); s.waiting = { ...s.waiting, auto: false, says: 'Held. Add a note or swap an AI, then Continue.' }; return { state: s, actions: [{ do: 'owner', waiting: s.waiting }] }; }
  if (d.act === 'stop') { s.status = 'stopped'; s.waiting = undefined; return { state: s, actions: [{ do: 'done' }] }; }
  if (d.act === 'jump' && d.to) { const i = blockIndex(s.recipe, d.to); if (i < 0) throw new Error('No such step.'); for (const x of s.steps) if (!x.done) x.done = true; return enter(s, i); } // "Draft treaty now"
  const w = s.waiting;
  if (!w) throw new Error('The run is not waiting for you.');
  if (d.note !== undefined) s.note = d.note;
  const st = s.steps.find((x) => x.key === w.step)!, b = s.recipe.blocks[st.index];
  if (w.what === 'continue') return enter(s, s.next ?? st.index + 1);
  if (w.what === 'pause') { st.done = true; st.outcome = d.note ? 'note added' : 'continued'; return enter(s, st.index + 1); }
  if (w.what === 'check') { if (d.act !== 'yes' && d.act !== 'no') throw new Error('Answer yes or no.'); st.outcome = d.act; return loopOrOn(s, b, st.index, d.act === 'yes', st); }
  if (w.what === 'accept') {
    const edited = d.note?.trim(), text = edited || s.final || (s.winner && s.drafts?.[s.winner]) || '';
    st.done = true; st.outcome = edited ? 'accepted with your edits' : 'accepted';
    s.final = text;
    const out = enter(s, st.index + 1);
    return withFiles(out, [{ do: 'file', path: 'final.md', text: `# Treaty${s.winner ? ` (drafted by ${name(s.ctx, s.winner)})` : ''}\n\n${text.trim()}\n${edited ? '\n_Edited by the owner before accepting._\n' : ''}${s.objections ? `\n## Objections\n\n${s.objections}\n` : ''}` }]);
  }
  if (w.what === 'verdict' || w.what === 'tie') {
    if (!d.pick || !(w.options ?? []).includes(d.pick)) throw new Error('Pick one of the options.');
    st.done = true; st.outcome = `${w.what === 'tie' ? 'tie broken' : 'picked'}: ${name(s.ctx, d.pick)}`;
    if (w.what === 'tie') s.winner = d.pick;
    const out = enter(s, st.index + 1);
    return w.what === 'verdict' ? withFiles(out, [{ do: 'file', path: 'verdict.md', text: `# Verdict\n\nPicked: ${name(s.ctx, d.pick)}\n${d.note ? `\n${d.note}\n` : ''}` }]) : out;
  }
  throw new Error('Nothing to decide here.');
}

/** Follow-up (spec §5.2 part 11): after the run (or while it waits), ask more of everyone, one AI or a local AI. It
 *  becomes one more step that sees everything so far. */
export function followUp(s: RunState, text: string, who: string[]): Out {
  if (s.status === 'running') throw new Error('Wait until the AIs have answered this step.');
  if (s.status === 'stopped') throw new Error('This run was stopped.');
  if (!text.trim()) throw new Error('Write the follow-up first.');
  const n = s.recipe.blocks.filter((b) => b.id.startsWith('followup-')).length + 1;
  const b: Block = { id: `followup-${n}`, kind: who.length === 1 ? 'ask' : 'askMany', title: `Follow-up ${n}`, who, sees: ['all'], task: text.trim() };
  s.recipe = { ...s.recipe, blocks: [...s.recipe.blocks, b] };
  for (const x of s.steps) if (!x.done) x.done = true; // a waiting owner step is closed by the follow-up
  if (!s.ctx.ais.every((a) => who.includes(a)) || who.some((w) => !s.ctx.ais.includes(w))) for (const w of who) if (!s.ctx.ais.includes(w)) s.ctx = { ...s.ctx, ais: [...s.ctx.ais, w] };
  return enter(s, s.recipe.blocks.length - 1);
}

/** ⛓ Continue here (owner, 6 Dec): after a whole recipe has run, the next recipe (built-in, yours, or tweaked just
 *  now) runs on in the same chat — same AI windows, which remember everything. Its steps are added after the ones
 *  already done (ids prefixed so they never clash); its first step sees everything so far; the per-recipe state
 *  (tally, drafters, winner, objections) starts fresh. */
export function continueWith(s: RunState, next: Recipe, ais: string[], names: Record<string, string>, note = ''): Out {
  if (s.status !== 'done') throw new Error('Let this recipe finish first.');
  const e = checkRecipe(next);
  if (e) throw new Error(e);
  if (ais.length < 1) throw new Error('Pick at least one AI.');
  const p = `p${Math.max(1, ...s.recipe.blocks.map((b) => Number(/^p(\d+)-/.exec(b.id)?.[1] ?? 1))) + 1}-`;
  const blocks: Block[] = next.blocks.map((b, i) => {
    const sees = (b.sees ?? ['question']).map((x) => (x.startsWith('step:') ? `step:${p}${x.slice(5)}` : x)) as Sees[];
    return {
      ...b, id: p + b.id, title: i === 0 ? `${next.name} · ${b.title}` : b.title,
      ...(b.back ? { back: p + b.back } : {}), ...(b.of ? { of: p + b.of } : {}),
      sees: i === 0 ? [...new Set<Sees>(['all', ...sees])] : sees,
      ...(i === 0 && note.trim() ? { task: `${b.task ?? ''}\n\nOwner's note: ${note.trim()}`.trim() } : {}),
    };
  });
  for (const x of s.steps) x.done = true;
  s.recipe = { ...s.recipe, name: `${s.recipe.name} → ${next.name}`, blocks: [...s.recipe.blocks, ...blocks] };
  s.ctx = { ...s.ctx, ais, names: { ...s.ctx.names, ...names } };
  s.tally = undefined; s.drafters = undefined; s.drafts = undefined; s.winner = undefined; s.final = undefined; s.kept = undefined; s.objections = undefined;
  s.log.push(`continued with ${next.name}`);
  return enter(s, s.recipe.blocks.length - blocks.length);
}

/** ✕ Drop (owner, 6 Dec): an AI leaves the chat (e.g. it hit its usage limit) and the run goes on with the rest. Its
 *  unanswered turn in the open step is taken out — if everyone else has answered, the step finishes now. Answers it
 *  already gave stay. Refused when fewer than two AIs would be left, when it wrote the winning draft, or when it is
 *  the only one answering the open step: swap it instead. */
export function dropAi(s: RunState, from: string): Out {
  if (!s.ctx.ais.includes(from)) throw new Error(`${name(s.ctx, from)} is not in this chat.`);
  const who = name(s.ctx, from);
  if (s.ctx.ais.length <= 2) throw new Error(`Only two AIs are in this chat: drop ${who} and nobody is left to argue with. Swap it instead.`);
  if (s.winner === from) throw new Error(`${who} wrote the winning draft: swap it instead.`);
  if (s.drafters?.length === 1 && s.drafters[0] === from) throw new Error(`${who} is the only drafter: swap it instead.`);
  const st = s.steps.find((x) => !x.done && x.who.includes(from) && !(from in x.answers));
  if (st && st.who.length === 1) throw new Error(`Only ${who} answers "${s.recipe.blocks[st.index].title}": swap it instead.`);
  s.ctx = { ...s.ctx, ais: s.ctx.ais.filter((a) => a !== from) };
  if (s.drafters) s.drafters = s.drafters.filter((a) => a !== from);
  s.log.push(`${who} left the chat${st ? ` at ${st.key}` : ''}`);
  if (!st) return { state: s, actions: [] };
  st.who = st.who.filter((a) => a !== from);
  delete st.inputs[from];
  const last = st.who.find((a) => a in st.answers);
  // Everyone left has answered: the step finishes now (its last answer is filed again; that changes nothing else).
  return last && st.who.every((a) => a in st.answers) ? onAnswer(s, st.key, last, st.answers[last]) : { state: s, actions: [] };
}

/** ⇄ Swap (spec parts 9, 15): another AI takes `from`'s place — its unanswered turn in the open step (re-written for
 *  it) and every later step. A turn already answered stays as it is. */
export function swapAi(s: RunState, from: string, to: string, toName?: string): Out {
  if (from === to) throw new Error('Pick a different AI.');
  if (!s.ctx.ais.includes(from)) throw new Error(`${name(s.ctx, from)} is not in this chat.`);
  if (s.ctx.ais.includes(to)) throw new Error(`${name(s.ctx, to)} is already in this chat.`);
  s.ctx = { ...s.ctx, ais: s.ctx.ais.map((a) => (a === from ? to : a)), names: { ...s.ctx.names, ...(toName ? { [to]: toName } : {}) } };
  if (s.drafters) s.drafters = s.drafters.map((a) => (a === from ? to : a));
  if (s.winner === from) s.winner = to;
  const actions: Action[] = [];
  const st = s.steps.find((x) => !x.done && x.who.includes(from) && !(from in x.answers));
  if (st) {
    st.who = st.who.map((a) => (a === from ? to : a));
    delete st.inputs[from];
    const b = s.recipe.blocks[st.index];
    const input = compose(s, b.kind === 'verdict' && b.by === 'vote' ? { ...b, ending: 'vote' } : b.kind === 'check' && b.rule === 'sign' ? { ...b, ending: 'sign' } : b, to);
    st.inputs[to] = input;
    actions.push({ do: 'turn', ai: to, label: st.key, input });
  }
  s.log.push(`${name(s.ctx, to)} took ${name(s.ctx, from)}'s place${st ? ` from ${st.key}` : ''}`);
  return { state: s, actions };
}

/** 👁 Preview edits (spec part 5): the owner's edited first turns replace what NexusHub wrote, before anything is sent. */
export function withFirstInputs(o: Out, edits: Record<string, string>): Out {
  const st = o.state.steps[o.state.steps.length - 1];
  const actions = o.actions.map((a) => (a.do === 'turn' && edits[a.ai]?.trim() ? { ...a, input: edits[a.ai] } : a));
  if (st) for (const a of actions) if (a.do === 'turn') st.inputs[a.ai] = a.input;
  return { state: o.state, actions };
}
