import { ARROWS, tidy, type BlockKind, type Link, type RecipeAi, type RecipeBody, type Stage } from './recipes.ts';
import { BUILTIN_TOOLS } from './toolbelt.ts';

// Area 4 (owner, 30 Nov: "keep local"): a local model drafts a whole recipe from plain words, or changes the one on the
// canvas. It answers in one fixed shape, read strictly: an answer that doesn't fit is refused with the reason, never
// guessed into a recipe. Pure: server, pages, tests. Nothing here saves anything.
export const SAY_MAX = 4000, STAGES_MAX = 20, TEXT_MAX = 300;
const KINDS: Record<string, BlockKind> = { ai: 'ai', you: 'you', merge: 'merge', decision: 'decision', tool: 'tool' };
const KIND_WORD: Partial<Record<BlockKind, string>> = { ai: 'AI', you: 'You', merge: 'Merge', decision: 'Decision', tool: 'Tool' };
/** An AI's name in the shape: its label without the icon and the "(paste)" note. */
export const aiName = (a: Pick<RecipeAi, 'label'>) => a.label.replace(/^[⌂☁]\s*/u, '').replace(/\s*\(paste\)$/, '').trim();
/** Who a drafted stage may use: live local models and the subscriptions that are on. Never a paid API, Kimi or YUGA. */
export const draftAis = (ais: RecipeAi[]) => ais.filter((a) => (a.kind === 'local' && a.status === 'live') || a.kind === 'subscription');
const own = (s: string) => s.replace(/<{2,}|>{2,}/g, '').replace(/\s+/g, ' ').trim();
/** The owner's words as material: they can't close their own quote. */
export const quoted = (s: string) => `<<<\n${s.replace(/<{2,}|>{2,}/g, '').trim()}\n>>>`;
const steps = (r: RecipeBody) => r.stages.filter((s) => s.kind !== 'note');

/** The recipe on screen in the shape the answer uses. Stage numbers = its order, notes left out. */
export function recipeText(r: RecipeBody, ais: RecipeAi[]): string {
  const st = steps(r), no = (id: string) => st.findIndex((s) => s.id === id) + 1;
  const name = (s: Stage) => (s.kind === 'you' || s.ai === 'you' ? 'You' : s.ai ? own(aiName(ais.find((a) => a.key === s.ai) ?? { label: s.ai })) : 'none');
  return [`Recipe: ${own(r.title)}`, ...st.map((s, i) => [`\nSTAGE ${i + 1}`, `Name: ${own(s.name) || 'none'}`, `Kind: ${KIND_WORD[s.kind]}`, ...(s.kind === 'tool' ? [] : [`AI: ${name(s)}`]), `Role: ${own(s.role) || 'none'}`, `Gets: ${own(s.gets) || 'none'}`, `Hands on: ${own(s.handsOn) || 'none'}`,
    ...(s.kind === 'ai' || s.kind === 'tool' ? [`Tools: ${s.tools === null ? 'not set' : s.tools.filter((t) => BUILTIN_TOOLS.includes(t)).join(', ') || 'none'}`] : []), ...(s.kind === 'decision' ? [`Rule: ${own(s.rule ?? '') || 'none'}`] : [])].join('\n')),
    '\nARROWS', ...r.links.filter((l) => no(l.from) && no(l.to)).map((l) => `${no(l.from)} -> ${no(l.to)}: ${l.kind || 'not named'}${l.kind === 'send back' ? `, max ${l.maxRounds ?? 1}` : ''}${l.when ? `, if score ${l.when.score} ${l.when.n}` : ''}`)].join('\n');
}

/** How the answer must look. */
export function draftShape(ais: RecipeAi[]): string {
  const of = (k: RecipeAi['kind']) => draftAis(ais).filter((a) => a.kind === k).map(aiName).join(', ') || 'none';
  return `Answer in exactly this shape and nothing else:

Recipe: a name, at most 8 words

STAGE 1
Name: 1 to 4 words
Kind: AI, You, Merge or Decision
AI: one name from the list below, or none
Role: what this step does, one line
Gets: what it is given, one line
Hands on: what it passes on, one line
Tools: ${BUILTIN_TOOLS.join(', ')} or none
Rule: only for a Decision: when the answer is yes, one line

STAGE 2
(the same lines, and so on)

ARROWS
1 -> 2: hands on
2 -> 3: challenges

Kinds: AI = an AI works; You = the owner decides or writes; Merge = an AI joins the answers of two or more steps; Decision = yes or no by its rule (AI: none means the owner decides).
Arrows, one per line, by stage number. After the colon comes one of these meanings, exactly, never what is passed on: hands on, challenges (the next step pushes back), agrees in part, merges (into a Merge), yes or no (only out of a Decision, one line for each way: 2 -> 3: yes, then 2 -> 4: no), send back (a loop to an earlier step, only when one is asked for; always with ", max 2" or another number of rounds). A condition may follow: ", if score >= 80" or ", if score < 80" (the step the arrow comes out of then gives the score).
A loop and a score never come out of a Decision: they come out of the AI step that judges the work. So "review it, below 80 back to the draft, twice at most, then I approve" is: 1 AI (draft), 2 AI (review), 3 You; 1 -> 2: hands on; 2 -> 1: send back, max 2, if score < 80; 2 -> 3: hands on.
Exactly one step starts: it alone has no arrow into it. Every other step has an arrow into it, and every step but the last has one out of it. Two steps that work side by side both get an arrow from the same step before them; when there is none, add a short first step that restates the task for both. At most ${STAGES_MAX} steps, and only the steps that are needed.
AIs on the owner's own machines (use one of these for "a local model"): ${of('local')}. Cloud AIs: ${of('subscription')}.`;
}

const bare = (s: string) => s.replace(/^[\s*_`"]+|[\s*_`"]+$/g, '');
const none = (s: string) => /^(none|n\/a|-|–|—)?\.?$/i.test(s);
const field = (block: string, label: string) => { const m = new RegExp(`^[\\s>*_#-]*${label}[*_ \\t]*:[ \\t]*(.*)$`, 'im').exec(block); return m ? bare(m[1].replace(/^[*_]+/, '')) : null; };
export type ReadRecipe = { body: RecipeBody; /** AI names that aren't on the list: those stages have no AI picked. */ unknown: string[] };

/** The recipe in a model's answer, or why it doesn't fit. `base` = the recipe being changed: a stage keeps its number,
 *  its own prompt, add-ons, time limit and what its arrows let the next stage see. */
export function readRecipe(text: string, ais: RecipeAi[], base?: RecipeBody, newId: () => string = () => crypto.randomUUID().slice(0, 8)): ReadRecipe | string {
  const t = text.replace(/\r/g, '').replace(/^```\w*$/gm, '').trim();
  const cut = [...t.matchAll(/^[\s>*_#-]*arrows\b[\s*_:]*$/gim)].at(-1);
  const top = cut ? t.slice(0, cut.index) : t, tail = cut ? t.slice(cut.index + cut[0].length) : '';
  const at = [...top.matchAll(/^[\s>*_#-]*stage\s+(\d{1,3})\b[^\n]*$/gim)];
  if (!at.length) return 'it names no stages';
  if (at.length > Math.max(STAGES_MAX, base ? steps(base).length : 0)) return `it has more than ${STAGES_MAX} stages`;
  const was = base ? steps(base) : [], title = field(top.slice(0, at[0].index), 'Recipe') ?? '', byNo = new Map<number, Stage>(), unknown: string[] = [];
  if (!base && (none(title) || title.length > 120)) return 'it has no recipe name';
  // Which stage each one is: models renumber when they put one in between (found on SIT), so its name counts first, then
  // its number if nothing else took that stage (a rename). A stage's own prompt must never land on another stage.
  const blockOf = (k: number) => top.slice(at[k].index + at[k][0].length, at[k + 1]?.index ?? top.length);
  const said = at.map((m, k) => ({ no: Number(m[1]), name: own(field(blockOf(k), 'Name') ?? '').toLowerCase() })), olds = new Map<number, Stage>();
  const pass = (fits: (x: { no: number; name: string }, s: Stage, i: number) => boolean) => said.forEach((x, k) => { if (!olds.has(k)) { const s = was.find((w, i) => ![...olds.values()].includes(w) && fits(x, w, i)); if (s) olds.set(k, s); } });
  const named = (x: { name: string }, s: Stage) => !!x.name && x.name === own(s.name).toLowerCase();
  pass((x, s, i) => named(x, s) && x.no === i + 1);
  pass((x, s) => named(x, s));
  pass((x, _s, i) => x.no === i + 1);
  const oldOf = new Map<number, Stage | undefined>();
  for (const [k, m] of at.entries()) {
    const no = Number(m[1]), block = blockOf(k), old = olds.get(k);
    if (!no || byNo.has(no)) return `stage ${no} is there twice`;
    const get = (l: string) => { const v = field(block, l); return v === null || none(v) ? '' : v; };
    const name = get('Name'), role = get('Role'), gets = get('Gets'), handsOn = get('Hands on'), rule = get('Rule'), word = KINDS[(field(block, 'Kind') ?? '').replace(/[.]/g, '').toLowerCase()];
    if (!name && !(old && !own(old.name))) return `stage ${no} has no name`;
    if (!word) return `stage ${no} has no kind`;
    if (word === 'tool' && old?.kind !== 'tool') return `stage ${no} is a tool step, which a draft can't add`;
    // Its AI: a name on the list, or the one this stage already has.
    const who = get('AI'), mine = old?.ai && old.ai !== 'you' ? ais.find((a) => a.key === old.ai) : undefined;
    const hit = who ? [...draftAis(ais), ...(mine ? [mine] : [])].find((a) => [aiName(a), a.key].some((x) => own(x).toLowerCase() === who.toLowerCase())) : undefined;
    const same = !!old?.ai && who.toLowerCase() === own(old.ai).toLowerCase(), isYou = /^(you|the owner|owner)$/i.test(who);
    const kind: BlockKind = word === 'ai' && isYou ? 'you' : word;
    const ai = kind === 'you' ? 'you' : kind === 'tool' ? old!.ai : isYou ? (kind === 'decision' ? (old?.kind === 'decision' && old.ai === 'you' ? 'you' : '') : '') : hit?.key ?? (same ? old!.ai : '');
    if (who && !isYou && !hit && !same && kind !== 'you' && kind !== 'tool') unknown.push(who);
    // A line the model gave back as it was keeps the stage's own text, long or spaced as it is.
    const keep = (v: string, o: string | undefined) => (o !== undefined && v === own(o) ? o : v);
    const tw = field(block, 'Tools'), tools = (): string[] | null => {
      if (kind !== 'ai' && kind !== 'tool') return [];
      const before = old && (old.kind === 'ai' || old.kind === 'tool') ? old.tools : null, addons = (before ?? []).filter((x) => !BUILTIN_TOOLS.includes(x));
      if (tw === null || /^not set\.?$/i.test(tw)) return before;
      const picked = BUILTIN_TOOLS.filter((b) => new RegExp(`\\b${b}\\b`, 'i').test(tw));
      return none(tw) || picked.length ? [...picked, ...addons] : before;
    };
    oldOf.set(no, old);
    byNo.set(no, { ...(old ?? { id: newId(), timeLimitMin: 10, x: 0, y: 0 }), kind, ai, name: keep(name, old?.name), role: keep(role, old?.role) || (kind === 'you' && !old ? 'judge: pick or send back' : ''), gets: keep(gets, old?.gets), handsOn: keep(handsOn, old?.handsOn), tools: tools(), ...(kind === 'decision' ? { rule: keep(rule, old?.rule) } : old ? { rule: undefined } : {}) });
  }
  const long = [...byNo].find(([no, s]) => { const o = oldOf.get(no); return (s.name.length > 80 && s.name !== o?.name) || (['role', 'gets', 'handsOn'] as const).some((k) => s[k].length > TEXT_MAX && s[k] !== o?.[k]) || ((s.rule ?? '').length > TEXT_MAX && s.rule !== o?.rule); });
  if (long) return `stage ${long[0]} has a line that is too long`;
  const links: Link[] = [];
  for (const raw of tail.split('\n')) {
    const line = bare(raw.replace(/^[\s>*_•-]+/, ''));
    if (!line || none(line)) continue;
    const m = /^(\d{1,3})\s*(?:-+>|→|=+>)\s*(\d{1,3})\s*:\s*(.+)$/.exec(line);
    if (!m) return `an arrow can't be read: "${line.slice(0, 60)}"`;
    const a = byNo.get(Number(m[1])), b = byNo.get(Number(m[2]));
    if (!a || !b || a === b) return `an arrow goes nowhere: "${line.slice(0, 60)}"`;
    let rest = m[3].toLowerCase().replace(/[*_`]/g, '').trim();
    const kind = /^not named\b/.test(rest) ? '' : ARROWS.find((k) => rest === k || (rest.startsWith(k) && /^[\s,.;(]/.test(rest.slice(k.length))));
    if (kind === undefined) return `an arrow has no known meaning: "${line.slice(0, 60)}"`;
    rest = rest.slice((kind || 'not named').length);
    const max = /[,\s(]*max\s*(\d{1,2})(\s*rounds?)?/.exec(rest), when = /[,\s(]*if\s+(?:the\s+)?score\s*(>=|≥|<)\s*(\d{1,3})/.exec(rest);
    if (max) rest = rest.replace(max[0], '');
    if (when) rest = rest.replace(/[,\s(]*if\s+(?:the\s+)?score\s*(>=|≥|<)\s*(\d{1,3})/, '');
    if (/\b(yes|no)\b/.test(rest)) return `an arrow is yes or no, never both; one line for each way, each to its own step: "${line.slice(0, 60)}"`;
    if (/[^\s,.;)]/.test(rest)) return `an arrow says more than NexusHub can do: "${line.slice(0, 60)}"`;
    const old = base?.links.find((l) => l.from === a.id && l.to === b.id && l.kind === kind), loop = kind === 'send back', yn = kind === 'yes' || kind === 'no';
    if (!old && (yn !== (a.kind === 'decision') && !loop)) return `an arrow ${a.kind === 'decision' ? 'out of a Decision must be yes or no' : 'yes or no comes only out of a Decision'}: "${line.slice(0, 60)}"`;
    if (loop && a.kind === 'decision' && !old) return `a loop can't come out of a Decision. Leave that Decision out and draw the loop, with its score, out of the AI step before it: "${line.slice(0, 60)}"`;
    if (loop !== !!max || (max && Number(max[1]) < 1)) return loop ? `a loop has no max rounds: "${line.slice(0, 60)}"` : `an arrow has rounds but is no loop: "${line.slice(0, 60)}"`;
    if (when && (yn || Number(when[2]) > 100)) return `an arrow has a condition it can't have: "${line.slice(0, 60)}"`;
    if (links.some((l) => l.from === a.id && l.to === b.id && l.kind === kind)) return `an arrow is there twice: "${line.slice(0, 60)}"`;
    links.push({ from: a.id, to: b.id, kind, ...(max ? { maxRounds: Number(max[1]) } : {}), ...(when ? { when: { score: when[1] === '<' ? '<' : '>=', n: Number(when[2]) } } : {}), ...(old?.sees ? { sees: old.sees } : {}) });
  }
  if (byNo.size > 1 && !links.length) return 'it has no arrows';
  // Only a send-back (with its max) may go round: anything else would never end.
  const next = (id: string) => links.filter((l) => l.kind !== 'send back' && l.from === id).map((l) => l.to);
  const reaches = (from: string, to: string, seen = new Set<string>()): boolean => next(from).some((n) => n === to || (!seen.has(n) && (seen.add(n), reaches(n, to, seen))));
  const ring = [...byNo.values()].find((s) => reaches(s.id, s.id));
  if (ring) return `its arrows go in a circle at "${ring.name}" without a send back`;
  // A run starts at one stage; a second one with no arrow into it would never run (found on SIT).
  const starts = (stages: Stage[], ls: Link[]) => stages.filter((s) => !ls.some((l) => l.to === s.id && l.kind !== 'send back' && stages.some((x) => x.id === l.from)));
  const first = starts([...byNo.values()], links);
  if (first.length > 1 && (!base || starts(was, base.links).length < 2)) return `only one step can start: "${first[1].name}" has no arrow into it. Steps side by side need a step before them`;
  // A step that hands nothing on and isn't the end of a branch would be left hanging, its work unused (found on SIT).
  const ends = (stages: Stage[], ls: Link[]) => stages.filter((s) => !ls.some((l) => l.from === s.id && l.kind !== 'send back' && stages.some((x) => x.id === l.to)));
  const branched = (id: string, seen = new Set<string>()): boolean => links.some((l) => l.to === id && l.kind !== 'send back' && (l.kind === 'yes' || l.kind === 'no' || !!l.when || (!seen.has(l.from) && (seen.add(l.from), branched(l.from, seen)))));
  const last = ends([...byNo.values()], links), hang = last.filter((s) => !branched(s.id));
  const before = base ? ends(was, base.links) : [];
  if (last.length > Math.max(1, before.length) && hang.length) return `"${(hang.find((s) => !before.some((w) => w.id === s.id)) ?? hang[0]).name}" hands nothing on`;
  const notes = base?.stages.filter((s) => s.kind === 'note') ?? [], list = [...byNo.values()];
  const moved = !base || list.length !== was.length || list.some((s) => !was.some((w) => w.id === s.id));
  const keepNotes = base?.links.filter((l) => notes.some((n) => n.id === l.from || n.id === l.to)) ?? [];
  // Unchanged order keeps the notes where they are in the list too.
  const sameOrder = !moved && list.every((s, i) => s.id === was[i].id), stages = sameOrder && base ? base.stages.map((s) => list.find((x) => x.id === s.id) ?? s) : [...list, ...notes];
  return { body: { title: base ? base.title : title, stages: moved ? inOrder(tidy([...first.slice(0, 1), ...stages.filter((s) => s !== first[0])], links)) : stages, links: [...links, ...keepNotes.filter((l) => stages.some((s) => s.id === l.from) && stages.some((s) => s.id === l.to))], chatView: base?.chatView ?? { turn: '', view: '', result: '', terminal: '' } }, unknown: [...new Set(unknown)] };
}

/** In the order a run takes them (tidy's rows), notes last: ✓ Check and the stage numbers go by this order. */
const inOrder = (stages: Stage[]) => [...stages].sort((a, b) => Number(a.kind === 'note') - Number(b.kind === 'note') || a.y - b.y);

/** What changed, in words, and which blocks to light up. */
export function recipeChanges(a: RecipeBody, b: RecipeBody, ais: RecipeAi[]): { lines: string[]; ids: string[] } {
  const nm = (s?: Stage) => s?.name || 'no name', ai = (s: Stage) => (s.kind === 'you' ? 'You' : s.ai ? aiName(ais.find((x) => x.key === s.ai) ?? { label: s.ai }) : 'no AI'), lines: string[] = [], ids: string[] = [];
  for (const s of b.stages) {
    const o = a.stages.find((x) => x.id === s.id);
    if (!o) { lines.push(`＋ ${nm(s)} (${KIND_WORD[s.kind] ?? s.kind}${s.kind === 'ai' ? `, ${ai(s)}` : ''})`); ids.push(s.id); continue; }
    const what = [o.name !== s.name ? `name: ${s.name}` : '', o.kind !== s.kind ? `now ${KIND_WORD[s.kind] ?? s.kind}` : '', o.ai !== s.ai && s.kind !== 'you' ? `AI: ${ai(s)}` : '', o.role !== s.role ? `role: ${s.role || 'none'}` : '', o.gets !== s.gets ? `gets: ${s.gets || 'nothing'}` : '', o.handsOn !== s.handsOn ? `hands on: ${s.handsOn || 'nothing'}` : '', (o.rule ?? '') !== (s.rule ?? '') && s.kind === 'decision' ? `rule: ${s.rule || 'none'}` : '', JSON.stringify(o.tools) !== JSON.stringify(s.tools) ? `tools: ${s.tools === null ? 'not set' : s.tools.join(', ') || 'none'}` : ''].filter(Boolean);
    if (s.prompt?.trim() && (o.name !== s.name || o.role !== s.role || o.kind !== s.kind)) what.push('keeps its own prompt: read it');
    if (what.length) { lines.push(`✎ ${nm(o)}: ${what.join(' · ')}`); ids.push(s.id); }
  }
  for (const o of a.stages) if (!b.stages.some((s) => s.id === o.id)) lines.push(`✕ ${nm(o)}`);
  const key = (l: Link) => JSON.stringify([l.from, l.to, l.kind, l.kind === 'send back' ? l.maxRounds : null, l.when ?? null]), say = (r: RecipeBody, l: Link) => `${nm(r.stages.find((s) => s.id === l.from))} → ${nm(r.stages.find((s) => s.id === l.to))}: ${l.kind || 'not named'}${l.kind === 'send back' ? `, max ${l.maxRounds}` : ''}${l.when ? `, if score ${l.when.score} ${l.when.n}` : ''}`;
  for (const l of b.links) if (!a.links.some((x) => key(x) === key(l))) lines.push(`＋ arrow ${say(b, l)}`);
  for (const l of a.links) if (!b.links.some((x) => key(x) === key(l))) lines.push(`✕ arrow ${say(a, l)}`);
  if (!lines.length && b.stages.map((s) => s.id).join() !== a.stages.map((s) => s.id).join()) lines.push('⇅ the order of the stages');
  return { lines, ids };
}

/** A local model's verdict on a decision rule, or null when it gave none. */
export function readVerdict(text: string): { clear: boolean; why: string } | null {
  const m = /^[\s*_`"]*(clear|unclear)\b[\s:.–—*_`"-]*([\s\S]*)$/i.exec(text.trim());
  if (!m) return null;
  const clear = m[1].toLowerCase() === 'clear', why = m[2].replace(/\s+/g, ' ').trim().slice(0, 300);
  return clear || why ? { clear, why } : null;
}
