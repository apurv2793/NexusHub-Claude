import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '..');

function normalizeKimiBaseUrl(raw: string): string {
  let u = raw.replace(/\/+$/, '');
  if (!u.endsWith('/v1')) u += '/v1';
  return u;
}

/** parseInt with NaN fallback — a junk env value must not poison the config. */
function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

export const config = {
  port: intEnv('PORT', 3000),

  /**
   * Interface to listen on. Loopback by default — the management API must not
   * be reachable from the network unless an admin token is also configured
   * (set HOST to the machine's Tailscale IP to share with a closed team).
   */
  host: process.env.HOST || '127.0.0.1',

  /** Admin token guarding every /api/* route. Empty = open (loopback only). */
  adminToken: process.env.NEXUSHUB_ADMIN_TOKEN || '',

  /** SQLite database file (all platform state lives here). */
  dbPath: process.env.NEXUSHUB_DB || path.join(ROOT_DIR, 'data', 'nexushub.db'),

  /** How often dirty collections are snapshotted to SQLite (ms). */
  persistIntervalMs: intEnv('PERSIST_INTERVAL_MS', 3000),

  /** Kimi advisory brain + participant provider (OpenAI-compatible coding endpoint). */
  kimi: {
    apiKey: process.env.KIMI_API_KEY || '',
    baseUrl: normalizeKimiBaseUrl(process.env.KIMI_BASE_URL || 'https://agent-gw.kimi.com/coding/v1'),
    model: process.env.KIMI_MODEL || 'k2d8-preview',
  },

  /**
   * Local Kimi Code CLI — the PREFERRED Kimi transport. Uses the user's own
   * CLI login (oauth), so no API key is stored anywhere. The cloud endpoint
   * above is only a fallback for machines without the CLI installed.
   */
  kimiCli: {
    path: process.env.KIMI_CLI_PATH || '~/.local/bin/kimi',
    timeoutMs: intEnv('KIMI_CLI_TIMEOUT_MS', 180000),
    /** Model alias for `kimi -m`; empty = the CLI's configured default model. */
    model: process.env.KIMI_CLI_MODEL || '',
  },

  /**
   * Local-only mode: Kimi is never called. Kimi's agent seats and every
   * "brain" job (final answer, judge fallback, advisor) run on the local
   * model below instead. See server/services/brain.ts.
   * Owner rule (Kimi off): ON unless the env says exactly "false", so a lost .env line can't turn Kimi back on.
   */
  localOnly: process.env.NEXUSHUB_LOCAL_ONLY !== 'false',
  /**
   * SIT (owner, 19 Nov 2026): this server is the test copy. It may read the fleet and call models, but actions
   * that change what a machine has loaded (unload, free GPU memory, benchmarks) are dry runs. See docs/SIT.md.
   */
  sit: process.env.NEXUSHUB_SIT === 'true',
  localBrain: {
    providerId: process.env.LOCAL_BRAIN_PROVIDER || 'ollama-419c',
    /** Empty = the provider's default model. */
    model: process.env.LOCAL_BRAIN_MODEL || '',
  },

  /** Gemini (legacy provider from the prototype, optional). */
  geminiApiKey: process.env.GEMINI_API_KEY || '',

  /** NexusHub-dedicated Laya referee service (greenfield instance). */
  laya: {
    baseUrl: process.env.LAYA_BASE_URL || 'http://127.0.0.1:8010',
    /** Trained per-use-case heads (trainer/head_server.py). Shadow only: recorded, never decides. */
    headsUrl: process.env.LAYA_HEADS_URL || 'http://127.0.0.1:8011',
  },

  /** External API gateway (published workflow invocation). */
  gateway: {
    /** Max time the Anthropic-compatible /v1/messages endpoint waits for a workflow. */
    syncTimeoutMs: intEnv('GATEWAY_SYNC_TIMEOUT_MS', 480_000),
    /** Max time /v1/run/:slug?wait=true holds the connection before returning 202. */
    waitTimeoutMs: intEnv('GATEWAY_WAIT_TIMEOUT_MS', 120_000),
  },
} as const;
