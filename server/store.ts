import { replaceCollection, writeRows, type CollectionName } from './db.ts';
import { state } from './state.ts';
import { config } from './config.ts';

/**
 * Row-level persistence (X1, 2026-11-04).
 *
 * The engine mutates plain in-memory arrays (preserving the original
 * prototype's semantics). Every few seconds this loop hashes each row and
 * writes only the rows that changed or disappeared, so a busy table (service
 * calls, debates) no longer gets rewritten whole for one new row. Call sites
 * are unchanged.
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
  ['shadow_calls', () => state.shadowCalls],
  ['exam_runs', () => state.examRuns],
  ['content_jobs', () => state.contentJobs],
  ['content_files', () => state.contentFiles],
  ['desk_tasks', () => state.deskTasks],
];

/** Per collection: row id → hash of the row as last written. */
const rowHashes = new Map<CollectionName, Map<string, string>>();

/** Observability for the /system/health endpoint: did persistence work? */
let lastPersistAt: string | null = null;
let lastPersistError: string | null = null;
export function getPersistenceHealth() {
  return { lastPersistAt, lastPersistError };
}

/** Writes changed rows; `force` rewrites every table whole (boot: the table then matches memory exactly). */
export function flushDirtyCollections(force = false): void {
  for (const [name, get] of COLLECTION_MAP) {
    const prev = rowHashes.get(name);
    const next = new Map<string, string>();
    const upserts: Array<[string, string]> = [];
    for (const item of get()) {
      const json = JSON.stringify(item);
      const hash = json.length + ':' + simpleHash(json);
      next.set(item.id, hash); // a duplicate id: the last one wins, as INSERT OR REPLACE did
      if (prev?.get(item.id) !== hash) upserts.push([item.id, json]);
    }
    if (force || !prev) replaceCollection(name, get());
    else writeRows(name, upserts, [...prev.keys()].filter((id) => !next.has(id)));
    rowHashes.set(name, next); // only after the write committed: a failed write is retried next tick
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
  flushDirtyCollections();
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
// ponytail: still serialises every row every tick (as the old snapshots did); mark rows dirty at the call sites if that ever shows in CPU.
