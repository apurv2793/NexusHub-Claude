import { req } from '@/lib/api';

// Studio v2 › Workspace calls (server/routes/workspace.ts). Local models answer through /api/v1/models/try.
export type Mode = 'single' | 'duel' | 'debate' | 'all' | 'recipe';
export interface Slot { role: string; key: string; label: string; kind: 'cloud' | 'local' }
export interface Answer extends Slot { round: number; state: 'pending' | 'paste' | 'done' | 'error'; prompt: string | null; text: string | null; by: 'model' | 'pasted' | null; ms: number | null; machine: string | null; error: string | null; kept: boolean }
export interface Entry { q: string; at: string; answers: Answer[] }
export interface ChatBase { id: string; title: string; mode: Mode; slots: Slot[]; rounds: number; judge: Slot | null; projectId: string | null; movedAt: string | null; createdAt: string; updatedAt: string }
export interface Chat extends ChatBase { entries: Entry[] }
export interface ChatSummary extends ChatBase { asked: number; waiting: number; kept: number }
export interface Project { id: string; name: string; goal: string; done: string; deadline: string; team: Slot[]; runType: Mode; machines: string[]; toolbelt: 'all' | 'pick'; folder: string; rules: string[]; product: string | null; movedAt: string | null; createdAt: string; updatedAt: string }
export interface Listing { chats: ChatSummary[]; projects: Project[]; undo: { at: string; label: string } | null }
export type MoveBody = { kind: 'chat'; id: string; to: 'new' | 'project' | 'product'; name?: string; projectId?: string; product?: string; ack?: boolean } | { kind: 'project'; id: string; product: string; ack?: boolean };

const W = '/api/v1/workspace';
const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
export const ws = {
  list: () => req<Listing>(W),
  chat: (id: string) => req<{ chat: Chat }>(`${W}/chats/${id}`),
  createChat: (b: { title: string; mode: Mode; slots: Slot[]; rounds?: number; judge?: Slot | null; projectId?: string | null }) => req<{ chat: Chat }>(`${W}/chats`, json('POST', b)),
  rename: (id: string, title: string) => req<{ chat: Chat }>(`${W}/chats/${id}`, json('PATCH', { title })),
  ask: (id: string, q: string) => req<{ chat: Chat }>(`${W}/chats/${id}/entries`, json('POST', { q })),
  answer: (id: string, n: number, a: number, b: Partial<Answer>) => req<{ chat: Chat }>(`${W}/chats/${id}/entries/${n}/answers/${a}`, json('PUT', b)),
  createProject: (b: Partial<Project>) => req<{ project: Project }>(`${W}/projects`, json('POST', b)),
  move: (b: MoveBody) => req<Listing & { dest: string; fresh: string }>(`${W}/move`, json('POST', b)),
  undo: () => req<Listing & { undone: string }>(`${W}/undo`, json('POST', {})),
  /** one question to one local model (local only; YUGA refused by the server) */
  tryLocal: (provider: string, model: string, message: string) => req<{ answer: string; ms: number; machine: string }>('/api/v1/models/try', json('POST', { provider, model, message })),
};
