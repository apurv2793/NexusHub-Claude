import type { Express, Request, Response } from '../http.ts';
import { PRODUCT_LIST, pausedWords } from '../../shared/products.ts';
import { state } from '../state.ts';
import { addProduct, addUse, checkProduct, checkUse, customProducts, dropProduct, KEEP_DAYS, modelChanged, modelChoices, USES_MAX } from '../services/customProducts.ts';
import { productFor, recordDecision, timings } from '../services/productHistory.ts';
import { productFolder } from '../services/productSession.ts';
import { requestsOf } from '../services/productRequests.ts';
import { dropProductSettings, productSettings, recipeOwner, saveProductSettings } from '../services/productSettings.ts';
import { isPaused } from '../services/productState.ts';
import { liveSession } from '../services/productSession.ts';
import { CORE, MODULES, packLayout } from '../../shared/productGrid.ts';
import { dropLayout, firstLayout, layoutProblem } from './products.ts';
import { loopbackOnly } from './cli.ts';
import { formalizeProblem, setProjectProduct, workspaceChats, workspaceProjects } from './workspace.ts';

// Product extras step 10 (owner-approved design 29 Nov, §6): making a product in five steps, or formalizing a project into
// one. Everything is checked before anything is written; undo for 10 minutes, while nothing has used it.
const UNDO_MS = 10 * 60_000, ADDON_ID = /^ad-[a-z0-9]{8}$/;
const strings = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))] : []);
/** Why its making can't be undone any more, or null. */
function undoProblem(id: string): string | null {
  const p = customProducts().find((x) => x.id === id);
  if (!p) return 'Only a product made in NexusHub can be undone.';
  const since = Date.parse(p.createdAt);
  if (Date.now() - since >= UNDO_MS) return 'It was made more than 10 minutes ago.';
  if (timings(since).some((t) => productFor(t.service) === id) || state.serviceCalls.some((c) => productFor(c.service) === id)) return 'It has answered calls already.';
  if (workspaceProjects().some((x) => x.product === p.name && x.id !== p.fromProject)) return 'It has another project now: move that out first.';
  if (requestsOf(id).length) return 'It has requests already.';
  if (modelChanged(p)) return 'The model of one of its use cases was changed.';
  if (liveSession(id)) return 'Its session is open: end it first.';
  if (Object.keys(productSettings(id).answers ?? {}).length) return 'A recipe answers one of its use cases.';
  return null;
}

export function registerNewProductRoutes(app: Express) {
  // What the wizard offers, and for Formalize what the project brings.
  app.get('/api/v1/products/new/options', (req: Request, res: Response) => {
    const p = typeof req.query.project === 'string' ? workspaceProjects().find((x) => x.id === req.query.project) : undefined, models = modelChoices();
    const free = state.templates.filter((t) => !t.recipe?.retiredAt && t.recipe && !recipeOwner(t.id)).map((t) => ({ id: t.id, title: t.title }));
    const chats = p ? workspaceChats().filter((c) => c.projectId === p.id) : [];
    const local = p?.team.map((s) => s.key).find((k) => k.startsWith('local:') && models.some((m) => `local:${m.provider}/${m.model}` === k));
    res.json({ models, keepDays: KEEP_DAYS, usesMax: USES_MAX, core: CORE, modules: MODULES.filter((m) => !CORE.includes(m)), recipes: free,
      project: p ? { id: p.id, name: p.name, goal: p.goal, chats: chats.length, inside: p.product ?? null, staysInside: !!p.staysInside, folder: p.folder, rules: p.rules, toolbelt: p.toolbelt, toolbeltItems: p.toolbeltItems ?? [],
        model: local ? models.find((m) => `local:${m.provider}/${m.model}` === local) : null, recipes: [...new Set(chats.flatMap((c) => (c.recipe ? [c.recipe.id] : [])))].filter((id) => free.some((r) => r.id === id)) } : null });
  });

  app.post('/api/v1/products', (req: Request, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>, bad = (error: string, code = 400) => void res.status(code).json({ error });
    const d = checkProduct(b);
    if (typeof d === 'string') return bad(d);
    if (b.folder && !loopbackOnly(req, res)) return; // a folder is of this Mac
    const f = b.folder ? productFolder(b.folder) : null;
    if (typeof f === 'string') return bad(f);
    const toolbelt = b.toolbelt === 'pick' ? 'pick' : 'all', items = strings(b.toolbeltItems), recipes = strings(b.recipes), tiles = packLayout(strings(b.modules));
    if (items.length > 50 || !items.every((x) => ADDON_ID.test(x))) return bad('Add-ons are given by their ids.');
    for (const r of recipes) { if (!state.templates.some((t) => t.id === r && !t.recipe?.retiredAt)) return bad('No such recipe.', 404); if (recipeOwner(r)) return bad('A picked recipe belongs to another product: unlink it there first.', 409); }
    const layout = layoutProblem(tiles); if (layout) return bad(layout);
    const from = typeof b.fromProject === 'string' && b.fromProject ? b.fromProject : null, no = from ? formalizeProblem(from, d.name, d.locked) : null;
    if (no) return bad(no, 409);
    if (b.confirm !== true) return bad('Confirm the product.');
    const p = addProduct(d, from);
    try {
      saveProductSettings(p.id, { ...productSettings(p.id), toolbelt, toolbeltItems: items, recipes, ...(f ? { folder: f.folder } : {}) });
      firstLayout(p.id, tiles);
      if (from) setProjectProduct(from, p.name);
    } catch (e) { // never half a product
      if (from) setProjectProduct(from, null);
      dropLayout(p.id); dropProductSettings(p.id); dropProduct(p.id);
      return bad(`The product could not be made: ${e instanceof Error ? e.message : String(e)}`, 500);
    }
    recordDecision(p.id, `Product made: ${p.useCases.length} use case${p.useCases.length === 1 ? '' : 's'}${p.locked ? ', stays inside NexusHub' : ''}${from ? `, from project ${workspaceProjects().find((x) => x.id === from)?.name ?? from}` : ''}`);
    res.status(201).json({ product: p, undoUntil: new Date(Date.parse(p.createdAt) + UNDO_MS).toISOString() });
  });
  app.get('/api/v1/products/:id/undo-create', (req: Request, res: Response) => {
    const p = customProducts().find((x) => x.id === req.params.id);
    if (!p) return void res.json({ until: null, why: null });
    res.json({ until: Date.now() - Date.parse(p.createdAt) < UNDO_MS ? new Date(Date.parse(p.createdAt) + UNDO_MS).toISOString() : null, why: undoProblem(p.id) });
  });
  app.post('/api/v1/products/:id/undo-create', (req: Request, res: Response) => {
    const id = String(req.params.id), p = customProducts().find((x) => x.id === id), why = undoProblem(id);
    if (!p) return void res.status(404).json({ error: why });
    if (why) return void res.status(409).json({ error: `It can't be undone any more. ${why}` });
    const mine = state.serviceKeys.filter((k) => productFor(k.service) === id);
    if (mine.length && req.body?.confirm !== true) return void res.status(409).json({ error: `Its ${mine.length} key${mine.length === 1 ? '' : 's'} would stop working. Confirm the undo.` });
    for (const k of mine) state.serviceKeys.splice(state.serviceKeys.indexOf(k), 1);
    if (p.fromProject) setProjectProduct(p.fromProject, null);
    dropLayout(id); dropProductSettings(id); dropProduct(id);
    res.json({ undone: id, keysRevoked: mine.length, note: 'A copy is in the Trash.' });
  });
  // A made product can get more use cases later.
  app.post('/api/v1/products/:id/usecases', (req: Request, res: Response) => {
    const p = customProducts().find((x) => x.id === req.params.id), listed = PRODUCT_LIST.find((x) => x.id === req.params.id);
    if (!p) return void res.status(listed ? 409 : 404).json({ error: listed ? `${listed.name} is built in: its use cases are in the registry.` : `No product "${req.params.id}"` });
    if (isPaused(p.id)) return void res.status(409).json({ error: pausedWords(p.name) });
    if (p.useCases.length >= USES_MAX) return void res.status(409).json({ error: `At most ${USES_MAX} use cases.` });
    const u = checkUse(p.id, (req.body ?? {}) as Record<string, unknown>, p.useCases);
    if (typeof u === 'string') return void res.status(400).json({ error: u });
    addUse(p.id, u);
    recordDecision(p.id, `Use case added: ${u.key}`);
    res.status(201).json({ useCase: u });
  });
}
