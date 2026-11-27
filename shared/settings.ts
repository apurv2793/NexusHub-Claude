// The one list of settings the owner can change in Settings (spec: "one list per kind", owner 19 Nov 2026).
// Owner switches that change routing or spending (Kimi, paid API scope) are NOT here: they stay in
// the code / owner files until their own Confirm flow is built. Guardrails are never here (shared/guardrails.ts).
export interface SettingDef { key: string; section: string; words: string; values: string[]; default: string }

export const SETTINGS: SettingDef[] = [
  { key: 'appearance.search', section: 'Appearance', words: 'Search', values: ['off', 'on'], default: 'off' },
  { key: 'appearance.panels', section: 'Appearance', words: 'Panels', values: ['rows', 'mondrian'], default: 'rows' },
  { key: 'appearance.motion', section: 'Appearance', words: 'Motion', values: ['on', 'reduced'], default: 'on' },
  // Phase 10 (page 9): what reaches the phone. "When you have time" items always stay in the app.
  { key: 'notifications.stopping', section: 'Notifications', words: 'Stopping a run → your phone', values: ['on', 'off'], default: 'on' },
  { key: 'appearance.density', section: 'Appearance', words: 'Density', values: ['comfortable', 'compact'], default: 'comfortable' },
];
