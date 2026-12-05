import type { Express, Request, Response } from '../http.ts';
import { dockCols, MEMORIES, type Memory } from '../../shared/dock.ts';
import { cards, DockError, deskView, dockInfo, enqueue, front, lastAnswer, openDesk, restartDesk, saveCards, startDock } from '../services/dock.ts';
import { knowledgeFor, KnowledgeError, type Sees } from '../services/knowledge.ts';
import { terminalInfo } from '../services/terminals.ts';
import { workspaceProjects } from './workspace.ts';
import { loopbackOnly } from './cli.ts';

// Chat redesign phase 1: the dock (one terminal per provider). Loopback only, like every terminal route.
const INPUT_MAX = 60_000;
const fail = (res: Response, e: unknown) => res.status(e instanceof DockError || e instanceof KnowledgeError ? e.status : 400).json({ error: e instanceof Error ? e.message : String(e) });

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
  app.post('/api/v1/dock/:id/turns', async (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    const { owner, label, input, kimiOn, memory, sees } = (req.body ?? {}) as Record<string, unknown>;
    if (typeof owner !== 'string' || typeof label !== 'string' || typeof input !== 'string' || !input.trim() || input.length > INPUT_MAX) return void res.status(400).json({ error: `Send { owner, label, input } (input up to ${INPUT_MAX} characters).` });
    // Owner rule: Kimi is off except when switched on for the chat.
    if (req.params.id === 'kimi' && kimiOn !== true) return void res.status(403).json({ error: 'Kimi is off. Switch it on for this chat first.' });
    // Phase 2: memory overrides the card for this turn only (the memory bench); sees adds code / a project map.
    if (memory !== undefined && !MEMORIES.includes(memory as Memory)) return void res.status(400).json({ error: 'memory is note, resume or both.' });
    if (sees !== undefined && (!sees || typeof sees !== 'object' || typeof (sees as Sees).project !== 'string')) return void res.status(400).json({ error: 'sees is { project, code?, map? }.' });
    try {
      const x = sees as Sees | undefined;
      const extras = x ? await knowledgeFor(workspaceProjects().find((p) => p.id === x.project), x) : [];
      res.status(201).json({ job: enqueue(req.params.id, { owner, label, input, memory: memory as Memory | undefined, extras }) });
    } catch (e) { fail(res, e); }
  });
  // Phase 4 (pane ⋯ menu): copy last answer, show desk, restart keeping memory.
  app.get('/api/v1/dock/:id/last', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    const t = lastAnswer(req.params.id);
    if (t === null) return void res.status(404).json({ error: 'No answer filed yet.' });
    res.json({ text: t });
  });
  app.get('/api/v1/dock/:id/desk', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    try { res.json(deskView(req.params.id)); } catch (e) { fail(res, e); }
  });
  app.post('/api/v1/dock/:id/restart', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    try { res.json({ terminal: terminalInfo(restartDesk(req.params.id)) }); } catch (e) { fail(res, e); }
  });
  app.post('/api/v1/dock/:id/front', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    res.json({ moved: typeof req.body?.jobId === 'string' && front(req.params.id, req.body.jobId) });
  });
}
