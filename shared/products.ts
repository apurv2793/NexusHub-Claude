// Phase 9 (PR-1 A, PR-2 A, PR-3 B, owner 25 Nov): the one product list. Manifold is locked to stay inside NexusHub;
// Ashbound is the game product (Ashbound modular engine, TypeScript) with its engine code exam; Greyspace (the Unity
// game) is paused: read-only, its projects, runs and stale Unity exam kept, Resume on its page. YUGA is never a product.
// Pure: server, pages, tests.
// Step 10: products made in NexusHub (data/products.json) join this list while it runs: see setCustomProducts.
import { LOCAL_ONLY_PRODUCTS } from './runPlan.ts';
/** `hideAnswers` (Manifold, owner 29 Nov): its questions and answers are never shown in its Gallery or used as examples. */
export type Product = { id: string; name: string; color: string; what: string; locked?: boolean; hideAnswers?: boolean; pausedByDefault?: boolean; custom?: boolean; rules?: string[]; exams: string[]; match: RegExp };
export type CustomUseCase = { key: string; label: string; description: string; primary: { provider: string; model: string }; fallback: { provider: string; model: string } | null; deadlineSeconds: number };
export type CustomProduct = { id: string; name: string; what: string; color: string; locked: boolean; keepDays: number; rules: string[]; useCases: CustomUseCase[]; createdAt: string; fromProject: string | null };

export const PRODUCT_LIST: Product[] = [
  { id: 'manifold', name: 'Manifold', color: '#9be7ff', what: 'MANIFOLD OS · strategy work (paper money only)', locked: true, hideAnswers: true,
    exams: ['manifold.supervisor', 'manifold.supervisor_check', 'manifold.heartbeat_assess', 'manifold.strategy_generation', 'manifold.validator'], match: /manifold/i },
  { id: 'ashbound', name: 'Ashbound', color: '#ffb35a', what: 'game product · Ashbound modular engine (TypeScript)', exams: ['ashbound.engine_code'], match: /ashbound/i },
  { id: 'greyspace', name: 'Greyspace', color: '#b9a6ff', what: 'Unity game · paused, read-only', pausedByDefault: true, exams: ['greyspace.unity_code'], match: /greyspace/i },
  { id: 'cineforge', name: 'CineForge', color: '#ff9a5a', what: 'video generation product', exams: [], match: /cineforge/i },
  { id: 'sideshow', name: 'SIDESHOW', color: '#5affc0', what: 'Unity 6 game toolkit', exams: [], match: /sideshow/i },
];
const BUILT_IN = PRODUCT_LIST.length, BUILT_IN_LOCAL = LOCAL_ONLY_PRODUCTS.length;
/** The made products, after the five built in (which never change). In place, so every holder of the list sees them.
 *  A made product is found by its short name only ("ink." in "ink.story_ideas"), never by a word in a text. */
export function setCustomProducts(made: Array<Pick<CustomProduct, 'id' | 'name' | 'what' | 'color' | 'locked'> & { rules?: string[] }>) {
  PRODUCT_LIST.splice(BUILT_IN, PRODUCT_LIST.length, ...made.map((p) => ({ id: p.id, name: p.name, color: p.color, what: p.what, locked: p.locked, custom: true, rules: p.rules ?? [], exams: [], match: new RegExp(`^${p.id}\\.`) })));
  LOCAL_ONLY_PRODUCTS.splice(BUILT_IN_LOCAL, LOCAL_ONLY_PRODUCTS.length, ...made.filter((p) => p.locked).map((p) => p.name));
}
/** By id ("greyspace") or by the name a project stores ("Greyspace"). */
export const productOf = (idOrName: string | null | undefined) => (idOrName ? PRODUCT_LIST.find((p) => p.id === idOrName.toLowerCase() || p.name.toLowerCase() === idOrName.toLowerCase()) : undefined);
export const pausedWords = (name: string) => `${name} is paused (read-only): its history stays, nothing new starts. Resume it on its Products page first.`;
/** Does this service belong to the product? (CineForge services carry it in their notes; the rest by id prefix.) */
export const servesProduct = (p: Product, s: { id: string; notes?: string }) =>
  !/yuga/i.test(s.id) && (p.id === 'cineforge' ? /cineforge/i.test(s.notes ?? '') : s.id.split('.')[0] === p.id);
/** A product's own rules, read from its services' data rules (first sentence each, no repeats). Read-only. */
export function productRules(idOrName: string, services: Array<{ id: string; notes?: string; dataRule: string }>): string[] {
  const p = productOf(idOrName);
  if (!p) return [];
  return [...new Set([...(p.rules ?? []), ...services.filter((s) => servesProduct(p, s)).map((s) => s.dataRule.split('. ')[0].replace(/\.$/, '').trim())])].filter((r) => r && !/^No model/.test(r));
}
