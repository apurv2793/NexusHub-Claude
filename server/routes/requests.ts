import type { Express, Request, Response } from '../http.ts';
import { PRODUCT_LIST, pausedWords, productOf } from '../../shared/products.ts';
import { readPlanner } from '../services/planner.ts';
import { addRequest, decide, noteFor, progressOf, requestOf, requestsOf, sweepSometimes, updateRoute, type ProductRequest, type Route } from '../services/productRequests.ts';
import { isPaused } from '../services/productState.ts';
import { workspaceChats, workspaceProjects } from './workspace.ts';

// Product extras step 8 (§5): the admin side of a product's Requests. The product's own side (its ask address) is
// POST /v1/products/:id/requests in services.ts, with its caller key.
export const BY_WHEN = /^\d{4}-\d{2}-\d{2}$/;
/** What a request says, checked the same way wherever it comes from; a string = the problem. */
export function requestFields(b: Record<string, unknown>): { what: string; byWhen: string | null; from: string | null } | string {
  const what = typeof b.what === 'string' ? b.what.trim() : '', byWhen = b.byWhen ? String(b.byWhen) : null, from = typeof b.from === 'string' && b.from.trim() ? b.from.trim() : null;
  if (!what || what.length > 4000) return 'what (1 to 4000 characters) is required.';
  if (byWhen && (!BY_WHEN.test(byWhen) || Number.isNaN(Date.parse(byWhen)))) return 'byWhen is a date like 2026-12-01.';
  if (from && from.length > 80) return 'from is at most 80 characters.';
  return { what, byWhen, from };
}
const ACTS = ['accept', 'later', 'decline', 'done', 'reopen'] as const;

export function registerRequestRoutes(app: Express) {
  const product = (req: Request, res: Response, write = true) => {
    const p = PRODUCT_LIST.find((x) => x.id === req.params.id);
    if (!p) return void res.status(404).json({ error: `No product "${req.params.id}"` });
    if (write && isPaused(p.id)) return void res.status(409).json({ error: pausedWords(p.name) });
    return p;
  };
  const view = (r: ProductRequest) => ({ ...r, progress: progressOf(r, workspaceChats()), note: r.route?.kind === 'session' ? noteFor(r, productOf(r.product)?.name ?? r.product) : null });

  app.get('/api/v1/products/:id/requests', (req: Request, res: Response) => {
    const p = product(req, res, false); if (!p) return;
    sweepSometimes();
    res.json({ requests: requestsOf(p.id).map(view), projects: workspaceProjects().filter((x) => productOf(x.product)?.id === p.id).map((x) => ({ id: x.id, name: x.name })) });
  });
  app.post('/api/v1/products/:id/requests', (req: Request, res: Response) => {
    const p = product(req, res); if (!p) return;
    const f = requestFields(req.body ?? {});
    if (typeof f === 'string') return void res.status(400).json({ error: f });
    const r = addRequest({ product: p.id, source: 'written', ...f });
    if (typeof r === 'string') return void res.status(429).json({ error: r });
    res.status(201).json({ request: view(r) });
  });
  // The chat started for it, or its note given to the session.
  app.put('/api/v1/products/:id/requests/:rid/route', (req: Request, res: Response) => {
    const p = product(req, res); if (!p) return;
    const r = requestOf(p.id, String(req.params.rid)), chatId = typeof req.body?.chatId === 'string' ? req.body.chatId : null;
    if (!r) return void res.status(404).json({ error: 'No such request.' });
    if (chatId) {
      const c = workspaceChats().find((x) => x.id === chatId);
      if (!c || r.route?.kind !== 'here' || c.projectId !== r.route.projectId) return void res.status(400).json({ error: "That chat is not in the request's project." });
    }
    if (!updateRoute(p.id, r.id, chatId ? { chatId } : { givenAt: new Date().toISOString() })) return void res.status(409).json({ error: 'This request is not on that route.' });
    res.json({ request: view(requestOf(p.id, r.id)!) });
  });
  app.post('/api/v1/products/:id/requests/:rid/:act', (req: Request, res: Response) => {
    const p = product(req, res); if (!p) return;
    const act = ACTS.find((a) => a === req.params.act), b = req.body ?? {};
    if (!act) return void res.status(404).json({ error: 'Accept, later, decline, done or reopen.' });
    let route: Route | undefined;
    if (act === 'accept') {
      if (b.route === 'session') route = { kind: 'session' };
      else if (b.route === 'here') {
        // In a project of the product, so its rules hold (Manifold's stay inside NexusHub, its toolbelt limit, its rules).
        const proj = workspaceProjects().find((x) => x.id === b.projectId && productOf(x.product)?.id === p.id);
        if (!proj) return void res.status(400).json({ error: `Pick one of ${p.name}'s projects to work in.` });
        route = { kind: 'here', projectId: proj.id };
      } else if (b.route === 'planner') {
        if (!readPlanner().jobs.some((j) => j.id === b.jobId && !j.ticket)) return void res.status(400).json({ error: 'Make the planner job first.' });
        route = { kind: 'planner', jobId: String(b.jobId) };
      } else return void res.status(400).json({ error: 'Where does the work go: here, session or planner?' });
    }
    const r = decide(p.id, String(req.params.rid), act, route);
    if (typeof r === 'string') return void res.status(r.startsWith('No such') ? 404 : 409).json({ error: r });
    res.json({ request: view(r) });
  });
}
