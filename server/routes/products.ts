import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from '../http.ts';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';
import { loadExams } from '../exams/runner.ts';
import { isPaused, setPaused } from '../services/productState.ts';
import { PRODUCT_LIST, pausedWords } from '../../shared/products.ts';
import { productSettings, recipeOwner, saveProductSettings, type Answerer } from '../services/productSettings.ts';
import { deployments, modelRegistry } from '../modelRegistry.ts';
import { leaderboard } from '../exams/runner.ts';
import { headlineFor } from '../exams/headline.ts';
import { taught } from '../services/ratedExamples.ts';
import { isRecipe, ratedBlock } from '../services/ratedGate.ts';
import { lessonSet, lessonTexts, recipeFor, runRecipeLive, waitingFor } from '../services/recipeExec.ts';
import type { ExamRun } from '../exams/runner.ts';
import { state } from '../state.ts';
import { toTrash } from '../trash.ts';
import { callDays, callsOn, decisions, recordDecision } from '../services/productHistory.ts';
import { galleryOf, rate, removeWork } from '../services/productGallery.ts';
import { chipRuns, OWN_STEP, pipelineOf, pipelineOrder, stepCalls } from '../services/productPipeline.ts';

// Products › template grid (spec: Product template FINAL, PT2 free Mondrian grid). One layout per product; every
// saved version is kept, and Undo moves the newest one aside (kept, never erased). YUGA is never a product here.
// ponytail: a JSON file, not a table — four products, a few dozen versions at most.
const known = (id: string) => PRODUCT_LIST.some((p) => p.id === id); // phase 9: the one list (shared/products.ts)
export const CORE = ['over', 'uses', 'health', 'proj', 'rules', 'hist'];
export const MODULES = [...CORE, 'exams', 'req', 'code', 'mach', 'keys', 'pipe', 'gal', 'rec'];
export const COLS = 12;
export const ROWS = 7;
type Tile = { m: string; x: number; y: number; w: number; h: number };
type Version = { at: string; tiles: Tile[] };
type Store = { products: Record<string, { versions: Version[]; undone: Version[] }> };
const FILE = () => process.env.NEXUSHUB_PRODUCT_LAYOUTS_FILE || path.join(ROOT_DIR, 'data', 'product-layouts.json');

function read(): Store {
  try { return JSON.parse(fs.readFileSync(FILE(), 'utf8')) as Store; } catch { return { products: {} }; }
}

/** Step 10: a new product's first page, and its removal (a copy goes to the Trash) when its making is undone. */
export function firstLayout(id: string, tiles: Tile[]) { const s = read(); s.products[id] = { versions: [{ at: new Date().toISOString(), tiles: tiles.map(({ m, x, y, w, h }) => ({ m, x, y, w, h })) }], undone: [] }; writeJsonAtomic(FILE(), s); }
export function dropLayout(id: string) { const s = read(); if (!s.products[id]) return; toTrash('product-layout', id, s.products[id]); delete s.products[id]; writeJsonAtomic(FILE(), s); }
/** The parts of every page (the core ones always), packed on the grid in this order, three across. */
export function packLayout(picked: string[]): Tile[] {
  const ms = [...CORE, ...MODULES.filter((m) => !CORE.includes(m) && picked.includes(m))], rows = Math.ceil(ms.length / 3);
  return ms.map((m, i) => { const last = i >= (rows - 1) * 3, n = last ? ms.length - (rows - 1) * 3 : 3, w = COLS / n, h = Math.floor(ROWS / rows), y = Math.floor(i / 3) * h; return { m, x: (i % 3) * w, y, w, h: last ? ROWS - y : h }; });
}

/** What is wrong with a layout, in plain words, or null when it fits the grid. */
export function layoutProblem(tiles: unknown): string | null {
  if (!Array.isArray(tiles) || tiles.length > MODULES.length) return 'tiles must be a list of modules';
  const cells = new Set<number>();
  for (const t of tiles as Tile[]) {
    if (!t || !MODULES.includes(t.m)) return `unknown module "${t?.m}"`;
    if (![t.x, t.y, t.w, t.h].every(Number.isInteger) || t.x < 0 || t.y < 0 || t.w < 1 || t.h < 1 || t.x + t.w > COLS || t.y + t.h > ROWS) return `${t.m} does not fit the ${COLS}×${ROWS} grid`;
    for (let y = t.y; y < t.y + t.h; y++) for (let x = t.x; x < t.x + t.w; x++) {
      if (cells.has(y * COLS + x)) return `${t.m} overlaps another module`;
      cells.add(y * COLS + x);
    }
  }
  const has = new Set((tiles as Tile[]).map((t) => t.m));
  if (has.size !== tiles.length) return 'a module is on the grid twice';
  const missing = CORE.filter((m) => !has.has(m));
  return missing.length ? `core modules can be moved, not removed (missing: ${missing.join(', ')})` : null;
}

// ---- Product extras step 2 (design §2.1): a recipe answers one of the product's use cases, live, after its exam.
/** Does the product own this use case (the register names its product), and is it served by a deployment? */
const owns = (p: (typeof PRODUCT_LIST)[number], key: string) => !/yuga/i.test(key) && !!deployments()[key] && (p.match.test(modelRegistry().useCases?.[key]?.product ?? '') || key.split('.')[0] === p.id);
const newest = (runs: ExamRun[]) => [...runs].sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''))[0];
/** The exam gate: this version's newest score, with these lessons, on the use case's exam against the current main model's. */
export function gateFor(key: string, recipeId: string, version: string, lessons: string) {
  const def = loadExams().find((e) => e.useCase === key && !e.stale);
  if (!def) return { exam: null, recipe: null, model: null };
  const main = deployments()[key]?.primary;
  const rows = leaderboard().filter((r) => r.useCase === key);
  const score = (r: ExamRun | undefined) => (r ? { runId: r.id, value: headlineFor(def.kind, r.summary).value } : null);
  return {
    exam: { title: def.title, kind: def.kind },
    recipe: score(newest(rows.filter((r) => r.target.kind === 'recipe' && r.target.recipeId === recipeId && r.target.title === version && r.lessons === lessons))),
    model: main ? { label: main.model, ...score(newest(rows.filter((r) => r.target.kind === 'model' && r.target.model === main.model && r.target.provider === main.provider))) } : null,
  };
}

const recipeName = (rid: string) => state.templates.find((t) => t.id === rid)?.title ?? rid;

export function registerProductRoutes(app: Express) {
  // Phase 9 (PR-1, PR-3): each product with its lock, pause state and exams (a stale exam is shown, never offered to run).
  app.get('/api/v1/products', (_req: Request, res: Response) => {
    const exams = loadExams();
    res.json({ products: PRODUCT_LIST.map((p) => ({ id: p.id, name: p.name, color: p.color, what: p.what, locked: !!p.locked, paused: isPaused(p.id), pausable: !!p.pausedByDefault || !!p.custom, custom: !!p.custom, rules: p.rules ?? [], settings: productSettings(p.id), waiting: Object.fromEntries(Object.entries(productSettings(p.id).answers ?? {}).flatMap(([k, a]) => { const w = waitingFor(a, k); return w ? [[k, w]] : []; })),
      exams: p.exams.flatMap((u) => { const e = exams.find((x) => x.useCase === u); return e ? [{ useCase: u, title: e.title, stale: e.stale ?? null }] : []; }) })) });
  });
  const pause = (on: boolean) => (req: Request, res: Response) => {
    const p = PRODUCT_LIST.find((x) => x.id === req.params.id);
    if (!p) return void res.status(404).json({ error: `No product "${req.params.id}"` });
    if (!p.pausedByDefault && !p.custom) return void res.status(400).json({ error: `${p.name} is not one the owner chose to pause.` });
    setPaused(p.id, on);
    recordDecision(p.id, on ? 'Paused (read-only)' : 'Resumed');
    res.json({ id: p.id, paused: isPaused(p.id) });
  };
  app.post('/api/v1/products/:id/pause', pause(true));
  app.post('/api/v1/products/:id/resume', pause(false));
  // Product extras step 1: a product's own recipes and its toolbelt limit. A paused product is read-only.
  const editable = (req: Request, res: Response) => {
    const p = PRODUCT_LIST.find((x) => x.id === req.params.id);
    if (!p) { res.status(404).json({ error: `No product "${req.params.id}"` }); return null; }
    if (isPaused(p.id)) { res.status(409).json({ error: pausedWords(p.name) }); return null; }
    return p;
  };
  const ADDON_ID = /^ad-[a-z0-9]{8}$/;
  app.put('/api/v1/products/:id/toolbelt', (req: Request, res: Response) => {
    const p = editable(req, res); if (!p) return;
    const t = req.body?.toolbelt, items = req.body?.toolbeltItems ?? [];
    if (t !== 'all' && t !== 'pick') return void res.status(400).json({ error: 'A product toolbelt is "all" or "pick".' });
    if (!Array.isArray(items) || items.length > 50 || !items.every((x: unknown) => typeof x === 'string' && ADDON_ID.test(x))) return void res.status(400).json({ error: 'Add-ons are given by their ids.' });
    saveProductSettings(p.id, { ...productSettings(p.id), toolbelt: t, toolbeltItems: items });
    recordDecision(p.id, t === 'all' ? 'Toolbelt: every add-on' : `Toolbelt: ${items.length} picked add-on${items.length === 1 ? '' : 's'}`, typeof req.body?.why === 'string' ? req.body.why : null);
    res.json({ settings: productSettings(p.id) });
  });
  app.post('/api/v1/products/:id/recipes', (req: Request, res: Response) => {
    const p = editable(req, res); if (!p) return;
    const rid = String(req.body?.recipeId ?? '');
    if (!state.templates.some((t) => t.id === rid && !t.recipe?.retiredAt)) return void res.status(404).json({ error: 'No such recipe.' });
    const owner = recipeOwner(rid);
    if (owner && owner !== p.id) return void res.status(409).json({ error: `That recipe belongs to ${PRODUCT_LIST.find((x) => x.id === owner)?.name ?? owner}. Unlink it there first.` });
    const s = productSettings(p.id);
    saveProductSettings(p.id, { ...s, recipes: [...new Set([...s.recipes, rid])] });
    recordDecision(p.id, `Linked recipe ${recipeName(rid)}`, typeof req.body?.why === 'string' ? req.body.why : null);
    res.json({ settings: productSettings(p.id) });
  });
  const useCase = (req: Request, res: Response) => {
    const p = editable(req, res); if (!p) return null;
    const key = String(req.params.uc);
    if (!owns(p, key)) { res.status(404).json({ error: `${p.name} has no use case "${key}".` }); return null; }
    return { p, key };
  };
  // What switching this use case to a recipe needs: the recipe can run on its own, and its exam score vs the model's.
  app.get('/api/v1/products/:id/usecases/:uc/gate', (req: Request, res: Response) => {
    const u = useCase(req, res); if (!u) return;
    const rid = String(req.query.recipeId ?? '');
    const r = recipeFor(rid);
    const version = typeof r === 'string' ? '' : `${r.title} · ${r.label}`, texts = lessonTexts(rid, u.key), set = lessonSet(texts), a = productSettings(u.p.id).answers?.[u.key] ?? null;
    res.json({ problem: typeof r === 'string' ? r : null, rated: typeof r === 'string' ? null : ratedBlock(u.key, r.title, isRecipe(rid, version, set)), lessons: texts.length, ...gateFor(u.key, rid, version, set), answerer: a, waiting: a ? waitingFor(a, u.key) : null });
  });
  // Try once (for a use case with no exam): runs the published recipe live on a sample question; nothing is switched.
  app.post('/api/v1/products/:id/usecases/:uc/try', async (req: Request, res: Response) => {
    const u = useCase(req, res); if (!u) return;
    const q = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!q || q.length > 4000) return void res.status(400).json({ error: 'A sample question of 1 to 4000 characters is needed.' });
    const r = recipeFor(String(req.body?.recipeId ?? ''));
    if (typeof r === 'string') return void res.status(409).json({ error: r });
    try {
      const rid = String(req.body?.recipeId ?? ''), texts = lessonTexts(rid, u.key), out = await runRecipeLive(r.body, q, 600_000, u.key, { recipeId: rid, via: 'try' }, texts);
      const now = productSettings(u.p.id); // read again: the try took a while
      saveProductSettings(u.p.id, { ...now, tries: { ...(now.tries ?? {}), [`${u.key}|${rid}`]: { label: r.label, at: new Date().toISOString(), lessons: lessonSet(texts) } } });
      res.json(out);
    } catch (e) { res.status(502).json({ error: `The recipe did not answer: ${e instanceof Error ? e.message : String(e)}` }); }
  });
  // Switch on: only the product's own published recipe, live, after its exam (or your OK after a try when there is none).
  app.put('/api/v1/products/:id/usecases/:uc/answerer', (req: Request, res: Response) => {
    const u = useCase(req, res); if (!u) return;
    const b = req.body ?? {}, rid = String(b.recipeId ?? '');
    const mode: Answerer['mode'] = b.mode === 'queued' ? 'queued' : 'live';
    const limitSec = b.limitSec === undefined ? 90 : Number(b.limitSec);
    if (!Number.isInteger(limitSec) || limitSec < 10 || limitSec > 600) return void res.status(400).json({ error: 'The time limit is 10 to 600 seconds.' });
    const s = productSettings(u.p.id);
    if (!s.recipes.includes(rid)) return void res.status(409).json({ error: `Link the recipe to ${u.p.name} first (its Recipes box).` });
    const r = recipeFor(rid);
    if (typeof r === 'string') return void res.status(409).json({ error: r });
    const texts = lessonTexts(rid, u.key), set = lessonSet(texts), tried = s.tries?.[`${u.key}|${rid}`];
    const g = gateFor(u.key, rid, `${r.title} · ${r.label}`, set), rated = ratedBlock(u.key, r.title, isRecipe(rid, `${r.title} · ${r.label}`, set));
    if (rated) return void res.status(409).json({ error: rated });
    let exam: Answerer['exam'] = null;
    if (g.exam) {
      if (g.recipe?.value == null) return void res.status(409).json({ error: `Run the ${g.exam.title} exam on ${r.title} (${r.label}, with its lessons as they are now) first.` });
      if (g.model?.value == null) return void res.status(409).json({ error: `Run the ${g.exam.title} exam on the current model (${g.model?.label ?? '—'}) first, so the two can be compared.` });
      if (g.recipe.value < g.model.value) return void res.status(409).json({ error: `${r.title} scored ${g.recipe.value} against the model's ${g.model.value}: it must score at least as well.` });
      exam = { runId: g.recipe.runId, score: g.recipe.value, modelScore: g.model.value };
    } else if (b.triedOk !== true || tried?.label !== r.label || tried.lessons !== set) return void res.status(409).json({ error: 'This use case has no exam: try the recipe once, then confirm.' });
    if (b.confirm !== true) return void res.status(400).json({ error: 'Confirm the switch.' });
    const a: Answerer = { recipeId: rid, title: `${r.title} · ${r.label}`, mode, limitSec, approvedAt: new Date().toISOString(), exam, version: r.label, body: r.body, lessons: texts };
    saveProductSettings(u.p.id, { ...s, answers: { ...(s.answers ?? {}), [u.key]: a } });
    recordDecision(u.p.id, `${u.key} now answered by ${a.title} (${mode === 'queued' ? 'queued' : 'live'}, ${limitSec} s limit)`, exam ? `its exam: ${exam.score} against the model's ${exam.modelScore}` : `no exam: tried ${tried?.at} and confirmed`);
    res.json({ answerer: a });
  });
  app.delete('/api/v1/products/:id/usecases/:uc/answerer', (req: Request, res: Response) => {
    const u = useCase(req, res); if (!u) return;
    const s = productSettings(u.p.id), { [u.key]: _gone, ...rest } = s.answers ?? {};
    saveProductSettings(u.p.id, { ...s, answers: rest });
    if (_gone) recordDecision(u.p.id, `${u.key} back to its model (recipe ${_gone.title} switched off)`, typeof req.body?.why === 'string' ? req.body.why : null);
    res.json({ ok: true });
  });
  app.delete('/api/v1/products/:id/recipes/:rid', (req: Request, res: Response) => {
    const p = editable(req, res); if (!p) return;
    const s = productSettings(p.id);
    saveProductSettings(p.id, { ...s, recipes: s.recipes.filter((x) => x !== req.params.rid) });
    if (s.recipes.includes(String(req.params.rid))) recordDecision(p.id, `Unlinked recipe ${recipeName(String(req.params.rid))}`, typeof req.body?.why === 'string' ? req.body.why : null);
    res.json({ settings: productSettings(p.id) });
  });

  // Product extras step 5 (design §4, W1): History, newest first: decisions, and one line per day of calls (a day opens its calls).
  app.get('/api/v1/products/:id/history', (req: Request, res: Response) => {
    const p = PRODUCT_LIST.find((x) => x.id === req.params.id);
    if (!p) return void res.status(404).json({ error: `No product "${req.params.id}"` });
    const days = Math.min(90, Math.max(1, Number(req.query.days) || 30)), since = Date.now() - days * 86_400_000;
    res.json({ days, decisions: decisions(p.id, since), callDays: callDays(p.id, since) });
  });
  app.get('/api/v1/products/:id/history/calls', (req: Request, res: Response) => {
    const p = PRODUCT_LIST.find((x) => x.id === req.params.id);
    if (!p) return void res.status(404).json({ error: `No product "${req.params.id}"` });
    const date = String(req.query.date ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return void res.status(400).json({ error: 'date is YYYY-MM-DD (UAE day).' });
    res.json({ date, calls: callsOn(p.id, date) });
  });

  // Product extras step 6 (design §4, W2): the Pipeline — NexusHub's steps (use cases) with stage chips, and your own steps.
  const keysOf = (p: (typeof PRODUCT_LIST)[number]) => Object.keys(deployments()).filter((k) => owns(p, k));
  app.get('/api/v1/products/:id/pipeline', (req: Request, res: Response) => {
    const p = PRODUCT_LIST.find((x) => x.id === req.params.id);
    if (!p) return void res.status(404).json({ error: `No product "${req.params.id}"` });
    res.json({ steps: pipelineOf(p.id, keysOf(p)) });
  });
  app.get('/api/v1/products/:id/pipeline/runs', (req: Request, res: Response) => {
    const p = PRODUCT_LIST.find((x) => x.id === req.params.id);
    if (!p) return void res.status(404).json({ error: `No product "${req.params.id}"` });
    const key = String(req.query.useCase ?? ''), stage = typeof req.query.stage === 'string' ? req.query.stage : '';
    if (!owns(p, key)) return void res.status(404).json({ error: `${p.name} has no use case "${key}".` });
    res.json(stage ? { runs: chipRuns(p.id, key, stage) } : { calls: stepCalls(p.id, key) });
  });
  app.put('/api/v1/products/:id/pipeline', (req: Request, res: Response) => {
    const p = editable(req, res); if (!p) return;
    const order = req.body?.order, keys = keysOf(p);
    if (!Array.isArray(order) || order.length > 60 || !order.every((x: unknown) => typeof x === 'string' && (OWN_STEP.test(x) || (x.startsWith('uc:') && keys.includes(x.slice(3))))))
      return void res.status(400).json({ error: 'The order lists "uc:<use case>" (this product\'s) and "own:<name>" (1 to 40 characters).' });
    if (new Set(order).size !== order.length) return void res.status(400).json({ error: 'Each step appears once.' });
    const before = pipelineOrder(p.id, keys).filter((x) => x.startsWith('own:')).length, own = (order as string[]).filter((x) => x.startsWith('own:'));
    saveProductSettings(p.id, { ...productSettings(p.id), pipeline: order });
    recordDecision(p.id, `Pipeline: ${own.length} own step${own.length === 1 ? '' : 's'}${own.length !== before ? ` (was ${before})` : ', reordered'}`, typeof req.body?.why === 'string' ? req.body.why : null);
    res.json({ steps: pipelineOf(p.id, keys) });
  });

  // Product extras step 7 (design §4, W3): the Gallery — kept answers (under their data rule) and finished work, rated ★.
  app.get('/api/v1/products/:id/gallery', (req: Request, res: Response) => {
    const p = PRODUCT_LIST.find((x) => x.id === req.params.id);
    if (!p) return void res.status(404).json({ error: `No product "${req.params.id}"` });
    const g = galleryOf(p.id);
    res.json({ ...g, answers: g.answers.map((a) => ({ ...a, taught: taught(a.id) })) });
  });
  app.put('/api/v1/products/:id/gallery/:kind/:itemId/rating', (req: Request, res: Response) => {
    const p = PRODUCT_LIST.find((x) => x.id === req.params.id);
    if (!p) return void res.status(404).json({ error: `No product "${req.params.id}"` });
    const kind = req.params.kind, stars = Number(req.body?.stars);
    if (kind !== 'answer' && kind !== 'work') return void res.status(404).json({ error: 'Rate an answer or a finished work.' });
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) return void res.status(400).json({ error: 'stars is 1 to 5.' });
    const bad = rate(p.id, kind, String(req.params.itemId), stars);
    if (bad) return void res.status(404).json({ error: bad });
    res.json({ stars });
  });
  app.delete('/api/v1/products/:id/gallery/work/:itemId', (req: Request, res: Response) => {
    const p = PRODUCT_LIST.find((x) => x.id === req.params.id);
    if (!p) return void res.status(404).json({ error: `No product "${req.params.id}"` });
    if (!removeWork(p.id, String(req.params.itemId))) return void res.status(404).json({ error: 'No such finished work.' });
    res.json({ removed: req.params.itemId, note: 'A copy is in the Trash.' });
  });

  const view = (s: Store, p: string) => {
    const r = s.products[p] ?? { versions: [], undone: [] };
    return { tiles: r.versions.at(-1)?.tiles ?? null, versions: r.versions.map((v) => ({ at: v.at, modules: v.tiles.length })).reverse() };
  };
  app.get('/api/v1/products/layouts', (_req: Request, res: Response) => {
    const s = read();
    res.json({ cols: COLS, rows: ROWS, core: CORE, layouts: Object.fromEntries(PRODUCT_LIST.map((p) => [p.id, view(s, p.id)])) });
  });

  app.put('/api/v1/products/:id/layout', (req: Request, res: Response) => {
    const p = req.params.id;
    if (!known(p)) return void res.status(404).json({ error: `No product "${p}"` });
    const tiles = req.body?.tiles;
    const bad = layoutProblem(tiles);
    if (bad) return void res.status(400).json({ error: bad });
    const s = read();
    const r = (s.products[p] ??= { versions: [], undone: [] });
    r.versions.push({ at: new Date().toISOString(), tiles: (tiles as Tile[]).map(({ m, x, y, w, h }) => ({ m, x, y, w, h })) });
    writeJsonAtomic(FILE(), s);
    recordDecision(p, `Page layout saved (${(tiles as Tile[]).length} modules)`);
    res.json(view(s, p));
  });

  app.post('/api/v1/products/:id/layout/undo', (req: Request, res: Response) => {
    const p = req.params.id;
    if (!known(p)) return void res.status(404).json({ error: `No product "${p}"` });
    const s = read();
    const r = s.products[p];
    const last = r?.versions.pop();
    if (!r || !last) return void res.status(409).json({ error: 'Nothing to undo: this product still has its starting layout.' });
    r.undone.push(last);
    writeJsonAtomic(FILE(), s);
    recordDecision(p, 'Page layout: undid the last save');
    res.json(view(s, p));
  });
}
