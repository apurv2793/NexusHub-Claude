import fs from 'node:fs';
import path from 'node:path';
import { drafter, drafterOpts, localComplete, stripThinking } from './brain.ts';
import { runFolder } from './runs.ts';

// Chat redesign phase 2 (owner, 5 Dec, spec §4.1): each AI's memory of each chat, kept by NexusHub in the chat's own
// folder (memory/<provider>.md) and put at the top of the next in.md. It survives any restart and works for any tool.
// Past NOTE_MAX words the older answers are shortened by the local drafter (never a cloud model); the newest answer
// is never shortened. When the drafter is out, the oldest answers are dropped with a line saying so.
export const NOTE_MAX = () => Number(process.env.NEXUSHUB_NOTE_MAX_WORDS) || 1500;
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
export const notePath = (owner: string, provider: string) => path.join(runFolder(owner), 'memory', `${provider}.md`);
export function noteOf(owner: string, provider: string): string {
  try { return fs.readFileSync(notePath(owner, provider), 'utf8'); } catch { return ''; }
}
const busy = new Set<string>();
/** Starts every entry, so an answer's own "## " headings never split it (5 Dec, found on SIT). */
export const ENTRY = '<!-- nexushub: answer -->\n';

/** Add a filed answer; shorten when too long; copy to the owner's vault. Resolves when all of that is done. */
export async function addToNote(owner: string, provider: string, label: string, text: string) {
  const f = notePath(owner, provider);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.appendFileSync(f, `${ENTRY}## ${label}\n\n${text.trim()}\n\n`);
  if (words(noteOf(owner, provider)) > NOTE_MAX() && !busy.has(f)) {
    busy.add(f);
    try { await shorten(owner, provider); } finally { busy.delete(f); }
  }
  mirror(owner, provider);
}

/** Entries of a note, split on the entry marker (the first may be an earlier shortening). */
const entries = (note: string) => note.split(/(?=<!-- nexushub: answer -->\n)/).filter((e) => e.trim());

async function shorten(owner: string, provider: string) {
  const note = noteOf(owner, provider), all = entries(note);
  if (all.length < 2) return;
  const older = all.slice(0, -1).join(''), newest = all[all.length - 1];
  let head: string;
  try {
    const d = drafter();
    const ask = `Below are earlier answers one AI (${provider}) gave in one chat. Shorten them into a summary of at most 400 words for that same AI to read before its next turn. Keep every decision, fact, number, name, agreement and open question; drop wording. Write only the summary.\n\n${older}`;
    const out = stripThinking(await localComplete(d.provider, d.model, '', ask, { timeoutMs: 120_000, ...drafterOpts(d, 700) })).trim();
    if (!out) throw new Error('empty');
    head = `${ENTRY}## Earlier answers, shortened by ${d.model}\n\n${out}\n\n`;
  } catch {
    // ponytail: drop oldest whole answers until it fits; the drafter shortens next time it is back.
    const keep = all.slice(0, -1);
    let dropped = 0;
    while (keep.length && words(keep.join('') + newest) > NOTE_MAX()) { keep.shift(); dropped++; }
    head = `${ENTRY}## Earlier answers\n\n(${dropped} earlier answer${dropped === 1 ? '' : 's'} dropped to keep this note short: the local AI was out.)\n\n${keep.join('')}`;
  }
  // An answer filed while the drafter was busy stays: only the part that was shortened is replaced.
  const now = noteOf(owner, provider);
  if (now.startsWith(older)) fs.writeFileSync(notePath(owner, provider), head + now.slice(older.length));
}

/** One-way copy into the owner's Obsidian vault (NEXUSHUB_VAULT_DIR; off when unset or missing). The AIs never read it. */
function mirror(owner: string, provider: string) {
  const vault = process.env.NEXUSHUB_VAULT_DIR;
  if (!vault || !fs.existsSync(vault)) return;
  const dir = path.join(vault, 'NexusHub-Chats', owner);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${provider}-memory.md`), `<!-- Copied by NexusHub from ${notePath(owner, provider)}; edits here are not read back. -->\n\n${noteOf(owner, provider)}`);
}
