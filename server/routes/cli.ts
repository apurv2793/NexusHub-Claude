import type { Express, Request, Response } from '../http.ts';
import { CLI_TOOLS, type CliTool, getRun, listTools, startRun, stopRun } from '../services/cliTools.ts';
import { answerFile, answerName, closeTerminal, deliverTurn, DOCK_ONLY, launchAhead, toolRunning, getTerminal, keys, openTerminal, NEVER_TYPES, resize, TERM_TOOLS, type TermTool, terminalInfo, terminalsOf, typeInto } from '../services/terminals.ts';
import { qwenUsageFor } from '../services/qwenUsage.ts';
import { isSeat } from '../services/runs.ts';
import { sortTerms, termRow } from '../../shared/projectTerms.ts';
import { chatLocalOnly, workspaceChat, workspaceChats, workspaceProjects } from './workspace.ts';

const LOCAL_ONLY = 'This chat stays on your machines (Manifold): no cloud AI or terminal is used here.';

// Piece 3: the subscription CLIs answer a chat's turns (server/services/cliTools.ts). Spec: "Terminal routes are
// loopback-only: never reachable through the 419c gate or tunnel", so a forwarded or non-loopback call is refused.
const LOOP = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
export function loopbackOnly(req: Request, res: Response): boolean {
  const fwd = req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || req.headers.forwarded;
  if (LOOP.has(req.socket.remoteAddress ?? '') && !fwd) return true;
  res.status(403).json({ error: 'CLI windows work only on this Mac.' });
  return false;
}

/** Project extras step 1: room for a question's attached files (12,000) next to the rest of the prompt. */
const TURN_MAX = 20_000;
export function registerCliRoutes(app: Express) {
  app.get('/api/v1/cli/tools', async (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    res.json({ tools: await listTools(req.query.fresh === '1') });
  });

  app.post('/api/v1/cli/runs', async (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    const { chatId, tool, model, prompt, label, seat } = (req.body ?? {}) as Record<string, unknown>;
    if (seat !== undefined && !isSeat(seat)) return void res.status(400).json({ error: 'A seat is s1…s99 or judge.' });
    if (!CLI_TOOLS.includes(tool as CliTool)) return void res.status(400).json({ error: `The tool is one of ${CLI_TOOLS.join(', ')}. Qwen Code, Antigravity and Kimi are never started by NexusHub.` });
    // Owner, 26 Nov (D-7): Kimi is owner-driven like Qwen. It stays in CLI_TOOLS only so /tools reports it and its models.
    if (tool === 'kimi') return void res.status(400).json({ error: 'Kimi is owner-driven now: open its terminal in the chat; NexusHub types, you press Enter.' });
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > TURN_MAX) return void res.status(400).json({ error: `A prompt of up to ${TURN_MAX} characters is needed.` });
    const chat = typeof chatId === 'string' ? workspaceChat(chatId) : undefined;
    if (!chat) return void res.status(404).json({ error: 'No such chat.' });
    if (chatLocalOnly(chat.id)) return void res.status(403).json({ error: LOCAL_ONLY });
    const info = (await listTools()).find((t) => t.tool === tool);
    if (!info?.installed) return void res.status(409).json({ error: `${tool} is not installed on this Mac.` });
    if (typeof model !== 'string' || !info.models.includes(model)) return void res.status(400).json({ error: `Pick one of ${tool}'s models: ${info.models.join(', ')}.` });
    const r = startRun(tool as CliTool, model, prompt, chat.id, typeof label === 'string' && label ? label : 'turn', isSeat(seat) ? seat : undefined);
    res.status(201).json({ run: r });
  });

  app.get('/api/v1/cli/runs/:id', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    const r = getRun(req.params.id);
    if (!r) return void res.status(404).json({ error: 'No such run (runs are kept until NexusHub restarts).' });
    const { kill: _k, ...out } = r as typeof r & { kill?: unknown };
    res.json({ run: out });
  });

  app.post('/api/v1/cli/runs/:id/stop', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    res.json({ stopped: stopRun(req.params.id) });
  });

  // ---- live terminals (Qwen Code's tile; the owner drives it) ----
  const term = (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return null;
    const t = getTerminal(req.params.id);
    if (!t) res.status(404).json({ error: 'No such terminal (it ends when NexusHub restarts).' });
    return t ?? null;
  };
  app.post('/api/v1/cli/terminals', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    const chat = typeof req.body?.chatId === 'string' ? workspaceChat(req.body.chatId) : undefined;
    if (!chat) return void res.status(404).json({ error: 'No such chat.' });
    if (chatLocalOnly(chat.id)) return void res.status(403).json({ error: LOCAL_ONLY });
    const tool = (req.body?.tool ?? 'qwen') as TermTool;
    if (!TERM_TOOLS.includes(tool)) return void res.status(400).json({ error: `A terminal is for ${TERM_TOOLS.join(' or ')}.` });
    if (tool === 'kimi' && !chat.kimiOn) return void res.status(403).json({ error: 'Kimi is off. Switch it on for this chat when you start it.' });
    const seat = req.body?.seat;
    if (seat !== undefined && !isSeat(seat)) return void res.status(400).json({ error: 'A seat is s1…s99 or judge.' });
    res.status(201).json({ terminal: terminalInfo(openTerminal(chat.id, tool, isSeat(seat) ? seat : null)) });
  });
  // Project extras step 4: the open terminals of a project's chats (a product's own session is not one of them; a
  // chat's dock windows live in the dock, not here).
  app.get('/api/v1/workspace/projects/:id/terminals', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    if (!workspaceProjects().some((p) => p.id === req.params.id)) return void res.status(404).json({ error: 'No such project.' });
    res.json({ terminals: sortTerms(workspaceChats().filter((c) => c.projectId === req.params.id)
      .flatMap((c) => terminalsOf(c.id).filter((t) => !t.ended && t.tool !== 'claude' && t.tool !== 'dock').map((t) => termRow(t, c, toolRunning(t))))) });
  });
  app.get('/api/v1/cli/terminals/:id/stream', (req: Request, res: Response) => {
    const t = term(req, res);
    if (!t) return;
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    const send = (b64: string) => res.write(b64 ? `data: ${b64}\n\n` : 'event: end\ndata: \n\n');
    if (t.buffer) send(Buffer.from(t.buffer, 'latin1').toString('base64'));
    if (t.ended) { send(''); return void res.end(); }
    t.listeners.add(send);
    req.on('close', () => t.listeners.delete(send));
  });
  app.post('/api/v1/cli/terminals/:id/keys', (req: Request, res: Response) => {
    const t = term(req, res);
    if (!t) return;
    if (typeof req.body?.data !== 'string' || req.body.data.length > 10_000) return void res.status(400).json({ error: 'Send { data } (the keys pressed).' });
    keys(t, req.body.data);
    res.json({ ok: true });
  });
  app.post('/api/v1/cli/terminals/:id/type', (req: Request, res: Response) => {
    const t = term(req, res);
    if (!t) return;
    if (typeof req.body?.text !== 'string' || !req.body.text.trim() || req.body.text.length > 9000) return void res.status(400).json({ error: 'Send { text } to type (it is not sent; you press Enter).' });
    if (t.tool === 'claude') return void res.status(403).json({ error: NEVER_TYPES });
    typeInto(t, req.body.text);
    res.json({ ok: true, sent: false });
  });
  // Step 1: one turn for an owner-driven tool (pointer paste; the start command carries the first prompt).
  app.post('/api/v1/cli/terminals/:id/turn', (req: Request, res: Response) => {
    const t = term(req, res);
    if (!t) return;
    const { label, prompt, model } = (req.body ?? {}) as Record<string, unknown>;
    if (typeof label !== 'string' || !label || typeof prompt !== 'string' || !prompt.trim()) return void res.status(400).json({ error: 'Send { label, prompt, model? }.' });
    if (prompt.length > TURN_MAX) return void res.status(400).json({ error: `This prompt is ${prompt.length} characters; at most ${TURN_MAX} go in one turn. Shorten it with ✎ Edit.` });
    try { res.json({ ...deliverTurn(t, label, prompt, typeof model === 'string' ? model : ''), sent: false }); } catch (e) { res.status(400).json({ error: e instanceof Error ? e.message : String(e) }); }
  });
  // A (Run console): start Kimi ahead of its turn (types its start command; you press Enter).
  app.post('/api/v1/cli/terminals/:id/launch', (req: Request, res: Response) => {
    const t = term(req, res);
    if (!t) return;
    try { res.json({ typed: launchAhead(t, typeof req.body?.model === 'string' ? req.body.model : ''), sent: false }); } catch (e) { res.status(400).json({ error: e instanceof Error ? e.message : String(e) }); }
  });
  app.get('/api/v1/cli/terminals/:id/status', (req: Request, res: Response) => {
    const t = term(req, res);
    if (!t) return;
    res.json({ ended: t.ended, toolRunning: toolRunning(t) });
  });
  app.post('/api/v1/cli/terminals/:id/resize', (req: Request, res: Response) => {
    const t = term(req, res);
    if (!t) return;
    const cols = Number(req.body?.cols), rows = Number(req.body?.rows);
    if (!(cols >= 20 && cols <= 400 && rows >= 5 && rows <= 200)) return void res.status(400).json({ error: 'cols 20–400, rows 5–200.' });
    resize(t, Math.round(cols), Math.round(rows));
    res.json({ ok: true });
  });
  app.get('/api/v1/cli/terminals/:id/answer', async (req: Request, res: Response) => {
    const t = term(req, res);
    if (!t) return;
    if (t.tool === 'claude') return void res.status(404).json({ error: "A product's own session has no answer file." });
    if (t.tool === 'dock') return void res.status(404).json({ error: DOCK_ONLY });
    const label = typeof req.query.label === 'string' ? req.query.label : 'turn';
    const text = answerFile(t, label), since = Number(req.query.since);
    // Phase 2: Qwen's own log, matched to this seat's folder and the turn's time window ("attributed by time").
    const usage = text && t.tool === 'qwen' && since > 0 ? await qwenUsageFor(t.folder, since, Date.now()).catch(() => null) : null;
    res.json({ file: answerName(label, t.tool), text, usage });
  });
  app.post('/api/v1/cli/terminals/:id/close', (req: Request, res: Response) => {
    const t = term(req, res);
    if (!t) return;
    closeTerminal(t);
    res.json({ ok: true });
  });
}
