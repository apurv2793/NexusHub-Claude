// Chat redesign phase 1 (owner, 5 Dec): the dock. One live terminal per AI provider, shared by every chat; each
// provider is one card. NexusHub writes desk/in.md and TYPES one line; the owner presses Enter, always.
export interface ProviderCard {
  id: string; // lowercase, also the desk folder and answer file name
  name: string;
  color: string; // #rrggbb
  bin: string; // the program (an env NEXUSHUB_<ID>_CMD may stand it in, e.g. scripts/paste-standin.sh on SIT)
  start: string; // what is typed when the tool is not running yet: {bin} and {line} are filled in
  launchOnly?: boolean; // the tool cannot take a prompt at start (Kimi): {bin} alone, the pointer once it runs
  settings?: 'qwen' | 'claude' | null; // write-limit settings file NexusHub puts in the desk (seatTools.ts)
}

export const DEFAULT_CARDS: ProviderCard[] = [
  { id: 'qwen', name: 'Qwen', color: '#ffd15a', bin: 'qwen', start: '{bin} -i "{line}"', settings: 'qwen' },
  { id: 'agy', name: 'Antigravity', color: '#6fb6ff', bin: 'agy', start: '{bin} --mode=accept-edits -i "{line}"', settings: null },
  { id: 'kimi', name: 'Kimi', color: '#3fe0d0', bin: 'kimi', start: '{bin}', launchOnly: true, settings: null },
  { id: 'claude-code', name: 'Claude', color: '#ff9a5a', bin: 'claude', start: '{bin} "{line}"', settings: 'claude' },
];

export const answerName = (id: string) => `${id}.answer.md`;
/** The one line typed when the tool already runs (and carried inside the start command when it doesn't). */
export const pointerLine = (id: string) => `Read in.md in this folder and follow it. Save your full answer, and nothing else, to ${answerName(id)} in this folder.`;
/** The start command for this card, with the program as given (already quoted by the caller if needed). */
export const startLine = (c: ProviderCard, bin: string) => c.start.replace('{bin}', bin).replace('{line}', pointerLine(c.id));

const ID = /^[a-z][a-z0-9-]{1,30}$/;
const BIN = /^[\w./-]+$/;
const FORBIDDEN = /[;&|`<>\\]|\$\(/;
/** null when the card is fine, else a plain sentence saying what is wrong. */
export function checkCard(c: unknown): string | null {
  if (!c || typeof c !== 'object') return 'Each provider is a card with id, name, colour, program and start command.';
  const x = c as Record<string, unknown>;
  if (typeof x.id !== 'string' || !ID.test(x.id)) return 'The id is 2–31 lowercase letters, digits or dashes, starting with a letter.';
  if (typeof x.name !== 'string' || !x.name.trim() || x.name.length > 40) return 'The name is 1–40 characters.';
  if (typeof x.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(x.color)) return 'The colour is #rrggbb.';
  if (typeof x.bin !== 'string' || !BIN.test(x.bin)) return 'The program is one word or path (letters, digits, . / - _).';
  if (typeof x.start !== 'string' || !x.start.includes('{bin}')) return 'The start command must contain {bin}.';
  if (FORBIDDEN.test(x.start)) return 'The start command may not chain or substitute commands (; & | ` < > \\ $( are not allowed).';
  if (!x.launchOnly && !x.start.includes('{line}')) return 'The start command must contain {line} (or mark the tool launch-only).';
  if (x.settings !== undefined && x.settings !== null && x.settings !== 'qwen' && x.settings !== 'claude') return 'settings is qwen, claude or empty.';
  return null;
}

/** Columns in the dock's "all" layout; 0 = too many, use tabs (spec part 12). */
export const dockCols = (n: number) => (n <= 4 ? Math.max(n, 1) : n <= 6 ? 3 : 0);
