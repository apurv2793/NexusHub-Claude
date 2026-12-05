import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';
import { uid } from '../util.ts';
import { answerName, checkCard, DEFAULT_CARDS, deskInput, fill, type Memory, pointerLine, type ProviderCard } from '../../shared/dock.ts';
import type { Extra } from './knowledge.ts';
import { addToNote, noteOf } from './memoryNote.ts';
import { runFolder } from './runs.ts';
import { prepareClaudeDesk, prepareQwenSeat } from './seatTools.ts';
import { closeTerminal, getTerminal, openProgram, stableAnswer, toolRunning, typeInto } from './terminals.ts';

// Chat redesign phase 1 (owner, 5 Dec; spec §4): one desk and one live terminal per provider, shared by every chat.
// A turn: NexusHub writes desk/in.md and TYPES one line; the owner presses Enter; the answer file is filed into the
// run folder (steps/<label>/<provider>.md) and the desk is cleared. Turns queue per provider, one at a time.
// Phase 2 (owner, 5 Dec; spec §4.1): nothing is lost on a restart. The waiting line and each chat's session ids are
// saved after every change and restored at start; each AI gets its memory of the chat back from NexusHub's memory
// note (in in.md) and, where its card says so, from its own saved session (--session-id / --resume). A running tool
// never carries one chat's memory into another: it is quit first (the card's quit command, or by the owner).
export const DESKS_DIR = () => process.env.NEXUSHUB_DESKS_DIR || path.join(ROOT_DIR, 'data', 'desks');
const CARDS_FILE = () => process.env.NEXUSHUB_DOCK_FILE || path.join(ROOT_DIR, 'data', 'dock-providers.json');
const STATE_FILE = () => process.env.NEXUSHUB_DOCK_STATE || path.join(ROOT_DIR, 'data', 'dock-state.json');
export class DockError extends Error { constructor(msg: string, public status: number) { super(msg); } }
export const NAME_RE = /^[\w.-]{1,80}$/;

export type DockJob = { id: string; owner: string; label: string; input: string; typed: string; queuedAt: string; memory?: Memory; extras?: Extra[]; session?: 'start' | 'resume' };
type Phase = 'typed' | 'quitting' | 'waiting-for-quit';
type Slot = {
  termId?: string; current?: DockJob; queue: DockJob[]; launched?: boolean; lastFiled?: { owner: string; label: string; at: string };
  sessions: Record<string, { id: string; started: boolean }>; // per chat: the tool's own session id, started once an answer came from it
  loaded?: string; // the chat whose memory the running tool holds
  phase?: Phase; restoring?: boolean;
};
const slots = new Map<string, Slot>();
const slot = (id: string) => { let s = slots.get(id); if (!s) slots.set(id, (s = { queue: [], sessions: {} })); return s; };
type Filed = (job: DockJob, provider: string, text: string) => void;
const hooks: Filed[] = [];
/** Called after an answer is filed (phase 3's engine listens here). */
export const onFiled = (h: Filed) => { hooks.push(h); };

// ---- saved state (terminal ids, what is loaded and the phase are not saved: the terminals do not survive) ----
function save() {
  const out: Record<string, Pick<Slot, 'current' | 'queue' | 'lastFiled' | 'sessions'>> = {};
  for (const [id, s] of slots) out[id] = { current: s.current, queue: s.queue, lastFiled: s.lastFiled, sessions: s.sessions };
  writeJsonAtomic(STATE_FILE(), { schema: 1, savedAt: new Date().toISOString(), slots: out });
}
function restore() {
  let saved: { slots?: Record<string, Partial<Slot>> };
  try { saved = JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8')); } catch { return; } // nothing saved yet
  for (const [id, x] of Object.entries(saved.slots ?? {})) {
    if (!NAME_RE.test(id)) continue;
    const s = slot(id);
    s.queue = Array.isArray(x.queue) ? x.queue : [];
    s.sessions = x.sessions && typeof x.sessions === 'object' ? x.sessions : {};
    s.lastFiled = x.lastFiled;
    if (x.current) { s.current = x.current; s.restoring = true; } // re-typed (or filed) on the first tick
  }
}

export function cards(): ProviderCard[] {
  try {
    const c = JSON.parse(fs.readFileSync(CARDS_FILE(), 'utf8'));
    if (Array.isArray(c) && c.length && c.every((x) => checkCard(x) === null)) return c;
  } catch { /* none saved yet */ }
  return DEFAULT_CARDS;
}
/** null when saved, else what is wrong. */
export function saveCards(list: unknown): string | null {
  if (!Array.isArray(list) || !list.length) return 'Send at least one provider card.';
  for (const c of list) { const e = checkCard(c); if (e) return e; }
  if (new Set(list.map((c: ProviderCard) => c.id)).size !== list.length) return 'Each provider id appears once.';
  writeJsonAtomic(CARDS_FILE(), list);
  return null;
}
const cardOf = (id: string) => { const c = cards().find((x) => x.id === id); if (!c) throw new DockError('No such provider in the dock.', 404); return c; };
export const deskOf = (id: string) => path.join(DESKS_DIR(), id);
/** The program, or its SIT stand-in (NEXUSHUB_QWEN_CMD, NEXUSHUB_CLAUDE_CODE_CMD, …), quoted when it has spaces. */
const binOf = (c: ProviderCard) => {
  const b = process.env[`NEXUSHUB_${c.id.toUpperCase().replace(/-/g, '_')}_CMD`] || c.bin;
  return /\s/.test(b) ? `'${b.replace(/'/g, `'\\''`)}'` : b;
};
const memOf = (c: ProviderCard, j: DockJob): Memory => j.memory ?? c.memory ?? 'note';

/** The provider's one terminal, opened (in its desk, with its write-limit file) when missing or ended. */
export function openDesk(id: string) {
  const c = cardOf(id), s = slot(id);
  const live = s.termId ? getTerminal(s.termId) : undefined;
  if (live && !live.ended) return live;
  const f = deskOf(id);
  fs.mkdirSync(f, { recursive: true });
  if (c.settings === 'qwen') prepareQwenSeat(f);
  if (c.settings === 'claude') prepareClaudeDesk(f);
  const t = openProgram({ owner: 'dock', tool: 'dock', provider: id, folder: f, env: process.env });
  s.termId = t.id;
  s.launched = false;
  s.loaded = undefined;
  return t;
}

export function enqueue(id: string, x: { owner: string; label: string; input: string; memory?: Memory; extras?: Extra[] }): DockJob {
  cardOf(id);
  if (!NAME_RE.test(x.owner) || !NAME_RE.test(x.label)) throw new DockError('owner and label are letters, digits, . - _ only.', 400);
  const job: DockJob = { id: uid('turn'), owner: x.owner, label: x.label, input: x.input, typed: '', queuedAt: new Date().toISOString(), ...(x.memory ? { memory: x.memory } : {}), ...(x.extras?.length ? { extras: x.extras } : {}) };
  slot(id).queue.push(job);
  pump(id);
  save();
  return job;
}

/** Deliver the next waiting turn when the provider is free. */
function pump(id: string) {
  const s = slot(id);
  if (s.current || !s.queue.length) return;
  s.current = s.queue.shift()!;
  deliver(id, s.current);
}

/** Write in.md, then type what this turn needs: the pointer (tool running on this chat), the quit command (running on
 *  another chat), or the start / session start / resume line (not running). Never Enter. */
function deliver(id: string, job: DockJob) {
  const c = cardOf(id), s = slot(id), t = openDesk(id), f = deskOf(id), mem = memOf(c, job);
  fs.rmSync(path.join(f, answerName(id)), { force: true });
  fs.writeFileSync(path.join(f, 'in.md'), deskInput(mem === 'resume' ? '' : noteOf(job.owner, id), job.extras ?? [], job.input));
  if (toolRunning(t)) {
    if (s.loaded === undefined || s.loaded === job.owner) { // started by the owner by hand, or already on this chat
      s.loaded = job.owner;
      s.phase = 'typed';
      job.typed = pointerLine(id);
      typeInto(t, job.typed);
      return;
    }
    s.phase = c.quit ? 'quitting' : 'waiting-for-quit';
    job.typed = c.quit ?? '';
    if (c.quit) typeInto(t, c.quit);
    return;
  }
  start(id, job);
}

function start(id: string, job: DockJob) {
  const c = cardOf(id), s = slot(id), t = openDesk(id), mem = memOf(c, job), bin = binOf(c);
  const sess = (s.sessions[job.owner] ??= { id: crypto.randomUUID(), started: false });
  let line: string;
  job.session = undefined;
  if (c.launchOnly) { line = s.launched ? '' : fill(c.start, bin, id); s.launched = true; }
  else if (mem !== 'note' && sess.started && c.resume) { line = fill(c.resume, bin, id, sess.id); job.session = 'resume'; }
  else if (mem !== 'note' && c.sessionStart) { line = fill(c.sessionStart, bin, id, sess.id); job.session = 'start'; }
  else line = fill(c.start, bin, id);
  s.loaded = job.owner;
  s.phase = 'typed';
  job.typed = line;
  if (line) typeInto(t, line);
}

/** Is this turn the one out on that provider's desk (typed, or waiting for a quit)? */
export const isOut = (provider: string, owner: string, label: string) => { const c = slots.get(provider)?.current; return !!c && c.owner === owner && c.label === label; };
/** Take one waiting turn out of one provider's queue (a swap). */
export function dropJob(provider: string, owner: string, label: string): boolean {
  const s = slots.get(provider);
  const i = s ? s.queue.findIndex((j) => j.owner === owner && j.label === label) : -1;
  if (!s || i < 0) return false;
  s.queue.splice(i, 1);
  save();
  return true;
}
/** The text of the provider's last filed answer (⋯ Copy last answer). */
export function lastAnswer(id: string): string | null {
  const l = slot(id).lastFiled;
  if (!l) return null;
  try { return fs.readFileSync(path.join(runFolder(l.owner), 'steps', l.label, `${id}.md`), 'utf8'); } catch { return null; }
}
/** What is on the desk now (⋯ Show desk): its files and in.md. */
export function deskView(id: string) {
  cardOf(id);
  const f = deskOf(id);
  let files: string[] = [];
  try { files = fs.readdirSync(f).filter((x) => !x.startsWith('.')); } catch { /* not opened yet */ }
  let inMd = '';
  try { inMd = fs.readFileSync(path.join(f, 'in.md'), 'utf8'); } catch { /* no turn out */ }
  return { folder: f, files, inMd };
}
/** ⋯ Restart keeping memory: a fresh terminal for the desk; memory comes back from the note and the tool's own session.
 *  A turn that was out is typed again into the new terminal. */
export function restartDesk(id: string) {
  const s = slot(id), t = s.termId ? getTerminal(s.termId) : undefined;
  if (t && !t.ended) closeTerminal(t);
  s.termId = undefined;
  const fresh = openDesk(id);
  if (s.current) deliver(id, s.current);
  save();
  return fresh;
}
/** Take a chat's waiting turns out of every queue unless still wanted (after a jump or a stop). A turn already typed
 *  is left alone: the owner may still press Enter, and its late answer is simply not used. */
export function dropQueued(owner: string, keep: (label: string) => boolean): number {
  let n = 0;
  for (const s of slots.values()) { const before = s.queue.length; s.queue = s.queue.filter((j) => j.owner !== owner || keep(j.label)); n += before - s.queue.length; }
  if (n) save();
  return n;
}
/** Front of the line ("do this first"); the turn already typed is never interrupted. */
export function front(id: string, jobId: string): boolean {
  const s = slot(id), i = s.queue.findIndex((j) => j.id === jobId);
  if (i < 0) return false;
  s.queue.unshift(...s.queue.splice(i, 1));
  save();
  return true;
}

export function tick() {
  for (const [id, s] of slots) {
    const job = s.current;
    if (!job) continue;
    let c: ProviderCard;
    try { c = cardOf(id); } catch { continue; } // card removed while a turn was out: leave it
    const answer = path.join(deskOf(id), answerName(id));
    if (s.restoring) { // after a restart: an answer saved meanwhile is filed below, else the turn is typed again
      if (!fs.existsSync(answer)) { s.restoring = false; deliver(id, job); save(); continue; }
      s.restoring = false;
    }
    const t = s.termId ? getTerminal(s.termId) : undefined;
    // Moving to another chat: once the tool has stopped (quit typed and Entered, or quit by the owner), start this chat.
    if ((s.phase === 'quitting' || s.phase === 'waiting-for-quit') && t && !toolRunning(t)) { s.launched = false; start(id, job); save(); continue; }
    // Kimi-style: started by the owner after its start command was typed; now the pointer goes (once).
    if (s.phase === 'typed' && c.launchOnly && t && job.typed !== pointerLine(id) && toolRunning(t)) { typeInto(t, pointerLine(id)); job.typed = pointerLine(id); }
    const text = stableAnswer(answer);
    if (!text) continue;
    const dir = path.join(runFolder(job.owner), 'steps', job.label);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${id}.md`), text);
    fs.rmSync(answer, { force: true });
    fs.rmSync(path.join(deskOf(id), 'in.md'), { force: true });
    if (job.session && s.sessions[job.owner]) s.sessions[job.owner].started = true; // the tool's session now exists
    s.lastFiled = { owner: job.owner, label: job.label, at: new Date().toISOString() };
    s.current = undefined;
    s.phase = undefined;
    addToNote(job.owner, id, job.label, text).catch(() => undefined); // the note never blocks the dock
    for (const h of hooks) { try { h(job, id, text); } catch { /* a listener's error never stops the dock */ } }
    pump(id);
    save();
  }
}

let timer: NodeJS.Timeout | undefined;
export function startDock() {
  if (timer) return;
  restore();
  timer = setInterval(tick, Number(process.env.NEXUSHUB_DOCK_TICK_MS) || 1000);
  timer.unref();
}

const PHASE_SAYS: Record<Phase, string> = { typed: 'typed: press Enter', quitting: 'quit typed: press Enter to switch chats', 'waiting-for-quit': 'quit it by hand to switch chats' };
export function dockInfo() {
  return cards().map((c) => {
    const s = slot(c.id), t = s.termId ? getTerminal(s.termId) : undefined, open = t && !t.ended ? t : undefined;
    return {
      ...c,
      termId: open?.id ?? null,
      running: open ? toolRunning(open) : false,
      loaded: s.loaded ?? null,
      phase: s.current && s.phase ? s.phase : null,
      says: s.current && s.phase ? PHASE_SAYS[s.phase] : null,
      current: s.current ? { id: s.current.id, owner: s.current.owner, label: s.current.label, typed: s.current.typed } : null,
      queue: s.queue.map((j) => ({ id: j.id, owner: j.owner, label: j.label })),
      lastFiled: s.lastFiled ?? null,
    };
  });
}
