import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';
import { uid } from '../util.ts';
import { answerName, checkCard, DEFAULT_CARDS, pointerLine, startLine, type ProviderCard } from '../../shared/dock.ts';
import { runFolder } from './runs.ts';
import { prepareClaudeDesk, prepareQwenSeat } from './seatTools.ts';
import { getTerminal, openProgram, stableAnswer, toolRunning, typeInto } from './terminals.ts';

// Chat redesign phase 1 (owner, 5 Dec; spec §4): one desk and one live terminal per provider, shared by every chat.
// A turn: NexusHub writes desk/in.md and TYPES one line; the owner presses Enter; the answer file is filed into the
// run folder (steps/<label>/<provider>.md) and the desk is cleared. Turns queue per provider, one at a time.
// ponytail: queues live in memory; a restart drops waiting turns (phase 2's keeper and resume bring them back).
export const DESKS_DIR = () => process.env.NEXUSHUB_DESKS_DIR || path.join(ROOT_DIR, 'data', 'desks');
const CARDS_FILE = () => process.env.NEXUSHUB_DOCK_FILE || path.join(ROOT_DIR, 'data', 'dock-providers.json');
export class DockError extends Error { constructor(msg: string, public status: number) { super(msg); } }
export const NAME_RE = /^[\w.-]{1,80}$/;

export type DockJob = { id: string; owner: string; label: string; input: string; typed: string; queuedAt: string };
type Slot = { termId?: string; current?: DockJob; queue: DockJob[]; launched?: boolean; lastFiled?: { owner: string; label: string; at: string } };
const slots = new Map<string, Slot>();
const slot = (id: string) => { let s = slots.get(id); if (!s) slots.set(id, (s = { queue: [] })); return s; };
type Filed = (job: DockJob, provider: string, text: string) => void;
const hooks: Filed[] = [];
/** Called after an answer is filed (phase 3's engine listens here). */
export const onFiled = (h: Filed) => { hooks.push(h); };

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
  return t;
}

export function enqueue(id: string, x: { owner: string; label: string; input: string }): DockJob {
  cardOf(id);
  if (!NAME_RE.test(x.owner) || !NAME_RE.test(x.label)) throw new DockError('owner and label are letters, digits, . - _ only.', 400);
  const job: DockJob = { id: uid('turn'), owner: x.owner, label: x.label, input: x.input, typed: '', queuedAt: new Date().toISOString() };
  slot(id).queue.push(job);
  pump(id);
  return job;
}

/** Deliver the next waiting turn when the provider is free. */
function pump(id: string) {
  const s = slot(id);
  if (s.current || !s.queue.length) return;
  const c = cardOf(id), job = s.queue.shift()!, t = openDesk(id), f = deskOf(id);
  fs.rmSync(path.join(f, answerName(id)), { force: true });
  fs.writeFileSync(path.join(f, 'in.md'), job.input);
  let line: string;
  if (toolRunning(t)) line = pointerLine(id);
  else if (c.launchOnly) { line = s.launched ? '' : startLine(c, binOf(c)); s.launched = true; }
  else line = startLine(c, binOf(c));
  job.typed = line;
  s.current = job;
  if (line) typeInto(t, line);
}

/** Front of the line ("do this first"); the turn already typed is never interrupted. */
export function front(id: string, jobId: string): boolean {
  const s = slot(id), i = s.queue.findIndex((j) => j.id === jobId);
  if (i < 0) return false;
  s.queue.unshift(...s.queue.splice(i, 1));
  return true;
}

export function tick() {
  for (const [id, s] of slots) {
    const job = s.current;
    if (!job) continue;
    let c: ProviderCard;
    try { c = cardOf(id); } catch { continue; } // card removed while a turn was out: leave it
    const t = s.termId ? getTerminal(s.termId) : undefined;
    // Kimi-style: started by the owner after its start command was typed; now the pointer goes (once).
    if (c.launchOnly && t && job.typed !== pointerLine(id) && toolRunning(t)) { typeInto(t, pointerLine(id)); job.typed = pointerLine(id); }
    const text = stableAnswer(path.join(deskOf(id), answerName(id)));
    if (!text) continue;
    const dir = path.join(runFolder(job.owner), 'steps', job.label);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${id}.md`), text);
    fs.rmSync(path.join(deskOf(id), answerName(id)), { force: true });
    fs.rmSync(path.join(deskOf(id), 'in.md'), { force: true });
    s.lastFiled = { owner: job.owner, label: job.label, at: new Date().toISOString() };
    s.current = undefined;
    for (const h of hooks) { try { h(job, id, text); } catch { /* a listener's error never stops the dock */ } }
    pump(id);
  }
}

let timer: NodeJS.Timeout | undefined;
export function startDock() {
  if (timer) return;
  timer = setInterval(tick, Number(process.env.NEXUSHUB_DOCK_TICK_MS) || 1000);
  timer.unref();
}

export function dockInfo() {
  return cards().map((c) => {
    const s = slot(c.id), t = s.termId ? getTerminal(s.termId) : undefined, open = t && !t.ended ? t : undefined;
    return {
      ...c,
      termId: open?.id ?? null,
      running: open ? toolRunning(open) : false,
      current: s.current ? { id: s.current.id, owner: s.current.owner, label: s.current.label, typed: s.current.typed } : null,
      queue: s.queue.map((j) => ({ id: j.id, owner: j.owner, label: j.label })),
      lastFiled: s.lastFiled ?? null,
    };
  });
}
