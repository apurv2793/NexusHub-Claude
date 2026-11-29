import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Owner rule: deletes go to ~/.nexushub-trash, never erased. */
export const TRASH_DIR = () => process.env.NEXUSHUB_TRASH_DIR || path.join(os.homedir(), '.nexushub-trash');

/** Write a copy of `item` to the Trash before it is removed. Throws if the copy can't be written,
 *  so the caller removes nothing (no copy = no delete). Key fields are dropped: keys live in key files only. */
export function toTrash(kind: string, id: string, item: object): string {
  const { apiKey: _k, keyHash: _h, apiKeyHash: _a, ...rest } = item as Record<string, unknown>;
  fs.mkdirSync(TRASH_DIR(), { recursive: true });
  const file = path.join(TRASH_DIR(), `${kind}-${id.replace(/[^\w.-]/g, '_')}-${Date.now()}.json`);
  fs.writeFileSync(file, JSON.stringify({ kind, trashedAt: new Date().toISOString(), item: rest }, null, 1));
  return file;
}

/** Where each file moved into the Trash came from (Trash name → full path), in a hidden file the listing skips.
 *  Copies written by toTrash, and anything trashed before 28 Nov 2026, have no entry: they stay in the Trash. */
const ORIGINS = () => path.join(TRASH_DIR(), '.origins.json');
export function trashOrigins(): Record<string, string> {
  try { return JSON.parse(fs.readFileSync(ORIGINS(), 'utf8')) as Record<string, string>; } catch { return {}; }
}
export function writeTrashOrigins(o: Record<string, string>): void {
  const tmp = `${ORIGINS()}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(o, null, 1));
  fs.renameSync(tmp, ORIGINS());
}
export function moveFile(from: string, to: string): void {
  try { fs.renameSync(from, to); } catch { fs.cpSync(from, to, { recursive: true }); fs.rmSync(from, { recursive: true }); }
}

/** Move a file (or folder) into the Trash as `<label>-<time><its extension>` and remember where it came from, so
 *  Settings › Trash can put it back. */
export function moveToTrash(file: string, label: string): string {
  fs.mkdirSync(TRASH_DIR(), { recursive: true });
  const base = path.basename(file), ext = base.includes('.') ? base.slice(base.indexOf('.')).replace(/[^\w.-]/g, '_') : '';
  const to = path.join(TRASH_DIR(), `${label.replace(/[^\w.-]/g, '_')}-${Date.now()}${ext}`);
  moveFile(file, to);
  writeTrashOrigins({ ...trashOrigins(), [path.basename(to)]: path.resolve(file) });
  return to;
}
