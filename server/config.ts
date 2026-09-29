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

export const config = {
  port: process.env.PORT ? parseInt(process.env.PORT, 10) : 3000,

  /** SQLite database file (all platform state lives here). */
  dbPath: process.env.NEXUSHUB_DB || path.join(ROOT_DIR, 'data', 'nexushub.db'),

  /** How often dirty collections are snapshotted to SQLite (ms). */
  persistIntervalMs: process.env.PERSIST_INTERVAL_MS
    ? parseInt(process.env.PERSIST_INTERVAL_MS, 10)
    : 3000,

  /** Kimi advisory brain + participant provider (OpenAI-compatible coding endpoint). */
  kimi: {
    apiKey: process.env.KIMI_API_KEY || '',
    baseUrl: normalizeKimiBaseUrl(process.env.KIMI_BASE_URL || 'https://agent-gw.kimi.com/coding/v1'),
    model: process.env.KIMI_MODEL || 'k2d8-preview',
  },

  /** Gemini (legacy provider from the prototype, optional). */
  geminiApiKey: process.env.GEMINI_API_KEY || '',

  /** NexusHub-dedicated Laya referee service (greenfield instance). */
  laya: {
    baseUrl: process.env.LAYA_BASE_URL || 'http://127.0.0.1:8010',
  },

  /** External API gateway (published workflow invocation). */
  gateway: {
    /** Max time the Anthropic-compatible /v1/messages endpoint waits for a workflow. */
    syncTimeoutMs: process.env.GATEWAY_SYNC_TIMEOUT_MS
      ? parseInt(process.env.GATEWAY_SYNC_TIMEOUT_MS, 10)
      : 480_000,
    /** Max time /v1/run/:slug?wait=true holds the connection before returning 202. */
    waitTimeoutMs: process.env.GATEWAY_WAIT_TIMEOUT_MS
      ? parseInt(process.env.GATEWAY_WAIT_TIMEOUT_MS, 10)
      : 120_000,
  },

  /** Local fleet endpoints (S1 wires full discovery). */
  fleet: {
    macbookOllama: process.env.OLLAMA_BASE_URL || 'http://localhost:11434',
    macbookLmStudio: process.env.LMSTUDIO_BASE_URL || 'http://localhost:1234',
    edge419c: process.env.EDGE419C_BASE_URL || 'http://100.96.87.0:11434',
  },
} as const;
