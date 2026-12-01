import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR, config } from '../config.ts';
import { modelRegistry } from '../modelRegistry.ts';
import { PRODUCT_LIST, servesProduct } from '../../shared/products.ts';

// Product extras step 5 (owner-approved design 29 Nov, §4 "History", decision W1): a product's History is one
// timeline, newest first: every decision about it (who, what, why) and one line per day of its calls, measured from the
// call log (counts, errors, median time — never the call text). A day opens its calls.
const FILE = () => process.env.NEXUSHUB_PRODUCT_HISTORY_FILE || path.join(ROOT_DIR, 'data', 'product-history.jsonl');
const UAE = 4 * 3600_000;
export type Decision = { at: string; product: string; what: string; why: string | null; by: Actor };
/** NexusHub has one admin token, so it can't tell the owner from Claude or a tool: it says "admin access", never "you". */
export type Actor = 'admin access' | 'NexusHub' | 'not verified';

/** The product that owns a use case (the register names it) or a service id, or null. */
export function productFor(key: string | null | undefined): string | null {
  if (!key || /yuga/i.test(key)) return null;
  if (key.startsWith('rated.')) return productFor(key.slice(6)); // a use case's "rated" exam
  const named = modelRegistry().useCases?.[key]?.product ?? '';
  return PRODUCT_LIST.find((p) => (named && p.match.test(named)) || key.split('.')[0] === p.id || servesProduct(p, { id: key, notes: modelRegistry().services?.[key]?.notes }))?.id ?? null;
}
/** Write one decision (append-only). A product of null (not a product's thing) writes nothing. */
export function recordDecision(product: string | null, what: string, why: string | null = null, by: Actor = 'admin access') {
  if (!product) return;
  const d: Decision = { at: new Date().toISOString(), product, what: what.slice(0, 300), why: why?.slice(0, 300) ?? null, by };
  try { fs.mkdirSync(path.dirname(FILE()), { recursive: true }); fs.appendFileSync(FILE(), `${JSON.stringify(d)}\n`); } catch { /* history never blocks the change itself */ }
}
export function decisions(product: string, sinceMs: number): Decision[] {
  let lines: string[] = [];
  try { lines = fs.readFileSync(FILE(), 'utf8').split('\n'); } catch { return []; }
  return lines.flatMap((l) => { try { const d = JSON.parse(l) as Decision; return d.product === product && Date.parse(d.at) >= sinceMs ? [{ ...d, by: d.by === 'admin access' || d.by === 'NexusHub' ? d.by : 'not verified' as const }] : []; /* early entries said "you" without knowing */ } catch { return []; } }).reverse();
}

export type Timing = { at: string; service: string; model: string | null; outcome: string; latencyMs: number; caller: string; answeredBy?: string; attempt?: boolean; beforeMs?: number; waitMs?: number };
/** What the product waited for the answer itself: the recipe's failed try and the model that then answered; never the planner wait. */
export const answerMs = (t: Timing) => t.latencyMs + (t.beforeMs ?? 0);
/** The call log, including files rotated out of it (service-timings-<date>.jsonl), newer than `sinceMs`. */
export function timings(sinceMs: number): Timing[] {
  const main = path.join(path.dirname(config.dbPath), 'service-timings.jsonl'), dir = path.dirname(main);
  let files = [main];
  try { files = [...fs.readdirSync(dir).filter((f) => /^service-timings-\d{4}-\d{2}-\d{2}(-\d+)?\.jsonl$/.test(f) && f.slice(16, 26) >= new Date(sinceMs).toISOString().slice(0, 10)).map((f) => path.join(dir, f)), main]; } catch { /* only the main file */ }
  return files.flatMap((f) => { try { return fs.readFileSync(f, 'utf8').split('\n'); } catch { return []; } })
    .flatMap((l) => { try { const t = JSON.parse(l) as Timing; return Date.parse(t.at) >= sinceMs && !t.attempt ? [t] : []; /* a recipe's failed try is not a call of its own */ } catch { return []; } });
}
const uaeDate = (iso: string) => new Date(Date.parse(iso) + UAE).toISOString().slice(0, 10);
const ownedBy = (product: string) => { const seen = new Map<string, boolean>(); return (t: Timing) => seen.get(t.service) ?? seen.set(t.service, productFor(t.service) === product).get(t.service)!; };
/** One line per UAE day: calls, errors, median time of answered calls, and how many a recipe answered. */
export function callDays(product: string, sinceMs: number) {
  const by = new Map<string, Timing[]>();
  for (const t of timings(sinceMs).filter(ownedBy(product))) { const d = uaeDate(t.at); (by.get(d) ?? by.set(d, []).get(d)!).push(t); }
  return [...by.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([date, ts]) => {
    const ok = ts.filter((t) => t.outcome === 'ok').map(answerMs).sort((a, b) => a - b);
    return { date, calls: ts.filter((t) => t.outcome !== 'queued').length, errors: ts.filter((t) => !['ok', 'queued'].includes(t.outcome)).length,
      p50Ms: ok.length ? ok[Math.floor((ok.length - 1) / 2)] : null, byRecipe: ts.filter((t) => t.answeredBy === 'recipe' && t.outcome === 'ok' && t.model?.startsWith('recipe:')).length, queued: ts.filter((t) => t.outcome === 'queued').length };
  });
}
/** That day's calls (newest first): time, service, model, outcome, time taken, caller. Never the text. */
export function callsOn(product: string, date: string) {
  const from = Date.parse(`${date}T00:00:00Z`) - UAE;
  const mine = ownedBy(product);
  return timings(from).filter((t) => mine(t) && uaeDate(t.at) === date).reverse().slice(0, 500)
    .map((t) => ({ at: t.at, service: t.service, model: t.model, outcome: t.outcome, latencyMs: answerMs(t), waitMs: t.waitMs ?? null, caller: t.caller, answeredBy: t.answeredBy ?? null }));
}
