import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';
import { TRASH_DIR } from '../trash.ts';
import { runFolder } from './runs.ts';
import { runRows, type RunRow } from '../../shared/history.ts';
import { trackRuns, type TrackRun } from '../../shared/trackRecord.ts';

// Phase 7b (PJ-4, owner 25–26 Nov): old runs packed with maximum compression into data/archive/<project>/<chat>.nxrun.br
// (Brotli at its highest level, Node's own, no new library). A summary line per run stays outside the archive
// (index.json), so history and recipe stats never need to unpack. Archives are never deleted automatically; opening
// one puts the run back and moves the archive file to the Trash.
export const ARCHIVE_DIR = () => process.env.NEXUSHUB_ARCHIVE_DIR || path.join(ROOT_DIR, 'data', 'archive');
const INDEX = () => path.join(ARCHIVE_DIR(), 'index.json');
const OFFER = () => path.join(ARCHIVE_DIR(), 'offer.json');
const safe = (s: string) => s.replace(/[^\w.-]+/g, '_').slice(0, 80) || '_';

type PackedFile = { p: string; t: number; u?: string; b?: string };
const MAX = { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: zlib.constants.BROTLI_MAX_QUALITY, [zlib.constants.BROTLI_PARAM_LGWIN]: zlib.constants.BROTLI_MAX_WINDOW_BITS, [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT } };

/** Every file under `dir` plus `meta`, in one Brotli-packed buffer. Text stays text (packs smaller); anything else is
 *  base64. A link or other special entry is refused rather than silently left out. */
export function packFiles(dir: string, meta: unknown): Buffer {
  const files: PackedFile[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name), rel = path.relative(dir, p).split(path.sep).join('/');
      if (e.isDirectory()) { walk(p); continue; }
      if (!e.isFile()) throw new Error(`${rel} is not a plain file, so this run is not archived.`);
      const buf = fs.readFileSync(p), u = buf.toString('utf8'), t = fs.statSync(p).mtimeMs;
      files.push(Buffer.from(u, 'utf8').equals(buf) ? { p: rel, t, u } : { p: rel, t, b: buf.toString('base64') });
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return zlib.brotliCompressSync(Buffer.from(JSON.stringify({ schema: 1, meta, files })), MAX);
}
export function unpackFiles(buf: Buffer) {
  const v = JSON.parse(zlib.brotliDecompressSync(buf).toString('utf8')) as { schema: number; meta: unknown; files: PackedFile[] };
  if (v.schema !== 1) throw new Error(`This archive is from another version (schema ${v.schema}).`);
  const bytes = (f: PackedFile) => (f.u !== undefined ? Buffer.from(f.u, 'utf8') : Buffer.from(f.b ?? '', 'base64'));
  return {
    meta: v.meta, files: v.files.map((f) => ({ path: f.p, bytes: bytes(f) })),
    write(dir: string) {
      for (const f of v.files) {
        const p = path.resolve(dir, f.p);
        if (!p.startsWith(path.resolve(dir) + path.sep)) throw new Error(`${f.p} would land outside the run folder.`);
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, bytes(f));
        fs.utimesSync(p, new Date(f.t), new Date(f.t));
      }
    },
  };
}

export type ArchiveItem = { chatId: string; projectId: string | null; project: string; title: string; mode: string; recipeId: string | null; archivedAt: string; updatedAt: string;
  file: string; files: number; bytesBefore: number; bytesAfter: number; rows: RunRow[]; track: TrackRun[] };
export const readIndex = (): ArchiveItem[] => { try { return JSON.parse(fs.readFileSync(INDEX(), 'utf8')) as ArchiveItem[]; } catch { return []; } };
const writeIndex = (xs: ArchiveItem[]) => { fs.mkdirSync(ARCHIVE_DIR(), { recursive: true }); writeJsonAtomic(INDEX(), xs); };
export const lastAsked = (): string | null => { try { return (JSON.parse(fs.readFileSync(OFFER(), 'utf8')) as { lastAskedAt?: string }).lastAskedAt ?? null; } catch { return null; } };
export const markAsked = () => { fs.mkdirSync(ARCHIVE_DIR(), { recursive: true }); writeJsonAtomic(OFFER(), { lastAskedAt: new Date().toISOString() }); };
/** Archived runs of a recipe, from their summary lines (the Recipes track record keeps counting them). */
export const archivedTrack = (recipeId: string) => readIndex().filter((x) => x.recipeId === recipeId).flatMap((x) => x.track);

type Chat = Parameters<typeof trackRuns>[0][number] & { updatedAt: string; projectId: string | null };
/** Pack one chat (its record + run folder), write the archive and read it back to check every byte. Returns the
 *  summary line and a `finish` that removes the run folder: called only once the chat has left the live index. */
export function archiveChat(c: Chat, project: { name: string } | null) {
  const dir = runFolder(c.id), buf = packFiles(dir, { chat: c });
  const rel = `${safe(project?.name ?? 'No project')}/${safe(c.id)}.nxrun.br`, file = path.join(ARCHIVE_DIR(), rel);
  if (fs.existsSync(file)) throw new Error('An archive of this chat is already there.');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, buf);
  fs.renameSync(`${file}.tmp`, file);
  const back = unpackFiles(fs.readFileSync(file));
  const onDisk = back.files.every((f) => fs.readFileSync(path.join(dir, f.path)).equals(f.bytes));
  if (!onDisk || JSON.stringify((back.meta as { chat: unknown }).chat) !== JSON.stringify(c)) {
    fs.renameSync(file, `${file}.bad-${Date.now()}`);
    throw new Error('The archive did not read back identical, so nothing was removed.');
  }
  const item: ArchiveItem = { chatId: c.id, projectId: c.projectId, project: project?.name ?? 'No project', title: c.title, mode: c.mode, recipeId: c.recipe?.id ?? null,
    archivedAt: new Date().toISOString(), updatedAt: c.updatedAt, file: rel, files: back.files.length,
    bytesBefore: back.files.reduce((t, f) => t + f.bytes.length, 0) + Buffer.byteLength(JSON.stringify(c)), bytesAfter: buf.length,
    rows: runRows([c]), track: c.recipe ? trackRuns([c], c.recipe.id) : [] };
  writeIndex([...readIndex().filter((x) => x.chatId !== c.id), item]);
  return { item, finish: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

/** Unpack an archived run into its run folder; returns the chat record. The archive file moves to the Trash and its
 *  summary line leaves the index only after `done` (the chat is back in the live index). */
export function openArchive(chatId: string) {
  const item = readIndex().find((x) => x.chatId === chatId);
  if (!item) return null;
  const file = path.join(ARCHIVE_DIR(), item.file), back = unpackFiles(fs.readFileSync(file)), dir = runFolder(chatId);
  if (fs.existsSync(dir)) throw Object.assign(new Error('A run folder for this chat is already there; nothing was unpacked.'), { status: 409 });
  back.write(dir);
  return { chat: (back.meta as { chat: Chat }).chat, done: () => {
    fs.mkdirSync(TRASH_DIR(), { recursive: true });
    const to = path.join(TRASH_DIR(), `archive-${safe(chatId)}-${Date.now()}.nxrun.br`);
    try { fs.renameSync(file, to); } catch { fs.copyFileSync(file, to); fs.rmSync(file); }
    writeIndex(readIndex().filter((x) => x.chatId !== chatId));
  } };
}
