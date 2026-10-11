// Shapes the Citadel reads from /api/v1 (only the fields it uses). Server source of truth: shared/types.ts.

export type Vote = 'endorse' | 'amend' | 'object' | 'none';
export type ScoringSource = 'laya' | 'judge_llm' | 'unavailable' | 'dry_run';

export interface CAgent {
  id: string;
  name: string;
  role?: string;
  stance?: string;
  systemPrompt?: string;
  providerId?: string;
  modelId?: string;
  avatarColor?: string;
  deployment?: string;
}

export interface CTurn {
  id: string;
  agentId: string;
  agentName: string;
  modelId?: string;
  content?: string;
  argumentNode?: { title?: string; keyAssertions?: string[] };
}

export interface CRound {
  roundNumber: number;
  title: string;
  turns: CTurn[];
  roundConsensusScore?: number | null;
  scoringSource?: ScoringSource;
  ratification?: {
    votes?: Array<{ agentId: string; agentName: string; vote: Vote; score: number | null }>;
    referee?: Array<{ agentId: string; p: number }>;
    refereeShadow?: Array<{ agentId: string; p: number | null; shadow?: Array<{ name: string; p?: number; threshold?: number; error?: string }> }>;
  };
}

export interface CClarification {
  id: string;
  roundNumber: number;
  questions: Array<{ agentName: string; question: string }>;
  /** The owner's answer; absent while awaiting input. */
  answer?: string;
  /** True when the owner skipped instead of answering. */
  declined?: boolean;
}

export interface CWorkflow {
  id: string;
  title: string;
  taskDescription?: string;
  status: string;
  protocol?: string;
  templateId?: string;
  agents: CAgent[];
  rounds: CRound[];
  maxRounds?: number;
  clarifications?: CClarification[];
  ownerRating?: { value: 'up' | 'down'; note?: string };
  dryRun?: boolean;
  updatedAt?: string;
  consensusReport?: {
    status?: 'reached' | 'partial' | 'impasse';
    finalScore?: number | null;
    scoringSource?: ScoringSource;
    verdictSummary?: string;
    synthesisedSolution?: string;
    keyAgreements?: string[];
    unresolvedDissents?: string[];
    actionPlan?: string[];
    writtenBy?: string;
    generationMethod?: string;
    stopReason?: string;
  };
}

export interface CTemplate {
  id: string;
  title: string;
  description?: string;
  protocol?: string;
  defaultRounds?: number;
  consensusThreshold?: number;
  agents: CAgent[];
  isBuiltIn?: boolean;
  humanInLoop?: boolean;
  stats?: { usageCount: number; successCount: number; avgConsensusScore: number };
}

export interface CProvider {
  id: string;
  name: string;
  type?: string;
  status: string;
  enabled?: boolean;
  availableModels?: string[];
  latencyMs?: number;
}

export interface CMachine {
  providerId: string;
  label: string;
  online?: boolean;
  memoryGb?: number;
  maxLoadedModels?: number;
  /** Models held in memory now (real, from the machine). */
  loaded?: Array<{ model: string; gb: number | null; unloadsAt?: string }>;
  notes?: string;
}

/** Everything the world needs, loaded once and refreshed. Raw responses keep their API path as key. */
export interface CitadelData {
  raw: Record<string, unknown>;
  workflows: CWorkflow[];
  /** Full records of debates that have an answer (newest first). */
  done: CWorkflow[];
  templates: CTemplate[];
  /** Top 4 panels by answers won: the four guild halls with heroes. */
  halls: CTemplate[];
  providers: CProvider[];
  machines: CMachine[];
  monitor: { overallStatus?: string; statusMessage?: string; summary?: { totalVramUsedMb?: number; totalLoadedModels?: number; onlineProvidersCount?: number; totalProvidersCount?: number } };
  health: { status?: string; version?: string; localOnly?: boolean; brain?: string; referee?: Record<string, { failures: number; streak: number }> };
  loadedAt: string;
}
