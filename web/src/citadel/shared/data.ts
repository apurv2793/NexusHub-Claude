// Live data for the Citadel: the same /api/v1 calls as Studio (docs/FRONTEND-API.md). Read-only here;
// actions go through `act`, so the guard test can see every endpoint the Citadel uses.
import type { CitadelData, CMachine, CProvider, CTemplate, CWorkflow } from './types.ts';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch('/api/v1' + path, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = res.status === 401 ? 'Sign in needed' : (data && (data.error?.message || data.error)) || res.statusText;
    throw new ApiError(res.status, String(msg));
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => call<T>('GET', path),
  post: <T>(path: string, body: unknown = {}) => call<T>('POST', path, body),
};

/** Every write the Citadel can make in this build. One place = easy to audit (and the guard test reads it). */
export const act = {
  startQuest: (templateId: string, question: string, dryRun: boolean) =>
    api.post<{ workflow: CWorkflow }>(`/templates/${encodeURIComponent(templateId)}/instantiate`, {
      title: question.slice(0, 80), taskDescription: question, autoStart: true, dryRun,
    }),
  rate: (workflowId: string, value: 'up' | 'down', note?: string) =>
    api.post<{ ownerRating: unknown }>(`/workflows/${encodeURIComponent(workflowId)}/rating`, { value, ...(note ? { note } : {}) }),
  answer: (workflowId: string, answer: string) =>
    api.post<unknown>(`/workflows/${encodeURIComponent(workflowId)}/respond`, answer ? { answer } : { skip: true }),
  freeGpu: (nodeId: string) => api.post<unknown>(`/tailscale/nodes/${encodeURIComponent(nodeId)}/purge-vram`),
};

const PATHS = [
  '/system/health', '/system/monitor', '/providers', '/workflows', '/templates', '/orchestrator/requests',
  '/orchestrator/batches', '/tailscale/nodes', '/fleet/load', '/published-apis', '/services/overview', '/auth/status',
] as const;

/** Load the realm. Endpoints that fail come back empty, so one bad endpoint never blanks the world. */
export async function loadCitadelData(onProgress?: (pct: number, text: string) => void): Promise<CitadelData> {
  const raw: Record<string, unknown> = {};
  let n = 0;
  await Promise.all(PATHS.map(async (p) => {
    raw[p] = await api.get<unknown>(p).catch(() => ({}));
    onProgress?.(Math.round((++n / PATHS.length) * 50), 'READING THE REALM');
  }));
  const r = <T>(p: string, k: string): T[] => ((raw[p] as Record<string, unknown>)?.[k] as T[]) || [];
  const workflows = r<CWorkflow>('/workflows', 'workflows').filter((w) => !w.id.startsWith('wf-exec-'));
  const details: Record<string, CWorkflow> = {};
  let m = 0;
  await Promise.all(workflows.map(async (w) => {
    const d = await api.get<{ workflow: CWorkflow }>('/workflows/' + encodeURIComponent(w.id)).catch(() => null);
    details[w.id] = d?.workflow || w;
    onProgress?.(50 + Math.round((++m / Math.max(1, workflows.length)) * 30), 'READING THE CHRONICLES');
  }));
  const full = workflows.map((w) => details[w.id]);
  const done = full.filter((d) => d.consensusReport);
  const templates = r<CTemplate>('/templates', 'templates');
  const won = (t: CTemplate) => done.filter((d) => d.templateId === t.id).length;
  return {
    raw,
    workflows: full,
    done,
    templates,
    halls: templates.slice().sort((a, b) => won(b) - won(a)).slice(0, 4),
    providers: r<CProvider>('/providers', 'providers'),
    machines: r<CMachine>('/fleet/load', 'machines').slice(0, 3),
    monitor: (raw['/system/monitor'] as CitadelData['monitor']) || {},
    health: (raw['/system/health'] as CitadelData['health']) || {},
    loadedAt: new Date().toISOString(),
  };
}

/** Tailscale node behind a model server (free-GPU target). Nodes carry no provider list, so match by host. */
export function nodeFor(providerId: string): string | null {
  return /419c/.test(providerId) ? 'ts-419c' : /mac/.test(providerId) ? 'ts-macbook' : null;
}
