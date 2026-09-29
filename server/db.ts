import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { config } from './config.ts';

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });

export const db = new Database(config.dbPath);
db.pragma('journal_mode = WAL');

/**
 * One JSON-document table per collection. Entities are small (dozens of rows),
 * so collections are persisted as whole-table snapshots — see store.ts.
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
  return rows.map((r) => JSON.parse(r.data) as T);
}

export function replaceCollection(name: CollectionName, items: Array<{ id: string }>): void {
  const now = new Date().toISOString();
  const tx = db.transaction(() => {
    db.prepare(`DELETE FROM ${name}`).run();
    const stmt = db.prepare(`INSERT INTO ${name} (id, data, updated_at) VALUES (?, ?, ?)`);
    for (const item of items) stmt.run(item.id, JSON.stringify(item), now);
  });
  tx();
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
