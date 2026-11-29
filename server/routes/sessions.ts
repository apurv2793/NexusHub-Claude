import fs from 'node:fs';
import type { Express, Request, Response } from '../http.ts';
import { PRODUCT_LIST, pausedWords, productOf } from '../../shared/products.ts';
import { binOf } from '../services/cliTools.ts';
import { recordDecision } from '../services/productHistory.ts';
import { noteFor, notesFor } from '../services/productRequests.ts';
import { liveSession, openSession, productFolder, startCommand } from '../services/productSession.ts';
import { productSettings, saveProductSettings } from '../services/productSettings.ts';
import { isPaused } from '../services/productState.ts';
import { terminalInfo } from '../services/terminals.ts';
import { loopbackOnly } from './cli.ts';
import { workspaceProjects } from './workspace.ts';

// Product extras step 9 (§5 T3): open the product's own session, on this Mac only. Its keys, screen and size use the
// terminal routes in cli.ts; those that type for the owner refuse it.
export function registerSessionRoutes(app: Express) {
  const product = (req: Request, res: Response, write: boolean) => {
    if (!loopbackOnly(req, res)) return;
    const p = PRODUCT_LIST.find((x) => x.id === req.params.id);
    if (!p) return void res.status(404).json({ error: `No product "${req.params.id}"` });
    if (write && isPaused(p.id)) return void res.status(409).json({ error: pausedWords(p.name) });
    return p;
  };
  app.get('/api/v1/products/:id/session', (req: Request, res: Response) => {
    const p = product(req, res, false); if (!p) return;
    const folder = productSettings(p.id).folder ?? null, live = liveSession(p.id);
    res.json({ folder, command: folder ? startCommand(folder) : null, installed: fs.existsSync(binOf('claude')), session: live ? { ...terminalInfo(live), folder: live.folder } : null,
      suggestions: [...new Set(workspaceProjects().filter((x) => productOf(x.product)?.id === p.id && x.folder).map((x) => x.folder))].filter((f) => typeof productFolder(f) !== 'string').slice(0, 5),
      notes: notesFor(p.id).map((r) => ({ id: r.id, what: r.what, note: noteFor(r, p.name), given: r.route?.kind === 'session' ? r.route.givenAt ?? null : null })) });
  });
  app.put('/api/v1/products/:id/folder', (req: Request, res: Response) => {
    const p = product(req, res, true); if (!p) return;
    const f = productFolder(req.body?.folder);
    if (typeof f === 'string') return void res.status(400).json({ error: f });
    saveProductSettings(p.id, { ...productSettings(p.id), folder: f.folder });
    recordDecision(p.id, `Product folder: ${f.folder}`);
    res.json({ folder: f.folder, command: startCommand(f.folder) });
  });
  app.post('/api/v1/products/:id/session', (req: Request, res: Response) => {
    const p = product(req, res, true); if (!p) return;
    const set = productSettings(p.id).folder;
    if (!set) return void res.status(409).json({ error: `Set ${p.name}'s folder first.` });
    const f = productFolder(set); // again: it may have been moved or replaced since it was set
    if (typeof f === 'string' || f.folder !== set) return void res.status(409).json({ error: `${p.name}'s folder changed on disk (${typeof f === 'string' ? f : 'it now points elsewhere'}). Set it again.` });
    if (!fs.existsSync(binOf('claude'))) return void res.status(409).json({ error: 'Claude Code is not installed on this Mac.' });
    res.status(201).json({ session: terminalInfo(openSession(p.id, f.folder)) });
  });
}
