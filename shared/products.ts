// Phase 9 (PR-1 A, PR-2 A, PR-3 B, owner 25 Nov): the one product list. Manifold is locked to stay inside NexusHub;
// Ashbound is the game product (Ashbound modular engine, TypeScript) with its engine code exam; Greyspace (the Unity
// game) is paused: read-only, its projects, runs and stale Unity exam kept, Resume on its page. YUGA is never a product.
// Pure: server, pages, tests.
export type Product = { id: string; name: string; color: string; what: string; locked?: boolean; pausedByDefault?: boolean; exams: string[]; match: RegExp };

export const PRODUCT_LIST: Product[] = [
  { id: 'manifold', name: 'Manifold', color: '#9be7ff', what: 'MANIFOLD OS · strategy work (paper money only)', locked: true,
    exams: ['manifold.supervisor', 'manifold.supervisor_check', 'manifold.heartbeat_assess', 'manifold.strategy_generation', 'manifold.validator'], match: /manifold/i },
  { id: 'ashbound', name: 'Ashbound', color: '#ffb35a', what: 'game product · Ashbound modular engine (TypeScript)', exams: ['ashbound.engine_code'], match: /ashbound/i },
  { id: 'greyspace', name: 'Greyspace', color: '#b9a6ff', what: 'Unity game · paused, read-only', pausedByDefault: true, exams: ['greyspace.unity_code'], match: /greyspace/i },
  { id: 'cineforge', name: 'CineForge', color: '#ff9a5a', what: 'video generation product', exams: [], match: /cineforge/i },
  { id: 'sideshow', name: 'SIDESHOW', color: '#5affc0', what: 'Unity 6 game toolkit', exams: [], match: /sideshow/i },
];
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
  return [...new Set(services.filter((s) => servesProduct(p, s)).map((s) => s.dataRule.split('. ')[0].replace(/\.$/, '').trim()))].filter((r) => r && !/^No model/.test(r));
}
