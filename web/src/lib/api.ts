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
  systemPrompt?: string;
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

export interface ClarificationExchange {
  id: string;
  roundNumber: number;
  questions: Array<{ agentName: string; question: string }>;
  answer?: string;
  askedAt: string;
  answeredAt?: string;
}

export interface Workflow {
  id: string;
  title: string;
  taskDescription: string;
  protocol: string;
  status: 'pending' | 'running' | 'paused' | 'awaiting_input' | 'completed' | 'failed' | 'cancelled';
  agents: AgentConfig[];
  rounds: Round[];
  maxRounds: number;
  consensusThreshold: number;
  currentRound: number;
  consensusReport?: ConsensusReport;
  dryRun?: boolean;
  humanInLoop?: boolean;
  maxClarifications?: number;
  clarifications?: ClarificationExchange[];
  createdAt: string;
  updatedAt: string;
}

export interface Template {
  id: string;
  title: string;
  category: string;
  description: string;
  detailedOverview?: string;
  protocol: string;
  defaultRounds?: number;
  consensusThreshold?: number;
  agents: AgentConfig[];
  tags?: string[];
  isBuiltIn?: boolean;
  version?: number;
  humanInLoop?: boolean;
  maxClarifications?: number;
  serviceContract?: { prerequisites: string[]; clarificationPolicy: string };
  stats?: { usageCount: number; successCount?: number; avgConsensusScore?: number; avgConsensus?: number | null; avgRounds?: number; lastUsedAt?: string };
}

export interface CatalogNode {
  id: string;
  name: string;
  status: string;
  os: string;
  gpuName: string;
  vramTotalMb: number;
  vramUsedMb: number;
  ramTotalMb: number;
  pingMs: number;
  meshType: string;
  hostedModels: string[];
  hostedProviderIds: string[];
  endpoints: Record<string, string>;
  measurable: boolean;
  freeMb: number | null;
  capacityNote?: string;
}

export interface CatalogModel {
  tag: string;
  family: string;
  paramsB: number;
  quant: string;
  approxSizeMb: number;
  strengths: string[];
  kind: 'chat' | 'embedding' | 'reasoning' | 'code';
  sizeIsApproximate: boolean;
  alreadyDeployed: boolean;
  fit: Array<{ nodeId: string; nodeName: string; fits: boolean | null; reason?: string }>;
  pullCommand: string;
}

export interface CatalogResponse {
  nodes: CatalogNode[];
  deployed: Array<{ nodeId: string; nodeName: string; model: string }>;
  catalog: CatalogModel[];
  generatedAt: string;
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
  /** Keys are never listed — only a display prefix and whether one is set. */
  apiKeyPrefix?: string;
  hasKey?: boolean;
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

/**
 * When the backend has an admin token configured, the first 401 asks for it
 * once and exchanges it for an HttpOnly session cookie (the token itself is
 * never stored in the page).
 * ponytail: window.prompt is the whole login UI — swap for a real dialog
 * when per-person tokens (team-lite) land.
 */
let loginInFlight: Promise<boolean> | null = null;
function login(): Promise<boolean> {
  loginInFlight ??= (async () => {
    const token = window.prompt('NexusHub admin token');
    if (!token) return false;
    const res = await fetch('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    return res.ok;
  })().finally(() => { loginInFlight = null; });
  return loginInFlight;
}

async function req<T>(path: string, init?: RequestInit, retried = false): Promise<T> {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401 && body?.code === 'admin_auth_required' && !retried && (await login())) {
    return req<T>(path, init, true);
  }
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
  respondToWorkflow: (id: string, payload: { answer?: string; skip?: boolean }) =>
    req<{ status: string; exchange: ClarificationExchange }>(`/api/v1/workflows/${id}/respond`, { method: 'POST', body: JSON.stringify(payload) }),
  templates: () => req<{ templates: Template[] }>('/api/v1/templates'),
  createTemplate: (payload: Partial<Template> & { title: string; description: string }) =>
    req<{ template: Template }>('/api/v1/templates', { method: 'POST', body: JSON.stringify(payload) }),
  updateTemplate: (id: string, payload: Partial<Template>) =>
    req<{ template: Template }>(`/api/v1/templates/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteTemplate: (id: string) =>
    req(`/api/v1/templates/${id}`, { method: 'DELETE' }),
  instantiateTemplate: (id: string, payload?: { taskDescription?: string; title?: string; autoStart?: boolean }) =>
    req<{ workflow: Workflow }>(`/api/v1/templates/${id}/instantiate`, { method: 'POST', body: JSON.stringify(payload || {}) }),
  generateTemplateFromPrompt: (prompt: string) =>
    req<{ template: Template }>('/api/v1/templates/generate-from-prompt', { method: 'POST', body: JSON.stringify({ prompt }) }),
  createWorkflow: (payload: {
    title: string; taskDescription: string; protocol: string;
    agents: AgentConfig[]; maxRounds: number; consensusThreshold: number; autoStart?: boolean;
  }) => req<{ workflow: Workflow }>('/api/v1/workflows', { method: 'POST', body: JSON.stringify(payload) }),
  catalogModels: () => req<CatalogResponse>('/api/v1/catalog/models'),
  publishedApis: () => req<{ apis: PublishedApi[] }>('/api/v1/published-apis'),
  publishApi: (payload: { name: string; slug?: string; workflowTemplateId: string }) =>
    req<{ api: PublishedApi; apiKey: string }>('/api/v1/published-apis', { method: 'POST', body: JSON.stringify(payload) }),
  updateApi: (id: string, payload: Partial<Pick<PublishedApi, 'name' | 'description' | 'status' | 'rateLimitPerMinute' | 'concurrencyLimit'>>) =>
    req<{ api: PublishedApi }>(`/api/v1/published-apis/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  rotateApiKey: (id: string) =>
    req<{ api: PublishedApi; apiKey: string }>(`/api/v1/published-apis/${id}/rotate-key`, { method: 'POST' }),
  runContractTests: (id: string) =>
    req<{ casesFound: number; passed: number; failed: number; errored: number; results: ContractTestResult[] }>(
      `/api/v1/published-apis/${id}/contract-tests/run`, { method: 'POST' }),
  advisorSessions: () => req<{ sessions: AdvisorSession[] }>('/api/v1/advisor/sessions'),
  advisorDesign: (goal: string) =>
    req<{ session: AdvisorSession }>('/api/v1/advisor/design', { method: 'POST', body: JSON.stringify({ goal }) }),
  advisorRefine: (workflowId: string) =>
    req<{ session: AdvisorSession }>('/api/v1/advisor/refine', { method: 'POST', body: JSON.stringify({ workflowId }) }),
  advisorRefineTemplate: (templateId: string) =>
    req<{ session: AdvisorSession }>('/api/v1/advisor/refine-template', { method: 'POST', body: JSON.stringify({ templateId }) }),
  advisorTestgen: (subjectId: string, count = 3) =>
    req<{ session: AdvisorSession }>('/api/v1/advisor/testgen', { method: 'POST', body: JSON.stringify({ subjectId, count }) }),
  advisorPublishReview: (apiId: string) =>
    req<{ session: AdvisorSession }>('/api/v1/advisor/publish-review', { method: 'POST', body: JSON.stringify({ apiId }) }),
  acceptSuggestion: (sessionId: string, suggestionId: string) =>
    req(`/api/v1/advisor/sessions/${sessionId}/suggestions/${suggestionId}/accept`, { method: 'POST' }),
  rejectSuggestion: (sessionId: string, suggestionId: string) =>
    req(`/api/v1/advisor/sessions/${sessionId}/suggestions/${suggestionId}/reject`, { method: 'POST' }),
};
