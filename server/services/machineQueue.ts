import type { ModelProvider } from '../../shared/types.ts';
import { activeWindow, modelRegistry } from '../modelRegistry.ts';
import { quietUntil, turnFits } from '../routes/machines.ts';
import { uid } from '../util.ts';
import { activeCalls, onCallEnd } from './activeWork.ts';

// Phase 3b (owner rule MC-2, 25 Nov): one chat turn at a time per machine; the rest wait in a first-come line the owner
// can reorder ("Move to front", never interrupting the running turn). The head of a line waits ("parks") in quiet hours,
// in a reserved window, while the machine is offline, or when loading its model would break the 24 GB floor; the line
// is checked again every 30 s (or when the quiet hours end). Lanes are machines: the Mac's Ollama and LM Studio share
// one lane because they share its memory.
export type Job = { id: string; chatId: string; n: number; i: number; label: string; provider: ModelProvider; model: string; run: () => Promise<void> };
type Waiting = Job & { done: () => void };
type Lane = { waiting: Waiting[]; running: Job | null; parked: { reason: string; until: number | null } | null; timer: NodeJS.Timeout | null };
const lanes = new Map<string, Lane>();
const RECHECK_MS = 30_000;
const UAE = (ms: number) => new Date(ms + 4 * 3600_000).toISOString().slice(11, 16);

/** The machine a provider runs on (registry host.machine), or the provider itself. */
export const laneOf = (p: Pick<ModelProvider, 'id'>) => modelRegistry().hosts?.[p.id]?.machine ?? p.id;
const laneFor = (key: string): Lane => {
  let l = lanes.get(key);
  if (!l) { l = { waiting: [], running: null, parked: null, timer: null }; lanes.set(key, l); }
  return l;
};
const info = (j: Job) => ({ id: j.id, chatId: j.chatId, n: j.n, i: j.i, label: j.label, provider: j.provider.id });

/** Why the head of a line must wait now, or null. */
async function gate(j: Pick<Job, 'provider' | 'model'>): Promise<{ reason: string; until: number | null } | null> {
  const quiet = quietUntil(j.provider.id);
  if (quiet) return { reason: `quiet hours until ${UAE(quiet)}`, until: quiet };
  const host = modelRegistry().hosts?.[j.provider.id];
  const w = host ? activeWindow(host) : null;
  if (w) return { reason: `reserved window: ${w.name} (${w.from}–${w.to})`, until: null };
  if (j.provider.status === 'offline') return { reason: `${j.provider.name} is not answering`, until: null };
  const fit = await turnFits(j.provider, j.model);
  return fit ? { reason: fit, until: null } : null;
}

/** Owner, 6 Dec: products go first. A chat turn waits while a product call (model service or doorway) runs on its
 *  machine; it starts as soon as the call ends. ponytail: a machine with back-to-back product calls can hold chat
 *  turns a long time; that is the owner's choice (products first). */
function productBusy(key: string): { reason: string; until: null } | null {
  const c = activeCalls().find((x) => laneOf({ id: x.provider }) === key);
  return c ? { reason: `a product call (${c.service}) is running on this machine: products go first`, until: null } : null;
}
onCallEnd(() => { for (const key of lanes.keys()) void pump(key); });

async function pump(key: string): Promise<void> {
  const l = laneFor(key);
  if (l.running || !l.waiting.length) return;
  const head = l.waiting[0];
  const wait = productBusy(key) ?? await gate(head);
  if (l.running || l.waiting[0] !== head) return void pump(key); // the line changed while checking
  if (wait) {
    l.parked = wait;
    if (!l.timer) l.timer = setTimeout(() => { l.timer = null; void pump(key); }, wait.until ? Math.max(1000, Math.min(RECHECK_MS, wait.until - Date.now() + 1000)) : RECHECK_MS);
    l.timer.unref();
    return;
  }
  l.parked = null;
  l.waiting.shift();
  l.running = head;
  try { await head.run(); } catch (e) { console.error('[queue]', e instanceof Error ? e.message : e); } finally {
    l.running = null;
    head.done();
    void pump(key);
  }
}

/** Why a turn for this model would have to wait right now (quiet hours, a reserved window, offline, the memory floor), or null. */
export const whyWait = (provider: ModelProvider, model: string) => gate({ provider, model });

/** Put a chat turn in its machine's line; resolves once it has run (or was taken out). */
export function enqueue(j: Omit<Job, 'id'>): Promise<void> {
  const key = laneOf(j.provider);
  return new Promise((done) => {
    laneFor(key).waiting.push({ ...j, id: uid('turn'), done });
    void pump(key);
  });
}

/** Take a waiting turn out of its line (Stop). A running turn is stopped by the runner, not here. */
export function cancel(chatId: string, n: number, i: number): boolean {
  for (const [key, l] of lanes) {
    const k = l.waiting.findIndex((w) => w.chatId === chatId && w.n === n && w.i === i);
    if (k < 0) continue;
    const [w] = l.waiting.splice(k, 1);
    w.done();
    if (k === 0) { l.parked = null; void pump(key); }
    return true;
  }
  return false;
}

/** The owner's "Move to front": a waiting turn goes next. The running turn is never interrupted. */
export function moveToFront(id: string): boolean {
  for (const [key, l] of lanes) {
    const k = l.waiting.findIndex((w) => w.id === id);
    if (k < 0) continue;
    l.waiting.unshift(...l.waiting.splice(k, 1));
    l.parked = null;
    void pump(key);
    return true;
  }
  return false;
}

/** Every machine's line: what runs, what waits (in order) and why the head waits. */
export function lineup() {
  return [...lanes.entries()].map(([lane, l]) => ({
    lane, machine: l.running?.provider.name ?? l.waiting[0]?.provider.name ?? lane,
    running: l.running ? info(l.running) : null, waiting: l.waiting.map(info), parked: l.parked,
  })).filter((x) => x.running || x.waiting.length);
}
/** Turns waiting in any line (not "running": a turn parked for quiet hours must not hold a deploy). */
export const queuedTurns = () => [...lanes.values()].reduce((n, l) => n + l.waiting.length, 0);
