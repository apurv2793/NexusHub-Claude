import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from '../http.ts';
import { BUILT_IN } from '../../shared/builtinRecipes.ts';
import { begin, type Block, checkRecipe, type Recipe } from '../../shared/engine.ts';
import { fromStudio } from '../../shared/migrate.ts';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';
import { drafter, drafterOpts, localComplete, stripThinking } from '../services/brain.ts';
import { cards } from '../services/dock.ts';
import { knowledgeFor, KnowledgeError } from '../services/knowledge.ts';
import { checkAis, displayNames, EngineError, loadRun, ownerAct, ownerContinue, ownerDrop, ownerFollowUp, ownerSwap, startAutos, startRun } from '../services/engine.ts';
import { closeChat, dropQueued } from '../services/dock.ts';
import { runFolder } from '../services/runs.ts';
import { loopbackOnly } from './cli.ts';
import { studioRecipes } from './recipes.ts';
import { addBlocksChat, Bad, projectStaysInside, trashBlocksChat, workspaceChat, workspaceProjects } from './workspace.ts';

// Chat redesign phase 3 (owner, 5 Dec; spec §3): recipes as block chains, and chats run by the blocks engine.
// "Yours" = recipes saved here (every save is a new version; old versions kept) + the old studio recipes converted.
const FILE = () => process.env.NEXUSHUB_BLOCK_RECIPES_FILE || path.join(ROOT_DIR, 'data', 'block-recipes.json');
type Saved = { id: string; versions: Recipe[] };
const readOwn = (): Saved[] => { try { const x = JSON.parse(fs.readFileSync(FILE(), 'utf8')); return Array.isArray(x) ? x : []; } catch { return []; } };
const latest = (x: Saved) => x.versions[x.versions.length - 1];

export function allRecipes() {
  const own = readOwn().map(latest);
  const converted: Recipe[] = [], kept: Array<{ id: string; name: string; problem: string }> = [];
  for (const { id, recipe } of studioRecipes()) {
    const r = fromStudio(id, recipe.published || 0, recipe);
    if ('problem' in r) kept.push({ id, name: recipe.title, problem: r.problem }); else converted.push(r);
  }
  return { builtIn: BUILT_IN, yours: [...own, ...converted.filter((c) => !own.some((o) => o.id === c.id))], keptInStudio: kept };
}
/** ⚙ per chat (spec §5.1 part 4): a step's round limit, word limit, and the drafters' threshold / min / max. Nothing else. */
function tweak(r: Recipe, t: unknown): Recipe {
  if (t === undefined) return r;
  if (!t || typeof t !== 'object') throw new Bad('tweaks are { <step id>: { max?, words?, drafts? } }.');
  const out: Recipe = { ...r, blocks: r.blocks.map((x) => ({ ...x })) };
  for (const [id, v] of Object.entries(t as Record<string, Record<string, unknown>>)) {
    const blk = out.blocks.find((x) => x.id === id);
    if (!blk || !v || typeof v !== 'object') throw new Bad(`There is no step "${id}" to change.`);
    for (const k of Object.keys(v)) if (!['max', 'words', 'drafts'].includes(k)) throw new Bad(`Only the round limit, word limit and drafters can be changed here (not "${k}").`);
    if (v.max !== undefined) blk.max = Number(v.max);
    if (v.words !== undefined) blk.words = v.words === null ? undefined : Number(v.words);
    if (v.drafts !== undefined) {
      const d = v.drafts as Record<string, unknown>, n = (x: unknown) => Number(x);
      if (!blk.drafts || !d || ![d.threshold, d.min, d.max].every((x) => Number.isInteger(n(x)) && n(x) >= 0 && n(x) <= 10) || n(d.min) < 1 || n(d.min) > n(d.max)) throw new Bad('Drafters: threshold 0–10, min 1 or more, min no more than max.');
      blk.drafts = { threshold: n(d.threshold), min: n(d.min), max: n(d.max) };
    }
  }
  const e = checkRecipe(out);
  if (e) throw new Bad(e);
  return out;
}
/** A recipe by id (optionally a version), or a recipe sent in full (a test run / an edited preview). */
function recipeFrom(b: Record<string, unknown>): Recipe { return tweak(baseRecipe(b), b.tweaks); }
function baseRecipe(b: Record<string, unknown>): Recipe {
  if (b.recipe && typeof b.recipe === 'object') {
    const r = b.recipe as Recipe, e = checkRecipe(r);
    if (e) throw new Bad(e);
    return r;
  }
  const id = String(b.recipeId ?? ''), all = allRecipes(), v = Number(b.version);
  const own = readOwn().find((x) => x.id === id);
  const r = Number.isInteger(v) && own ? own.versions.find((x) => x.version === v) : [...all.builtIn, ...all.yours].find((x) => x.id === id);
  if (!r) throw new Bad('No such recipe.', 404);
  return r;
}
const text = (v: unknown, what: string, max: number) => { if (typeof v !== 'string' || !v.trim() || v.length > max) throw new Bad(`${what} is 1–${max.toLocaleString('en')} characters.`); return v; };
function fieldsOf(v: unknown): Record<string, string> {
  if (v === undefined) return {};
  if (!v || typeof v !== 'object' || Object.keys(v).length > 12 || !Object.values(v).every((x) => typeof x === 'string' && x.length <= 8000)) throw new Bad('fields are up to 12 short texts.');
  return v as Record<string, string>;
}
function filesOf(v: unknown): Record<string, string> {
  if (v === undefined) return {};
  if (!v || typeof v !== 'object' || Object.keys(v).length > 20 || !Object.entries(v).every(([k, x]) => /^[\w .-]{1,80}$/.test(k) && typeof x === 'string' && x.length <= 200_000)) throw new Bad('files are up to 20 named texts (200,000 characters each).');
  return v as Record<string, string>;
}
/** The AIs a recipe names itself (converted studio recipes fix each stage's AI); roles like "everyone" are not names. */
const ROLES = ['everyone', 'drafters', 'drafter', 'others', 'judge', 'owner'];
export const namedAis = (r: Recipe) => [...new Set(r.blocks.flatMap((x) => [...(x.who ?? []), ...(x.judge ? [x.judge] : [])]).filter((w) => !ROLES.includes(w)))];
const countdownOf = (v: unknown) => { if (v === undefined) return 0; const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 60) throw new Bad('The countdown is 0–60 seconds.'); return n; };
function editsOf(v: unknown): Record<string, string> {
  if (v === undefined) return {};
  if (!v || typeof v !== 'object' || !Object.values(v).every((x) => typeof x === 'string' && x.length <= 60_000)) throw new Bad('Edited turns are texts of up to 60,000 characters, by AI.');
  return v as Record<string, string>;
}
/** What a chained recipe sees of this chat (spec §3.2 chaining): its final answer, verdict, and each step's answers. */
function resultsOf(id: string): string {
  const run = loadRun(id), f = (n: string) => { try { return fs.readFileSync(path.join(runFolder(id), n), 'utf8'); } catch { return ''; } };
  if (!run) throw new Bad('No such run.', 404);
  const steps = run.steps.filter((x) => Object.keys(x.answers).length).map((x) => `## ${run.recipe.blocks[x.index]?.title ?? x.key}${x.round > 1 ? ` (round ${x.round})` : ''}\n\n${Object.entries(x.answers).map(([a, t]) => `### ${run.ctx.names[a] ?? a}\n\n${t.trim()}`).join('\n\n')}`);
  return [`# Earlier chat: ${run.recipe.name}\n\nQuestion: ${run.ctx.question}`, f('final.md'), f('verdict.md'), ...steps].filter(Boolean).join('\n\n---\n\n').slice(0, 190_000);
}
const fail = (res: Response, e: unknown) => res.status(e instanceof Bad || e instanceof EngineError || e instanceof KnowledgeError ? e.status : 500).json({ error: e instanceof Error ? e.message : String(e) });

export function registerBlocksRoutes(app: Express) {
  const R = '/api/v1/blocks';
  startAutos();
  app.get(`${R}/recipes`, (req: Request, res: Response) => { if (!loopbackOnly(req, res)) return; res.json(allRecipes()); });
  // Save as my recipe (a new version every time; the chats that ran an older one keep it).
  app.post(`${R}/recipes`, (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    try {
      const r = req.body?.recipe as Recipe;
      if (!r || typeof r !== 'object' || typeof r.name !== 'string' || !r.name.trim() || r.name.length > 80) throw new Bad('A recipe needs a name (up to 80 characters).');
      const e = checkRecipe(r);
      if (e) throw new Bad(e);
      if (BUILT_IN.some((b) => b.id === r.id)) r.id = `${r.id}-mine`;
      if (!/^[a-z][a-z0-9-]{1,60}$/.test(r.id ?? '')) r.id = `r-${r.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'recipe'}`;
      const all = readOwn(), x = all.find((s) => s.id === r.id) ?? (all.push({ id: r.id, versions: [] }), all[all.length - 1]);
      const saved: Recipe = { ...r, builtIn: false, version: (latest(x)?.version ?? 0) + 1 };
      x.versions.push(saved);
      writeJsonAtomic(FILE(), all);
      res.status(201).json({ recipe: saved, versions: x.versions.map((v) => v.version) });
    } catch (e) { fail(res, e); }
  });
  // 👁 Preview turns: what each AI gets first, without starting anything.
  app.post(`${R}/preview`, (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    try {
      const b = (req.body ?? {}) as Record<string, unknown>, kimiOn = b.kimiOn === true;
      const ais = checkAis(b.ais, kimiOn, false), recipe = recipeFrom(b);
      const out = begin(recipe, { question: text(b.question, 'The question', 20_000), fields: fieldsOf(b.fields), files: filesOf(b.files), ais, names: displayNames(ais), pauseBetween: b.pauseBetween === true });
      res.json({ turns: out.actions.filter((a) => a.do === 'turn'), waiting: out.state.waiting ?? null });
    } catch (e) { fail(res, e); }
  });
  app.post(`${R}/chats`, async (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    try {
      const b = (req.body ?? {}) as Record<string, unknown>, kimiOn = b.kimiOn === true, projectId = typeof b.projectId === 'string' ? b.projectId : null;
      const recipe = recipeFrom(b), question = text(b.question, 'The question', 20_000);
      const ais = checkAis(b.ais ?? namedAis(recipe), kimiOn, projectStaysInside(projectId));
      const chat = addBlocksChat({ title: typeof b.title === 'string' && b.title.trim() ? b.title : question.slice(0, 80), projectId, kimiOn, recipe: { id: recipe.id, name: recipe.name, version: recipe.version } });
      const run = await startRun(chat.id, recipe, { question, fields: fieldsOf(b.fields), files: filesOf(b.files), ais, names: displayNames(ais), pauseBetween: b.pauseBetween === true, countdown: countdownOf(b.countdown), earlier: b.earlier === 'summary' ? 'summary' : 'full' }, kimiOn, editsOf(b.firstInputs));
      res.status(201).json({ chat, run });
    } catch (e) { fail(res, e); }
  });
  app.get(`${R}/chats/:id`, (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    const run = loadRun(req.params.id);
    if (!run) return void res.status(404).json({ error: 'No such run.' });
    res.json({ run });
  });
  app.post(`${R}/chats/:id/owner`, async (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (!['continue', 'yes', 'no', 'pick', 'stop', 'jump', 'hold'].includes(String(b.act))) return void res.status(400).json({ error: 'act is continue, yes, no, pick, stop, jump or hold.' });
    if (b.note !== undefined && (typeof b.note !== 'string' || b.note.length > 8000)) return void res.status(400).json({ error: 'A note is up to 8,000 characters.' });
    try { res.json({ run: await ownerAct(req.params.id, { act: b.act as 'continue', note: b.note as string | undefined, pick: typeof b.pick === 'string' ? b.pick : undefined, to: typeof b.to === 'string' ? b.to : undefined }) }); } catch (e) { fail(res, e); }
  });
  // Bring in an earlier chat: what a chained recipe would see of it.
  app.get(`${R}/chats/:id/results`, (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    try { res.json({ text: resultsOf(req.params.id) }); } catch (e) { fail(res, e); }
  });
  app.post(`${R}/chats/:id/followup`, async (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    const b = (req.body ?? {}) as Record<string, unknown>;
    try {
      const run = loadRun(req.params.id);
      if (!run) throw new Bad('No such run.', 404);
      const to = Array.isArray(b.to) ? b.to : b.to === 'everyone' || b.to === undefined ? run.ctx.ais : [b.to];
      const who = checkAis(to, run.kimiOn, projectStaysInside(workspaceChat(req.params.id)?.projectId ?? null));
      res.json({ run: await ownerFollowUp(req.params.id, text(b.text, 'The follow-up', 20_000), who) });
    } catch (e) { fail(res, e); }
  });
  app.post(`${R}/chats/:id/swap`, async (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (typeof b.from !== 'string' || typeof b.to !== 'string') return void res.status(400).json({ error: 'Send { from, to }.' });
    try { res.json({ run: await ownerSwap(req.params.id, b.from, b.to) }); } catch (e) { fail(res, e); }
  });
  // ⛓ Run a recipe: a new chat that sees this chat's results (in its inputs/ as earlier-chat.md).
  // ✕ Drop: an AI leaves the chat; the run goes on with the rest.
  app.post(`${R}/chats/:id/drop`, async (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    const ai = (req.body ?? {}).ai;
    if (typeof ai !== 'string' || !ai) return void res.status(400).json({ error: 'Say which AI leaves (ai).' });
    try { res.json({ run: await ownerDrop(req.params.id, ai) }); } catch (e) { fail(res, e); }
  });
  app.post(`${R}/chats/:id/chain`, async (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    try {
      const b = (req.body ?? {}) as Record<string, unknown>, from = workspaceChat(req.params.id), prev = loadRun(req.params.id);
      if (!from || !prev) throw new Bad('No such chat.', 404);
      const recipe = recipeFrom(b), kimiOn = prev.kimiOn || b.kimiOn === true, projectId = from.projectId ?? null;
      const ais = checkAis(b.ais ?? prev.ctx.ais, kimiOn, projectStaysInside(projectId));
      const question = typeof b.question === 'string' && b.question.trim() ? b.question : `Continue from the earlier chat (in earlier-chat.md): ${prev.ctx.question}`;
      const chat = addBlocksChat({ title: `${recipe.name}: ${from.title}`.slice(0, 120), projectId, kimiOn, recipe: { id: recipe.id, name: recipe.name, version: recipe.version } });
      const run = await startRun(chat.id, recipe, { question, files: { 'earlier-chat.md': resultsOf(req.params.id) }, ais, names: displayNames(ais), pauseBetween: prev.ctx.pauseBetween, countdown: prev.ctx.countdown, fields: { 'Earlier chat': from.title } }, kimiOn);
      res.status(201).json({ chat, run });
    } catch (e) { fail(res, e); }
  });
  // ⛓ Continue here (owner, 6 Dec): the next recipe runs on in this same chat and its AI windows.
  app.post(`${R}/chats/:id/continue`, async (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    try {
      const b = (req.body ?? {}) as Record<string, unknown>, run = loadRun(req.params.id);
      if (!run) throw new Bad('No such run.', 404);
      const recipe = recipeFrom(b), ais = checkAis(b.ais ?? run.ctx.ais, run.kimiOn, projectStaysInside(workspaceChat(req.params.id)?.projectId ?? null));
      const note = typeof b.note === 'string' ? b.note.slice(0, 20_000) : '';
      res.json({ run: await ownerContinue(req.params.id, recipe, ais, note) });
    } catch (e) { fail(res, e); }
  });
  app.post(`${R}/chats/:id/trash`, async (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    try {
      const run = loadRun(req.params.id);
      if (run && run.status !== 'done' && run.status !== 'stopped') await ownerAct(req.params.id, { act: 'stop' });
      dropQueued(req.params.id, () => false);
      closeChat(req.params.id);
      trashBlocksChat(req.params.id);
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });
  // Phase 8: the versions of one of your recipes (newest last), for history and roll back.
  app.get(`${R}/recipes/:id/versions`, (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    const x = readOwn().find((r) => r.id === req.params.id);
    if (!x) return void res.status(404).json({ error: 'Only your own saved recipes have versions.' });
    res.json({ versions: x.versions });
  });
  // Phase 8 (part 18): the recipe helper. A local model edits the recipe from your words; NexusHub checks what comes
  // back before you see it (it is never saved by the helper; you Keep or Undo).
  app.post(`${R}/helper`, async (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    try {
      const b = (req.body ?? {}) as Record<string, unknown>, now = b.recipe as Recipe;
      const message = text(b.message, 'What you want', 4000);
      const ids = cards().map((c) => c.id);
      const ask = `You edit a NexusHub recipe: a chain of steps several AIs work through.
A recipe is JSON: {"id","name","version","fields"?:[{"name","label"}],"blocks":[{"id","kind","title","who"?,"sees"?,"task"?,"words"?,"ending"?,"rule"?,"of"?,"back"?,"max"?,"by"?,"judge"?,"drafts"?}]}.
kind: ask (one AI) · askMany (several, same task) · round (each sees the others' last answers) · check (rule: ready | owner | ai; back = the id of an EARLIER step to go back to; max = round limit 1–20; judge = an AI id for rule ai) · pause (waits for the owner's note) · tally · verdict (by: owner | judge | vote).
who: a list of AI ids from [${ids.join(', ')}] or "everyone". sees: any of "question", "last", "all", "others-last", "file:<name>". ending: "ready" | "vote" | "sign" | any short words. ids: lowercase letters, digits, dashes.
Reply with ONLY one JSON object: {"said": "<one sentence: what you changed>", "recipe": <the whole recipe>}.

The owner says: ${message}

The recipe now:
${JSON.stringify(now && typeof now === 'object' ? now : { id: 'new', name: 'New recipe', version: 0, blocks: [] })}`;
      const d = drafter();
      let out: string;
      try { out = stripThinking(await localComplete(d.provider, d.model, '', ask, { timeoutMs: 120_000, ...drafterOpts(d, 2500) })); } catch (e) { throw new EngineError(`The recipe helper (${d.model}) did not answer: ${e instanceof Error ? e.message : String(e)}. Edit the steps yourself meanwhile.`, 502); }
      let parsed: { said?: unknown; recipe?: Recipe };
      try { parsed = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)); } catch { throw new EngineError("The helper's answer could not be read as a recipe. Try saying it differently, or edit the steps yourself.", 502); }
      const r = parsed.recipe;
      if (!r || !Array.isArray(r.blocks)) throw new EngineError('The helper did not send a recipe back. Try again.', 502);
      // Models write a single value where a list belongs ("sees": "last"): make it a list before checking.
      const asList = (v: unknown) => (typeof v === 'string' ? [v] : v);
      r.blocks = r.blocks.map((x) => ({ ...x, ...(x.who !== undefined ? { who: asList(x.who) as string[] } : {}), ...(x.sees !== undefined ? { sees: asList(x.sees) as Block['sees'] } : {}), ...(typeof x.words === 'string' ? { words: Number(x.words) } : {}), ...(typeof x.max === 'string' ? { max: Number(x.max) } : {}) }));
      const bad = r.blocks.flatMap((x) => [...(x.who ?? []), ...(x.judge ? [x.judge] : [])]).find((w) => !ids.includes(w) && !['everyone', 'drafters', 'drafter', 'others', 'judge'].includes(w) && !String(w).startsWith('local:'));
      if (bad) throw new EngineError(`The helper named an AI that is not in the dock ("${bad}"). Try again.`, 502);
      const e = checkRecipe(r);
      if (e) throw new EngineError(`The helper's recipe has a problem: ${e} Try again, or fix it yourself.`, 502);
      res.json({ recipe: { ...r, id: now?.id ?? r.id, version: now?.version ?? 0 }, said: typeof parsed.said === 'string' ? parsed.said.slice(0, 400) : 'Changed the recipe.', by: d.model });
    } catch (e) { fail(res, e); }
  });
  // Start screen "+ Code & map" (spec §4.1 item 5): the project's code (CodeGraph) and map (graphify) for a question,
  // as bring-in files — they reach every AI's first turn. Key-like lines are already removed.
  app.post(`${R}/knowledge`, async (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    try {
      const b = (req.body ?? {}) as Record<string, unknown>;
      if (b.code === undefined && b.map === undefined) throw new Bad('Ask for code, a map, or both.');
      const extras = await knowledgeFor(workspaceProjects().find((p) => p.id === b.projectId), { project: String(b.projectId ?? ''), ...(b.code !== undefined ? { code: b.code as string } : {}), ...(b.map !== undefined ? { map: b.map as string } : {}) });
      const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'project';
      res.json({ files: Object.fromEntries(extras.map((x) => [`${x.title.startsWith('Code') ? 'code' : 'map'}-${slug(String(x.title.startsWith('Code') ? b.code ?? '' : b.map ?? ''))}.md`, `# ${x.title}\n\n${x.text}\n`])) });
    } catch (e) { fail(res, e); }
  });
}
