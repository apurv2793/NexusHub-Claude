// The one list of settings the owner can change in Settings (spec: "one list per kind", owner 19 Nov 2026).
// Owner switches that change routing or spending are in OWNER_SWITCHES below. Guardrails are never here (shared/guardrails.ts).
export interface SettingDef { key: string; section: string; words: string; values: string[]; default: string }

/** Owner switches (28 Nov): one that is not a standing rule changes from Settings only after Confirm, and lands in the
 *  change log with Undo. A standing rule (`standing` = why) is shown greyed and the server refuses to change it. */
export interface SwitchDef extends SettingDef { standing: string | null }
export const OWNER_SWITCHES: SwitchDef[] = [
  { key: 'switch.kimi', section: 'Owner switches', words: 'Kimi', values: ['off', 'on'], default: 'off', standing: 'Kimi is off by a guardrail. You can switch it on for one chat, inside that chat.' },
  { key: 'switch.paidApi', section: 'Owner switches', words: 'Paid API scope', values: ['none'], default: 'none', standing: 'No paid API without a scope you give Claude in a session.' },
];

export const SETTINGS: SettingDef[] = [
  { key: 'appearance.search', section: 'Appearance', words: 'Search', values: ['off', 'on'], default: 'off' },
  { key: 'appearance.panels', section: 'Appearance', words: 'Panels', values: ['rows', 'mondrian'], default: 'rows' },
  { key: 'appearance.motion', section: 'Appearance', words: 'Motion', values: ['on', 'reduced'], default: 'on' },
  // Phase 10 (page 9): what reaches the phone. "When you have time" items always stay in the app.
  { key: 'notifications.stopping', section: 'Notifications', words: 'Stopping a run → your phone', values: ['on', 'off'], default: 'on' },
  { key: 'appearance.density', section: 'Appearance', words: 'Density', values: ['comfortable', 'compact'], default: 'comfortable' },
];
