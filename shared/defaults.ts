// Phase 5f (ST-4 A, owner 26 Nov): "Your defaults", one file every page reads. Defaults apply to new chats, recipes
// and projects; each chat can still change its own. Standing rules are shown read-only and change only by telling
// Claude in a session.
export const OPTIONS = {
  chatView: ['sentences', 'track'],
  judging: ['standard', 'thorough'],
  roundReview: ['each', 'auto'],
  cliPrompts: ['review', 'auto'],
  context: ['full', 'summary', 'none'],
  archiveAfterDays: [90, 180, 365],
  lessonsInPrompts: ['off', 'on'],
  homeOpensOn: ['all', 'chats', 'projects', 'models'],
} as const;
export type Defaults = { [K in keyof typeof OPTIONS]: (typeof OPTIONS)[K][number] };
export const RECOMMENDED: Defaults = { chatView: 'sentences', judging: 'standard', roundReview: 'each', cliPrompts: 'review', context: 'full', archiveAfterDays: 180, lessonsInPrompts: 'off', homeOpensOn: 'all' };
/** Where each default applies (the Settings page groups them this way, phase 11). */
export const GROUPS: Record<keyof Defaults, string> = { chatView: 'Chats', judging: 'Chats', roundReview: 'Chats', cliPrompts: 'Chats', context: 'Recipes', archiveAfterDays: 'Projects', lessonsInPrompts: 'Lessons', homeOpensOn: 'Home' };
export const STANDING_RULES = ['One chat turn at a time per machine', '24 GB memory floor · quiet hours 04:30–07:45 and 18:10–18:45 UAE', 'Manifold stays inside NexusHub'];

const isKey = (k: string): k is keyof Defaults => k in OPTIONS;
/** The values in `v` that are known keys with allowed values; anything else is dropped (or reported in `bad`). */
export function cleanDefaults(v: unknown, bad?: string[]): Partial<Defaults> {
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v && typeof v === 'object' ? v : {})) {
    if (isKey(k) && (OPTIONS[k] as readonly unknown[]).includes(x)) out[k] = x;
    else bad?.push(k);
  }
  return out as Partial<Defaults>;
}
