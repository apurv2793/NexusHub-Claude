// Phase 8a (MD-2 A, owner 25 Nov): a thinking model's levels (e.g. Inkling "high" / "medium") are separate rows on the
// Models page, each scored on its own. The first level listed is the model's default: a run or job that names no level
// ran at it. Pure: server, page, tests.
export const THINK_LEVELS = ['low', 'medium', 'high'] as const;
export type ThinkLevel = (typeof THINK_LEVELS)[number];
type Entry = { thinkLevels?: string[] };

export const isLevel = (v: unknown): v is ThinkLevel => typeof v === 'string' && (THINK_LEVELS as readonly string[]).includes(v);
/** The level a run, call or job used: its own, else the model's default (null: the model has no levels). */
export const levelOf = (t: { think?: string | null }, e: Entry | undefined): string | null => t.think ?? e?.thinkLevels?.[0] ?? null;
/** One register row per level ("m@high"), or a single row for a model without levels. */
export const levelRows = (id: string, e: Entry | undefined) =>
  e?.thinkLevels?.length ? e.thinkLevels.map((l) => ({ rowId: `${id}@${l}`, think: l as string | null, suffix: ` · ${l}` })) : [{ rowId: id, think: null as string | null, suffix: '' }];
