/**
 * NexusHub v2 API client — every number in the UI comes through here
 * from a live endpoint. No mock data anywhere in this app.
 */

export interface Provider {
  id: string;
  name: string;
  type: string;
  status: 'online' | 'offline' | 'degraded';
  models?: Array<{ id: string; name?: string }>;
  resources?: { vramUsedMb?: number; vramTotalMb?: number; loadedModelNames?: string[] };
}

export interface AgentConfig {
  id: string;
  name: string;
  role: string;
  stance: string;
  providerId: string;
  modelId: string;
  temperature: number;
  avatarColor?: string;
}

export interface Turn {
  id: string;
  roundNumber: number;
  agentId: string;
  agentName: string;
  agentRole: string;
  modelId: string;
  content: string;
  timestamp: string;
  executionTimeMs?: number;
  tokenCount?: number;
  argumentNode?: {
    title: string;
    type: string;
    confidence?: number;
    quality?: { flag: string; slopScore: number; source: string };
  };
}

export interface Round {
  roundNumber: number;
  title: string;
  turns: Turn[];
  roundConsensusScore: number;
  scoringSource?: string;
  synthesisSummary?: string;
}

export interface ConsensusReport {
  finalScore: number;
  achieved: boolean;
  status: 'reached' | 'partial' | 'impasse';
  verdictSummary: string;
  synthesisedSolution: string;
  keyAgreements: string[];
  unresolvedDissents: string[];
  actionPlan: string[];
  scoringSource?: string;
}

export interface Workflow {
  id: string;
  title: string;
  taskDescription: string;
  protocol: string;
  status: 'pending' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';
  agents: AgentConfig[];
  rounds: Round[];
  maxRounds: number;
  consensusThreshold: number;
  currentRound: number;
  consensusReport?: ConsensusReport;
  dryRun?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Template {
  id: string;
  title: string;
  category: string;
  description: string;
  protocol: string;
  agents: AgentConfig[];
  stats?: { usageCount: number; avgConsensus: number | null; lastUsedAt?: string };
}

export interface PublishedApi {
  id: string;
  name: string;
  slug: string;
  description: string;
  workflowTemplateId: string;
  version: string;
  status: 'active' | 'paused' | 'deprecated';
  authType: 'none' | 'bearer' | 'api_key';
  apiKey?: string;
  rateLimitPerMinute: number;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  avgLatencyMs: number;
  lastInvokedAt?: string;
  createdAt: string;
  concurrencyLimit: number;
  activeExecutions: number;
  tags: string[];
  reviewNotes?: string[];
  contractTests?: ContractTestResult[];
}

export interface ContractTestResult {
  id: string;
  title: string;
  passCriteria: string;
  ranAt: string;
  status: 'passed' | 'failed' | 'error';
  consensusScore?: number;
  durationMs?: number;
  judgeRationale?: string;
  error?: string;
}

export interface AdvisorSuggestion {
  id: string;
  title: string;
  rationale: string;
  status: 'pending' | 'accepted' | 'rejected';
  action: { type: string; [k: string]: any };
}

export interface AdvisorSession {
  id: string;
  kind: 'design' | 'refine' | 'testgen' | 'publish_review';
  status: 'running' | 'completed' | 'failed';
  prompt: string;
  subjectId?: string;
  suggestions: AdvisorSuggestion[];
  createdAt: string;
  completedAt?: string;
  error?: string;
  modelUsed?: string;
}

export interface SystemMonitor {
  overallStatus: 'healthy' | 'warning' | 'critical';
  statusMessage: string;
  summary: {
    totalVramUsedMb: number;
    totalVramAllocatedMb: number;
    vramPercent: number;
    totalLoadedModels: number;
    onlineProvidersCount: number;
    totalProvidersCount: number;
  };
  [k: string]: any;
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body?.error?.message || body?.error || `HTTP ${res.status}`);
  }
  return body as T;
}

export const api = {
  monitor: () => req<SystemMonitor>('/api/v1/system/monitor'),
  providers: () => req<{ providers: Provider[] }>('/api/v1/providers'),
  workflows: () => req<{ workflows: Workflow[] }>('/api/v1/workflows'),
  workflow: (id: string) => req<{ workflow: Workflow }>(`/api/v1/workflows/${id}`),
  startWorkflow: (id: string) =>
    req(`/api/v1/workflows/${id}/start`, { method: 'POST' }),
  cancelWorkflow: (id: string) =>
    req(`/api/v1/workflows/${id}/cancel`, { method: 'POST' }),
  templates: () => req<{ templates: Template[] }>('/api/v1/templates'),
  publishedApis: () => req<{ apis: PublishedApi[] }>('/api/v1/published-apis'),
  publishApi: (payload: { name: string; slug?: string; workflowTemplateId: string }) =>
    req<{ api: PublishedApi }>('/api/v1/published-apis', { method: 'POST', body: JSON.stringify(payload) }),
  runContractTests: (id: string) =>
    req<{ casesFound: number; passed: number; failed: number; errored: number; results: ContractTestResult[] }>(
      `/api/v1/published-apis/${id}/contract-tests/run`, { method: 'POST' }),
  advisorSessions: () => req<{ sessions: AdvisorSession[] }>('/api/v1/advisor/sessions'),
  advisorDesign: (goal: string) =>
    req<{ session: AdvisorSession }>('/api/v1/advisor/design', { method: 'POST', body: JSON.stringify({ goal }) }),
  advisorRefine: (workflowId: string) =>
    req<{ session: AdvisorSession }>('/api/v1/advisor/refine', { method: 'POST', body: JSON.stringify({ workflowId }) }),
  advisorTestgen: (subjectId: string, count = 3) =>
    req<{ session: AdvisorSession }>('/api/v1/advisor/testgen', { method: 'POST', body: JSON.stringify({ subjectId, count }) }),
  advisorPublishReview: (apiId: string) =>
    req<{ session: AdvisorSession }>('/api/v1/advisor/publish-review', { method: 'POST', body: JSON.stringify({ apiId }) }),
  acceptSuggestion: (sessionId: string, suggestionId: string) =>
    req(`/api/v1/advisor/sessions/${sessionId}/suggestions/${suggestionId}/accept`, { method: 'POST' }),
  rejectSuggestion: (sessionId: string, suggestionId: string) =>
    req(`/api/v1/advisor/sessions/${sessionId}/suggestions/${suggestionId}/reject`, { method: 'POST' }),
};
