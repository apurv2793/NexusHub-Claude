import { BUILTIN_TOOLS, type AddonState } from './toolbelt.ts';
// Recipe studio (spec 2026-11-18 "Recipe studio"): a recipe is a template's `recipe` part. One shape for Stages and
// Canvas (they edit the same recipe), and one ✓ Check used by the server (Publish gate) and the screen (live red dots).

export type BlockKind = 'ai' | 'you' | 'tool' | 'merge' | 'decision' | 'note';
export interface Stage {
  id: string; kind: BlockKind; name: string;
  /** AI key from the recipes AI list ('' = not picked). */
  ai: string; role: string; gets: string; handsOn: string;
  /** null = not set yet; [] = "no tools needed". */
  tools: string[] | null;
  timeLimitMin: number;
  /** decision blocks: the rule in plain words */
  rule?: string;
  /** Phase 6a/6b: the stage's prompt with blanks (BLANKS); empty = NexusHub builds one from the name, role, "gets" and
   *  "hands on" (defaultPrompt). Edited in the stage editor (Stages card and Canvas side panel). */
  prompt?: string;
  x: number; y: number;
}
export const ARROWS = ['hands on', 'challenges', 'agrees in part', 'merges', 'yes', 'no', 'send back'] as const;
/** Phase 6a (RC-2, RC-5): an arrow can carry a condition ("score ≥ 80") and how much the next stage sees of the work
 *  it hands on (full / summary / none; missing = the chat's setting). */
export interface Link { from: string; to: string; kind: string; maxRounds?: number; when?: { score: '>=' | '<'; n: number }; sees?: 'full' | 'summary' | 'none' }
export interface ChatView { turn: string; view: string; result: string; terminal: string }
export interface RecipeBody { title: string; stages: Stage[]; links: Link[]; chatView: ChatView }
export interface Recipe extends RecipeBody {
  status: 'draft' | 'published';
  /** v{published}.{draft}: published counts publishes, draft counts saves since the last one. */
  published: number; draft: number;
  versions: Array<{ label: string; at: string; body: RecipeBody }>;
  tests: Array<{ at: string; label: string; rating: 'good' | 'sendback'; note?: string }>;
  /** The AIs as they were at the last clean check (publish, or a ★ after a clean check): what "needs re-check" compares. */
  checked?: { at: string; fp: Record<string, string> };
  retiredAt?: string;
}
/** An AI a stage can use. YUGA models are never in this list. */
export interface RecipeAi { key: string; label: string; kind: 'local' | 'subscription' | 'paid' | 'off' | 'you'; status: string; paste?: boolean; fp: string }
export type CheckLine = { s: 'y' | 'n' | 'w'; t: string; fix?: { stage?: string; field?: string; chatview?: boolean; link?: number; name?: boolean } };

/** Phase 6b (RC-1): the blanks a stage prompt may use, and what NexusHub puts there in a run. */
export const BLANKS = {
  question: 'the question asked in the chat',
  brief: "the project's background (goal, what done means, rules), when the chat is in a project",
  previous: 'the work the arrow hands on, as much as the arrow lets this stage see',
  opponent: 'the same work, for a stage that challenges it',
  summary: 'short summaries of every earlier answer (made by a local model)',
  steer: 'your steer for this run (empty until steering is built)',
  lessons: 'lessons you approved (empty until the Memory page is built)',
} as const;
export type Blank = keyof typeof BLANKS;
const known = (k: string): k is Blank => Object.prototype.hasOwnProperty.call(BLANKS, k);
export const unknownBlanks = (p = '') => [...new Set([...p.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((k) => !known(k)))];
/** Stages that send a prompt: AI, merge, decision and You (shown to you). Notes and tool steps have none. */
export const hasPrompt = (s: Stage) => s.kind !== 'note' && s.kind !== 'tool';
export const defaultPrompt = (st?: Stage, name = 'Stage') => [`[Recipe · ${st?.name ?? name}${st?.role && st.role !== st.name ? ` · ${st.role}` : ''}]`, 'Question: {question}', '{previous}', st?.gets ? `You get: ${st.gets}` : '', st?.handsOn ? `Hand on: ${st.handsOn}` : ''].filter(Boolean).join('\n');
/** The stage's prompt with its blanks filled (fills run only for the blanks the prompt uses). */
export const fillPrompt = (st: Stage | undefined, fill: Partial<Record<Blank, () => string>>, name?: string) =>
  (st?.prompt?.trim() || defaultPrompt(st, name)).replace(/\{(\w+)\}/g, (m, k: string) => (known(k) ? fill[k]?.() ?? m : m)).replace(/\n{3,}/g, '\n\n').trim();
/** The answer-layout lines NexusHub adds after the stage's own prompt (the owner never has to write them). */
export function answerLayout(R: RecipeBody, st: Stage | undefined): string {
  return (st?.kind === 'decision' ? `\nDecide by this rule: ${st.rule ?? ''}\nAnswer "yes" or "no" on the first line, then say why.` : '')
    + (R.links.some((l) => l.from === st?.id && l.when) ? '\nEnd with one line: "Score: N" (0–100: how good the work you were given is).' : '');
}

export const CHAT_FIELDS: Array<[keyof ChatView, string]> = [['turn', 'One turn is'], ['view', 'Default view'], ['result', 'Result'], ['terminal', 'Terminal']];
export const versionLabel = (r: Pick<Recipe, 'published' | 'draft'>) => (r.draft > 0 ? `v${r.published}.${r.draft} draft` : `v${r.published} · published`);
const needsAi = (s: Stage) => s.kind === 'ai';
/** Every stage an AI answers in: a Merge or a Decision can name one too. */
export const usesAi = (s: Stage) => s.kind === 'ai' || ((s.kind === 'merge' || s.kind === 'decision') && !!s.ai && s.ai !== 'you');
const needsTools = (s: Stage) => s.kind === 'ai' || s.kind === 'tool';

/** ✓ Check: ✗ must be fixed before Publish, ⚠ is for the owner to know. Guardrail lines are always there. */
/** `addons` (Toolbelt step 4): the Library's add-ons, so stage tools are checked against it; left out = not checked. */
export function checkRecipe(r: RecipeBody, ais: RecipeAi[], addons?: AddonState[]): CheckLine[] {
  const L: CheckLine[] = [], ok = (n: number, t: string) => n === L.length && L.push({ s: 'y', t });
  const st = r.stages.filter((s) => s.kind !== 'note');
  const nm = (s: Stage) => `${s.kind === 'decision' ? 'Decision' : 'Stage'} ${r.stages.indexOf(s) + 1} (${s.name || 'no name'})`;
  const ai = (s: Stage) => ais.find((a) => a.key === s.ai);
  if (!r.title.trim()) L.push({ s: 'n', t: 'The recipe has no name', fix: { name: true } });
  if (!st.length) L.push({ s: 'n', t: 'The recipe has no stages yet' });
  let n = L.length;
  for (const s of st.filter(needsAi)) {
    if (!s.ai) L.push({ s: 'n', t: `${nm(s)} has no AI`, fix: { stage: s.id, field: 'ai' } });
    if (!s.role.trim()) L.push({ s: 'n', t: `${nm(s)} has no role`, fix: { stage: s.id, field: 'role' } });
  }
  ok(n, 'Every stage has an AI and a role');
  n = L.length;
  const last = st.at(-1);
  for (const s of st) {
    if (s !== st[0] && !r.links.some((l) => l.to === s.id && l.kind !== 'send back')) L.push({ s: 'n', t: `${nm(s)} gets nothing: draw an arrow into it`, fix: { stage: s.id } });
    if (s !== last && !r.links.some((l) => l.from === s.id && l.kind !== 'send back')) L.push({ s: 'n', t: `${nm(s)} hands nothing on: draw an arrow out of it`, fix: { stage: s.id } });
  }
  ok(n, 'Nothing is a dead end: each stage gets something and hands something on');
  n = L.length;
  for (const s of st.filter(needsTools)) if (s.tools === null) L.push({ s: 'n', t: `${nm(s)} has no tools set`, fix: { stage: s.id, field: 'tools' } });
  // Toolbelt step 4 (design §7.3): a stage's tools come from the Library; only Claude takes add-ons for now.
  if (addons) for (const s of st.filter(needsTools)) for (const t of s.tools ?? []) {
    if (BUILTIN_TOOLS.includes(t)) continue;
    const a = addons.find((x) => x.id === t), fix = { stage: s.id, field: 'tools' };
    if (!a) L.push({ s: 'n', t: `${nm(s)} names a tool that isn't in your Toolbelt Library ("${t}"): pick it from the Library, or "No tools needed"`, fix });
    else if (!a.ready) L.push({ s: 'n', t: `${nm(s)} uses ${a.name}, which can't be used now (${a.why ?? 'not checked yet'})`, fix });
    else if (s.kind === 'ai' && s.ai && s.ai !== 'cloud:claude') L.push({ s: 'n', t: `${nm(s)} gives ${a.name} to ${ai(s)?.label ?? s.ai}: only Claude takes add-ons for now (local models never)`, fix });
  }
  for (const s of st.filter((x) => x.kind === 'decision')) if (!s.rule?.trim()) L.push({ s: 'n', t: `${nm(s)} has no rule in plain words`, fix: { stage: s.id, field: 'rule' } });
  for (const s of st.filter(hasPrompt)) {
    const u = unknownBlanks(s.prompt);
    if (u.length) L.push({ s: 'n', t: `${nm(s)}'s prompt uses ${u.map((k) => `{${k}}`).join(' ')}, which NexusHub doesn't fill (it knows ${Object.keys(BLANKS).map((k) => `{${k}}`).join(' ')})`, fix: { stage: s.id, field: 'prompt' } });
  }
  r.links.forEach((l, i) => {
    const a = r.stages.find((s) => s.id === l.from)?.name ?? '?', b = r.stages.find((s) => s.id === l.to)?.name ?? '?';
    if (!l.kind) L.push({ s: 'n', t: `The arrow ${a} → ${b} has no meaning`, fix: { link: i } });
    if (l.kind === 'send back' && !(Number(l.maxRounds) >= 1)) L.push({ s: 'n', t: `The loop ${a} → ${b} needs max rounds`, fix: { link: i } });
    else if (l.kind === 'send back' && r.stages.find((s) => s.id === l.from)?.kind === 'decision') L.push({ s: 'w', t: `The loop ${a} → ${b} comes out of a Decision, where a run never takes it: put it on the step before, with a score`, fix: { link: i } });
    else if (l.kind === 'send back' && !l.when) L.push({ s: 'w', t: `The loop ${a} → ${b} has no condition, so a run always goes round it ${l.maxRounds} time${Number(l.maxRounds) === 1 ? '' : 's'}`, fix: { link: i } });
  });
  ok(n, 'Tools set, decisions have a rule, prompts use known blanks, every arrow has a meaning, every loop has max rounds');
  n = L.length;
  for (const s of st.filter(usesAi).filter((x) => x.ai)) {
    const a = ai(s);
    if (!a) L.push({ s: 'n', t: `${nm(s)} uses an AI NexusHub doesn't know (${s.ai}), or a YUGA model`, fix: { stage: s.id, field: 'ai' } });
    else if (a.kind === 'paid') L.push({ s: 'n', t: `${nm(s)} uses ${a.label}, a paid API`, fix: { stage: s.id, field: 'ai' } });
  }
  ok(n, 'Guardrails: no paid API, keys in files only, no YUGA models');
  const used = st.filter(usesAi).map(ai).filter((a): a is RecipeAi => !!a);
  n = L.length;
  for (const s of st.filter(usesAi)) { const a = ai(s); if (a?.kind === 'local' && a.status !== 'live') L.push({ s: 'n', t: `${nm(s)} uses ${a.label}, which is ${a.status}`, fix: { stage: s.id, field: 'ai' } }); }
  ok(n, 'All AIs are live or subscriptions (no retired model)');
  L.push(used.some((a) => a.kind !== 'local') ? { s: 'w', t: 'It uses cloud AIs, so Manifold can\'t use it (Manifold data stays on your machines)' } : { s: 'y', t: 'Every AI is local, so Manifold can use it too' });
  for (const s of st.filter((x) => x.kind === 'merge' && !x.ai)) L.push({ s: 'w', t: `${nm(s)} has no AI: pick one, or the run can't start by itself`, fix: { stage: s.id, field: 'ai' } });
  for (const s of st.filter(usesAi)) {
    const a = ai(s);
    if (a?.paste) L.push({ s: 'w', t: `${nm(s)} uses a paste-only AI: the run will pause for you` });
    if (a?.kind === 'off') L.push({ s: 'w', t: `${nm(s)} uses ${a.label}, which is off: a local model answers instead` });
  }
  for (const s of st.filter(hasPrompt)) if (/\{(steer|lessons)\}/.test(s.prompt ?? '')) L.push({ s: 'w', t: `${nm(s)}'s prompt uses {steer} or {lessons}: they stay empty for now` });
  for (const [k, label] of CHAT_FIELDS) if (!r.chatView[k]?.trim()) L.push({ s: 'n', t: `Chat view: ${label.toLowerCase()} missing`, fix: { chatview: true } });
  L.push({ s: 'w', t: 'Local memory (24 GB floor) is not checked here yet' });
  return L;
}

/** Tidy: rows by distance from the first stage (send-back arrows ignored), side by side within a row. */
export function tidy(stages: Stage[], links: Link[]): Stage[] {
  const depth: Record<string, number> = {};
  stages.forEach((s, i) => { depth[s.id] = i === 0 ? 0 : -1; });
  for (let pass = 0; pass < stages.length; pass++) for (const l of links) if (l.kind !== 'send back' && depth[l.from] >= 0 && depth[l.from] + 1 > (depth[l.to] ?? 0)) depth[l.to] = Math.min(depth[l.from] + 1, stages.length);
  let free = Math.max(0, ...Object.values(depth)) + 1;
  for (const s of stages) if (depth[s.id] < 0) depth[s.id] = free++;
  const rows: Record<number, Stage[]> = {};
  for (const s of stages) (rows[depth[s.id]] ??= []).push(s);
  return stages.map((s) => { const row = rows[depth[s.id]], i = row.indexOf(s); return { ...s, x: Math.max(10, 220 + (i - (row.length - 1) / 2) * 210), y: 20 + depth[s.id] * 120 }; });
}
