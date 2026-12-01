import { setCustomProducts } from '../../../../shared/products.ts';
import { req, type ExamBoard, type FleetLoad, type LiveMetrics, type ModelPlatform, type ServiceOverview } from '@/lib/api';

// Products page calls (server/routes/products.ts for templates; the rest are the existing read endpoints).
export interface Tile { m: string; x: number; y: number; w: number; h: number }
export interface ProductLayout { tiles: Tile[] | null; versions: Array<{ at: string; modules: number }> }
export interface Layouts { cols: number; rows: number; core: string[]; layouts: Record<string, ProductLayout> }

/** Phase 9 (PR-1, PR-3): each product's lock, pause state and exams. */
export type Answerer = { recipeId: string; title: string; mode: 'live' | 'queued'; limitSec: number; approvedAt: string; exam: { runId: string; score: number | null; modelScore: number | null } | null };
export interface ProductSettings { recipes: string[]; toolbelt: 'all' | 'pick'; toolbeltItems: string[]; answers?: Record<string, Answerer> }
export interface ProductState { id: string; name: string; what: string; color: string; custom?: boolean; rules?: string[]; locked: boolean; paused: boolean; pausable: boolean; settings?: ProductSettings; waiting?: Record<string, { version: string | null; lessons: number }>; exams: Array<{ useCase: string; title: string; stale: string | null }> }
export const productsApi = {
  /** Every product; the ones made in NexusHub join the one list (shared/products.ts) as they are read. */
  list: () => req<{ products: ProductState[] }>('/api/v1/products').then((r) => { setCustomProducts(r.products.filter((p) => p.custom)); return r; }),
  setPaused: (p: string, on: boolean) => req<{ paused: boolean }>(`/api/v1/products/${p}/${on ? 'pause' : 'resume'}`, { method: 'POST' }),
  projects: () => req<{ projects: Array<{ id: string; name: string; product: string | null }> }>('/api/v1/workspace'),
  layouts: () => req<Layouts>('/api/v1/products/layouts'),
  saveLayout: (p: string, tiles: Tile[]) => req<ProductLayout>(`/api/v1/products/${p}/layout`, { method: 'PUT', body: JSON.stringify({ tiles }) }),
  undoLayout: (p: string) => req<ProductLayout>(`/api/v1/products/${p}/layout/undo`, { method: 'POST' }),
  services: () => req<{ services: ServiceOverview[] }>('/api/v1/services/overview'),
  platform: () => req<ModelPlatform>('/api/v1/model-platform'),
  exams: () => req<ExamBoard>('/api/v1/exams'),
  live: () => req<LiveMetrics>('/api/v1/metrics/live'),
  fleet: () => req<FleetLoad>('/api/v1/fleet/load'),
  /** The plaintext key comes back once, here only (the server keeps its hash). */
  mintKey: (service: string, caller: string) =>
    req<{ key: { id: string; keyPrefix: string }; apiKey: string }>(`/api/v1/services/${encodeURIComponent(service)}/keys`, { method: 'POST', body: JSON.stringify({ caller }) }),
};
