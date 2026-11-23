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
