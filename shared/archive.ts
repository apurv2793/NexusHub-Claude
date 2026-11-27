// Phase 7b (PJ-4, owner 25–26 Nov): which runs the archive may offer. A run is one chat. Pure: server, page, tests.
type C = { id: string; updatedAt: string; reopenedAt?: string | null; entries: Array<{ rating?: number | null; answers: Array<{ state: string; kept?: boolean }> }> };
export type Skip = 'new' | 'star' | 'lesson' | 'busy';
export const OFFER_EVERY_DAYS = 7;
export const SKIP_WORDS: Record<Exclude<Skip, 'new'>, string> = { star: '★ runs (a kept answer or rated ★4+)', lesson: 'runs behind a lesson you kept', busy: 'runs with a turn still waiting or running' };

/** Why a chat is not offered (null = it may be archived). `lessonChats` = chats a kept lesson came from. */
export function archiveSkip(c: C, lessonChats: Set<string>, days: number, now = Date.now()): Skip | null {
  const last = Math.max(Date.parse(c.updatedAt) || 0, Date.parse(c.reopenedAt ?? '') || 0);
  if (now - last < days * 86_400_000) return 'new';
  if (c.entries.some((e) => (e.rating ?? 0) >= 4 || e.answers.some((a) => a.kept))) return 'star';
  if (lessonChats.has(c.id)) return 'lesson';
  if (c.entries.some((e) => e.answers.some((a) => a.state !== 'done' && a.state !== 'error'))) return 'busy';
  return null;
}
/** The owner is asked at most once a week ("Not now" and Confirm both count as asked). */
export const offerDue = (lastAskedAt: string | null, now = Date.now()) => !lastAskedAt || now - Date.parse(lastAskedAt) >= OFFER_EVERY_DAYS * 86_400_000;
