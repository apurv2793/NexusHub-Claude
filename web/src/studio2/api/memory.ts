import { req } from '@/lib/api';
import type { Draft, Lesson, LessonState } from '../../../../shared/memory.ts';

// Phase 7a (PJ-5 C, ST-2 A): lessons (server/routes/memory.ts).
export type LessonView = Lesson & { state: LessonState; flag: string | null };
const post = (body?: unknown) => ({ method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
export const memoryApi = {
  list: () => req<{ drafts: Draft[]; lessons: LessonView[] }>('/api/v1/memory'),
  draft: (chatId: string, n: number) => req<{ drafts: Draft[] }>('/api/v1/memory/draft', post({ chatId, n })),
  keep: (id: string, text?: string) => req<{ lesson: LessonView }>(`/api/v1/memory/drafts/${id}/keep`, post(text ? { text } : {})),
  bin: (id: string) => req<{ ok: boolean }>(`/api/v1/memory/drafts/${id}/bin`, post()),
  set: (id: string, p: { on?: boolean; text?: string }) => req<{ lesson: LessonView }>(`/api/v1/memory/lessons/${id}`, { method: 'PATCH', body: JSON.stringify(p) }),
  reapprove: (id: string) => req<{ lesson: LessonView }>(`/api/v1/memory/lessons/${id}/reapprove`, post()),
  remove: (id: string) => req<{ ok: boolean }>(`/api/v1/memory/lessons/${id}/remove`, post()),
};
