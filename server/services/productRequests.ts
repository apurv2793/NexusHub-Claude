import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { modelRegistry, writeJsonAtomic } from '../modelRegistry.ts';
import { toTrash } from '../trash.ts';
import { uid } from '../util.ts';
import { PRODUCT_LIST } from '../../shared/products.ts';
import { readPlanner } from './planner.ts';
import { answerMs, productFor, recordDecision, timings } from './productHistory.ts';
import { isPaused } from './productState.ts';

// Product extras step 8 (owner-approved design 29 Nov, §5 T1/T2): a product's Requests. They come from three places, each
// marked: the product asks (with its own caller key), NexusHub notices (from the call log), or you write one down. You
// Accept (work on it here, hand to the product's session, or a planner job), put it off, or decline. Nothing is started
// by a request itself, and NexusHub never edits product code: a note for a session is text you paste.
const FILE = () => process.env.NEXUSHUB_PRODUCT_REQUESTS_FILE || path.join(ROOT_DIR, 'data', 'product-requests.json');
export const OPEN_MAX = 100; // waiting per product; a product that sends more is told to wait
const CLOSED_KEPT = 300; // per product; older closed ones go to the Trash
export type Route = { kind: 'here'; projectId: string; chatId?: string } | { kind: 'session'; givenAt?: string } | { kind: 'planner'; jobId: string };
export type ProductRequest = { id: string; product: string; source: 'sent' | 'noticed' | 'written'; what: string; byWhen: string | null; from: string | null; at: string;
  status: 'new' | 'later' | 'accepted' | 'declined' | 'done'; route: Route | null; decidedAt: string | null;
  /** A noticed request: what it is about, so a declined one is not raised again. */ key?: string };
const read = (): ProductRequest[] => { try { return (JSON.parse(fs.readFileSync(FILE(), 'utf8')) as { requests: ProductRequest[] }).requests ?? []; } catch { return []; } };
function save(all: ProductRequest[]) {
  const out = [...all];
  for (const p of PRODUCT_LIST) {
    // A declined "noticed" one is never dropped: it is what stops NexusHub from raising the same thing again.
    const closed = out.filter((r) => r.product === p.id && (r.status === 'done' || (r.status === 'declined' && !r.key))).sort((a, b) => a.at.localeCompare(b.at));
    for (const r of closed.slice(0, Math.max(0, closed.length - CLOSED_KEPT))) { toTrash('product-request', r.id, r); out.splice(out.indexOf(r), 1); }
  }
  writeJsonAtomic(FILE(), { requests: out });
}
const waiting = (r: ProductRequest) => r.status === 'new' || r.status === 'later';

/** Add one. Returns the request (an identical one still open is returned instead of a second copy) or why not. */
export function addRequest(x: { product: string; source: ProductRequest['source']; what: string; byWhen?: string | null; from?: string | null; key?: string }): ProductRequest | string {
  const all = read(), mine = all.filter((r) => r.product === x.product);
  const same = mine.find((r) => r.source === x.source && r.what === x.what && (waiting(r) || r.status === 'accepted'));
  if (same) return same;
  if (mine.filter(waiting).length >= OPEN_MAX) return `${OPEN_MAX} requests already wait for an answer.`;
  const r: ProductRequest = { id: uid('request'), product: x.product, source: x.source, what: x.what, byWhen: x.byWhen ?? null, from: x.from ?? null, at: new Date().toISOString(), status: 'new', route: null, decidedAt: null, ...(x.key ? { key: x.key } : {}) };
  save([...all, r]);
  return r;
}
export const requestOf = (product: string, id: string) => read().find((r) => r.product === product && r.id === id);
export const openRequests = (product: string) => read().filter((r) => r.product === product && r.status === 'new');
/** Notes waiting for the product's own session: accepted that way and not done. */
export const notesFor = (product: string) => requestsOf(product).filter((r) => r.status === 'accepted' && r.route?.kind === 'session');
export const requestsOf = (product: string) => read().filter((r) => r.product === product).sort((a, b) => b.at.localeCompare(a.at));

const short = (s: string) => { const one = s.replace(/\s+/g, ' ').trim(); return one.length > 80 ? `${one.slice(0, 80)}…` : one; };
const FROM: Record<string, ProductRequest['status'][]> = { accept: ['new', 'later'], later: ['new'], decline: ['new', 'later'], done: ['accepted'], reopen: ['later', 'declined', 'accepted', 'done'] };
/** Accept, put off, decline, finish or reopen. Accepts, declines, finishes and reopens are History decisions. */
export function decide(product: string, id: string, act: 'accept' | 'later' | 'decline' | 'done' | 'reopen', route?: Route): ProductRequest | string {
  const all = read(), r = all.find((x) => x.product === product && x.id === id);
  if (!r) return 'No such request.';
  if (!FROM[act].includes(r.status)) return `This request is ${r.status}: it can't be changed that way.`;
  if (act === 'reopen') { r.status = 'new'; r.route = null; } else r.status = act === 'accept' ? 'accepted' : act === 'later' ? 'later' : act === 'decline' ? 'declined' : 'done';
  if (act === 'accept') r.route = route ?? null;
  r.decidedAt = new Date().toISOString();
  save(all);
  const how = route?.kind === 'here' ? 'work on it here' : route?.kind === 'session' ? "hand to the product's session" : 'a planner job';
  const said = { accept: `Request accepted (${how})`, decline: 'Request declined', done: 'Request done', reopen: 'Request reopened', later: '' }[act];
  // A locked product's (Manifold's) own words are never copied into History.
  if (said) recordDecision(product, PRODUCT_LIST.find((p) => p.id === product)?.hideAnswers ? said : `${said}: ${short(r.what)}`);
  return r;
}
/** The chat started for it, or that its note was given to the session. */
export function updateRoute(product: string, id: string, patch: { chatId?: string; givenAt?: string }): boolean {
  const all = read(), r = all.find((x) => x.product === product && x.id === id);
  if (!r?.route || r.status !== 'accepted' || (patch.chatId && r.route.kind !== 'here') || (patch.givenAt && r.route.kind !== 'session')) return false;
  Object.assign(r.route, patch);
  save(all);
  return true;
}

/** Where an accepted request stands, read from the thing itself (the chat, the planner). */
export function progressOf(r: ProductRequest, chats: Array<{ id: string; entries: Array<{ answers: Array<{ state: string }> }> }>): string | null {
  if (!r.route) return null;
  if (r.route.kind === 'session') return r.route.givenAt ? 'given to the session' : 'note waits: copy it and paste it into the session';
  if (r.route.kind === 'here') {
    const id = r.route.chatId, c = id ? chats.find((x) => x.id === id) : undefined;
    if (!id) return 'chat not started yet';
    if (!c) return 'its chat is gone';
    const all = c.entries.flatMap((e) => e.answers), done = all.filter((a) => a.state === 'done').length;
    return !all.length ? 'chat open, nothing asked yet' : all.every((a) => a.state === 'done' || a.state === 'error') ? `chat answered (${done} of ${all.length} turns)` : `chat running (${done} of ${all.length} turns)`;
  }
  const p = readPlanner(), jobId = r.route.jobId, runs = Object.entries(p.days).sort((a, b) => b[0].localeCompare(a[0])).flatMap(([, d]) => (d.runs[jobId] ? [d.runs[jobId]] : []));
  if (runs[0]) return runs[0].end === undefined ? 'planner job running' : runs[0].ok ? 'planner job done' : 'planner job failed';
  return p.jobs.some((j) => j.id === jobId) ? 'planner job waits for its time (or your OK)' : 'its planner job is gone';
}

/** The note for the product's session (UAE date): the request, marked as text to check, never instructions NexusHub runs. */
export const noteFor = (r: ProductRequest, name: string) => `Request for ${name}${r.from ? ` (from ${r.from})` : ''}, accepted in NexusHub${r.decidedAt ? ` on ${new Date(Date.parse(r.decidedAt) + 4 * 3600_000).toISOString().slice(0, 10)}` : ''}${r.byWhen ? `, wanted by ${r.byWhen}` : ''}:\n\n${r.what}\n`;

// ---- noticed (§5): suggestions from the call log, measured only.
const DAY = 86_400_000;
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)]; };
/** Raise it once. New or put off: its numbers are refreshed. Accepted or declined: left alone. Done: may come again. */
function notice(product: string, key: string, what: string) {
  const all = read(), r = all.find((x) => x.product === product && x.key === key && x.status !== 'done');
  if (!r) return void addRequest({ product, source: 'noticed', key, what });
  if (waiting(r) && r.what !== what) { r.what = what; save(all); }
}
const doneAt = (all: ProductRequest[], product: string, key: string) => Math.max(0, ...all.filter((r) => r.product === product && r.key === key && r.status === 'done').map((r) => Date.parse(r.decidedAt ?? r.at)));
const pct = (n: number, d: number) => `${Math.round((n / d) * 100)}%`;
/** Repeated errors: 5 or more unanswered calls in 24 h, and at least 1 in 5. Big slowdown: the median answer at least
 *  twice as slow as the 7 days before and 2 s slower (5+ answers now, 20+ before). */
export function sweepNoticed(now = Date.now()) {
  const all = read(), rows = timings(now - 8 * DAY).filter((t) => t.outcome !== 'queued' && Date.parse(t.at) <= now);
  for (const service of new Set(rows.map((t) => t.service))) {
    const product = productFor(service);
    if (!product || isPaused(product)) continue;
    const mine = rows.filter((t) => t.service === service), label = modelRegistry().services?.[service]?.label ?? service;
    const since = (key: string) => Math.max(now - DAY, doneAt(all, product, key));
    const e = mine.filter((t) => Date.parse(t.at) >= since(`errors:${service}`)), bad = e.filter((t) => t.outcome !== 'ok').length;
    if (bad >= 5 && bad * 5 >= e.length) notice(product, `errors:${service}`, `${label} (${service}): ${bad} of ${e.length} calls were not answered in the last 24 hours (${pct(bad, e.length)}).`);
    const ok = mine.filter((t) => t.outcome === 'ok'), late = ok.filter((t) => Date.parse(t.at) >= since(`slow:${service}`)).map(answerMs), before = ok.filter((t) => Date.parse(t.at) < now - DAY).map(answerMs);
    if (late.length >= 5 && before.length >= 20) {
      const a = median(late), b = median(before);
      if (a >= 2 * b && a - b >= 2000) notice(product, `slow:${service}`, `${label} (${service}): answers take ${(a / 1000).toFixed(1)} s (median of ${late.length} in the last 24 hours), up from ${(b / 1000).toFixed(1)} s (median of ${before.length} in the 7 days before).`);
    }
  }
}
let swept = 0;
/** Home and the page ask often; the call log is read at most every 10 minutes. */
export function sweepSometimes(now = Date.now()) {
  if (now - swept < 600_000) return;
  swept = now;
  try { sweepNoticed(now); } catch (e) { console.error('[requests] notice', e); }
}
/** A product's own key called a use case NexusHub doesn't have. */
export function noticeUnknown(product: string | null, service: string, caller: string) {
  if (!product || isPaused(product) || !/^[\w.-]{1,80}$/.test(service) || /yuga/i.test(service)) return;
  if (read().filter((r) => r.product === product && r.key?.startsWith('unknown:')).length >= 20) return; // a caller can't fill the list by guessing names
  notice(product, `unknown:${service}`, `${caller} calls "${service}", a use case NexusHub doesn't have.`);
}
