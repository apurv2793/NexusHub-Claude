import { replaceCollection, type CollectionName } from './db.ts';
import { state } from './state.ts';
import { config } from './config.ts';

/**
 * Write-through snapshot persistence.
 *
 * The engine mutates plain in-memory arrays (preserving the original
 * prototype's semantics). This loop serializes each collection every few
 * seconds and rewrites the table only when its content hash changed.
 * Collections are tiny (dozens of entities), so this is cheap and crash-safe
 * enough for a local studio. Row-level write-through can replace this later
 * without touching call sites.
 */

const COLLECTION_MAP: Array<[CollectionName, () => Array<{ id: string }>]> = [
  ['providers', () => state.providers],
  ['workflows', () => state.workflows],
  ['published_apis', () => state.publishedApis],
  ['orchestrator_requests', () => state.orchestratorRequests],
  ['batch_jobs', () => state.batchJobs],
  ['templates', () => state.templates],
  ['tailscale_nodes', () => state.tailscaleNodes],
  ['advisor_sessions', () => state.advisorSessions],
  ['service_keys', () => state.serviceKeys],
  ['service_calls', () => state.serviceCalls],
  ['exam_runs', () => state.examRuns],
  ['content_jobs', () => state.contentJobs],
  ['content_files', () => state.contentFiles],
];

const lastHashes = new Map<CollectionName, string>();

/** Observability for the /system/health endpoint: did persistence work? */
let lastPersistAt: string | null = null;
let lastPersistError: string | null = null;
export function getPersistenceHealth() {
  return { lastPersistAt, lastPersistError };
}

export function flushDirtyCollections(force = false): void {
  for (const [name, get] of COLLECTION_MAP) {
    const items = get();
    const serialized = JSON.stringify(items);
    const hash = String(serialized.length) + ':' + simpleHash(serialized);
    if (force || lastHashes.get(name) !== hash) {
      replaceCollection(name, items);
      lastHashes.set(name, hash);
    }
  }
  lastPersistAt = new Date().toISOString();
  lastPersistError = null;
}

function simpleHash(s: string): number {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return h;
}

let timer: ReturnType<typeof setInterval> | null = null;

export function startPersistence(): void {
  // Seed-first-boot: persist whatever state.ts loaded so restarts are stable.
  flushDirtyCollections(true);
  timer = setInterval(() => {
    try {
      flushDirtyCollections();
    } catch (err: any) {
      lastPersistError = err?.message || String(err);
      console.error('[persistence] snapshot failed:', err);
    }
  }, config.persistIntervalMs);
  timer.unref?.();
}

export function stopPersistence(): void {
  if (timer) clearInterval(timer);
  flushDirtyCollections(true);
}

process.on('SIGINT', () => { stopPersistence(); process.exit(0); });
process.on('SIGTERM', () => { stopPersistence(); process.exit(0); });
// N5: a crash must not lose the last few seconds of work (a debate that just finished):
// flush what we have, then exit so launchd restarts a clean process.
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException] flushing state before exit:', err);
  try {
    stopPersistence();
  } catch (e) {
    console.error('[uncaughtException] final flush failed:', e);
  }
  process.exit(1);
});
// ponytail: whole-collection snapshots; row-level upserts (AUDIT-HANDOFF) when the DB outgrows tens of MB.
