import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from '../http.ts';
import { BUILT_IN } from '../../shared/builtinRecipes.ts';
import { begin, checkRecipe, type Recipe } from '../../shared/engine.ts';
import { fromStudio } from '../../shared/migrate.ts';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';
import { checkAis, displayNames, EngineError, loadRun, ownerAct, startRun } from '../services/engine.ts';
import { loopbackOnly } from './cli.ts';
import { studioRecipes } from './recipes.ts';
import { addBlocksChat, Bad, projectStaysInside } from './workspace.ts';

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
const fail = (res: Response, e: unknown) => res.status(e instanceof Bad || e instanceof EngineError ? e.status : 500).json({ error: e instanceof Error ? e.message : String(e) });

export function registerBlocksRoutes(app: Express) {
  const R = '/api/v1/blocks';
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
      const run = await startRun(chat.id, recipe, { question, fields: fieldsOf(b.fields), files: filesOf(b.files), ais, names: displayNames(ais), pauseBetween: b.pauseBetween === true }, kimiOn);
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
    if (!['continue', 'yes', 'no', 'pick', 'stop', 'jump'].includes(String(b.act))) return void res.status(400).json({ error: 'act is continue, yes, no, pick, stop or jump.' });
    if (b.note !== undefined && (typeof b.note !== 'string' || b.note.length > 8000)) return void res.status(400).json({ error: 'A note is up to 8,000 characters.' });
    try { res.json({ run: await ownerAct(req.params.id, { act: b.act as 'continue', note: b.note as string | undefined, pick: typeof b.pick === 'string' ? b.pick : undefined, to: typeof b.to === 'string' ? b.to : undefined }) }); } catch (e) { fail(res, e); }
  });
}
