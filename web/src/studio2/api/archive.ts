import { useNavigate } from 'react-router';
import { req } from '@/lib/api';
import type { RunRow } from '../../../../shared/history.ts';

// Phase 7b (PJ-4): the archive (server/routes/archive.ts).
export type ArchiveItem = { chatId: string; projectId: string | null; project: string; title: string; mode: string; archivedAt: string; updatedAt: string; files: number; bytesBefore: number; bytesAfter: number; rows: RunRow[] };
export type ArchiveOfferView = { days: number; due: boolean; ready: Array<{ chatId: string; title: string; project: string; updatedAt: string }>; skipped: { star: number; lesson: number; busy: number }; lastAskedAt: string | null };
const post = (body?: unknown) => ({ method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
export const archiveApi = {
  list: () => req<{ items: ArchiveItem[]; bytesBefore: number; bytesAfter: number }>('/api/v1/archive'),
  offer: () => req<ArchiveOfferView>('/api/v1/archive/offer'),
  later: () => req<{ ok: boolean }>('/api/v1/archive/offer/later', post()),
  pack: (chatIds: string[]) => req<{ archived: Array<{ chatId: string; bytesBefore: number; bytesAfter: number }>; refused: Array<{ chatId: string; error: string }> }>('/api/v1/archive', post({ chatIds })),
  open: (chatId: string) => req<{ chatId: string }>(`/api/v1/archive/${encodeURIComponent(chatId)}/open`, post()),
};

/** Open = unpack the run back into place, then go to its chat. */
export function useOpenArchived(onErr: (s: string) => void) {
  const nav = useNavigate();
  return (chatId: string) => archiveApi.open(chatId).then(() => nav(`/chats/c/${chatId}`), (e) => onErr(e instanceof Error ? e.message : String(e)));
}
