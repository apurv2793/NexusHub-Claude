import {
  initialTailscaleNodes,
  defaultProviders,
  initialWorkflows,
  initialPublishedApis,
  initialRequests,
  initialBatchJobs,
  initialTemplates,
} from './seed.ts';
import { loadCollection, replaceCollection, getMeta, setMeta } from './db.ts';
import type {
  AdvisorSession,
  ModelProvider,
  Workflow,
  PublishedApi,
  OrchestratorRequest,
  WorkflowTemplate,
  TailscaleNode,
  BatchJob,
} from '../src/types/index.ts';

/**
 * Seed version gate: bump when seed structure changes materially.
 * v2 = real fleet roster (419c + MacBook + Kimi), contributor stances.
 * On version change, collections are re-seeded from code (demo data only).
 */
const SEED_VERSION = '2';
const isFreshSeed = getMeta('seed_version') !== SEED_VERSION;

function loadOrSeed<T extends { id: string }>(name: Parameters<typeof loadCollection>[0], seed: T[]): T[] {
  if (!isFreshSeed) {
    const existing = loadCollection<T>(name);
    if (existing) return existing;
  }
  return seed.map((s) => ({ ...s }));
}

/**
 * The live mutable state graph. Engine and routes mutate these arrays in place
 * (same semantics as the original monolith); the persistence loop in store.ts
 * snapshots dirty collections to SQLite.
 */
export const state = {
  providers: loadOrSeed<ModelProvider>('providers', defaultProviders),
  workflows: loadOrSeed<Workflow>('workflows', initialWorkflows),
  publishedApis: loadOrSeed<PublishedApi>('published_apis', initialPublishedApis),
  orchestratorRequests: loadOrSeed<OrchestratorRequest>('orchestrator_requests', initialRequests),
  batchJobs: loadOrSeed<BatchJob>('batch_jobs', initialBatchJobs),
  templates: loadOrSeed<WorkflowTemplate>('templates', initialTemplates),
  tailscaleNodes: loadOrSeed<TailscaleNode>('tailscale_nodes', initialTailscaleNodes),
  advisorSessions: loadOrSeed<AdvisorSession>('advisor_sessions', []),
};

if (isFreshSeed) {
  setMeta('seed_version', SEED_VERSION);
  console.log(`[state] seeded collections at version ${SEED_VERSION} (real fleet roster)`);
}
