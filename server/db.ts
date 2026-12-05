import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { config } from './config.ts';

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });

// ponytail: 15 s lock wait (default 5 s) — CI hit "database is locked" while Manifold's CI loaded 419c (26 Oct);
// raise again or move test DBs to tmpfs if it recurs.
export const db = new Database(config.dbPath, { timeout: 15_000 });
db.pragma('journal_mode = WAL');

/**
 * One JSON-document table per collection. store.ts writes only the rows that changed (X1).
 */
const COLLECTIONS = [
  'providers',
  'workflows',
  'published_apis',
  'orchestrator_requests',
  'batch_jobs',
  'templates',
  'tailscale_nodes',
  'advisor_sessions',
  'service_keys',
  'service_calls',
  'shadow_calls',
  'exam_runs',
  'content_jobs',
  'content_files',
  'desk_tasks',
] as const;

export type CollectionName = (typeof COLLECTIONS)[number];

for (const c of COLLECTIONS) {
  db.exec(
    `CREATE TABLE IF NOT EXISTS ${c} (
       id TEXT PRIMARY KEY,
       data TEXT NOT NULL,
       updated_at TEXT NOT NULL
     )`
  );
}

export function loadCollection<T extends { id: string }>(name: CollectionName): T[] | null {
  const rows = db.prepare(`SELECT data FROM ${name}`).all() as Array<{ data: string }>;
  if (rows.length === 0) return null;
  const out: T[] = [];
  for (const r of rows) {
    try {
      out.push(JSON.parse(r.data) as T);
    } catch {
      // One corrupt row must not take down the whole collection — skip it loudly.
      console.error(`[db] skipping corrupt row in ${name} (unparseable JSON)`);
    }
  }
  return out;
}

export function replaceCollection(name: CollectionName, items: Array<{ id: string }>): void {
  const now = new Date().toISOString();
  const tx = db.transaction(() => {
    db.prepare(`DELETE FROM ${name}`).run();
    // OR REPLACE: a duplicate id inside one snapshot overwrites instead of
    // aborting the transaction and silently losing the whole collection write.
    const stmt = db.prepare(`INSERT OR REPLACE INTO ${name} (id, data, updated_at) VALUES (?, ?, ?)`);
    for (const item of items) stmt.run(item.id, JSON.stringify(item), now);
  });
  tx();
}

/** X1: row-level write — upsert only the rows that changed and delete only the rows that went away. */
export function writeRows(name: CollectionName, upserts: Array<[id: string, json: string]>, deletes: string[]): void {
  if (upserts.length === 0 && deletes.length === 0) return;
  const now = new Date().toISOString();
  const up = db.prepare(`INSERT OR REPLACE INTO ${name} (id, data, updated_at) VALUES (?, ?, ?)`);
  const del = db.prepare(`DELETE FROM ${name} WHERE id = ?`);
  db.transaction(() => {
    for (const [id, json] of upserts) up.run(id, json, now);
    for (const id of deletes) del.run(id);
  })();
}

// --- Schema/seed versioning ---
db.exec(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);

export function getMeta(key: string): string | null {
  const row = db.prepare(`SELECT value FROM meta WHERE key = ?`).get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setMeta(key: string, value: string): void {
  db.prepare(`INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, value);
}
