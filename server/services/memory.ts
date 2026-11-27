import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { modelRegistry, writeJsonAtomic } from '../modelRegistry.ts';
import { state } from '../state.ts';
import { TRASH_DIR } from '../trash.ts';
import { fileHeader, isCloudKey, lessonLine, lessonState, modelOf, parseLessons, type About, type Draft, type Lesson } from '../../shared/memory.ts';

// Phase 7a (PJ-5 C, ST-2 A): the memory service. Lessons live in plain files the owner can open; drafts wait in
// drafts.json until the owner keeps or bins them. Nothing here ever calls a cloud model.
export const MEMORY_DIR = () => process.env.NEXUSHUB_MEMORY_DIR || path.join(ROOT_DIR, 'data', 'memory');
const safe = (k: string) => k.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 120);
const fileOf = (a: About) => path.join(MEMORY_DIR(), a.kind === 'model' ? 'models' : 'templates', `${safe(a.key)}.md`);
const DRAFTS = () => path.join(MEMORY_DIR(), 'drafts.json');

export function allLessons(): Lesson[] {
  return (['models', 'templates'] as const).flatMap((d) => {
    const dir = path.join(MEMORY_DIR(), d);
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((f) => f.endsWith('.md')).flatMap((f) => parseLessons(fs.readFileSync(path.join(dir, f), 'utf8')));
  });
}
function writeAbout(a: About, ls: Lesson[]) {
  const f = fileOf(a);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, fileHeader(a) + ls.map(lessonLine).join('\n') + (ls.length ? '\n' : ''));
  fs.renameSync(tmp, f);
}
const sameAbout = (a: About, b: About) => a.kind === b.kind && a.key === b.key;
export function saveLesson(l: Lesson) {
  const mine = allLessons().filter((x) => sameAbout(x.about, l.about));
  const i = mine.findIndex((x) => x.id === l.id);
  if (i >= 0) mine[i] = l; else mine.push(l);
  writeAbout(l.about, mine);
}
/** Remove = a copy of the line goes to the Trash first; nothing is hard-deleted. */
export function removeLesson(l: Lesson) {
  fs.mkdirSync(TRASH_DIR(), { recursive: true });
  fs.writeFileSync(path.join(TRASH_DIR(), `lesson-${safe(l.about.key)}-${l.id}-${Date.now()}.md`), `${lessonLine(l)}\n`);
  writeAbout(l.about, allLessons().filter((x) => sameAbout(x.about, l.about) && x.id !== l.id));
}
export const readDrafts = (): Draft[] => { try { return JSON.parse(fs.readFileSync(DRAFTS(), 'utf8')) as Draft[]; } catch { return []; } };
export const writeDrafts = (ds: Draft[]) => { fs.mkdirSync(MEMORY_DIR(), { recursive: true }); writeJsonAtomic(DRAFTS(), ds.slice(-300)); };

// ---- fingerprints: which version of a local model is installed now (Ollama's digest; else its register entry).
const seen = new Map<string, string | null>(); // `${provider}|${model}` → fingerprint as last read
export async function fingerprint(providerId: string | undefined, model: string): Promise<string | null> {
  const p = state.providers.find((x) => x.id === providerId);
  let fp: string | null = null;
  if (p?.type === 'ollama') {
    try {
      const r = await fetch(`${p.baseUrl.replace(/\/+$/, '')}/api/tags`, { signal: AbortSignal.timeout(5000) });
      const d = r.ok ? ((await r.json()) as { models?: Array<{ name: string; digest?: string }> }).models?.find((m) => m.name === model)?.digest : undefined;
      fp = d ? `ollama:${d.slice(0, 12)}` : null;
    } catch { fp = null; }
  } else {
    const e = modelRegistry().models[model] as Record<string, unknown> | undefined;
    if (e) { const { notes: _n, owner_note: _o, ...rest } = e; fp = `reg:${crypto.createHash('sha1').update(JSON.stringify(rest)).digest('hex').slice(0, 12)}`; }
  }
  seen.set(`${providerId}|${model}`, fp);
  return fp;
}
/** Read the version of every local model a lesson is about (each call waits at most ~5 s per machine). */
export async function refreshFingerprints() {
  const pairs = new Set(allLessons().filter((l) => l.about.kind === 'model' && !isCloudKey(l.about.key)).map((l) => `${l.provider}|${l.about.key}`));
  await Promise.all([...pairs].map((k) => { const [p, m] = k.split('|'); return fingerprint(p === 'undefined' ? undefined : p, m); }));
}
export const fpNow = (l: Lesson) => (l.about.kind === 'model' && !isCloudKey(l.about.key) ? seen.get(`${l.provider}|${l.about.key}`) : null);
export const stateOf = (l: Lesson) => lessonState(l, fpNow(l));

/** The lessons a new turn carries in its prompt: kept, switched on, and still the version they were kept on. A seat
 *  gets its model's lessons; every stage of a recipe chat also gets the recipe's (`recipe:<id>`). */
export function lessonsFor(key: string): Array<{ id: string; text: string }> {
  if (key === 'you') return [];
  const [kind, k] = key.startsWith('recipe:') ? ['recipe', key.slice(7)] : ['model', modelOf(key)];
  return allLessons().filter((l) => l.about.kind === kind && l.about.key === k && stateOf(l).use).map((l) => ({ id: l.id, text: l.text }));
}

let timer: NodeJS.Timeout | null = null;
/** Versions are read at start and every 10 minutes, so a model update takes its lessons out of prompts. */
export function startMemory() {
  void refreshFingerprints().catch(() => undefined);
  timer ??= setInterval(() => void refreshFingerprints().catch(() => undefined), 10 * 60_000);
  timer.unref();
}
