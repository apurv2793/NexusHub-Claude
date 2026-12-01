import { req } from '@/lib/api';
import type { TrackRun } from '../../../../shared/trackRecord.ts';
import type { CheckLine, Recipe, RecipeAi, RecipeBody } from '../../../../shared/recipes.ts';

// Recipe studio calls (server/routes/recipes.ts). Drafts come from a local model; draftFrom is the fixed-rules one.
export type RecipeRow = { id: string; title: string; label: string; status: string; builtIn: boolean; needsRecheck: boolean };
export type FullRecipe = Recipe & { id: string; builtIn: boolean };
export type Run = { id: string; at: string; status: string; rating: string | null };
export type Drafted = { recipe: RecipeBody; unknown: string[]; by: string };
export type Asked = Drafted & { lines: string[]; ids: string[] };
const post = (body?: unknown, signal?: AbortSignal) => ({ method: 'POST', body: body === undefined ? undefined : JSON.stringify(body), signal });

export const recipesApi = {
  list: () => req<{ recipes: RecipeRow[]; ais: RecipeAi[] }>('/api/v1/recipes'),
  get: (id: string) => req<{ recipe: FullRecipe; runs: Run[] }>(`/api/v1/recipes/${id}`),
  create: (b: RecipeBody | { copyOf: string }) => req<{ recipe: FullRecipe }>('/api/v1/recipes', post(b)),
  save: (id: string, b: RecipeBody) => req<{ recipe: FullRecipe }>(`/api/v1/recipes/${id}`, { method: 'PUT', body: JSON.stringify(b) }),
  check: (b: RecipeBody) => req<{ lines: CheckLine[] }>('/api/v1/recipes/check', post(b)),
  rate: (id: string, rating: 'good' | 'sendback', note = '') => req<{ recipe: FullRecipe }>(`/api/v1/recipes/${id}/rating`, post({ rating, note })),
  publish: (id: string) => req<{ recipe: FullRecipe }>(`/api/v1/recipes/${id}/publish`, post()),
  retire: (id: string) => req<{ ok: boolean }>(`/api/v1/recipes/${id}/retire`, post()),
  /** Area 4: a local model drafts a recipe, changes the one on the canvas, or reads a decision rule. Nothing is saved. */
  draft: (say: string, signal?: AbortSignal) => req<Drafted>('/api/v1/recipes/draft', post({ say }, signal)),
  ask: (recipe: RecipeBody, say: string, signal?: AbortSignal) => req<Asked>('/api/v1/recipes/ask', post({ recipe, say }, signal)),
  checkRule: (rule: string, gets: string) => req<{ clear: boolean; why: string; by: string }>('/api/v1/recipes/check-rule', post({ rule, gets })),
  draftPrompt: (recipe: RecipeBody, stage: string) => req<{ prompt: string; by: string; unknown: string[] }>('/api/v1/recipes/draft-prompt', post({ recipe, stage })),
  track: (id: string) => req<{ runs: TrackRun[] }>(`/api/v1/workspace/recipes/${id}/track`),
  draftFrom: (prompt: string) => req<{ template: { id: string } }>('/api/v1/templates/generate-from-prompt', post({ prompt })),
};
