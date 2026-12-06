import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';
import { uid } from '../util.ts';
import { answerName, checkCard, DEFAULT_CARDS, deskInput, fill, inName, pointerLine, type ProviderCard } from '../../shared/dock.ts';
import type { Extra } from './knowledge.ts';
import { addToNote, noteOf } from './memoryNote.ts';
import { runFolder } from './runs.ts';
import { prepareClaudeDesk, prepareQwenSeat } from './seatTools.ts';
import { closeTerminal, getTerminal, openProgram, stableAnswer, toolRunning, typeInto } from './terminals.ts';

// Chat redesign, window per chat (owner, 5 Dec: "let it finish and then continue the same window till the chat isn't
// closed"). Each chat has its own window (terminal) per AI, opened with its first turn and kept until the chat is
// closed; no queues across chats, no quitting to switch. A turn: NexusHub writes in.<chat>.md in the AI's desk and
// TYPES one line (the start line the first time, the pointer once the tool runs); the owner presses Enter; the answer
// file <ai>.<chat>.answer.md is filed into the run folder. One desk folder per AI, so each tool trusts it once.
// Nothing is lost on a NexusHub restart: turns out and session ids are saved; the window reopens with the tool's own
// session resumed (--resume) or, for a tool without sessions, with NexusHub's memory note in the in-file.
export const DESKS_DIR = () => process.env.NEXUSHUB_DESKS_DIR || path.join(ROOT_DIR, 'data', 'desks');
const CARDS_FILE = () => process.env.NEXUSHUB_DOCK_FILE || path.join(ROOT_DIR, 'data', 'dock-providers.json');
const STATE_FILE = () => process.env.NEXUSHUB_DOCK_STATE || path.join(ROOT_DIR, 'data', 'dock-state.json');
export class DockError extends Error { constructor(msg: string, public status: number) { super(msg); } }
export const NAME_RE = /^(?!\.+$)[\w.-]{1,80}$/; // never "." or "..": these name folders and files

export type DockJob = { id: string; owner: string; label: string; input: string; typed: string; queuedAt: string; extras?: Extra[] };
type Win = {
  provider: string; chat: string;
  termId?: string; restoring?: boolean;
  current?: DockJob; queue: DockJob[]; // the same AI twice in one chat's step waits its turn (rare)
  session?: { id: string; started: boolean }; // the tool's own session for this chat, started once an answer came from it
  lastFiled?: { label: string; at: string };
};
const wins = new Map<string, Win>();
const key = (provider: string, chat: string) => `${chat}/${provider}`;
const win = (provider: string, chat: string) => { const k = key(provider, chat); let w = wins.get(k); if (!w) wins.set(k, (w = { provider, chat, queue: [] })); return w; };
type Filed = (job: DockJob, provider: string, text: string) => void;
const hooks: Filed[] = [];
/** Called after an answer is filed (the engine listens here). */
export const onFiled = (h: Filed) => { hooks.push(h); };

// ---- saved state (terminal ids are not saved: the terminals do not survive a restart) ----
function save() {
  const out = [...wins.values()].map(({ provider, chat, current, queue, session, lastFiled }) => ({ provider, chat, current, queue, session, lastFiled }));
  writeJsonAtomic(STATE_FILE(), { schema: 2, savedAt: new Date().toISOString(), windows: out });
}
function restore() {
  let saved: { schema?: number; windows?: Array<Partial<Win>> };
  try { saved = JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8')); } catch { return; } // nothing saved yet
  if (saved.schema !== 2) return; // ponytail: the shared-terminal state (schema 1) is dropped; its turns are typed again by Jump
  for (const x of saved.windows ?? []) {
    if (typeof x.provider !== 'string' || typeof x.chat !== 'string' || !NAME_RE.test(x.provider) || !NAME_RE.test(x.chat)) continue;
    const w = win(x.provider, x.chat);
    w.queue = Array.isArray(x.queue) ? x.queue : [];
    w.session = x.session;
    w.lastFiled = x.lastFiled;
    if (x.current) { w.current = x.current; w.restoring = true; } // re-typed (or filed) on the first tick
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
const chatOk = (chat: string) => { if (!NAME_RE.test(chat)) throw new DockError('The chat id is letters, digits, . - _ only.', 400); };
export const deskOf = (id: string) => path.join(DESKS_DIR(), id);
/** The program, or its SIT stand-in (NEXUSHUB_QWEN_CMD, NEXUSHUB_CLAUDE_CODE_CMD, …), quoted when it has spaces. */
const binOf = (c: ProviderCard) => {
  const b = process.env[`NEXUSHUB_${c.id.toUpperCase().replace(/-/g, '_')}_CMD`] || c.bin;
  return /\s/.test(b) ? `'${b.replace(/'/g, `'\\''`)}'` : b;
};

/** The chat's window for this AI, opened (in the AI's desk, with its write-limit file) when missing or ended. */
export function openWindow(id: string, chat: string) {
  const c = cardOf(id);
  chatOk(chat);
  const w = win(id, chat), live = w.termId ? getTerminal(w.termId) : undefined;
  if (live && !live.ended) return live;
  const f = deskOf(id);
  fs.mkdirSync(f, { recursive: true });
  if (c.settings === 'qwen') prepareQwenSeat(f);
  if (c.settings === 'claude') prepareClaudeDesk(f);
  const t = openProgram({ owner: chat, tool: 'dock', provider: id, folder: f, env: process.env });
  w.termId = t.id;
  return t;
}

export function enqueue(id: string, x: { owner: string; label: string; input: string; extras?: Extra[] }): DockJob {
  cardOf(id);
  if (!NAME_RE.test(x.owner) || !NAME_RE.test(x.label)) throw new DockError('owner and label are letters, digits, . - _ only.', 400);
  const job: DockJob = { id: uid('turn'), owner: x.owner, label: x.label, input: x.input, typed: '', queuedAt: new Date().toISOString(), ...(x.extras?.length ? { extras: x.extras } : {}) };
  win(id, x.owner).queue.push(job);
  pump(win(id, x.owner));
  save();
  return job;
}

function pump(w: Win) {
  if (w.current || !w.queue.length) return;
  w.current = w.queue.shift()!;
  deliver(w);
}

/** Write the chat's in-file, then type one line: the pointer when the tool runs in this window, else the start line
 *  (the chat's own session start, or a resume when the window was reopened). Never Enter. */
function deliver(w: Win) {
  const job = w.current!, c = cardOf(w.provider), t = openWindow(w.provider, w.chat), f = deskOf(w.provider), bin = binOf(c);
  const running = toolRunning(t), resume = !running && !!w.session?.started && !!c.resume;
  fs.rmSync(path.join(f, answerName(w.provider, w.chat)), { force: true });
  // The memory note only when the tool starts without its own memory of the chat (a fresh start, not a resume).
  const note = running || resume ? '' : noteOf(w.chat, w.provider);
  fs.writeFileSync(path.join(f, inName(w.chat)), deskInput(note, job.extras ?? [], job.input));
  let line: string;
  if (running) line = pointerLine(w.provider, w.chat);
  // Kimi-style (no prompt at start): its start command, typed again whenever it is not running (a new turn only goes
  // out after the last one was answered, so an earlier start line was Entered); the pointer follows once it runs.
  else if (c.launchOnly) line = fill(c.start, bin, w.provider, w.chat);
  else if (resume) line = fill(c.resume!, bin, w.provider, w.chat, w.session!.id);
  else if (c.sessionStart) { w.session = { id: crypto.randomUUID(), started: false }; line = fill(c.sessionStart, bin, w.provider, w.chat, w.session.id); }
  else line = fill(c.start, bin, w.provider, w.chat);
  job.typed = line;
  if (line) typeInto(t, line);
}

/** Is this turn the one out in that AI's window for the chat? */
export const isOut = (provider: string, owner: string, label: string) => { const c = wins.get(key(provider, owner))?.current; return !!c && c.label === label; };
/** Take one waiting turn out of a window's line (a swap). */
export function dropJob(provider: string, owner: string, label: string): boolean {
  const w = wins.get(key(provider, owner)), i = w ? w.queue.findIndex((j) => j.label === label) : -1;
  if (!w || i < 0) return false;
  w.queue.splice(i, 1);
  save();
  return true;
}
/** ✕ Drop: an AI left a chat. Its turn for `label` is forgotten — taken out of the line, or, when typed already, no
 *  longer waited for (an answer it still saves is not filed). The window stays open. */
export function forgetTurn(provider: string, owner: string, label: string): boolean {
  const w = wins.get(key(provider, owner));
  if (!w) return false;
  const had = dropJob(provider, owner, label);
  if (w.current?.label !== label) return had;
  w.current = undefined;
  save();
  return true;
}
const winOf = (id: string, chat: string) => { cardOf(id); const w = wins.get(key(id, chat)); if (!w) throw new DockError('This chat has no window for that AI.', 404); return w; };
/** The text of the window's last filed answer (⋯ Copy last answer). */
export function lastAnswer(id: string, chat: string): string | null {
  const l = winOf(id, chat).lastFiled;
  if (!l) return null;
  try { return fs.readFileSync(path.join(runFolder(chat), 'steps', l.label, `${id}.md`), 'utf8'); } catch { return null; }
}
/** What is on the desk for this chat now (⋯ Show desk): the AI's desk folder and the chat's in-file. */
export function deskView(id: string, chat: string) {
  winOf(id, chat);
  const f = deskOf(id);
  let inMd = '';
  try { inMd = fs.readFileSync(path.join(f, inName(chat)), 'utf8'); } catch { /* no turn out */ }
  return { folder: f, files: [inName(chat), answerName(id, chat)].filter((x) => fs.existsSync(path.join(f, x))), inMd };
}
/** ⋯ Restart: a fresh window for this chat; its memory comes back from the tool's session (or the note). A turn that
 *  was out is typed again into the new window. */
export function restartWindow(id: string, chat: string) {
  const w = winOf(id, chat), t = w.termId ? getTerminal(w.termId) : undefined;
  if (t && !t.ended) closeTerminal(t);
  w.termId = undefined;
  const fresh = openWindow(id, chat);
  if (w.current) deliver(w);
  save();
  return fresh;
}
/** Take a chat's waiting turns out of its windows unless still wanted (after a jump or a stop). A turn already typed
 *  is left alone: the owner may still press Enter, and its late answer is simply not used. */
export function dropQueued(owner: string, keep: (label: string) => boolean): number {
  let n = 0;
  for (const w of wins.values()) { if (w.chat !== owner) continue; const before = w.queue.length; w.queue = w.queue.filter((j) => keep(j.label)); n += before - w.queue.length; }
  if (n) save();
  return n;
}
/** Close the chat: its windows end (the tools in them stop) and its files leave the desks. */
export function closeChat(chat: string): number {
  let n = 0;
  for (const [k, w] of wins) {
    if (w.chat !== chat) continue;
    const t = w.termId ? getTerminal(w.termId) : undefined;
    if (t && !t.ended) closeTerminal(t);
    for (const x of [inName(chat), answerName(w.provider, chat)]) fs.rmSync(path.join(deskOf(w.provider), x), { force: true });
    wins.delete(k);
    n++;
  }
  if (n) save();
  return n;
}

export function tick() {
  for (const w of wins.values()) {
    const job = w.current;
    if (!job) continue;
    let c: ProviderCard;
    try { c = cardOf(w.provider); } catch { continue; } // card removed while a turn was out: leave it
    const answer = path.join(deskOf(w.provider), answerName(w.provider, w.chat));
    if (w.restoring) { // after a restart: an answer saved meanwhile is filed below, else the turn is typed again
      w.restoring = false;
      if (!fs.existsSync(answer)) { deliver(w); save(); continue; }
    }
    const t = w.termId ? getTerminal(w.termId) : undefined;
    // Kimi-style: started by the owner after its start command was typed; now the pointer goes (once).
    const ptr = pointerLine(w.provider, w.chat);
    if (c.launchOnly && t && job.typed !== ptr && toolRunning(t)) { typeInto(t, ptr); job.typed = ptr; }
    const text = stableAnswer(answer);
    if (!text) continue;
    const dir = path.join(runFolder(w.chat), 'steps', job.label);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${w.provider}.md`), text);
    fs.rmSync(answer, { force: true });
    fs.rmSync(path.join(deskOf(w.provider), inName(w.chat)), { force: true });
    if (w.session) w.session.started = true; // the tool's session now exists
    w.lastFiled = { label: job.label, at: new Date().toISOString() };
    w.current = undefined;
    addToNote(w.chat, w.provider, job.label, text).catch(() => undefined); // the note never blocks the dock
    for (const h of hooks) { try { h(job, w.provider, text); } catch { /* a listener's error never stops the dock */ } }
    pump(w);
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

/** Turns being answered now: a turn out in a window whose tool runs. A deploy waits for these (a restart would cut the
 *  tool off mid-answer); a typed line nobody has pressed Enter on yet is not counted (it is typed again after). */
export const dockTurnsOut = () => [...wins.values()].filter((w) => { const t = w.current && w.termId ? getTerminal(w.termId) : undefined; return !!t && !t.ended && toolRunning(t); }).length;

/** Every open window, for the dock (the running chat's windows, and the pop-out's all). */
export function dockInfo() {
  const order = cards().map((c) => c.id);
  return [...wins.values()].filter((w) => order.includes(w.provider)).map((w) => {
    const t = w.termId ? getTerminal(w.termId) : undefined, open = t && !t.ended ? t : undefined;
    return {
      provider: w.provider, chat: w.chat,
      termId: open?.id ?? null,
      running: open ? toolRunning(open) : false,
      current: w.current ? { id: w.current.id, label: w.current.label, typed: w.current.typed } : null,
      queue: w.queue.map((j) => ({ id: j.id, label: j.label })),
      lastFiled: w.lastFiled ?? null,
    };
  }).sort((a, b) => order.indexOf(a.provider) - order.indexOf(b.provider));
}
