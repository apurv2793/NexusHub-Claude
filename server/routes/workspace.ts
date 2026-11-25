import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from '../http.ts';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';
import { uid } from '../util.ts';
import { TASKS_DIR } from '../services/cliTools.ts';
import { migrateChat, RunError, runFiles, writeRun } from '../services/runs.ts';
import { kick, startPickup, stopTurn } from '../services/runner.ts';

// Studio v2 › Workspace (spec: Workspace structure, Side rail, New chat, Moving, Existing chat/project; 19 Nov).
// Stores chats, projects and their answers in one JSON file. It never calls a model: the screen asks local models
// through POST /api/v1/models/try and saves what came back here; cloud answers are pasted back by the owner.
// Moves never delete anything and can be undone for 10 minutes. YUGA models are refused; Kimi only when the owner
// switches it on for that chat (owner, 23 Nov: "on when required for the debate or any mandate").
const MODES = ['single', 'duel', 'debate', 'all', 'recipe'] as const;
const STATES = ['pending', 'paste', 'running', 'done', 'error'] as const;
const CONTEXTS = ['full', 'summary', 'none'] as const;
type ContextMode = (typeof CONTEXTS)[number];
type Mode = (typeof MODES)[number];
type Answer = { seat?: string; role: string; round: number; key: string; label: string; kind: 'cloud' | 'local'; state: (typeof STATES)[number]; prompt: string | null; text: string | null; by: 'model' | 'pasted' | null; ms: number | null; machine: string | null; error: string | null; kept: boolean; tokens?: number | null; tokensIn?: number | null; tokenSource?: 'measured' | 'attributed' | null; runId?: string | null; sentAt?: string | null; approved?: boolean; queuedAt?: string | null; summary?: { text: string; by: string; at: string } | null };
type Entry = { q: string; at: string; answers: Answer[] };
type Slot = { role: string; key: string; label: string; kind: 'cloud' | 'local'; model?: string };
type Chat = { id: string; title: string; mode: Mode; kimiOn?: boolean; autoSend?: boolean; started?: boolean; context?: ContextMode; slots: Slot[]; rounds: number; judge: Slot | null; projectId: string | null; movedAt: string | null; createdAt: string; updatedAt: string; entries: Entry[] };
type Project = { id: string; name: string; goal: string; done: string; deadline: string; team: Slot[]; runType: Mode; machines: string[]; toolbelt: 'all' | 'pick'; folder: string; rules: string[]; product: string | null; movedAt: string | null; createdAt: string; updatedAt: string };
type Undo = { at: string; label: string; chatId: string | null; prevProjectId: string | null; projectId: string | null; prevProduct: string | null; createdProjectId: string | null };
type Store = { chats: Chat[]; projects: Project[]; undo: Undo | null };

const FILE = () => process.env.NEXUSHUB_WORKSPACE_FILE || path.join(ROOT_DIR, 'data', 'workspace.json');
const read = (): Store => { try { return { undo: null, ...JSON.parse(fs.readFileSync(FILE(), 'utf8')) } as Store; } catch { return { chats: [], projects: [], undo: null }; } };
/** Save the store, then mirror the changed chats into their run folders (phase 1). A mirror error never loses the save. */
const save = (s: Store, ...touched: Chat[]) => {
  writeJsonAtomic(FILE(), s);
  for (const c of touched) { mirror(s, c); chatEvents.emit(`chat:${c.id}`, c); }
};
/** Phase 3c: every saved chat change, pushed to pages that have the chat open (GET /chats/:id/stream). */
const chatEvents = new EventEmitter();
chatEvents.setMaxListeners(0);
const now = () => new Date().toISOString();
const UNDO_MS = 10 * 60_000;

class Bad extends Error { constructor(msg: string, public status = 400) { super(msg); } }
const str = (v: unknown, what: string, max: number, required = true): string => {
  if (v === undefined || v === null || v === '') { if (required) throw new Bad(`${what} is needed.`); return ''; }
  if (typeof v !== 'string' || v.length > max) throw new Bad(`${what} must be text of at most ${max} characters.`);
  return v.trim();
};
const forbidden = (s: string) => /yuga|koinon/i.test(s);
function slot(v: unknown, kimiOn = false): Slot {
  const o = (v ?? {}) as Record<string, unknown>;
  const key = str(o.key, 'An AI', 200), label = str(o.label, 'An AI name', 80), role = str(o.role, 'A role', 30, false) || 'AI';
  if (forbidden(key) || forbidden(label)) throw new Bad('YUGA models are never offered.');
  if (key === 'cloud:kimi' && !kimiOn) throw new Bad('Kimi is off. Switch it on for this chat to use it.');
  if (o.kind !== 'cloud' && o.kind !== 'local') throw new Bad('An AI is cloud or local.');
  if (o.kind === 'local' && !/^local:[^/]+\/.+/.test(key)) throw new Bad('A local AI key is local:<provider>/<model>.');
  const model = str(o.model, 'A model', 80, false);
  if (model && !/^[\w.:/-]+$/.test(model)) throw new Bad('A model name is letters, digits and . : / - only.');
  return { role, key, label, kind: o.kind, ...(model ? { model } : {}) };
}
const slots = (v: unknown, min: number, max: number, kimiOn = false) => {
  if (!Array.isArray(v) || v.length < min || v.length > max) throw new Bad(max === Infinity ? `Pick at least ${min} AIs.` : `Pick ${min}–${max} AIs.`);
  return v.map((x) => slot(x, kimiOn));
};
const mode = (v: unknown): Mode => { if (!MODES.includes(v as Mode)) throw new Bad(`The run type is one of ${MODES.join(', ')}.`); return v as Mode; };
const product = (v: unknown) => { const p = str(v, 'A product', 40); if (forbidden(p)) throw new Bad('YUGA is never shown or used.'); return p; };
function findChat(s: Store, id: string) { const c = s.chats.find((x) => x.id === id); if (!c) throw new Bad('No such chat.', 404); return c; }
function findProject(s: Store, id: string) { const p = s.projects.find((x) => x.id === id); if (!p) throw new Bad('No such project.', 404); return p; }
const firstRunning = (c: Chat) => { for (const [n, e] of c.entries.entries()) { const i = e.answers.findIndex((x) => x.state === 'running'); if (i >= 0) return `${n}:${i}`; } return null; };
const summary = (c: Chat) => ({ ...c, entries: undefined, running: firstRunning(c), asked: c.entries.length, waiting: c.entries.flatMap((e) => e.answers).filter((a) => a.state === 'paste' && a.prompt).length, kept: c.entries.flatMap((e) => e.answers).filter((a) => a.kept).length });
const listing = (s: Store) => ({ chats: s.chats.map(summary).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), projects: [...s.projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), undo: s.undo && Date.now() - Date.parse(s.undo.at) < UNDO_MS ? { at: s.undo.at, label: s.undo.label } : null });
function newProject(s: Store, b: Record<string, unknown>, from?: Chat): Project {
  const p: Project = {
    id: uid('proj'), name: str(b.name, 'A project name', 80), goal: str(b.goal, 'A goal', 400, !from), done: str(b.done, '"Done looks like"', 400, false), deadline: str(b.deadline, 'The deadline', 40, false),
    team: from ? from.slots : slots(b.team ?? [], 0, 8), runType: from ? from.mode : b.runType === undefined ? 'single' : mode(b.runType),
    machines: Array.isArray(b.machines) ? b.machines.filter((m): m is string => m === 'Mac' || m === '419c') : [], toolbelt: b.toolbelt === 'pick' ? 'pick' : 'all',
    folder: str(b.folder, 'A folder', 300, !from), rules: Array.isArray(b.rules) ? b.rules.slice(0, 20).map((r) => str(r, 'A rule', 300)).filter(Boolean) : [],
    product: b.product ? product(b.product) : null, movedAt: null, createdAt: now(), updatedAt: now(),
  };
  s.projects.unshift(p);
  return p;
}

/** One chat as stored (the CLI routes check its Kimi switch). */
export const workspaceChat = (id: string): Chat | undefined => read().chats.find((c) => c.id === id);

// Privacy tier (owner rule: Manifold data never leaves the owner's machines; step 0, 24 Nov). A chat is "stays on
// your machines" when its project sits in a product on this list. No override: the rule is the owner's.
export const LOCAL_ONLY_PRODUCTS = ['Manifold'];
const localOnlyProject = (p: Project | undefined | null) => !!p?.product && LOCAL_ONLY_PRODUCTS.includes(p.product);
const mirror = (s: Store, c: Chat) => {
  try { const p = s.projects.find((x) => x.id === c.projectId) ?? null; writeRun(c, p, localOnlyProject(p)); } catch (e) { console.error('[runs]', e); }
};
const cloudIn = (slots: Slot[], judge?: Slot | null) => [...slots, ...(judge ? [judge] : [])].some((x) => x.kind === 'cloud');
const STAYS = 'stays on your machines (Manifold), so cloud AIs are never used here';
/** True when this chat must never reach a cloud AI. */
export function chatLocalOnly(id: string): boolean {
  const s = read(), c = s.chats.find((x) => x.id === id);
  return !!c && localOnlyProject(s.projects.find((p) => p.id === c.projectId));
}

// ---- phase 3a: the server runner changes chats only through these (read, change, save in one tick) ----
/** A chat and its project, read fresh. */
export function runnerChat(id: string): { chat: Chat; project: Project | null } | null {
  const s = read(), c = s.chats.find((x) => x.id === id);
  return c ? { chat: c, project: s.projects.find((p) => p.id === c.projectId) ?? null } : null;
}
/** Change one answer and save, unless `when` says the answer has moved on (e.g. a Stop came first). */
export function patchAnswer(id: string, n: number, i: number, patch: Partial<Answer>, when?: (a: Answer) => boolean): Chat | null {
  const s = read(), c = s.chats.find((x) => x.id === id), a = c?.entries[n]?.answers[i];
  if (!c || !a || (when && !when(a))) return null;
  Object.assign(a, patch);
  c.updatedAt = now();
  save(s, c);
  return c;
}
/** Owner-driven turns typed and waiting for their answer file. */
export function sentAnswers(): Array<{ chatId: string; n: number; i: number }> {
  return read().chats.flatMap((c) => c.entries.flatMap((e, n) => e.answers.flatMap((a, i) => (a.state === 'paste' && a.sentAt ? [{ chatId: c.id, n, i }] : []))));
}

export function registerWorkspaceRoutes(app: Express) {
  // Phase 1: older chats get their run folder once; answers without a seat get one (by slot order).
  try {
    const s0 = read();
    let changed = false;
    for (const c of s0.chats) {
      c.entries.forEach((e) => e.answers.forEach((a) => {
        if (a.seat) return;
        const i = c.slots.findIndex((x) => x.key === a.key && x.role === a.role), j = i >= 0 ? i : c.slots.findIndex((x) => x.key === a.key);
        a.seat = a.role === 'Judge' && c.judge?.key === a.key ? 'judge' : j >= 0 ? `s${j + 1}` : 'judge';
        changed = true;
      }));
      const p = s0.projects.find((x) => x.id === c.projectId) ?? null;
      migrateChat(c, p, localOnlyProject(p), TASKS_DIR());
    }
    // Phase 3a: a turn the server was running when it stopped is never re-run by itself (EC-6).
    for (const c of s0.chats) for (const e of c.entries) for (const a of e.answers) {
      if (a.state === 'pending' && a.queuedAt) {
        Object.assign(a, { state: 'error', queuedAt: null, error: "Interrupted by a NexusHub restart while it was waiting in the machine's line. ↻ Redo queues it again." });
        changed = true;
      }
      // Phase 3c: the owner's terminal ended with the restart; the answer file may still arrive (kept watching).
      if (a.state === 'paste' && a.sentAt) {
        const tool = ({ 'cloud:alibaba': 'Qwen Code', 'cloud:gemini': 'Antigravity', 'cloud:kimi': 'Kimi Code' } as Record<string, string>)[a.key] ?? 'The tool';
        a.error = `${tool}'s terminal ended in a NexusHub restart. ⤓ Type it in starts it again.`;
        changed = true;
      }
      if (a.state !== 'running') continue;
      Object.assign(a, { state: 'error', runId: null, error: 'Interrupted by a NexusHub restart. ↻ Redo runs it again (a cloud turn uses quota again).' });
      changed = true;
    }
    if (changed) writeJsonAtomic(FILE(), s0);
  } catch (e) { console.error('[runs] migration', e); }
  startPickup();
  const route = (fn: (req: Request, s: Store) => unknown, status = 200) => (req: Request, res: Response) => {
    try {
      const s = read(), out = fn(req, s);
      res.status(status).json(out);
    } catch (e) {
      if (e instanceof Bad) return void res.status(e.status).json({ error: e.message });
      console.error('[workspace]', e);
      res.status(500).json({ error: 'Internal server error' });
    }
  };

  app.get('/api/v1/workspace', route((_req, s) => listing(s)));

  app.post('/api/v1/workspace/chats', route((req, s) => {
    const b = (req.body ?? {}) as Record<string, unknown>, m = mode(b.mode);
    // Debate: up to 4 speakers (owner, 23 Nov; the spec said 2–3).
    const lim = { single: [1, 1], duel: [2, 2], debate: [2, 4], all: [3, Infinity] /* owner, 26 Nov (D-8): any number of AIs */, recipe: [2, 4] }[m], kimiOn = b.kimiOn === true;
    const proj = b.projectId ? findProject(s, String(b.projectId)) : null, projectId = proj?.id ?? null;
    const c: Chat = { id: uid('chat'), title: str(b.title, 'A title', 120), mode: m, ...(kimiOn ? { kimiOn } : {}), autoSend: b.autoSend === true, ...(CONTEXTS.includes(b.context as ContextMode) && b.context !== 'full' ? { context: b.context as ContextMode } : {}), slots: slots(b.slots, lim[0], lim[1], kimiOn), rounds: m === 'debate' ? Math.min(5, Math.max(1, Number(b.rounds) || 3)) : 1,
      judge: m === 'debate' && b.judge ? slot(b.judge, kimiOn) : null, projectId, movedAt: null, createdAt: now(), updatedAt: now(), entries: [] };
    if (localOnlyProject(proj) && cloudIn(c.slots, c.judge)) throw new Bad(`This project ${STAYS}. Pick local models only.`);
    s.chats.unshift(c);
    save(s, c);
    return { chat: c };
  }, 201));

  app.get('/api/v1/workspace/chats/:id', route((req, s) => ({ chat: findChat(s, req.params.id) })));

  // Phase 3a: the server runs the turns. These only mark what the owner decided and wake the runner.
  const entryNo = (c: Chat, v: unknown) => { const n = Number(v); if (!Number.isInteger(n) || !c.entries[n]) throw new Bad('No such question.', 404); return n; };
  const answerOf = (c: Chat, n: unknown, i: unknown) => { const a = c.entries[Number(n)]?.answers[Number(i)]; if (!a) throw new Bad('No such answer.', 404); return a; };
  app.post('/api/v1/workspace/chats/:id/run', route((req, s) => {
    const c = findChat(s, req.params.id), n = entryNo(c, req.body?.n);
    kick(c.id, n);
    return { chat: runnerChat(c.id)?.chat ?? c }; // what the runner already did (e.g. built a prompt)
  }));
  app.post('/api/v1/workspace/chats/:id/start', route((req, s) => {
    const c = findChat(s, req.params.id), n = entryNo(c, req.body?.n);
    c.started = true; c.updatedAt = now();
    save(s, c);
    kick(c.id, n);
    return { chat: runnerChat(c.id)?.chat ?? c }; // what the runner already did (e.g. built a prompt)
  }));
  app.post('/api/v1/workspace/chats/:id/entries/:n/answers/:a/send', route((req, s) => {
    const c = findChat(s, req.params.id), a = answerOf(c, req.params.n, req.params.a);
    a.approved = true; c.updatedAt = now();
    save(s, c);
    kick(c.id, Number(req.params.n));
    return { chat: runnerChat(c.id)?.chat ?? c };
  }));
  app.post('/api/v1/workspace/chats/:id/entries/:n/answers/:a/stop', route((req, s) => {
    const c = findChat(s, req.params.id), a = answerOf(c, req.params.n, req.params.a);
    if (a.state === 'running') { stopTurn(c.id, Number(req.params.n), Number(req.params.a)); Object.assign(a, { state: 'error', error: 'stopped by you', runId: null }); }
    else if (a.state === 'pending' && a.queuedAt) { stopTurn(c.id, Number(req.params.n), Number(req.params.a)); Object.assign(a, { state: 'error', error: 'stopped by you', queuedAt: null }); }
    else if (a.state === 'paste' && a.sentAt) Object.assign(a, { state: 'error', error: 'stopped by you · a late answer is ignored', sentAt: null });
    else throw new Bad('This turn is not running.', 409);
    c.updatedAt = now();
    save(s, c);
    return { chat: c };
  }));

  // Phase 3c: the open chat, pushed as it changes (a snapshot first, then one event per saved change).
  app.get('/api/v1/workspace/chats/:id/stream', (req: Request, res: Response) => {
    const c = read().chats.find((x) => x.id === req.params.id);
    if (!c) return void res.status(404).json({ error: 'No such chat.' });
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    const send = (chat: Chat) => res.write(`event: chat\ndata: ${JSON.stringify({ chat })}\n\n`);
    send(c);
    chatEvents.on(`chat:${c.id}`, send);
    const ping = setInterval(() => res.write(': ping\n\n'), 20_000);
    ping.unref();
    req.on('close', () => { clearInterval(ping); chatEvents.off(`chat:${c.id}`, send); });
  });

  // Phase 1: the chat's run folder, file by file with plain names (the 📁 panel arrives in phase 5).
  app.get('/api/v1/workspace/chats/:id/files', route((req, s) => {
    const c = findChat(s, req.params.id);
    try { return { files: runFiles(c.id) }; } catch (e) { if (e instanceof RunError) throw new Bad(e.message, e.status); throw e; }
  }));

  app.patch('/api/v1/workspace/chats/:id', route((req, s) => {
    const c = findChat(s, req.params.id), b = (req.body ?? {}) as Record<string, unknown>;
    // Owner, 23 Nov: CLI prompts can be reviewed and edited before they go ("not always instant answering").
    if (b.autoSend !== undefined) c.autoSend = b.autoSend === true;
    // Phase 4 (RC-2 A): how much earlier work each turn sees.
    if (b.context !== undefined) { if (!CONTEXTS.includes(b.context as ContextMode)) throw new Bad('Earlier work is full, summary or none.'); c.context = b.context as ContextMode; }
    if (b.title !== undefined || (b.autoSend === undefined && b.context === undefined)) c.title = str(b.title, 'A title', 120);
    c.updatedAt = now();
    save(s, c);
    return { chat: c };
  }));

  // One question: an answer spot for every AI (and every round), in the order they run.
  app.post('/api/v1/workspace/chats/:id/entries', route((req, s) => {
    const c = findChat(s, req.params.id), q = str(req.body?.q, 'A question', 4000);
    const spot = (sl: Slot, seat: string, round: number, role = sl.role): Answer => ({ seat, role, round, key: sl.key, label: sl.label, kind: sl.kind, state: sl.kind === 'cloud' ? 'paste' : 'pending', prompt: null, text: null, by: null, ms: null, machine: null, error: null, kept: false });
    const answers = c.mode === 'debate'
      ? Array.from({ length: c.rounds }, (_, r) => c.slots.map((sl, i) => spot(sl, `s${i + 1}`, r + 1))).flat().concat(c.judge ? [spot(c.judge, 'judge', c.rounds, 'Judge')] : [])
      : c.slots.map((sl, i) => spot(sl, `s${i + 1}`, 1));
    c.entries.push({ q, at: now(), answers });
    c.updatedAt = now();
    save(s, c);
    return { chat: c };
  }, 201));

  // Save what came back (a local model's answer, a pasted answer, an edited prompt, ★ keep).
  app.put('/api/v1/workspace/chats/:id/entries/:n/answers/:a', route((req, s) => {
    const c = findChat(s, req.params.id), a = c.entries[Number(req.params.n)]?.answers[Number(req.params.a)];
    if (!a) throw new Bad('No such answer.', 404);
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (b.state !== undefined) { if (!STATES.includes(b.state as Answer['state'])) throw new Bad('Unknown state.'); a.state = b.state as Answer['state']; }
    if (b.prompt !== undefined) a.prompt = str(b.prompt, 'The prompt', 8000, false) || null;
    if (b.text !== undefined) { a.text = str(b.text, 'The answer', 20000, false) || null; a.summary = null; } // a new text needs a new summary
    if (b.by !== undefined) a.by = b.by === 'pasted' ? 'pasted' : b.by === 'model' ? 'model' : null;
    if (b.error !== undefined) a.error = str(b.error, 'The error', 600, false) || null;
    if (b.machine !== undefined) a.machine = str(b.machine, 'The machine', 80, false) || null;
    if (b.ms !== undefined) a.ms = typeof b.ms === 'number' && b.ms >= 0 ? Math.round(b.ms) : null;
    // Measured output tokens (local models report them); null = not measured, shown as "—".
    if (b.tokens !== undefined) a.tokens = typeof b.tokens === 'number' && Number.isInteger(b.tokens) && b.tokens >= 0 ? b.tokens : null;
    if (b.tokensIn !== undefined) a.tokensIn = typeof b.tokensIn === 'number' && Number.isInteger(b.tokensIn) && b.tokensIn >= 0 ? b.tokensIn : null;
    // Where the numbers came from: the tool's own report (measured) or its log matched by folder and time (attributed).
    if (b.tokenSource !== undefined) a.tokenSource = b.tokenSource === 'measured' || b.tokenSource === 'attributed' ? b.tokenSource : null;
    if (b.kept !== undefined) a.kept = b.kept === true;
    // Phase 3a: an owner-driven turn was typed at this time; the server picks its answer file up from then on.
    if (b.sentAt !== undefined) a.sentAt = typeof b.sentAt === 'string' && !Number.isNaN(Date.parse(b.sentAt)) ? b.sentAt : null;
    if (b.sentAt && a.state === 'paste') a.error = null; // typed again: a restart note no longer applies
    if (a.state === 'done' && !a.text) throw new Bad('A done answer has text.');
    c.updatedAt = now();
    save(s, c);
    return { chat: c };
  }));

  app.post('/api/v1/workspace/projects', route((req, s) => {
    const p = newProject(s, (req.body ?? {}) as Record<string, unknown>);
    save(s);
    return { project: p };
  }, 201));

  // Move (spec M1/M2): a chat to a new or existing project or into a product; a project into a product.
  app.post('/api/v1/workspace/move', route((req, s) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const undo: Undo = { at: now(), label: '', chatId: null, prevProjectId: null, projectId: null, prevProduct: null, createdProjectId: null };
    const needAck = (prod: string | null) => { if (prod && b.ack !== true) throw new Bad(`Tick that ${prod}'s rules apply first.`); };
    let dest: string, fresh: string;
    if (b.kind === 'project') {
      const to = product(b.product), p = findProject(s, String(b.id));
      if (p.product) throw new Bad('This project is already inside a product.', 409);
      needAck(to);
      if (LOCAL_ONLY_PRODUCTS.includes(to) && (cloudIn(p.team) || s.chats.some((c) => c.projectId === p.id && cloudIn(c.slots, c.judge)))) throw new Bad(`${to} ${STAYS}. This project uses cloud AIs; move it somewhere else or start a local-only project.`);
      Object.assign(undo, { projectId: p.id, prevProduct: p.product, label: `${p.name} → ${to}` });
      p.product = to; p.movedAt = p.updatedAt = now();
      dest = to; fresh = p.id;
    } else if (b.kind === 'chat') {
      const c = findChat(s, String(b.id));
      let p: Project;
      if (b.to === 'new') p = newProject(s, { name: b.name ?? c.title }, c);
      else if (b.to === 'project') p = findProject(s, String(b.projectId));
      else if (b.to === 'product') { const to = product(b.product); needAck(to); p = newProject(s, { name: c.title, product: to }, c); }
      else throw new Bad('Move to a new project, an existing project or a product.');
      if (p.id === c.projectId) throw new Bad('The chat is already in that project.', 409);
      needAck(p.product);
      if (localOnlyProject(p) && cloudIn(c.slots, c.judge)) throw new Bad(`${p.product} ${STAYS}. This chat uses cloud AIs, so it can't move there.`);
      Object.assign(undo, { chatId: c.id, prevProjectId: c.projectId, createdProjectId: b.to === 'project' ? null : p.id, label: `${c.title} → ${p.name}` });
      c.projectId = p.id; c.movedAt = c.updatedAt = p.updatedAt = now();
      dest = p.product && b.to === 'product' ? p.product : p.name; fresh = p.id;
    } else throw new Bad('Say what moves: a chat or a project.');
    s.undo = undo;
    save(s, ...s.chats);
    return { ...listing(s), dest, fresh };
  }));

  // Undo the last move (10 minutes). A project the move created goes again only if nothing else landed in it.
  app.post('/api/v1/workspace/undo', route((_req, s) => {
    const u = s.undo;
    if (!u || Date.now() - Date.parse(u.at) >= UNDO_MS) throw new Bad('Nothing to undo (moves can be undone for 10 minutes).', 404);
    if (u.chatId) {
      const c = findChat(s, u.chatId);
      c.projectId = u.prevProjectId; c.movedAt = null; c.updatedAt = now();
      if (u.createdProjectId && !s.chats.some((x) => x.projectId === u.createdProjectId)) s.projects = s.projects.filter((p) => p.id !== u.createdProjectId);
    }
    if (u.projectId) { const p = findProject(s, u.projectId); p.product = u.prevProduct; p.movedAt = null; }
    s.undo = null;
    save(s, ...s.chats);
    return { ...listing(s), undone: u.label };
  }));
}
