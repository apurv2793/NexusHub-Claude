import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';
import { state } from '../state.ts';
import { toTrash } from '../trash.ts';
import { uid } from '../util.ts';
import { productFor } from './productHistory.ts';
import { keptForTraining, type ServiceCall } from './retention.ts';
import { modelRegistry } from '../modelRegistry.ts';
import { PRODUCT_LIST } from '../../shared/products.ts';
import type { TrackRun } from '../../shared/trackRecord.ts';

// Product extras step 7 (owner-approved design 29 Nov, §4 "Gallery", W3): (1) the answers NexusHub gave the product —
// the calls its services keep under their data rule (retainDays; deleted on time as today, nothing kept longer) — and
// (3) the product's finished work, which it sends back with one of its own caller keys. Both rated ★1–5 by you.
// Ratings go to an append-only log so a recipe's track record keeps them after the answer itself is deleted.
const RATINGS = () => process.env.NEXUSHUB_GALLERY_RATINGS_FILE || path.join(ROOT_DIR, 'data', 'gallery-ratings.jsonl');
const WORK = () => process.env.NEXUSHUB_PRODUCT_WORK_FILE || path.join(ROOT_DIR, 'data', 'product-work.json');
export const WORK_MAX = 300; // per product; older ones go to the Trash
type Rating = { at: string; product: string; kind: 'answer' | 'work'; id: string; stars: number; service?: string; recipeId?: string | null; version?: string | null; ms?: number | null };
export type WorkItem = { id: string; at: string; caller: string; service: string; title: string; text: string | null; url: string | null; ref: string | null };

export function ratings(): Map<string, Rating> {
  const m = new Map<string, Rating>(); // the newest rating of each item wins
  let lines: string[] = [];
  try { lines = fs.readFileSync(RATINGS(), 'utf8').split('\n'); } catch { return m; }
  for (const l of lines) { try { const r = JSON.parse(l) as Rating; m.set(`${r.kind}:${r.id}`, r); } catch { /* skip */ } }
  return m;
}
const readWork = (): Record<string, WorkItem[]> => { try { return JSON.parse(fs.readFileSync(WORK(), 'utf8')).products ?? {}; } catch { return {}; } };

/** Owner, 29 Nov: a locked product's (Manifold's) kept questions and answers are never shown in, or rated from, its Gallery. */
export const answersHidden = (productId: string) => PRODUCT_LIST.find((p) => p.id === productId)?.hideAnswers === true;
/** Verified answers (and a checker's negatives, and keep-forever services) outlive their date: null = kept. */
const keptUntil = (c: ServiceCall) => { const s = modelRegistry().services?.[c.service]; return s?.keepForever === true || keptForTraining(c, () => s?.keepNegatives === true) ? null : c.expiresAt; };
export function galleryOf(productId: string) {
  const rs = ratings(), cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
  const answers = answersHidden(productId) ? [] : state.serviceCalls.filter((c) => productFor(c.service) === productId).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200).map((c) => ({
    id: c.id, at: c.at, service: c.service, caller: c.caller, expiresAt: keptUntil(c), latencyMs: c.latencyMs,
    by: c.model.startsWith('recipe:') ? `⛓ ${c.recipeLabel ?? 'recipe'}` : `${c.model}${c.usedFallback ? ' (backup)' : ''}`,
    answeredBy: c.model.startsWith('recipe:') ? 'recipe' : c.usedFallback ? 'fallback' : 'model',
    question: cut(c.input.prompt, 600), answer: cut(c.output, 6000), stars: rs.get(`answer:${c.id}`)?.stars ?? null,
  }));
  const work = (readWork()[productId] ?? []).slice().reverse().map((w) => ({ ...w, stars: rs.get(`work:${w.id}`)?.stars ?? null }));
  return { answers, work, answersHidden: answersHidden(productId) };
}

export function rate(productId: string, kind: 'answer' | 'work', id: string, stars: number): string | null {
  let extra: Partial<Rating> = {};
  if (kind === 'answer') {
    const c = state.serviceCalls.find((x) => x.id === id && productFor(x.service) === productId);
    if (!c || answersHidden(productId)) return 'No kept answer with that id for this product (it may be past its data rule).';
    extra = { service: c.service, recipeId: c.model.startsWith('recipe:') ? c.model.slice(7) : null, version: c.recipeLabel ?? null, ms: c.latencyMs };
  } else if (!(readWork()[productId] ?? []).some((w) => w.id === id)) return 'No such finished work for this product.';
  fs.mkdirSync(path.dirname(RATINGS()), { recursive: true });
  fs.appendFileSync(RATINGS(), `${JSON.stringify({ at: new Date().toISOString(), product: productId, kind, id, stars, ...extra })}\n`);
  return null;
}

export function addWork(productId: string, w: Omit<WorkItem, 'id' | 'at'>): WorkItem {
  const all = readWork(), item: WorkItem = { id: uid('work'), at: new Date().toISOString(), ...w };
  const list = [...(all[productId] ?? []), item];
  for (const old of list.splice(0, Math.max(0, list.length - WORK_MAX))) toTrash('product-work', old.id, old);
  writeJsonAtomic(WORK(), { products: { ...all, [productId]: list } });
  return item;
}
export function removeWork(productId: string, id: string): boolean {
  const all = readWork(), w = (all[productId] ?? []).find((x) => x.id === id);
  if (!w) return false;
  toTrash('product-work', id, w);
  writeJsonAtomic(WORK(), { products: { ...all, [productId]: all[productId].filter((x) => x.id !== id) } });
  return true;
}

/** The recipe's product answers you rated, as track-record rows (they outlive the answers themselves). */
export function ratedProductRuns(recipeId: string): TrackRun[] {
  return [...ratings().values()].filter((r) => r.kind === 'answer' && r.recipeId === recipeId).map((r) => ({
    chatId: `call:${r.id}`, n: 0, mode: 'product call', q: `${r.service ?? ''} (a product call)`, thread: `${r.product} · Gallery`, at: r.at, rating: r.stars,
    tokens: null, measured: 0, turns: 1, ms: r.ms ?? null, flags: [], verdict: null, final: '', seats: '', rounds: 1, judging: null,
    version: (r.version ?? '—').replace(/ · published$/, ''), test: false, score: null,
  }));
}
