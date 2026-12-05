import type { Express, Request, Response } from '../http.ts';
import { dockCols } from '../../shared/dock.ts';
import { cards, closeChat, DockError, deskView, dockInfo, enqueue, lastAnswer, openWindow, restartWindow, saveCards, startDock } from '../services/dock.ts';
import { knowledgeFor, KnowledgeError, type Sees } from '../services/knowledge.ts';
import { terminalInfo } from '../services/terminals.ts';
import { workspaceProjects } from './workspace.ts';
import { loopbackOnly } from './cli.ts';

// Chat redesign: the dock (one window per AI per chat). Loopback only, like every terminal route.
const INPUT_MAX = 60_000;
const fail = (res: Response, e: unknown) => res.status(e instanceof DockError || e instanceof KnowledgeError ? e.status : 400).json({ error: e instanceof Error ? e.message : String(e) });

export function registerDockRoutes(app: Express) {
  startDock();
  app.get('/api/v1/dock', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    res.json({ providers: cards(), windows: dockInfo(), cols: dockCols(cards().length) });
  });
  app.put('/api/v1/dock/providers', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    const e = saveCards(req.body?.providers);
    if (e) return void res.status(400).json({ error: e });
    res.json({ providers: cards() });
  });
  app.post('/api/v1/dock/:id/:chat/open', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    try { res.json({ terminal: terminalInfo(openWindow(req.params.id, req.params.chat)) }); } catch (e) { fail(res, e); }
  });
  app.post('/api/v1/dock/:id/turns', async (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    const { owner, label, input, kimiOn, sees } = (req.body ?? {}) as Record<string, unknown>;
    if (typeof owner !== 'string' || typeof label !== 'string' || typeof input !== 'string' || !input.trim() || input.length > INPUT_MAX) return void res.status(400).json({ error: `Send { owner, label, input } (input up to ${INPUT_MAX} characters).` });
    // Owner rule: Kimi is off except when switched on for the chat.
    if (req.params.id === 'kimi' && kimiOn !== true) return void res.status(403).json({ error: 'Kimi is off. Switch it on for this chat first.' });
    // sees adds code / a project map.
    if (sees !== undefined && (!sees || typeof sees !== 'object' || typeof (sees as Sees).project !== 'string')) return void res.status(400).json({ error: 'sees is { project, code?, map? }.' });
    try {
      const x = sees as Sees | undefined;
      const extras = x ? await knowledgeFor(workspaceProjects().find((p) => p.id === x.project), x) : [];
      res.status(201).json({ job: enqueue(req.params.id, { owner, label, input, extras }) });
    } catch (e) { fail(res, e); }
  });
  // The window's ⋯ menu: copy last answer, show desk, restart keeping memory.
  app.get('/api/v1/dock/:id/:chat/last', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    try {
      const t = lastAnswer(req.params.id, req.params.chat);
      if (t === null) return void res.status(404).json({ error: 'No answer filed yet.' });
      res.json({ text: t });
    } catch (e) { fail(res, e); }
  });
  app.get('/api/v1/dock/:id/:chat/desk', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    try { res.json(deskView(req.params.id, req.params.chat)); } catch (e) { fail(res, e); }
  });
  app.post('/api/v1/dock/:id/:chat/restart', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    try { res.json({ terminal: terminalInfo(restartWindow(req.params.id, req.params.chat)) }); } catch (e) { fail(res, e); }
  });
  // Close chat: its windows end. Trash does this too.
  app.post('/api/v1/dock/chats/:chat/close', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    res.json({ closed: closeChat(req.params.chat) });
  });
}
