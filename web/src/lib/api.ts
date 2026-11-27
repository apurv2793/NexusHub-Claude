/**
 * NexusHub v2 API client — every number in the UI comes through here
 * from a live endpoint. No mock data anywhere in this app.
 */

export interface Provider {
  id: string;
  name: string;
  type: string;
  status: 'online' | 'offline' | 'degraded' | 'untested';
  baseUrl?: string;
  enabled?: boolean;
  /** Keys are write-only: the server only says whether one is stored. */
  hasApiKey?: boolean;
  latencyMs?: number;
  error?: string;
  availableModels?: string[];
  defaultModel?: string;
  tailscaleNodeId?: string;
  networkRoute?: string;
  models?: Array<{ id: string; name?: string }>;
  resources?: { vramUsedMb?: number; vramTotalMb?: number; loadedModelNames?: string[] };
}

export interface TailscaleNode {
  id: string;
  name: string;
  hostname: string;
  tailscaleIp: string;
  os: string;
  status: 'connected' | 'idle' | 'offline';
  meshType: string;
  /** 0 or null = not measured yet. */
  pingMs: number | null;
  lastSeen?: string;
  gpuName?: string;
  vramUsedMb: number;
  vramTotalMb: number;
  hostedModels: string[];
}

export interface OrchestratorRequest {
  id: string;
  apiId: string;
  apiName: string;
  taskTitle: string;
  status: 'queued' | 'executing' | 'completed' | 'failed' | 'cancelled';
  queuedAt: string;
  completedAt?: string;
  durationMs?: number;
  consensusScore?: number;
  workflowId?: string;
  error?: string;
}

export interface Health {
  status: 'ok' | 'degraded';
  version: string;
  /** Kimi switched off; all brain jobs run on a local model. */
  localOnly?: boolean;
  brain?: string;
  /** 'sit' on the SIT test copy (docs/SIT.md). */
  env?: 'sit' | 'prod';
  persistence: { lastPersistAt: string | null; lastPersistError: string | null };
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
  /** Converge protocol: the agents' sign-off votes on the draft this round. */
  ratification?: Ratification;
  draftVersion?: number;
  pointSupport?: Array<{ id: string; text: string; support: number }>;
}

export interface Ratification {
  votes: Array<{ agentId: string; agentName: string; vote: 'endorse' | 'amend' | 'object' | 'none'; score: number | null }>;
  mean: number | null;
  min: number | null;
  endorsed: number;
  of: number;
  ratified: boolean;
  referee?: Array<{ agentId: string; p: number }>;
  refereeConfirmed?: number;
  refereeUnchecked?: number;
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
  /** How the answer text was produced (kimi_judge / local_judge / extraction_fallback / dry_run). */
  generationMethod?: string;
  /** Which model wrote it, when a judge model did. */
  writtenBy?: string;
  /** Converge protocol: the panel's sign-off on the final draft. */
  ratification?: Ratification;
  /** Why the debate stopped, in plain words. */
  stopReason?: string;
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
  ownerRating?: { value: 'up' | 'down'; note?: string; at: string };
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
  logs?: Array<{ id: string; timestamp: string; level: string; source: string; message: string }>;
  draft?: { version: number; summary: string; changed: boolean };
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
  action: { type: string; [k: string]: unknown };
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
  [k: string]: unknown;
}

/**
 * When the backend has an admin token configured, the first 401 asks for it
 * once and exchanges it for an HttpOnly session cookie (the token itself is
 * never stored in the page).
 * ponytail: window.prompt is the whole login UI — swap for a real dialog
 * when per-person tokens (team-lite) land.
 */
let loginInFlight: Promise<boolean> | null = null;

/** Exchange the admin token for the HttpOnly session cookie. */
export async function signIn(token: string): Promise<boolean> {
  const res = await fetch('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  return res.ok;
}

/**
 * How the UI asks for the token. Default: window.prompt (Control Room).
 * Studio installs a real dialog via setTokenAsker().
 */
let askForToken: () => Promise<string | null> = async () => window.prompt('NexusHub admin token');
export function setTokenAsker(fn: () => Promise<string | null>) {
  askForToken = fn;
}

function login(): Promise<boolean> {
  loginInFlight ??= (async () => {
    const token = await askForToken();
    return token ? signIn(token) : false;
  })().finally(() => { loginInFlight = null; });
  return loginInFlight;
}

export async function req<T>(path: string, init?: RequestInit, retried = false): Promise<T> {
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

export interface FleetLoad {
  machines: Array<{
    providerId: string;
    label: string;
    memoryGb: number;
    maxLoadedModels?: number;
    notes?: string;
    online: boolean;
    loaded: Array<{ model: string; label?: string | null; gb: number | null; unloadsAt: string | null }> | null;
    loadedGb: number | null;
    windowNow: { name: string; from: string; to: string; tz: string } | null;
  }>;
  activity: Array<{ provider: string; model: string; calls: number; medianMs: number | null; p90Ms: number | null; modelLoads: number; modelLoadSeconds: number }>;
  measuredAt: string;
}

export interface ServiceOverview {
  id: string;
  label: string;
  kind: 'model' | 'decision' | 'workflow';
  stage: 'planned' | 'shadow' | 'canary' | 'live';
  deadlineSeconds: number;
  dataRule: string;
  retainDays?: number;
  verificationSpec?: string;
  notes?: string;
  available: boolean;
  servedBy: { provider?: string; model?: string; modelLabel?: string | null; usedFallback?: boolean; reason?: string; api?: string; panel?: Array<{ name: string; deployment: string | null; model: string; modelLabel?: string | null }> } | null;
  problem: string | null;
  usage: Record<string, number | string | null> | null;
  keys: Array<{ id: string; service: string; caller: string; keyPrefix: string; createdAt: string; lastUsedAt?: string }>;
}

export interface ExamTarget { kind: 'model' | 'laya' | 'laya-head' | 'service'; provider?: string; model?: string; think?: string }
export interface ExamBoard {
  exams: Array<{
    useCase: string; title: string; kind: 'strategy-format' | 'recipe-format' | 'yes-no' | 'converge' | 'code-static' | 'manifold-supervisor' | 'label'; about: string; cases: number; stale?: string | null;
    results: Array<{ runId: string; label: string; target: ExamTarget; status: string; finishedAt?: string; summary: Record<string, unknown> | null; headline: { name: string; value: number | null } }>;
  }>;
  running: Array<{ runId: string; useCase: string; label: string; status: string; done: number; total: number }>;
}
export interface RegisterModel {
  /** Phase 8a: a thinking model has one row per level: id "model@level", model = the register id, think = the level. */
  id: string; model?: string; think?: string | null; label: string; family: string | null; status: string; license: string | null; notes: string | null; roleLock: string[] | null;
  where: Array<{ model: string; provider: string; sizeGb: number | null; params: string | null; quant: string | null; arch: string | null; loaded: boolean }>;
  usedBy: Array<{ key: string; as: string }>;
  exams: Array<{ useCase: string; name: string; value: number | null; status: string; finishedAt?: string; runId?: string }>;
}

export interface ModelPlatform {
  useCases: Record<string, { product: string; description: string; kind?: string }>;
  roleLocks: Record<string, { roleLock: string[]; label?: string }>;
  deployments: Array<{
    key: string;
    useCase?: string;
    stage: 'planned' | 'shadow' | 'canary' | 'live';
    primary: { provider: string; model: string } | null;
    fallbacks?: Array<{ provider: string; model: string }>;
    serving: { provider: string; model: string; usedFallback: boolean; reason?: string } | null;
    problem: string | null;
    roleLock: string[] | null;
    notes?: string;
    layer_plan?: string;
    candidates?: Array<{ provider: string; model: string; modeTag?: string; stage: string; notes?: string }>;
  }>;
  trainedLayers: Array<{ useCase: string; version: string; bytes?: number; dataQuality?: string; status?: string; gate?: { passed: boolean } | null }>;
}

/** Live dashboard (GET /api/v1/metrics/live): measured numbers from the timing log; null = no calls in the window. */
export interface LiveWindow { calls: number; ok: number; failures: Record<string, number>; p50Ms: number | null; p95Ms: number | null }
export interface LiveGroup extends LiveWindow { key: string }
/** GET /api/v1/calendar — config/bookings.json plus windows the owner booked in the Studio. */
export interface Calendar {
  timezone: string;
  now: Array<{ provider: string; available: boolean; status: string }>;
  bookings: Array<{ what: string; provider: string; start: string; end: string; effect?: string; approvedBy?: string }>;
  recurring: Array<{ what: string; provider: string; when: string; approxHours?: number; effect?: string }>;
}
/** POST /api/v1/bookings: the three checks, and the next free slot when a check fails. */
export interface BookingResult { ok: boolean; error?: string; checks?: Array<{ id: string; ok: boolean | null; words: string }>; nextFree?: { start: string; end: string } | null }

export interface LiveMetrics {
  generatedAt: string;
  hour: { total: LiveWindow; byService: LiveGroup[] };
  day: { total: LiveWindow; byService: LiveGroup[]; byModel: LiveGroup[] };
  machines: Array<{ id: string; name: string; status: string; latencyMs: number | null }>;
  busy: { serviceCalls: number; debates: number; exams: number; draining: boolean };
  backup: { at: string | null; line: string | null };
  /** Friendly names for service and model ids. */
  names?: { services: Record<string, string>; models: Record<string, string> };
}

/** Today page (GET /api/v1/today): machines now, what needs the owner, latest results. Facts only; words.ts words them. */
export interface TodayWork {
  kind: 'service' | 'doorway' | 'debate' | 'exam';
  id: string;
  title: string;
  ref?: string;
  model?: string | null;
  modelLabel?: string | null;
  startedAt?: string | null;
  progress?: { done: number; total: number; unit: 'case' | 'round' };
  waiting?: boolean;
  viaService?: boolean;
}
export interface TodayMachine {
  providerId: string;
  label: string;
  memoryGb: number | null;
  state: 'online' | 'struggling' | 'down' | 'not_checked' | 'switched_off';
  loaded: Array<{ model: string; label: string | null; gb: number | null; unloadsAt: string | null }> | null;
  windowNow: { name: string; from: string; to: string; tz: string } | null;
  work: TodayWork[];
}
/** Phase 10: every item says whether it stops a run and its area (Home's chips); "feed" items come from the workspace,
 *  lessons and the archive. */
export type TodayNeed = { stops: boolean; area: 'chats' | 'projects' | 'models' | 'settings'; link: string } & (
  | { kind: 'feed'; key: string; at: string | null; title: string; why: string; chatId?: string; tool?: string }
  | { kind: 'debate_question'; key: string; at: string; workflowId: string; title: string; questions: number }
  | { kind: 'exam_stopped'; key: string; at: string | null; runId: string; useCase: string; examTitle: string; target: ExamTarget; modelLabel: string | null; status: string; done: number; total: number; error: string | null }
  | { kind: 'candidate_ready'; key: string; at: string | null; model: string; modelLabel: string; exams: number }
  | { kind: 'failed_debate'; key: string; at: string; workflowId: string; title: string; error: string | null; viaService: boolean }
  | { kind: 'provider_off'; key: string; at: null; providerId: string; name: string; hasKey: boolean; keyFile: string | null }
  | { kind: 'missing_key'; key: string; at: null; serviceId: string; label: string });
export type TodayRecent =
  | { kind: 'exam'; key: string; at: string; runId: string; useCase: string; examTitle: string; model: string | null; modelLabel: string | null; targetLabel: string; metric: string; value: number | null; cases: number; errors: number }
  | { kind: 'debate'; key: string; at: string; workflowId: string; title: string; status: string; verdict: string | null; score: number | null; scoringSource: string | null; viaService: boolean; dryRun: boolean }
  | { kind: 'service_failures'; key: string; at: string; service: string; label: string; calls: number; failed: number; byOutcome: Record<string, number> };
export interface Today {
  generatedAt: string;
  localOnly: boolean;
  machines: TodayMachine[];
  elsewhere: TodayWork[];
  needsYou: TodayNeed[];
  recent: TodayRecent[];
}

export const api = {
  calendar: () => req<Calendar>('/api/v1/calendar'),
  bookWindow: (b: { provider: string; start: string; end: string; what: string; dryRun?: boolean }) =>
    fetch('/api/v1/bookings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json() as Promise<BookingResult>),
  loadModel: (provider: string, model: string) =>
    req<{ success: boolean; message?: string; dryRun?: boolean }>(`/api/v1/system/providers/${encodeURIComponent(provider)}/load`, { method: 'POST', body: JSON.stringify({ model }) }),
  unloadModel: (provider: string, model?: string) =>
    req<{ success: boolean; message?: string; dryRun?: boolean }>(`/api/v1/system/providers/${encodeURIComponent(provider)}/unload`, { method: 'POST', body: JSON.stringify(model ? { model } : {}) }),
  pingNode: (id: string) => req<{ latencyMs?: number; status?: string; message?: string }>(`/api/v1/tailscale/nodes/${id}/ping`, { method: 'POST' }),
  benchmarkNode: (id: string) => req<{ message?: string; dryRun?: boolean }>(`/api/v1/tailscale/nodes/${id}/benchmark`, { method: 'POST' }),
  purgeNode: (id: string) => req<{ message?: string; dryRun?: boolean }>(`/api/v1/tailscale/nodes/${id}/purge-vram`, { method: 'POST' }),
  pocTests: () => req<{ pages: Record<string, Record<string, { result: 'pass' | 'fail'; note: string; at: string }>> }>('/api/v1/poc-tests'),
  setPocTest: (page: string, step: number, result: 'pass' | 'fail' | null, note = '') =>
    req(`/api/v1/poc-tests/${page}/${step}`, { method: 'PUT', body: JSON.stringify({ result, note }) }),
  today: () => req<Today>('/api/v1/today'),
  markSeen: (kind: 'debate' | 'exam', id: string) =>
    req<{ id: string; reviewedAt: string }>('/api/v1/today/reviewed', { method: 'POST', body: JSON.stringify({ kind, id }) }),
  setProviderEnabled: (id: string, enabled: boolean) =>
    req<{ provider: Provider }>(`/api/v1/providers/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ enabled }) }),
  liveMetrics: () => req<LiveMetrics>('/api/v1/metrics/live'),
  modelPlatform: () => req<ModelPlatform>('/api/v1/model-platform'),
  fleetLoad: () => req<FleetLoad>('/api/v1/fleet/load'),
  exams: () => req<ExamBoard>('/api/v1/exams'),
  runExam: (useCase: string, target: ExamTarget) =>
    req<{ runId: string; label: string; total: number }>(`/api/v1/exams/${encodeURIComponent(useCase)}/runs`, { method: 'POST', body: JSON.stringify({ target }) }),
  modelRegister: () => req<{ models: RegisterModel[] }>('/api/v1/model-register'),
  tryModel: (provider: string, model: string, message: string) =>
    req<{ answer: string; model: string; machine: string; ms: number; tokens: number | null }>('/api/v1/models/try', { method: 'POST', body: JSON.stringify({ provider, model, message }) }),
  promoteDeployment: (key: string, provider: string, model: string) =>
    req(`/api/v1/deployments/${encodeURIComponent(key)}/promote`, { method: 'POST', body: JSON.stringify({ provider, model }) }),
  rollbackDeployment: (key: string) => req(`/api/v1/deployments/${encodeURIComponent(key)}/rollback`, { method: 'POST' }),
  servicesOverview: () => req<{ services: ServiceOverview[] }>('/api/v1/services/overview'),
  createServiceKey: (service: string, caller: string) =>
    req<{ key: { id: string; keyPrefix: string }; apiKey: string }>(`/api/v1/services/${encodeURIComponent(service)}/keys`, { method: 'POST', body: JSON.stringify({ caller }) }),
  revokeServiceKey: (keyId: string) => req(`/api/v1/services/keys/${encodeURIComponent(keyId)}`, { method: 'DELETE' }),
  health: () => req<Health>('/api/v1/system/health'),
  authStatus: () => req<{ authRequired: boolean; authenticated: boolean }>('/api/v1/auth/status'),
  signOut: () => req('/api/v1/auth/logout', { method: 'POST' }),
  monitor: () => req<SystemMonitor>('/api/v1/system/monitor'),
  testProvider: (id: string) =>
    req<{ status: string; latencyMs?: number; error?: string; diagnostic?: string }>(`/api/v1/providers/${id}/test`, { method: 'POST' }),
  refreshProviders: () => req<{ providers: Provider[] }>('/api/v1/providers/refresh-all', { method: 'POST' }),
  addProvider: (payload: { name: string; type: string; baseUrl: string; apiKeyFile?: string; defaultModel?: string }) =>
    req<{ provider: Provider }>('/api/v1/providers', { method: 'POST', body: JSON.stringify(payload) }),
  removeProvider: (id: string) => req(`/api/v1/providers/${id}`, { method: 'DELETE' }),
  nodes: () => req<{ nodes: TailscaleNode[] }>('/api/v1/tailscale/nodes'),
  refreshNode: (id: string) => req<{ node: TailscaleNode }>(`/api/v1/tailscale/nodes/${id}/refresh`, { method: 'POST' }),
  requests: () => req<{ requests: OrchestratorRequest[] }>('/api/v1/orchestrator/requests'),
  deleteWorkflow: (id: string) => req(`/api/v1/workflows/${id}`, { method: 'DELETE' }),
  providers: () => req<{ providers: Provider[] }>('/api/v1/providers'),
  workflows: () => req<{ workflows: Workflow[] }>('/api/v1/workflows'),
  workflow: (id: string) => req<{ workflow: Workflow }>(`/api/v1/workflows/${id}`),
  startWorkflow: (id: string) =>
    req(`/api/v1/workflows/${id}/start`, { method: 'POST' }),
  rateWorkflow: (id: string, value: 'up' | 'down', note?: string) =>
    req<{ ownerRating: NonNullable<Workflow['ownerRating']> }>(`/api/v1/workflows/${id}/rating`, { method: 'POST', body: JSON.stringify({ value, note }) }),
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
  instantiateTemplate: (id: string, payload?: { taskDescription?: string; title?: string; autoStart?: boolean; dryRun?: boolean }) =>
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
