import { req } from '@/lib/api';
import type { ProviderCard } from '../../../../shared/dock.ts';
import type { Recipe, RunState, Waiting } from '../../../../shared/engine.ts';

// Chat redesign (owner, 5 Dec): the dock (server/routes/dock.ts) and chats run by the blocks engine (server/routes/blocks.ts).
const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

export type DockRow = ProviderCard & {
  termId: string | null; running: boolean; loaded: string | null; phase: 'typed' | 'quitting' | 'waiting-for-quit' | null; says: string | null;
  current: { id: string; owner: string; label: string; typed: string } | null;
  queue: Array<{ id: string; owner: string; label: string }>;
  lastFiled: { owner: string; label: string; at: string } | null;
};
export const dockApi = {
  list: () => req<{ providers: DockRow[]; cols: number }>('/api/v1/dock'),
  saveCards: (providers: ProviderCard[]) => req<{ providers: ProviderCard[] }>('/api/v1/dock/providers', json('PUT', { providers })),
  open: (id: string) => req<{ terminal: { id: string } }>(`/api/v1/dock/${id}/open`, json('POST', {})),
  front: (id: string, jobId: string) => req<{ moved: boolean }>(`/api/v1/dock/${id}/front`, json('POST', { jobId })),
  last: (id: string) => req<{ text: string }>(`/api/v1/dock/${id}/last`),
  desk: (id: string) => req<{ folder: string; files: string[]; inMd: string }>(`/api/v1/dock/${id}/desk`),
  restart: (id: string) => req<{ terminal: { id: string } }>(`/api/v1/dock/${id}/restart`, json('POST', {})),
};

export type Run = RunState & { chatId: string; kimiOn: boolean; updatedAt: string; autoAt?: number | null; summaries?: Record<string, Record<string, { text: string; by: string }>>; digests?: Record<string, { text: string; by: string }> };
export type StartBody = { recipeId?: string; recipe?: Recipe; version?: number; question: string; title?: string; fields?: Record<string, string>; files?: Record<string, string>; ais?: string[]; kimiOn?: boolean; pauseBetween?: boolean; countdown?: number; projectId?: string | null; tweaks?: Record<string, { max?: number; words?: number | null; drafts?: { threshold: number; min: number; max: number } }>; firstInputs?: Record<string, string>; memory?: 'card' | 'note' | 'resume' | 'both'; earlier?: 'full' | 'summary' };
export const blocksApi = {
  recipes: () => req<{ builtIn: Recipe[]; yours: Recipe[]; keptInStudio: Array<{ id: string; name: string; problem: string }> }>('/api/v1/blocks/recipes'),
  saveRecipe: (recipe: Recipe) => req<{ recipe: Recipe; versions: number[] }>('/api/v1/blocks/recipes', json('POST', { recipe })),
  preview: (b: StartBody) => req<{ turns: Array<{ ai: string; label: string; input: string }>; waiting: Waiting | null }>('/api/v1/blocks/preview', json('POST', b)),
  start: (b: StartBody) => req<{ chat: { id: string; title: string }; run: Run }>('/api/v1/blocks/chats', json('POST', b)),
  run: (id: string) => req<{ run: Run }>(`/api/v1/blocks/chats/${id}`),
  owner: (id: string, b: { act: 'continue' | 'yes' | 'no' | 'pick' | 'stop' | 'jump' | 'hold'; note?: string; pick?: string; to?: string }) => req<{ run: Run }>(`/api/v1/blocks/chats/${id}/owner`, json('POST', b)),
  followUp: (id: string, text: string, to: string | string[]) => req<{ run: Run }>(`/api/v1/blocks/chats/${id}/followup`, json('POST', { text, to })),
  swap: (id: string, from: string, to: string) => req<{ run: Run }>(`/api/v1/blocks/chats/${id}/swap`, json('POST', { from, to })),
  chain: (id: string, b: { recipeId: string; ais?: string[]; question?: string }) => req<{ chat: { id: string }; run: Run }>(`/api/v1/blocks/chats/${id}/chain`, json('POST', b)),
  trash: (id: string) => req<{ ok: true }>(`/api/v1/blocks/chats/${id}/trash`, json('POST', {})),
  /** Phase 8: the recipe helper (a local model) and the versions of one of your recipes. */
  helper: (recipe: Recipe, message: string) => req<{ recipe: Recipe; said: string; by: string }>('/api/v1/blocks/helper', json('POST', { recipe, message })),
  versions: (id: string) => req<{ versions: Recipe[] }>(`/api/v1/blocks/recipes/${id}/versions`),
};
export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
