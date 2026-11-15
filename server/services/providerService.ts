import fs from 'fs';
import path from 'path';
import { state } from '../state.ts';
import { config, ROOT_DIR } from '../config.ts';
import { probeKimiCli } from './kimiCli.ts';

const LOCAL_ONLY_REASON = 'Switched off: this NexusHub runs local models only (NEXUSHUB_LOCAL_ONLY=true).';
import { checkOutage } from './phoneAlert.ts';
import type { ModelProvider } from '../../shared/types.ts';

/**
 * ProviderService — live discovery and health for the real fleet.
 *
 * Replaces the prototype's fabricated statuses: every provider's status,
 * latency, model list, capabilities, and (for Ollama) loaded-model VRAM are
 * measured from the actual endpoints. Nothing here is invented.
 */

const DISCOVERY_TIMEOUT_MS = 8000;

interface DiscoveryResult {
  online: boolean;
  latencyMs?: number;
  models: string[];
  capabilities: string[];
  loadedModelNames: string[];
  vramUsedMb?: number;
  error?: string;
}

async function timedFetch(url: string, timeoutMs = DISCOVERY_TIMEOUT_MS): Promise<{ res: globalThis.Response; latencyMs: number }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const start = Date.now();
  try {
    const res = await fetch(url, { signal: controller.signal });
    return { res, latencyMs: Date.now() - start };
  } finally {
    clearTimeout(timeout);
  }
}

async function discoverOllama(baseUrl: string): Promise<DiscoveryResult> {
  const { res, latencyMs } = await timedFetch(`${baseUrl}/api/tags`);
  if (!res.ok) throw new Error(`Ollama /api/tags returned ${res.status}`);
  const data = await res.json();
  const models: string[] = (data.models || []).map((m: any) => m.name);
  const caps = new Set<string>();
  for (const m of data.models || []) {
    for (const c of m.capabilities || []) caps.add(c);
  }
  // Loaded models + VRAM footprint via /api/ps (best effort)
  let loadedModelNames: string[] = [];
  let vramUsedMb: number | undefined;
  try {
    const ps = await timedFetch(`${baseUrl}/api/ps`, 4000);
    if (ps.res.ok) {
      const psData = await ps.res.json();
      loadedModelNames = (psData.models || []).map((m: any) => m.name);
      const vramBytes = (psData.models || []).reduce((acc: number, m: any) => acc + (m.size_vram || 0), 0);
      vramUsedMb = Math.round(vramBytes / (1024 * 1024));
    }
  } catch {
    /* /api/ps optional */
  }
  return { online: true, latencyMs, models, capabilities: [...caps], loadedModelNames, vramUsedMb };
}

/** OpenAI-compatible servers mount the API under /v1; normalize bare hosts. */
export function openAiBaseUrl(baseUrl: string): string {
  let u = baseUrl.replace(/\/+$/, '');
  if (!u.endsWith('/v1')) u += '/v1';
  return u;
}

async function discoverOpenAICompatible(baseUrl: string, apiKey?: string): Promise<DiscoveryResult> {
  const headers: Record<string, string> = {};
  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DISCOVERY_TIMEOUT_MS);
  const start = Date.now();
  try {
    const res = await fetch(`${openAiBaseUrl(baseUrl)}/models`, { headers, signal: controller.signal });
    const latencyMs = Date.now() - start;
    if (!res.ok) throw new Error(`/models returned ${res.status}`);
    const data = await res.json();
    const models: string[] = (data.data || []).map((m: any) => m.id);
    return { online: true, latencyMs, models, capabilities: ['completion'], loadedModelNames: [] };
  } finally {
    clearTimeout(timeout);
  }
}

/** Key files live in data/provider-keys/ (gitignored); tests point this elsewhere so they never read a real key. */
const KEYS_DIR = () => process.env.NEXUSHUB_PROVIDER_KEYS_DIR || path.join(ROOT_DIR, 'data', 'provider-keys');
/** Only the file name counts, so a provider can't be aimed at any other file. */
const keyFilePath = (file: string) => path.join(KEYS_DIR(), path.basename(file));

/** Owner, 15 Nov: an Alibaba Coding Plan key (sk-sp-) may not be used by an application backend. */
export const CODING_PLAN_REFUSAL = 'Coding Plan keys are for interactive coding tools only; NexusHub needs a pay-as-you-go Model Studio key';

/** Never send a provider's API key to a client (a key file's path is shown, never its contents). */
export function redactProvider(provider: ModelProvider) {
  const { apiKey, ...rest } = provider;
  return { ...rest, hasApiKey: Boolean(apiKey) || Boolean(provider.apiKeyFile && fs.existsSync(keyFilePath(provider.apiKeyFile))) };
}

/**
 * Credential to present to a provider's endpoint. The env KIMI_API_KEY is
 * only ever sent to the configured Kimi host — a provider whose baseUrl was
 * pointed elsewhere gets its own stored key (or none), never the env key.
 * A provider with apiKeyFile reads its key from that file on every call; a missing file or a
 * Coding Plan key throws before anything is sent (a Coding Plan key also switches the provider off).
 */
export function keyFor(provider: ModelProvider): string | undefined {
  if (provider.apiKey) return provider.apiKey;
  if (provider.apiKeyFile) {
    let key = '';
    try {
      key = fs.readFileSync(keyFilePath(provider.apiKeyFile), 'utf8').trim();
    } catch {
      /* missing: said below */
    }
    if (!key) throw new Error(`${provider.name}: no key yet (put it in data/provider-keys/${path.basename(provider.apiKeyFile)})`);
    if (key.startsWith('sk-sp-')) {
      provider.enabled = false;
      provider.status = 'offline';
      provider.error = CODING_PLAN_REFUSAL;
      throw new Error(`${provider.name}: ${CODING_PLAN_REFUSAL}`);
    }
    return key;
  }
  if (provider.type !== 'kimi' || !config.kimi.apiKey) return undefined;
  try {
    return new URL(provider.baseUrl).origin === new URL(config.kimi.baseUrl).origin ? config.kimi.apiKey : undefined;
  } catch {
    return undefined;
  }
}

export async function discoverProvider(provider: ModelProvider): Promise<DiscoveryResult> {
  if (provider.type === 'simulation') {
    return { online: true, latencyMs: 0, models: provider.availableModels, capabilities: ['completion'], loadedModelNames: [] };
  }
  try {
    if (provider.type === 'ollama') return await discoverOllama(provider.baseUrl);
    if (provider.type === 'kimi' && config.localOnly) {
      return { online: false, models: [], capabilities: [], loadedModelNames: [], error: LOCAL_ONLY_REASON };
    }
    if (provider.type === 'kimi') {
      // Preferred transport: local Kimi CLI (user's login, no API key).
      const probe = await probeKimiCli();
      if (probe.available) {
        return {
          online: true,
          latencyMs: probe.latencyMs,
          models: [config.kimiCli.model || 'kimi-code/k3 (cli default)'],
          capabilities: ['completion'],
          loadedModelNames: [],
        };
      }
      // Fallback: cloud endpoint, only meaningful when a key exists.
      const key = keyFor(provider);
      if (key) {
        return await discoverOpenAICompatible(provider.baseUrl, key);
      }
      return { online: false, models: [], capabilities: [], loadedModelNames: [], error: `CLI unavailable (${probe.error || 'not installed'}) and no API key fallback` };
    }
    // lmstudio, custom_openai, gemini all speak /models (OpenAI-compatible)
    return await discoverOpenAICompatible(provider.baseUrl, keyFor(provider));
  } catch (err: any) {
    return {
      online: false,
      models: provider.availableModels,
      capabilities: [],
      loadedModelNames: [],
      error: err.name === 'AbortError' ? `timeout after ${DISCOVERY_TIMEOUT_MS}ms` : err.message,
    };
  }
}

/** Hydrate one provider's live status in place. */
export async function refreshProvider(provider: ModelProvider): Promise<ModelProvider> {
  if (!provider.enabled) {
    provider.status = 'offline';
    provider.error = provider.error?.includes(CODING_PLAN_REFUSAL) ? CODING_PLAN_REFUSAL : 'disabled'; // keep why it was switched off
    return provider;
  }
  const d = await discoverProvider(provider);
  provider.status = d.online ? 'online' : 'offline';
  provider.latencyMs = d.latencyMs;
  provider.lastChecked = new Date().toISOString();
  provider.error = d.error;
  if (d.online) {
    if (d.models.length > 0) provider.availableModels = d.models;
    provider.capabilities = d.capabilities;
    if (!provider.defaultModel && d.models.length > 0) provider.defaultModel = d.models[0];
    provider.resources = {
      vramUsedMb: d.vramUsedMb ?? 0,
      vramTotalMb: provider.resources?.vramTotalMb ?? 0,
      ramUsedMb: provider.resources?.ramUsedMb ?? 0,
      ramTotalMb: provider.resources?.ramTotalMb ?? 0,
      cpuPercent: provider.resources?.cpuPercent ?? 0,
      gpuPercent: provider.resources?.gpuPercent ?? 0,
      loadedModelNames: d.loadedModelNames,
      contextLengthSupported: provider.resources?.contextLengthSupported ?? 0,
      inferenceSpeedTps: provider.resources?.inferenceSpeedTps ?? 0,
      temperatureC: provider.resources?.temperatureC ?? 0,
    };
  }
  return provider;
}

/** Refresh every provider and sync Tailscale node liveness from real signals. */
export async function refreshAllProviders(): Promise<void> {
  await Promise.all(state.providers.map((p) => refreshProvider(p)));
  void checkOutage(state.providers);

  const now = new Date().toISOString();
  for (const node of state.tailscaleNodes) {
    const hosted = state.providers.filter((p) => p.tailscaleNodeId === node.id && p.enabled);
    if (hosted.length === 0) continue;
    const online = hosted.filter((p) => p.status === 'online');
    node.status = online.length > 0 ? 'connected' : 'offline';
    node.lastSeen = online.length > 0 ? now : node.lastSeen;
    node.hostedModels = [...new Set(online.flatMap((p) => p.availableModels))];
    node.vramUsedMb = online.reduce((acc, p) => acc + (p.resources?.vramUsedMb ?? 0), 0);
    node.pingMs = Math.round(online.reduce((acc, p) => acc + (p.latencyMs ?? 0), 0) / Math.max(online.length, 1));
  }
}

let watchdog: ReturnType<typeof setInterval> | null = null;

export function startProviderWatchdog(intervalMs = 30000): void {
  // Initial refresh is deferred so server boot isn't blocked by slow endpoints.
  setTimeout(() => refreshAllProviders().catch((e) => console.error('[providers] refresh failed:', e.message)), 2000);
  watchdog = setInterval(() => {
    refreshAllProviders().catch((e) => console.error('[providers] refresh failed:', e.message));
  }, intervalMs);
  watchdog.unref?.();
}

export function stopProviderWatchdog(): void {
  if (watchdog) clearInterval(watchdog);
}
