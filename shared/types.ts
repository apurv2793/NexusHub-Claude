export type ProviderType = 'ollama' | 'lmstudio' | 'custom_openai' | 'gemini' | 'kimi' | 'simulation';

export type DebateProtocol = 
  | 'dialectic' 
  | 'red_teaming' 
  | 'task_decomposition' 
  | 'delphi'
  | 'converge';

export type WorkflowStatus = 
  | 'pending' 
  | 'running' 
  | 'paused' 
  | 'awaiting_input'
  | 'completed' 
  | 'failed' 
  | 'cancelled';

export type ArgumentType = 'claim' | 'evidence' | 'rebuttal' | 'concession' | 'synthesis';

export interface ProviderResourceMetrics {
  vramUsedMb: number;
  vramTotalMb: number;
  ramUsedMb: number;
  ramTotalMb: number;
  cpuPercent: number;
  gpuPercent: number;
  loadedModelNames: string[];
  contextLengthSupported: number;
  inferenceSpeedTps: number;
  temperatureC: number;
}

export interface TailscaleNode {
  id: string;
  name: string; // e.g. "rig-dual-4090", "mac-studio-ultra", "edge-mini-pc"
  hostname: string; // e.g. "rig-dual-4090.tailnet.ts.net"
  tailscaleIp: string; // e.g. "100.92.14.22"
  os: 'linux' | 'darwin' | 'windows';
  status: 'connected' | 'idle' | 'offline';
  meshType: 'direct_p2p' | 'derp_relay';
  pingMs: number;
  lastSeen: string;
  gpuName: string; // e.g. "2x NVIDIA RTX 4090 24GB", "Apple M2 Ultra Unified 192GB"
  vramUsedMb: number;
  vramTotalMb: number;
  ramUsedMb: number;
  ramTotalMb: number;
  gpuPercent: number;
  cpuPercent: number;
  temperatureC: number;
  powerWatts?: number;
  tailscaleVersion?: string;
  hostedProviderIds: string[];
  hostedModels: string[];
  derpRegion?: string;
  directConnectionsCount?: number;
  /** Real service endpoints reachable on this node (ollama, lmstudio, laya...). */
  endpoints?: Record<string, string>;
}

export interface ModelProvider {
  id: string;
  name: string;
  type: ProviderType;
  baseUrl: string;
  apiKey?: string;
  /** Read the key from this file at call time (only its name counts: always data/provider-keys/<name>). The key is never stored or returned. */
  apiKeyFile?: string;
  /** Leaves the owner's machines (W6 cloud trial). Hosts off the owner's network count as cloud even without it. */
  cloud?: boolean;
  /** Cloud only: today's (UTC) prompt + completion tokens at which calls stop (server/cloudSpend.ts). */
  dailyTokenCap?: number;
  enabled: boolean;
  status: 'online' | 'offline' | 'untested';
  latencyMs?: number;
  availableModels: string[];
  defaultModel: string;
  lastChecked?: string;
  error?: string;
  resources?: ProviderResourceMetrics;
  /** Capabilities reported by discovery: completion, tools, thinking, vision, embedding. */
  capabilities?: string[];
  tailscaleNodeId?: string;
  tailscaleIp?: string;
  tailscaleHostname?: string;
  networkRoute?: 'local_loopback' | 'tailscale_direct' | 'tailscale_derp' | 'cloud_internet';
}

export interface AgentConfig {
  id: string;
  name: string;
  role: string;
  /**
   * Neutral 'contributor' is the default for every agent (including Kimi) —
   * a pure debater with no advocacy/adjudication duty. The richer stances stay
   * available for explicit assignment by the user.
   */
  stance: 'contributor' | 'proponent' | 'skeptic' | 'arbiter' | 'empiricist' | 'safety_auditor';
  systemPrompt: string;
  providerId: string;
  modelId: string;
  temperature: number;
  avatarColor: string;
  /** Per-call inference timeout override (ms). Default: 120000. */
  timeoutMs?: number;
  /** Inference retry attempts on network/timeout failure. Default: 1. */
  maxRetries?: number;
  /**
   * Deployment key (config/model-registry.json → deployments), e.g. "seat.ornith".
   * When set, it decides the provider/model at run time (with logged fallbacks);
   * providerId/modelId above are then just the template's documented default.
   */
  deployment?: string;
}

export interface ArgumentNode {
  id: string;
  type: ArgumentType;
  title: string;
  content: string;
  /**
   * 0-100. CONTRACT CHANGE (Wave 3): always 0 = "not scored" — the executor no
   * longer fabricates confidence. Per-turn quality signal comes from the Laya
   * turn gate (`quality` below) when the referee is reachable. Consumers must
   * treat 0 as "unscored", not as "zero confidence in the claim".
   */
  confidence: number;
  keyAssertions: string[];
  rebutsTurnId?: string;
  concessions?: string[];
  /** Laya turn-quality gate result, when the referee is reachable. */
  quality?: {
    slopScore: number; // 0-4 (0 = dense, 4 = pure filler)
    flag: 'clean' | 'fluff' | 'suspect';
    source: 'laya';
  };
}

export interface ArgumentTurn {
  id: string;
  roundNumber: number;
  agentId: string;
  agentName: string;
  agentRole: string;
  avatarColor: string;
  modelId: string;
  providerType: ProviderType;
  providerId?: string;
  tailscaleNodeId?: string;
  tailscaleNodeName?: string;
  tailscaleIp?: string;
  networkRoute?: 'local_loopback' | 'tailscale_direct' | 'tailscale_derp' | 'cloud_internet';
  timestamp: string;
  content: string;
  argumentNode: ArgumentNode;
  rawPrompt?: string;
  rawResponse?: string;
  executionTimeMs: number;
  /** Time the machine spent loading the model before answering (Ollama reports it); over ~1 s = a model swap. */
  loadMs?: number;
  tokenCount?: number;
}

export interface PairwiseAgreement {
  agentAId: string;
  agentAName: string;
  agentBId: string;
  agentBName: string;
  agreementScore: number; // 0 - 100
  sharedPremises: string[];
  contestedPoints: string[];
}

export interface DebateRound {
  roundNumber: number;
  title: string;
  focusTopic: string;
  turns: ArgumentTurn[];
  roundConsensusScore: number; // 0 - 100
  synthesisSummary?: string;
  /** Who produced the score: calibrated Laya referee, judge LLM, dry-run (intentionally unscored), or unscored. */
  scoringSource?: 'laya' | 'judge_llm' | 'unavailable' | 'dry_run';
  /** Laya answer_confidence for the consensus score (0-1), when source is laya. */
  scoringConfidence?: number;
  /** Converge protocol: the agents' own sign-off votes on the draft this round. */
  ratification?: Ratification;
  /** Converge protocol: draft version the agents reviewed this round. */
  draftVersion?: number;
  /** Converge protocol: Laya's support check for each point of the reviewed draft. */
  pointSupport?: Array<{ id: string; text: string; support: number }>;
}

export interface RatificationVote {
  agentId: string;
  agentName: string;
  /** 'none' = the agent did not follow the review format (cannot help ratify). */
  vote: 'endorse' | 'amend' | 'object' | 'none';
  /** 0-100 readiness to sign the draft as the final answer; null when not given. */
  score: number | null;
}

export interface Ratification {
  votes: RatificationVote[];
  /** Average / lowest SCORE over agents that gave one; null when nobody did. */
  mean: number | null;
  min: number | null;
  /** Agents that voted ENDORSE or AMEND with a SCORE. */
  endorsed: number;
  of: number;
  /** All rules met: everyone >= 70, no OBJECT, mean >= target (and, when the
   *  referee is reachable, it confirms every agent's endorsement). */
  ratified: boolean;
  /** Laya's independent per-agent check: P(this reply endorses the draft without a blocking objection). */
  referee?: Array<{ agentId: string; p: number }>;
  /** Agents whose endorsement the referee confirmed (p >= 0.5). */
  refereeConfirmed?: number;
  /** Agents the referee gave no answer for (asked twice): left out of the check, never counted as a "no". */
  refereeUnchecked?: number;
  /** Shadow: the trained endorse head's answer for the same replies (+ each shadow candidate from
   *  trainer/shadow.json). Recorded only — never decides. */
  refereeShadow?: Array<{ agentId: string; p: number | null; version: string | null; shadow?: HeadShadow[] }>;
  /** Shadow: point-support candidates (trainer/shadow.json) per draft point, beside the stock check's p. Recorded only. */
  pointShadow?: Array<{ pointId: string; live: number | null; shadow: HeadShadow[] }>;
}

/** One shadow referee candidate's answer (trainer/head_server.py); `error` instead of p when it failed. */
export interface HeadShadow {
  name: string;
  version?: string;
  p?: number;
  threshold?: number;
  endorses?: boolean;
  error?: string;
}

/** Converge protocol: the single shared answer the panel reviews and signs. */
export interface ConvergeDraft {
  version: number;
  summary: string;
  answer: string;
  /** support: Laya's P(the reviewers accept this point), measured on the last review. */
  points: Array<{ id: string; text: string; support?: number }>;
  issues: Array<{ id: string; question: string; status: 'open' | 'resolved' | 'dissent'; objections: number; resolution?: string }>;
  nextSteps: string[];
  assumptions: string[];
  /** False when the coordinator's new draft is identical to the previous one. */
  changed: boolean;
  /** Model that wrote this draft. */
  writtenBy?: string;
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
  /** Who measured the final score. */
  scoringSource?: 'laya' | 'judge_llm' | 'unavailable' | 'dry_run';
  /** How the report text was produced. */
  generationMethod?: 'kimi_judge' | 'local_judge' | 'extraction_fallback' | 'dry_run';
  /** Which model wrote the report (kimi_judge / local_judge). */
  writtenBy?: string;
  /** Converge protocol: the panel's sign-off on the final draft. */
  ratification?: Ratification;
  /** Why the debate stopped, in plain words. */
  stopReason?: string;
}

export interface WorkflowLog {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'debate';
  source: string;
  message: string;
  payload?: any;
}

export interface ClarificationExchange {
  id: string;
  roundNumber: number;
  /** Questions the agents (or Kimi coordinator) directed at the human operator. */
  questions: Array<{ agentName: string; question: string }>;
  /** The operator's answer; absent while awaiting input. */
  answer?: string;
  askedAt: string;
  answeredAt?: string;
  /** True when the operator skipped instead of answering. */
  declined?: boolean;
}

export interface Workflow {
  id: string;
  /** Owner's verdict on the final answer (training signal, docs/TRAINING-PLAN.md): 👍/👎 + optional note. */
  ownerRating?: { value: 'up' | 'down'; note?: string; at: string };
  /** Today page: the owner has seen this failed debate, so it leaves "Needs you" (POST /api/v1/today/reviewed). */
  reviewedAt?: string;
  title: string;
  taskDescription: string;
  protocol: DebateProtocol;
  status: WorkflowStatus;
  agents: AgentConfig[];
  rounds: DebateRound[];
  maxRounds: number;
  /** How many earlier turns each agent sees (default: two full rounds of the panel, at least 6). */
  contextTurns?: number;
  consensusThreshold: number; // 0 - 100, e.g. 80
  currentRound: number;
  consensusReport?: ConsensusReport;
  logs: WorkflowLog[];
  pairwiseAgreements: PairwiseAgreement[];
  createdAt: string;
  updatedAt: string;
  webhookUrl?: string;
  executionDurationMs?: number;
  /** Source template this workflow was instantiated from, if any. */
  templateId?: string;
  /** The service that started this run (gateway workflows); a manifold.* one keeps every seat off cloud providers. */
  useCase?: string;
  /**
   * Explicit opt-in dry-run: turns are generated by the local simulator instead
   * of real model calls, and every dry-run artifact is visibly labeled.
   * Without this flag, provider failures surface as errors — never silent fakes.
   */
  dryRun?: boolean;
  /** R1: set when a restart cut this debate off and it was resumed (only once). */
  resumedAfterRestart?: boolean;
  /**
   * Human-in-the-loop: agents may end a turn with a QUESTIONS_FOR_OPERATOR
   * section. After the round, the workflow pauses in 'awaiting_input' until the
   * operator answers via POST /workflows/:id/respond. Answers are injected into
   * every subsequent turn's context. Bounded by maxClarifications.
   */
  humanInLoop?: boolean;
  maxClarifications?: number;
  clarifications?: ClarificationExchange[];
  /** Converge protocol: the current shared draft. */
  draft?: ConvergeDraft;
}

export interface CreateWorkflowPayload {
  title: string;
  taskDescription: string;
  protocol: DebateProtocol;
  agents: AgentConfig[];
  maxRounds?: number;
  /** Earlier turns each agent sees (default two full rounds). */
  contextTurns?: number;
  consensusThreshold?: number;
  webhookUrl?: string;
  autoStart?: boolean;
  /** Explicit opt-in: run all turns on the local simulator, visibly labeled. */
  dryRun?: boolean;
  /** Human-in-the-loop clarification rounds (see Workflow.humanInLoop). */
  humanInLoop?: boolean;
  maxClarifications?: number;
}

export interface WorkflowStreamEvent {
  type: 'workflow_started' | 'round_started' | 'turn_started' | 'turn_completed' | 'round_completed' | 'clarification_requested' | 'clarification_answered' | 'workflow_completed' | 'workflow_error' | 'log';
  workflowId: string;
  data: any;
  timestamp: string;
}

export type ApiAuthType = 'none' | 'bearer' | 'api_key';

export interface PublishedApi {
  id: string;
  name: string;
  slug: string;
  description: string;
  workflowTemplateId: string;
  version: string;
  status: 'active' | 'paused' | 'deprecated';
  authType: ApiAuthType;
  /**
   * Plaintext gateway key. Present ONLY in the create / rotate-key response
   * (shown once) — never stored and never returned by list/get.
   */
  apiKey?: string;
  /** SHA-256 of the gateway key (server-side only; stripped from responses). */
  apiKeyHash?: string;
  /** First characters of the key, for display ("nx_live_AbCd…"). */
  apiKeyPrefix?: string;
  rateLimitPerMinute: number;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  avgLatencyMs: number;
  lastInvokedAt?: string;
  createdAt: string;
  webhookCallbackUrl?: string;
  concurrencyLimit: number;
  activeExecutions: number;
  tags: string[];
  /** Advisor-attached publish review (S3). */
  reviewNotes?: string[];
  openApiSnippet?: string;
  /** Latest contract test runs (S4 rig), newest first. */
  contractTests?: ContractTestResult[];
  /** Input contract for consumers (carried from the template's serviceContract). */
  prerequisites?: string[];
  clarificationPolicy?: string;
}

export interface ContractTestResult {
  id: string;
  title: string;
  taskDescription: string;
  passCriteria: string;
  ranAt: string;
  status: 'passed' | 'failed' | 'error';
  /** Real consensus score of the dry-run, if it completed. */
  consensusScore?: number;
  durationMs?: number;
  /** Judge verdict on whether the passCriteria held. */
  judgeRationale?: string;
  error?: string;
  requestId?: string;
}

export type RequestStatus = 'queued' | 'executing' | 'handoff' | 'completed' | 'failed' | 'cancelled';

export interface RequestTimelineEvent {
  id: string;
  timestamp: string;
  type: 'queued' | 'scheduled' | 'turn_execution' | 'agent_handoff' | 'mesh_transfer' | 'consensus' | 'completed' | 'failed';
  label: string;
  details?: string;
  agentName?: string;
  nodeName?: string;
  offsetMs: number;
  durationMs: number;
  color?: string;
}

export interface RequestTimelineBreakdown {
  queueWaitMs: number;
  activeProcessingMs: number;
  handoffLatencyMs: number;
  totalDurationMs: number;
  events: RequestTimelineEvent[];
}

export interface OrchestratorRequest {
  id: string;
  batchId?: string;
  batchTaskId?: string;
  apiId: string;
  apiName: string;
  workflowId?: string;
  taskTitle: string;
  customParameters?: Record<string, any>;
  status: RequestStatus;
  priority: 'low' | 'normal' | 'high' | 'critical';
  queuedAt: string;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  queueWaitMs?: number;
  activeProcessingMs?: number;
  handoffLatencyMs?: number;
  timelineBreakdown?: RequestTimelineBreakdown;
  currentAgentIndex?: number;
  currentAgentName?: string;
  handoffCount: number;
  totalTurnsEmitted: number;
  consensusScore?: number;
  error?: string;
  callerIp?: string;
  resultSummary?: string;
  /** Structured consensus outcome of the real engine run (set on completion). */
  resultPayload?: {
    synthesisedSolution: string;
    keyAgreements: string[];
    unresolvedDissents: string[];
    actionPlan: string[];
    scoringSource?: 'laya' | 'judge_llm' | 'unavailable' | 'dry_run';
    generationMethod?: 'kimi_judge' | 'local_judge' | 'extraction_fallback' | 'dry_run';
    status: 'reached' | 'partial' | 'impasse';
  };
  activeTailscaleNodeId?: string;
  activeTailscaleNodeName?: string;
  handoffRoutes?: Array<{
    turnNumber: number;
    fromNode: string;
    toNode: string;
    tailscaleLatencyMs: number;
    routeType: 'tailscale_direct' | 'tailscale_derp' | 'local';
    model: string;
  }>;
}

// -------------------------------------------------------------
// Batch Processing Queue Types
// -------------------------------------------------------------

export type BatchExecutionMode = 'concurrent' | 'sequential';
export type BatchStatus = 'draft' | 'queued' | 'running' | 'completed' | 'partial_failure' | 'failed' | 'paused';
export type BatchTaskStatus = 'pending' | 'waiting_dependency' | 'queued' | 'executing' | 'completed' | 'failed' | 'skipped';

export interface BatchTask {
  id: string;
  taskTitle: string;
  apiId: string;
  apiName?: string;
  priority: 'low' | 'normal' | 'high' | 'critical';
  dependsOnTaskId?: string;
  customParameters?: Record<string, any>;
  status: BatchTaskStatus;
  requestId?: string;
  resultSummary?: string;
  error?: string;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
}

export interface BatchJob {
  id: string;
  title: string;
  description: string;
  executionMode: BatchExecutionMode;
  concurrencyLimit: number;
  status: BatchStatus;
  tasks: BatchTask[];
  totalTasks: number;
  completedTasks: number;
  failedTasks: number;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  tags?: string[];
}

export type TemplateCategory = 'dialectic_debate' | 'consensus_seeking' | 'brainstorming' | 'red_teaming' | 'custom';

// -------------------------------------------------------------
// Kimi Advisory Brain
// -------------------------------------------------------------

export type AdvisorKind = 'design' | 'refine' | 'testgen' | 'publish_review';

export type SuggestionAction =
  | { type: 'create_workflow_draft'; draft: CreateWorkflowPayload }
  | { type: 'update_agent'; agentId: string; changes: Partial<AgentConfig> }
  | { type: 'add_agent'; agent: AgentConfig }
  | { type: 'remove_agent'; agentId: string }
  | { type: 'update_workflow_settings'; changes: { maxRounds?: number; consensusThreshold?: number; protocol?: DebateProtocol } }
  | { type: 'create_template'; template: Partial<WorkflowTemplate> }
  | { type: 'test_cases'; cases: Array<{ title: string; taskDescription: string; passCriteria: string }> }
  | { type: 'publish_notes'; notes: string[]; openApiSnippet?: string };

export interface AdvisorSuggestion {
  id: string;
  title: string;
  rationale: string;
  action: SuggestionAction;
  status: 'pending' | 'accepted' | 'rejected';
}

export interface AdvisorSession {
  id: string;
  kind: AdvisorKind;
  subjectId?: string; // workflowId / templateId / apiId depending on kind
  status: 'pending' | 'running' | 'completed' | 'failed';
  prompt: string; // the user's goal/context
  suggestions: AdvisorSuggestion[];
  rawResponse?: string;
  modelUsed?: string;
  createdAt: string;
  completedAt?: string;
  error?: string;
}

export interface WorkflowTemplateNode {
  id: string;
  name: string;
  role: string;
  stance: 'contributor' | 'proponent' | 'skeptic' | 'arbiter' | 'empiricist' | 'safety_auditor';
  phase: string;
  inputDescription: string;
  outputDescription: string;
  preferredModel: string;
  color: string;
  coordinates: { x: number; y: number };
}

export interface WorkflowTemplateEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  label: string;
  type: 'thesis' | 'critique' | 'concession' | 'synthesis' | 'handoff';
}

export interface WorkflowTemplate {
  id: string;
  title: string;
  category: TemplateCategory;
  description: string;
  detailedOverview: string;
  protocol: DebateProtocol;
  defaultRounds: number;
  consensusThreshold: number;
  agents: AgentConfig[];
  nodes: WorkflowTemplateNode[];
  edges: WorkflowTemplateEdge[];
  exampleFlow: {
    title: string;
    sampleScenario: string;
    sampleSteps: Array<{
      stepNumber: number;
      speaker: string;
      role: string;
      action: string;
      previewContent: string;
      argumentType: ArgumentType;
    }>;
  };
  tags: string[];
  createdAt: string;
  isBuiltIn?: boolean;
  /** Template versioning & run-outcome feedback (self-improving library). */
  version?: number;
  parentVersionId?: string;
  stats?: {
    usageCount: number;
    successCount: number; // runs that reached consensus threshold
    avgConsensusScore: number;
    avgRounds: number;
    lastUsedAt?: string;
  };
  /** Templates can carry the human-in-the-loop clarification behavior. */
  humanInLoop?: boolean;
  maxClarifications?: number;
  /**
   * Service contract for consumers when this template is published as an API:
   * what callers must supply up front and how clarification exchanges work.
   */
  serviceContract?: {
    prerequisites: string[];
    clarificationPolicy: string;
  };
  /** Studio v2 Recipe studio: stages, arrows, chat view, versions (shared/recipes.ts). */
  recipe?: import('./recipes.ts').Recipe;
}

/** A caller's key for one use-case service (docs/SERVICES.md). Only the hash is stored. */
/** Content services (owner 25 Oct): an uploaded reference file — content-addressed, scoped to the callers who sent it. */
export interface ContentFile {
  id: string;
  sha256: string;
  bytes: number;
  mime: string;
  owners: string[];
  createdAt: string;
  expiresAt: string;
}

export interface ContentResultFile { name: string; mime: string; bytes: number; sha256: string }

/** An async content job (image / video / vision): see server/services/content.ts for the life cycle. */
export interface ContentJob {
  id: string;
  service: string;
  caller: string;
  callerRef: string | null;
  status: 'queued' | 'waiting_window' | 'running' | 'done' | 'failed' | 'cancelled';
  input: Record<string, unknown>;
  options: Record<string, unknown>;
  window: { reason: string; nextStart: string | null } | null;
  etaSeconds: number | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  attempts: number;
  result: { files: ContentResultFile[]; provenance: Record<string, unknown> } | null;
  error: { type: string; message: string } | null;
  expiresAt: string;
}

export interface ServiceKey {
  id: string;
  service: string;
  /** Who uses it, e.g. "manifold". */
  caller: string;
  keyHash: string;
  keyPrefix: string;
  createdAt: string;
  lastUsedAt?: string;
}

/**
 * A hand-off desk task (docs/TOKEN-PLAN-DESK.md): NexusHub prepares it, the owner runs it by hand in an
 * interactive tool (Qwen Code on the Token Plan; Kimi CLI later), and NexusHub collects RESULT.md.
 * NexusHub never runs the tool or calls its API.
 */
export interface DeskTask {
  id: string;
  /** A lane in config/desk-lanes.json: "token-plan" now, "kimi-cli" later. */
  lane: string;
  title: string;
  prompt: string;
  /** Suggested model, one of the lane's models. */
  model: string;
  /** Input files copied into the task folder. */
  files: Array<{ name: string; bytes: number }>;
  status: 'ready' | 'handed_off' | 'done' | 'abandoned';
  createdAt: string;
  handedOffAt: string | null;
  doneAt: string | null;
  abandonedAt: string | null;
  createdBy: { kind: 'owner' } | { kind: 'service'; name: string; ref?: string };
  /** RESULT.md as collected (size-limited). */
  result: { text: string; bytes: number; truncated: boolean; collectedAt: string } | null;
}
