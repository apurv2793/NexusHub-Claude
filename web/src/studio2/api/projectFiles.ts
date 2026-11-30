import { req } from '@/lib/api';
import { ATTACH_MAX, attachSize, FILE_MAX_BYTES, keyName, type AttachedFile, type FileRow } from '../../../../shared/projectFiles.ts';

// Project extras step 1: the project's files (server/routes/projectFiles.ts). This Mac only.
export interface Listing { folder: string; problem: string | null; make: string | null; rows: FileRow[]; list: { text: string; nameOnly: number; left: number } | null }
/** What the owner attached: the whole text as read, and the piece of it that goes. */
export interface Picked { path: string; whole: string; text: string }
const W = '/api/v1/workspace/projects';
const body = (method: string, b: unknown): RequestInit => ({ method, body: JSON.stringify(b) });
export const pf = {
  check: (folder: string, make = false) => req<{ folder: string | null; problem: string | null; make: string | null }>('/api/v1/workspace/project-folder', body('POST', { folder, make })),
  setFolder: (id: string, folder: string, make = false) => req<{ folder: string }>(`${W}/${id}/folder`, body('PUT', { folder, make })),
  list: (id: string, dir = '') => req<Listing>(`${W}/${id}/files?dir=${encodeURIComponent(dir)}`),
  text: (id: string, path: string) => req<{ text: string }>(`${W}/${id}/files/text?path=${encodeURIComponent(path)}`),
  add: (id: string, f: File) => req<{ name: string }>(`${W}/${id}/files?name=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: f }),
  draft: (id: string, name: string) => req<unknown>(`${W}/${id}/files/summary`, body('POST', { name })),
  decide: (id: string, b: { name: string; act: 'keep' | 'bin'; text?: string; sha?: string }) => req<unknown>(`${W}/${id}/files/summary`, body('PUT', b)),
  checkAttached: (id: string, files: AttachedFile[]) => req<unknown>(`${W}/${id}/files/check`, body('POST', { files })),
  saveAnswer: (id: string, chatId: string, n: number, i: number) => req<{ path: string }>(`${W}/${id}/files/answer`, body('POST', { chatId, n, i })),
};
/** Why a file can't be a starting file, before it is sent anywhere; null = fine. */
export const refuse = (f: File) => (keyName(f.name) ? `${f.name} looks like keys or passwords, so it is not added.` : f.name.startsWith('.') ? `${f.name} is a hidden file.` : f.size > FILE_MAX_BYTES ? `${f.name} is over 10 MB.` : null);
export const toSend = (xs: Picked[]): AttachedFile[] => xs.map((x) => ({ path: x.path, text: x.text }));
export const tooLong = (files: Picked[]) => attachSize(files) > ATTACH_MAX;
