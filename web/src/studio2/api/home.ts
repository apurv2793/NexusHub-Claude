import { req } from '@/lib/api';

// Home-only reads (the rest come from `api` in @/lib/api). Counts and names only; never keys.

/** GET /api/v1/providers/cloud-usage: tokens each capped cloud provider used today (UTC day) against its cap. */
export interface CloudUsage {
  day: string;
  providers: Array<{ id: string; name: string; enabled: boolean; dailyTokenCap: number | null; usedToday: number; leftToday: number | null; capReached: boolean }>;
}
/** GET /api/v1/usage/qwen-code?days=1: the owner's own Qwen Code (Alibaba Token Plan) requests today, from ~/.qwen. */
export interface QwenUsage { plan?: string; found: boolean; totals: { requests: number; inputTokens: number; outputTokens: number } }
/** GET /api/v1/tailscale/nodes: the tunnel between the Mac and 419c. */
export interface TsNode { id: string; name: string; status: string; meshType: string; pingMs: number | null; lastSeen: string | null }

export const homeApi = {
  cloudUsage: () => req<CloudUsage>('/api/v1/providers/cloud-usage'),
  qwenToday: () => req<QwenUsage>('/api/v1/usage/qwen-code?days=1'),
  tsNodes: () => req<{ nodes: TsNode[] }>('/api/v1/tailscale/nodes'),
};
