import type { ServiceCall } from './services/retention.ts';
import type { ShadowCall } from './services/shadow.ts';
import type { ExamRun } from './exams/runner.ts';
import { assignSeatDeployments, dropProviderFromOverrides } from './modelRegistry.ts';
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
  ContentFile,
  ContentJob,
  ModelProvider,
  Workflow,
  PublishedApi,
  OrchestratorRequest,
  WorkflowTemplate,
  TailscaleNode,
  BatchJob, DeskTask, ServiceKey } from '../shared/types.ts';

/**
 * Seed-once + additive-upgrade gate:
 *  - First boot (seed_version never set): collections are seeded from code.
 *  - seed_version bump: new seed items are ADDED (by id) to existing
 *    collections — user data is never deleted or overwritten by an upgrade.
 *  - Same version: collections load exactly as persisted, even if the user
 *    deliberately emptied one (an empty collection stays empty).
 */
const SEED_VERSION = '4'; // v3: adds the Think Tank — Converge panel; v4: the Alibaba trial provider (removed 20 Nov, see the cleanup below)
const previousSeedVersion = getMeta('seed_version');
const seedChanged = previousSeedVersion !== SEED_VERSION;

function loadOrSeed<T extends { id: string }>(name: Parameters<typeof loadCollection>[0], seed: T[]): T[] {
  const existing = loadCollection<T>(name) ?? [];
  if (!seedChanged) return existing;
  // Additive merge: add seed items whose ids are absent; keep everything else.
  const ids = new Set(existing.map((e) => e.id));
  const additions = seed.filter((s) => !ids.has(s.id)).map((s) => ({ ...s }));
  if (additions.length > 0) {
    console.log(`[state] ${name}: +${additions.length} seed item(s) added (upgrade merge)`);
  }
  return [...existing, ...additions];
}

/**
 * The live mutable state graph. Engine and routes mutate these arrays in place
 * (same semantics as the original monolith); the persistence loop in store.ts
 * writes changed rows to SQLite.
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
  serviceKeys: loadOrSeed<ServiceKey>('service_keys', []),
  serviceCalls: loadOrSeed<ServiceCall>('service_calls', []),
  shadowCalls: loadOrSeed<ShadowCall>('shadow_calls', []),
  examRuns: loadOrSeed<ExamRun>('exam_runs', []),
  contentJobs: loadOrSeed<ContentJob>('content_jobs', []),
  contentFiles: loadOrSeed<ContentFile>('content_files', []),
  deskTasks: loadOrSeed<DeskTask>('desk_tasks', []),
};

// Owner, 20 Nov: the Alibaba Model Studio trial is removed (Alibaba is the Token Plan only). A database seeded
// earlier still holds its provider: drop it and any deployment override naming it. Nothing else is touched.
const REMOVED_PROVIDER = 'alibaba-intl';
const removedAt = state.providers.findIndex((p) => p.id === REMOVED_PROVIDER);
if (removedAt !== -1) {
  state.providers.splice(removedAt, 1);
  console.log(`[state] providers: removed ${REMOVED_PROVIDER} (the Alibaba trial, removed by the owner)`);
}
for (const change of dropProviderFromOverrides(REMOVED_PROVIDER)) console.log(`[deployments] ${change}`);

// Role-based templates (owner, 2026-10-07): built-in panel seats resolve their
// model through the deployment map; demo seats on uninstalled models are rebuilt.
for (const change of assignSeatDeployments(state.templates as any)) {
  console.log(`[deployments] ${change}`);
}


if (seedChanged) {
  setMeta('seed_version', SEED_VERSION);
  console.log(
    previousSeedVersion === null
      ? `[state] first boot — seeded collections at version ${SEED_VERSION}`
      : `[state] seed upgrade ${previousSeedVersion} → ${SEED_VERSION} (additive only, user data preserved)`,
  );
}
