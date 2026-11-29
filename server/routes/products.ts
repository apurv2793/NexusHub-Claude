import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from '../http.ts';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';
import { loadExams } from '../exams/runner.ts';
import { isPaused, setPaused } from '../services/productState.ts';
import { PRODUCT_LIST, pausedWords } from '../../shared/products.ts';
import { productSettings, recipeOwner, saveProductSettings } from '../services/productSettings.ts';
import { state } from '../state.ts';

// Products › template grid (spec: Product template FINAL, PT2 free Mondrian grid). One layout per product; every
// saved version is kept, and Undo moves the newest one aside (kept, never erased). YUGA is never a product here.
// ponytail: a JSON file, not a table — four products, a few dozen versions at most.
export const PRODUCTS = PRODUCT_LIST.map((p) => p.id); // phase 9: the one list (shared/products.ts)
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

export function registerProductRoutes(app: Express) {
  // Phase 9 (PR-1, PR-3): each product with its lock, pause state and exams (a stale exam is shown, never offered to run).
  app.get('/api/v1/products', (_req: Request, res: Response) => {
    const exams = loadExams();
    res.json({ products: PRODUCT_LIST.map((p) => ({ id: p.id, name: p.name, color: p.color, what: p.what, locked: !!p.locked, paused: isPaused(p.id), pausable: !!p.pausedByDefault, settings: productSettings(p.id),
      exams: p.exams.flatMap((u) => { const e = exams.find((x) => x.useCase === u); return e ? [{ useCase: u, title: e.title, stale: e.stale ?? null }] : []; }) })) });
  });
  const pause = (on: boolean) => (req: Request, res: Response) => {
    const p = PRODUCT_LIST.find((x) => x.id === req.params.id);
    if (!p) return void res.status(404).json({ error: `No product "${req.params.id}"` });
    if (!p.pausedByDefault) return void res.status(400).json({ error: `${p.name} is not one the owner chose to pause.` });
    setPaused(p.id, on);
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
    res.json({ settings: productSettings(p.id) });
  });
  app.delete('/api/v1/products/:id/recipes/:rid', (req: Request, res: Response) => {
    const p = editable(req, res); if (!p) return;
    const s = productSettings(p.id);
    saveProductSettings(p.id, { ...s, recipes: s.recipes.filter((x) => x !== req.params.rid) });
    res.json({ settings: productSettings(p.id) });
  });

  const view = (s: Store, p: string) => {
    const r = s.products[p] ?? { versions: [], undone: [] };
    return { tiles: r.versions.at(-1)?.tiles ?? null, versions: r.versions.map((v) => ({ at: v.at, modules: v.tiles.length })).reverse() };
  };
  app.get('/api/v1/products/layouts', (_req: Request, res: Response) => {
    const s = read();
    res.json({ cols: COLS, rows: ROWS, core: CORE, layouts: Object.fromEntries(PRODUCTS.map((p) => [p, view(s, p)])) });
  });

  app.put('/api/v1/products/:id/layout', (req: Request, res: Response) => {
    const p = req.params.id;
    if (!PRODUCTS.includes(p)) return void res.status(404).json({ error: `No product "${p}"` });
    const tiles = req.body?.tiles;
    const bad = layoutProblem(tiles);
    if (bad) return void res.status(400).json({ error: bad });
    const s = read();
    const r = (s.products[p] ??= { versions: [], undone: [] });
    r.versions.push({ at: new Date().toISOString(), tiles: (tiles as Tile[]).map(({ m, x, y, w, h }) => ({ m, x, y, w, h })) });
    writeJsonAtomic(FILE(), s);
    res.json(view(s, p));
  });

  app.post('/api/v1/products/:id/layout/undo', (req: Request, res: Response) => {
    const p = req.params.id;
    if (!PRODUCTS.includes(p)) return void res.status(404).json({ error: `No product "${p}"` });
    const s = read();
    const r = s.products[p];
    const last = r?.versions.pop();
    if (!r || !last) return void res.status(409).json({ error: 'Nothing to undo: this product still has its starting layout.' });
    r.undone.push(last);
    writeJsonAtomic(FILE(), s);
    res.json(view(s, p));
  });
}
