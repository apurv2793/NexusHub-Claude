// Phase 7a (PJ-5 C, ST-2 A, owner 25–26 Nov): lessons. A lesson is one short line about a model or a recipe that the
// owner kept from a local draft. It enters a prompt only when it is kept, its "add to prompts" switch is on and its
// model is the version it was kept on (local: same fingerprint; cloud: under 60 days old). Pure: server, page, tests.

export type About = { kind: 'model' | 'recipe'; key: string; label: string };
export type Lesson = { id: string; text: string; about: About; at: string; src: string; fp: string | null; on: boolean; provider?: string };
export type Draft = { id: string; text: string; about: About; at: string; src: string; by: string; state: 'waiting' | 'binned'; provider?: string };
export type LessonState = { use: boolean; check: string | null };

export const CLOUD_DAYS = 60;
/** A seat's model as lessons name it: the model id for a local seat, the tool key for a cloud one. */
export const modelOf = (key: string) => (key.startsWith('local:') ? key.slice(key.indexOf('/') + 1) : key);
export const isCloudKey = (key: string) => key.startsWith('cloud:');

/** May this lesson go into a prompt now? `fpNow` is the model's fingerprint as just read (undefined = not read). */
export function lessonState(l: Lesson, fpNow: string | null | undefined, now = Date.now()): LessonState {
  if (l.about.kind === 'recipe') return { use: l.on, check: null };
  if (isCloudKey(l.about.key)) {
    const days = (now - Date.parse(l.at)) / 86_400_000;
    return days > CLOUD_DAYS ? { use: false, check: `kept ${Math.floor(days)} days ago: a cloud model can change without telling, so check it again` } : { use: l.on, check: null };
  }
  if (fpNow === undefined || fpNow === null) return { use: false, check: null }; // can't tell the version now: never in a prompt (fails closed)
  return fpNow !== l.fp ? { use: false, check: 'the model changed version since you kept it' } : { use: l.on, check: null };
}

// ---- plain files: data/memory/models/<model>.md and data/memory/templates/<recipe>.md, one lesson per line.
// The line reads as text; the comment keeps what NexusHub needs (date, source run, fingerprint, switch).
const ESC = (s: string) => s.replace(/-->/g, '−−>').replace(/\n/g, ' ');
export const lessonLine = (l: Lesson) => `- ${ESC(l.text)} · ${l.at.slice(0, 10)} · from ${l.src} · ${l.on ? 'in prompts' : 'not in prompts'} <!-- ${ESC(JSON.stringify(l))} -->`;
export function parseLessons(md: string): Lesson[] {
  return md.split('\n').flatMap((line) => {
    const m = /<!--\s*(\{.*\})\s*-->\s*$/.exec(line);
    try { const l = m ? (JSON.parse(m[1].replace(/−−>/g, '-->')) as Lesson) : null; return l?.id && l.text && l.about ? [l] : []; } catch { return []; }
  });
}
export const fileHeader = (a: About) => `# Lessons · ${a.kind === 'model' ? 'model' : 'recipe'} ${a.label}\n\nOne lesson per line, kept by the owner in NexusHub (Settings → Memory). Edit there, not here.\n\n`;

/** "Not helping?": in prompts for 5+ rated questions, and their ★ average is no better than the same model's without it. */
export function notHelping(withIt: Array<number | null>, without: Array<number | null>): string | null {
  const r = (xs: Array<number | null>) => xs.filter((x): x is number => typeof x === 'number');
  const w = r(withIt), wo = r(without);
  if (withIt.length < 5) return null;
  const avg = (xs: number[]) => xs.reduce((t, x) => t + x, 0) / xs.length;
  if (!w.length) return `in prompts for ${withIt.length} runs, none rated`;
  if (!wo.length) return null;
  return avg(w) <= avg(wo) ? `${withIt.length} runs with it: ★ ${avg(w).toFixed(1)}, without it ★ ${avg(wo).toFixed(1)}: no gain` : null;
}

/** The block a prompt gets (the {lessons} blank, or added at the end). */
export const lessonsBlock = (ls: Array<{ text: string }> | undefined) => (ls?.length ? `Lessons the owner approved for this work:\n${ls.map((l) => `- ${l.text}`).join('\n')}` : '');
