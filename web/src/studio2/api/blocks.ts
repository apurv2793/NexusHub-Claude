import { req } from '@/lib/api';
import type { ProviderCard } from '../../../../shared/dock.ts';
import type { Recipe, RunState, Waiting } from '../../../../shared/engine.ts';

// Chat redesign (owner, 5 Dec): the dock (server/routes/dock.ts) and chats run by the blocks engine (server/routes/blocks.ts).
const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

/** One chat's window for one AI (open until the chat is closed). */
export type DockWin = {
  provider: string; chat: string; termId: string | null; running: boolean;
  current: { id: string; label: string; typed: string } | null;
  queue: Array<{ id: string; label: string }>;
  lastFiled: { label: string; at: string } | null;
};
export const dockApi = {
  list: () => req<{ providers: ProviderCard[]; windows: DockWin[]; cols: number }>('/api/v1/dock'),
  saveCards: (providers: ProviderCard[]) => req<{ providers: ProviderCard[] }>('/api/v1/dock/providers', json('PUT', { providers })),
  open: (id: string, chat: string) => req<{ terminal: { id: string } }>(`/api/v1/dock/${id}/${chat}/open`, json('POST', {})),
  last: (id: string, chat: string) => req<{ text: string }>(`/api/v1/dock/${id}/${chat}/last`),
  desk: (id: string, chat: string) => req<{ folder: string; files: string[]; inMd: string }>(`/api/v1/dock/${id}/${chat}/desk`),
  restart: (id: string, chat: string) => req<{ terminal: { id: string } }>(`/api/v1/dock/${id}/${chat}/restart`, json('POST', {})),
  closeChat: (chat: string) => req<{ closed: number }>(`/api/v1/dock/chats/${chat}/close`, json('POST', {})),
};

export type Run = RunState & { chatId: string; kimiOn: boolean; updatedAt: string; autoAt?: number | null; summaries?: Record<string, Record<string, { text: string; by: string }>>; digests?: Record<string, { text: string; by: string }> };
export type StartBody = { recipeId?: string; recipe?: Recipe; version?: number; question: string; title?: string; fields?: Record<string, string>; files?: Record<string, string>; ais?: string[]; kimiOn?: boolean; pauseBetween?: boolean; countdown?: number; projectId?: string | null; tweaks?: Record<string, { max?: number; words?: number | null; drafts?: { threshold: number; min: number; max: number } }>; firstInputs?: Record<string, string>; earlier?: 'full' | 'summary' };
export const blocksApi = {
  recipes: () => req<{ builtIn: Recipe[]; yours: Recipe[]; keptInStudio: Array<{ id: string; name: string; problem: string }> }>('/api/v1/blocks/recipes'),
  saveRecipe: (recipe: Recipe) => req<{ recipe: Recipe; versions: number[] }>('/api/v1/blocks/recipes', json('POST', { recipe })),
  preview: (b: StartBody) => req<{ turns: Array<{ ai: string; label: string; input: string }>; waiting: Waiting | null }>('/api/v1/blocks/preview', json('POST', b)),
  start: (b: StartBody) => req<{ chat: { id: string; title: string }; run: Run }>('/api/v1/blocks/chats', json('POST', b)),
  run: (id: string) => req<{ run: Run }>(`/api/v1/blocks/chats/${id}`),
  owner: (id: string, b: { act: 'continue' | 'yes' | 'no' | 'pick' | 'stop' | 'jump' | 'hold'; note?: string; pick?: string; to?: string }) => req<{ run: Run }>(`/api/v1/blocks/chats/${id}/owner`, json('POST', b)),
  followUp: (id: string, text: string, to: string | string[]) => req<{ run: Run }>(`/api/v1/blocks/chats/${id}/followup`, json('POST', { text, to })),
  swap: (id: string, from: string, to: string) => req<{ run: Run }>(`/api/v1/blocks/chats/${id}/swap`, json('POST', { from, to })),
  drop: (id: string, ai: string) => req<{ run: Run }>(`/api/v1/blocks/chats/${id}/drop`, json('POST', { ai })),
  continueHere: (id: string, b: { recipe: Recipe; ais: string[]; note?: string }) => req<{ run: Run }>(`/api/v1/blocks/chats/${id}/continue`, json('POST', b)),
  chain: (id: string, b: { recipeId?: string; recipe?: Recipe; ais?: string[]; question?: string }) => req<{ chat: { id: string }; run: Run }>(`/api/v1/blocks/chats/${id}/chain`, json('POST', b)),
  trash: (id: string) => req<{ ok: true }>(`/api/v1/blocks/chats/${id}/trash`, json('POST', {})),
  /** Phase 8: the recipe helper (a local model) and the versions of one of your recipes. */
  helper: (recipe: Recipe, message: string) => req<{ recipe: Recipe; said: string; by: string }>('/api/v1/blocks/helper', json('POST', { recipe, message })),
  versions: (id: string) => req<{ versions: Recipe[] }>(`/api/v1/blocks/recipes/${id}/versions`),
};
export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
