import { req } from '@/lib/api';

// Hand-off desk API (server/routes/desk.ts, docs/TOKEN-PLAN-DESK.md). NexusHub only prepares tasks and collects
// RESULT.md; the owner runs every task by hand in their own Qwen Code.

export interface DeskLane {
  label: string;
  tool: string;
  plan?: string;
  monthlyCredits?: number;
  rule: string;
  modelPrefix: string;
  usageProvider?: string;
  defaultModel: string;
  models: string[];
}

export interface DeskTask {
  id: string;
  lane: string;
  title: string;
  prompt: string;
  model: string;
  files: Array<{ name: string; bytes: number }>;
  status: 'ready' | 'handed_off' | 'done' | 'abandoned';
  createdAt: string;
  handedOffAt: string | null;
  doneAt: string | null;
  abandonedAt: string | null;
  createdBy: { kind: 'owner' } | { kind: 'service'; name: string; ref?: string };
  result: { text: string; bytes: number; truncated: boolean; collectedAt: string } | null;
  folder: string;
  taskText: string;
  command: string | null;
}

export interface QwenUsage {
  plan: string;
  monthlyCredits: number;
  found: boolean;
  from: string;
  to: string;
  days: Array<{ day: string; model: string; provider: string | null; requests: number; inputTokens: number; outputTokens: number; cachedInputTokens: number }>;
}

export const deskApi = {
  lanes: () => req<{ lanes: Record<string, DeskLane> }>('/api/v1/desk/lanes'),
  tasks: (lane: string) => req<{ tasks: DeskTask[] }>(`/api/v1/desk/tasks?lane=${encodeURIComponent(lane)}`),
  create: (payload: { lane: string; title: string; prompt: string; model: string; files?: Array<{ name: string; contentBase64: string }>; filePaths?: string[] }) =>
    req<{ task: DeskTask }>('/api/v1/desk/tasks', { method: 'POST', body: JSON.stringify(payload) }),
  handedOff: (id: string) => req<{ task: DeskTask }>(`/api/v1/desk/tasks/${encodeURIComponent(id)}/handed-off`, { method: 'POST' }),
  abandon: (id: string) => req<{ task: DeskTask }>(`/api/v1/desk/tasks/${encodeURIComponent(id)}/abandon`, { method: 'POST' }),
  /** 31 days, so the whole calendar month is covered. */
  qwenUsage: () => req<QwenUsage>('/api/v1/usage/qwen-code?days=31'),
};
