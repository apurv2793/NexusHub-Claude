import {
  initialTailscaleNodes,
  defaultProviders,
  initialWorkflows,
  initialPublishedApis,
  initialRequests,
  initialBatchJobs,
  initialTemplates,
} from './seed.ts';
import { loadCollection } from './db.ts';
import type {
  ModelProvider,
  Workflow,
  PublishedApi,
  OrchestratorRequest,
  WorkflowTemplate,
  TailscaleNode,
  BatchJob,
} from '../src/types/index.ts';

function loadOrSeed<T extends { id: string }>(name: Parameters<typeof loadCollection>[0], seed: T[]): T[] {
  const existing = loadCollection<T>(name);
  if (existing) return existing;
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
};
