// Chat redesign phase 3 (owner, 5 Dec; spec §3): every recipe is a chain of blocks. This file holds the pure parts:
// the structured lines NexusHub reads from answers (READY / NOT YET, "I accept", VOTE, SIGN), the tally, step keys.
// Lenient about formatting (bold, bullets, case, dash kinds); strict about meaning.

const strip = (l: string) => l.replace(/^[\s>*#_-]*\**\s*/, '').replace(/\*\*/g, '').trim();
const SEP = /^\s*[:—–-]?\s*/;

/** The answer's READY / NOT YET ending: the LAST line that starts with one counts. null when there is none. */
export function readyOf(text: string): { ready: boolean; why: string } | null {
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = strip(lines[i]).match(/^(READY|NOT YET)\b(.*)$/i);
    if (m) return { ready: m[1].toUpperCase() === 'READY', why: m[2].replace(SEP, '').trim() };
  }
  return null;
}

/** "I accept: <AI> – <point>" lines. `names` maps dock ids to display names; either may be written. */
export function accepts(text: string, names: Record<string, string>): Array<{ of: string; point: string }> {
  const out: Array<{ of: string; point: string }> = [];
  const idOf = (n: string) => Object.entries(names).find(([id, name]) => [id, name].some((x) => x.toLowerCase() === n.trim().toLowerCase()))?.[0];
  for (const l of text.split('\n')) {
    const m = strip(l).match(/^I accept:\s*(.+?)\s+[–—-]\s+(.+)$/i);
    const id = m && idOf(m[1]);
    if (m && id) out.push({ of: id, point: m[2].trim() });
  }
  return out;
}

export type Tally = { count: Record<string, number>; points: Record<string, Array<{ point: string; by: string[] }>> };
/** Each AI's points accepted by the OTHERS (own points never count), each point once, with who accepted it. */
export function tally(answers: Record<string, string>, names: Record<string, string>): Tally {
  const points: Tally['points'] = Object.fromEntries(Object.keys(names).map((id) => [id, []]));
  for (const [by, text] of Object.entries(answers)) {
    for (const a of accepts(text, names)) {
      if (a.of === by) continue;
      const list = (points[a.of] ??= []);
      const key = a.point.toLowerCase().replace(/\s+/g, ' ');
      const p = list.find((x) => x.point.toLowerCase().replace(/\s+/g, ' ') === key);
      if (!p) list.push({ point: a.point, by: [by] });
      else if (!p.by.includes(by)) p.by.push(by);
    }
  }
  return { count: Object.fromEntries(Object.entries(points).map(([id, l]) => [id, l.length])), points };
}

/** "VOTE: <draft>" — the last one, matched to the draft labels; null when missing or not a draft. */
export function voteOf(text: string, labels: string[]): string | null {
  const ms = [...text.matchAll(/VOTE:\s*(?:draft\s+)?([\w-]+)/gi)];
  const v = ms.length ? ms[ms.length - 1][1].toLowerCase() : '';
  return labels.find((l) => l.toLowerCase() === v) ?? null;
}

/** "SIGN: yes" · "SIGN: yes with objection — <one line>" · "SIGN: no" (the last one counts). */
export function signOf(text: string): { sign: 'yes' | 'objection' | 'no'; objection: string } | null {
  const ms = [...text.replace(/\*\*/g, '').matchAll(/SIGN:\s*(yes with (?:one |an )?objection|yes|no)\b(.*)$/gim)];
  if (!ms.length) return null;
  const m = ms[ms.length - 1], kind = m[1].toLowerCase();
  if (kind.startsWith('yes with')) return { sign: 'objection', objection: m[2].replace(SEP, '').trim() };
  return { sign: kind === 'yes' ? 'yes' : 'no', objection: '' };
}

/** Step folder name: 01-positions, 02-standoff, 02-standoff-r3 (inside a loop). */
export const stepKey = (index: number, blockId: string, round = 1) => `${String(index + 1).padStart(2, '0')}-${blockId}${round > 1 ? `-r${round}` : ''}`;
