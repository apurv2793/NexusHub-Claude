// Phase 5d (NC-1 v3, NC-3): what a run will ask of the owner, shown on the New chat "Before you start" card.
import { scoredRounds, type Judging } from './judging.ts';

/** Products whose work stays on the owner's machines: cloud AIs are never used there (owner rule). */
export const LOCAL_ONLY_PRODUCTS = ['Manifold'];
/** PJ-1 A (owner 25 Nov): set in Space & rules; locked on for a product on the list. */
export const staysInside = (p: { product?: string | null; staysInside?: boolean } | null | undefined) => !!p && (p.staysInside === true || (!!p.product && LOCAL_ONLY_PRODUCTS.includes(p.product)));

/** Phase 8c (MD-3 A): Antigravity serves Gemini, Claude and GPT-OSS models; its seats read "Antigravity · <model>". */
export const AGY_FAMILIES = ['Gemini', 'Claude', 'GPT-OSS'] as const;
export const agyFamily = (model: string): string => (/^gemini/i.test(model) ? 'Gemini' : /^claude/i.test(model) ? 'Claude' : /^gpt[-\s]?oss/i.test(model) ? 'GPT-OSS' : 'Other');
/** The tile's groups, in order; "Other" only when a model fits none (listed, never dropped). */
export function agyFamilies(models: string[]): Array<[string, string[]]> {
  const all: Array<[string, string[]]> = [...AGY_FAMILIES, 'Other'].map((f) => [f, models.filter((m) => agyFamily(m) === f)]);
  return all.filter(([f, ms]) => f !== 'Other' || ms.length);
}

/** Owner-driven tools: NexusHub types, the owner presses Enter. */
export const OWNER_DRIVEN: Record<string, string> = { 'cloud:alibaba': 'Qwen', 'cloud:gemini': 'Antigravity', 'cloud:kimi': 'Kimi' };

/** Enters the owner will press: one per owner-driven turn. A debate seat speaks every round; an owner-driven judge
 *  gives the verdict plus its round scores; Kimi's first turn takes two (its start command can't carry the turn). */
export function entersOwed(o: { mode: string; rounds: number; judging?: Judging; seats: Array<{ key: string }>; judge?: { key: string } | null }) {
  const per = o.mode === 'debate' ? o.rounds : 1;
  const parts: Array<{ who: string; n: number }> = [];
  const add = (key: string, turns: number) => {
    const who = OWNER_DRIVEN[key];
    if (!who || turns <= 0) return;
    const x = parts.find((p) => p.who === who) ?? (parts.push({ who, n: 0 }), parts[parts.length - 1]);
    x.n += turns + (key === 'cloud:kimi' ? 1 : 0);
  };
  for (const s of o.seats) add(s.key, per);
  if (o.mode === 'debate' && o.judge) add(o.judge.key, 1 + scoredRounds(o.judging ?? 'standard', o.rounds).length);
  return { total: parts.reduce((t, p) => t + p.n, 0), parts };
}
