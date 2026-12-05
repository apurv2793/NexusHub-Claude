import type { Express, Request, Response } from '../http.ts';
import { dockCols } from '../../shared/dock.ts';
import { cards, DockError, dockInfo, enqueue, front, openDesk, saveCards, startDock } from '../services/dock.ts';
import { terminalInfo } from '../services/terminals.ts';
import { loopbackOnly } from './cli.ts';

// Chat redesign phase 1: the dock (one terminal per provider). Loopback only, like every terminal route.
const INPUT_MAX = 60_000;
const fail = (res: Response, e: unknown) => res.status(e instanceof DockError ? e.status : 400).json({ error: e instanceof Error ? e.message : String(e) });

export function registerDockRoutes(app: Express) {
  startDock();
  app.get('/api/v1/dock', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    res.json({ providers: dockInfo(), cols: dockCols(cards().length) });
  });
  app.put('/api/v1/dock/providers', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    const e = saveCards(req.body?.providers);
    if (e) return void res.status(400).json({ error: e });
    res.json({ providers: cards() });
  });
  app.post('/api/v1/dock/:id/open', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    try { res.json({ terminal: terminalInfo(openDesk(req.params.id)) }); } catch (e) { fail(res, e); }
  });
  app.post('/api/v1/dock/:id/turns', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    const { owner, label, input, kimiOn } = (req.body ?? {}) as Record<string, unknown>;
    if (typeof owner !== 'string' || typeof label !== 'string' || typeof input !== 'string' || !input.trim() || input.length > INPUT_MAX) return void res.status(400).json({ error: `Send { owner, label, input } (input up to ${INPUT_MAX} characters).` });
    // Owner rule: Kimi is off except when switched on for the chat.
    if (req.params.id === 'kimi' && kimiOn !== true) return void res.status(403).json({ error: 'Kimi is off. Switch it on for this chat first.' });
    try { res.status(201).json({ job: enqueue(req.params.id, { owner, label, input }) }); } catch (e) { fail(res, e); }
  });
  app.post('/api/v1/dock/:id/front', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    res.json({ moved: typeof req.body?.jobId === 'string' && front(req.params.id, req.body.jobId) });
  });
}
