import fs from 'fs';
import path from 'path';
import { ROOT_DIR } from './config.ts';

// ---------------------------------------------------------------
// W6 cloud trial (docs/ALIBABA-TRIAL.md): a small daily ledger of the tokens every cloud call used,
// from the provider's own OpenAI-style `usage` field. A provider's `dailyTokenCap` stops calls for
// the rest of the day (UTC) once today's prompt + completion tokens reach it.
// Kept in data/cloud-usage.json, like the deployment overrides: no secrets, only counts.
// ---------------------------------------------------------------

interface Row { calls: number; promptTokens: number; completionTokens: number; unmeasuredCalls: number }
/** day (UTC, YYYY-MM-DD) → provider id → model → counts */
type Ledger = Record<string, Record<string, Record<string, Row>>>;

const KEEP_DAYS = 60;
const FILE = () => process.env.NEXUSHUB_CLOUD_USAGE || path.join(ROOT_DIR, 'data', 'cloud-usage.json');

export const utcDay = (now = new Date()) => now.toISOString().slice(0, 10);

function read(): Ledger {
  try {
    return JSON.parse(fs.readFileSync(FILE(), 'utf8'));
  } catch {
    return {};
  }
}

function write(l: Ledger): void {
  const file = FILE();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(l, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

const tokens = (byModel: Record<string, Row> = {}) => Object.values(byModel).reduce((n, r) => n + r.promptTokens + r.completionTokens, 0);

/** Tokens this provider used today (prompt + completion, measured calls only). */
export function tokensToday(providerId: string, now = new Date()): number {
  return tokens(read()[utcDay(now)]?.[providerId]);
}

export function capReached(p: { id: string; dailyTokenCap?: number }, now = new Date()): boolean {
  return typeof p.dailyTokenCap === 'number' && tokensToday(p.id, now) >= p.dailyTokenCap;
}

export const CAP_REACHED = 'unavailable: daily cap reached';

/** Throws "<provider>: unavailable: daily cap reached" when today's tokens are at the cap. */
export function assertUnderCap(p: { id: string; name?: string; dailyTokenCap?: number }): void {
  if (capReached(p)) throw new Error(`${p.name ?? p.id}: ${CAP_REACHED} (${tokensToday(p.id)} of ${p.dailyTokenCap} tokens today, UTC)`);
}

/** Count one cloud call. A reply without a usage field is counted as a call with unmeasured tokens (never guessed). */
export function recordCloudUsage(providerId: string, model: string, usage: unknown, now = new Date()): void {
  const u = (usage ?? {}) as { prompt_tokens?: unknown; completion_tokens?: unknown };
  const prompt = typeof u.prompt_tokens === 'number' ? u.prompt_tokens : null;
  const completion = typeof u.completion_tokens === 'number' ? u.completion_tokens : null;
  const l = read();
  const day = utcDay(now);
  const row = (((l[day] ??= {})[providerId] ??= {})[model] ??= { calls: 0, promptTokens: 0, completionTokens: 0, unmeasuredCalls: 0 });
  row.calls += 1;
  if (prompt === null && completion === null) row.unmeasuredCalls += 1;
  row.promptTokens += prompt ?? 0;
  row.completionTokens += completion ?? 0;
  for (const d of Object.keys(l).sort().slice(0, -KEEP_DAYS)) delete l[d];
  write(l);
}

/** Read-only view for the owner: today per cloud provider (cap, used, left) and the kept days. */
export function cloudUsageReport(providers: Array<{ id: string; name: string; dailyTokenCap?: number; enabled: boolean; error?: string }>, now = new Date()) {
  const l = read();
  const day = utcDay(now);
  return {
    day,
    dayBasis: 'UTC',
    providers: providers.map((p) => {
      const used = tokens(l[day]?.[p.id]);
      return {
        id: p.id, name: p.name, enabled: p.enabled, error: p.error ?? null,
        dailyTokenCap: p.dailyTokenCap ?? null,
        usedToday: used,
        leftToday: typeof p.dailyTokenCap === 'number' ? Math.max(0, p.dailyTokenCap - used) : null,
        capReached: capReached(p, now),
        today: l[day]?.[p.id] ?? {},
      };
    }),
    days: l,
  };
}
