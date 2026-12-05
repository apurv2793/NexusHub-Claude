// Chat redesign (owner, 5 Dec): the dock. Each chat has its own window (live terminal) per AI, open until the chat is
// closed; each provider is one card. NexusHub writes the chat's in-file in the AI's desk and TYPES one line; the owner
// presses Enter, always. One desk folder per AI (trusted once), one in-file and answer file per chat inside it.
export interface ProviderCard {
  id: string; // lowercase, also the desk folder and answer file name
  name: string;
  color: string; // #rrggbb
  bin: string; // the program (an env NEXUSHUB_<ID>_CMD may stand it in, e.g. scripts/paste-standin.sh on SIT)
  start: string; // what is typed when the tool is not running yet: {bin} and {line} are filled in
  launchOnly?: boolean; // the tool cannot take a prompt at start (Kimi): {bin} alone, the pointer once it runs
  settings?: 'qwen' | 'claude' | null; // write-limit settings file NexusHub puts in the desk (seatTools.ts)
  // A tool that keeps its own sessions: the chat's window starts it with the chat's own id, and a window reopened
  // after a NexusHub restart resumes it. Without them the reopened window gets NexusHub's memory note instead.
  sessionStart?: string; // first start in a chat, with its own id: {bin} {session} {line}
  resume?: string; // a later start in the same chat: {bin} {session} {line}
}

export const DEFAULT_CARDS: ProviderCard[] = [
  { id: 'qwen', name: 'Qwen', color: '#ffd15a', bin: 'qwen', start: '{bin} -i "{line}"', settings: 'qwen', sessionStart: '{bin} --session-id {session} -i "{line}"', resume: '{bin} --resume {session} -i "{line}"' },
  { id: 'agy', name: 'Antigravity', color: '#6fb6ff', bin: 'agy', start: '{bin} --mode=accept-edits -i "{line}"', settings: null },
  { id: 'kimi', name: 'Kimi', color: '#3fe0d0', bin: 'kimi', start: '{bin}', launchOnly: true, settings: null },
  { id: 'claude-code', name: 'Claude', color: '#ff9a5a', bin: 'claude', start: '{bin} "{line}"', settings: 'claude', sessionStart: '{bin} --session-id {session} "{line}"', resume: '{bin} --resume {session} "{line}"' },
];

export const answerName = (id: string, chat: string) => `${id}.${chat}.answer.md`;
export const inName = (chat: string) => `in.${chat}.md`;
/** The one line typed when the chat's window already runs the tool (and carried inside the start command when not). */
export const pointerLine = (id: string, chat: string) => `Read ${inName(chat)} in this folder and follow it. Save your full answer, and nothing else, to ${answerName(id, chat)} in this folder.`;
/** A card command with its parts filled in: the program, the chat's session id, the pointer line. */
export const fill = (template: string, bin: string, id: string, chat: string, session = '') => template.replace('{bin}', bin).replace('{session}', session).replace('{line}', pointerLine(id, chat));
/** What NexusHub writes to the chat's in-file: the bare turn when there is nothing else, otherwise the AI's memory of
 *  this chat (only when its window starts fresh), then the knowledge the step allows (code, project map), then this turn. */
export function deskInput(note: string, extras: Array<{ title: string; text: string }>, input: string): string {
  if (!note.trim() && !extras.length) return input;
  const parts: string[] = [];
  if (note.trim()) parts.push(`# Your memory of this chat\n\nNexusHub keeps this from your own earlier answers in this chat.\n\n${note.trim()}`);
  for (const x of extras) parts.push(`# ${x.title}\n\n${x.text.trim()}`);
  parts.push(`# This turn\n\n${input}`);
  return `${parts.join('\n\n---\n\n')}\n`;
}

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
  for (const k of ['sessionStart', 'resume'] as const) {
    if (x[k] === undefined) continue;
    const v = x[k];
    if (typeof v !== 'string' || !v.includes('{bin}') || !v.includes('{session}') || !v.includes('{line}')) return `The ${k === 'resume' ? 'resume' : 'session start'} command must contain {bin}, {session} and {line}.`;
    if (FORBIDDEN.test(v)) return `The ${k === 'resume' ? 'resume' : 'session start'} command may not chain or substitute commands (; & | \` < > \\ $( are not allowed).`;
  }
  if ((x.sessionStart === undefined) !== (x.resume === undefined)) return 'A tool that keeps its own sessions needs both a session start and a resume command.';
  return null;
}

/** Columns in the dock's "all" layout; 0 = too many, use tabs (spec part 12). */
export const dockCols = (n: number) => (n <= 4 ? Math.max(n, 1) : n <= 6 ? 3 : 0);
