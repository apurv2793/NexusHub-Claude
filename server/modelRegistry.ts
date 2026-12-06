import fs from 'fs';
import net from 'net';
import path from 'path';
import { ROOT_DIR } from './config.ts';
import { CAP_REACHED, capReached } from './cloudSpend.ts';

// ---------------------------------------------------------------
// Model registry + role locks (docs/MODEL-PLATFORM.md §6).
// A role-locked model may only serve the use cases it lists; NexusHub refuses
// any other job loudly instead of quietly repurposing a live model.
// ---------------------------------------------------------------

export interface ModelRegistry {
  /** The model register's curated facts (docs/STRATEGY.md §6a); live facts come from the machines. */
  models: Record<string, {
    label?: string; roleLock?: string[]; owner_note?: string;
    family?: string; status?: 'live' | 'candidate' | 'reserved' | 'utility' | 'rejected' | 'watch' | 'retired';
    license?: string; notes?: string; verdict?: string;
    /** 'chatml-raw': call Ollama in raw mode with Qwen's chat layout (skips its tool-call reader). */
    promptFormat?: 'chatml-raw';
    /** NH-9: debate-turn answer cap for this model (Ollama num_predict). Unset = OLLAMA_TURN_MAX_TOKENS (16,384, sized for
     *  reasoning models); set a lower one for a model measured to need less, so a runaway can't burn 16k tokens. */
    turnMaxTokens?: number;
    /** OpenAI-style servers (vLLM): send chat_template_kwargs.enable_thinking=false — reasoning models that otherwise think in prose and never answer. */
    noThinking?: boolean;
    /** Phase 8a (MD-2): the thinking levels this model takes (Ollama `think`), default first. Each is its own register row. */
    thinkLevels?: string[];
    /** Phase 9: job prefixes the owner keeps this model off ("manifold."): promote and backup refused, exams allowed. */
    excludeJobs?: string[];
    /** Owner, 6 Dec: the thinking level a chat turn runs this model at (lighter than its default, to spare the Mac). */
    chatThink?: string;
    /** Owner, 6 Dec: unload the model as soon as its chat turn ends (Ollama keep_alive 0), freeing its memory. */
    chatUnload?: boolean;
    /** Prompt modes the model itself reads (docs/models/). syntax has {mode} and {prompt}, e.g. "{REASON:{mode}} {prompt}";
     *  instructPrefix: a prefix that turns any listed mode into its instruct twin ("i" → ixlogic). */
    modes?: { syntax: string; list: string[]; instructPrefix?: string; source?: string };
  }>;
  useCases: Record<string, { product: string; description: string; kind?: string }>;
  /** Laya instances NexusHub fronts (api: predict | systemone). URL overridable per name: LAYA_URL_<NAME> (tests). */
  layaEndpoints?: Record<string, { url: string; api: string; model: string; runs?: string; notes?: string }>;
  /** Machine facts per provider (docs/OPERATING-MODEL.md §3): memory, load limit, reserved windows. */
  hosts?: Record<string, HostFacts>;
  /** Use-case service cards (docs/SERVICES.md). */
  services?: Record<string, ServiceCard>;
  /** Use cases that may never reach a cloud provider, on top of every manifold.* one (that rule is in code, not here). */
  localOnlyUseCases?: string[];
}

export interface ServiceCard {
  label: string;
  kind: 'model' | 'decision' | 'workflow' | 'check' | 'content';
  /** Workflow services: slug of the published API that runs them (key, limits). */
  api?: string;
  apiId?: string;
  /** Model services: the deployment-map key that picks the model. */
  deployment?: string;
  /** Model services: JSON schema file (repo-relative) that forces the answer's exact shape when the caller asks for JSON. */
  outputSchema?: string;
  /** Model services: the reasoning setting when the caller doesn't choose (e.g. false for the screenplay service). */
  defaultThink?: boolean;
  /** Model services: calls running at once before callers get "busy" (429). */
  concurrency?: number;
  stage: 'planned' | 'shadow' | 'canary' | 'live';
  deadlineSeconds: number;
  dataRule: string;
  /** Model services: keep call text this many days; only caller-verified calls are kept longer. */
  retainDays?: number;
  /** Model services: never delete call text (screenplay, owner 25 Oct: once row-level saving landed). */
  keepForever?: boolean;
  /** Model services: refuse (status failed) a JSON reply whose verdict is APPROVE while one of its own checks[] has pass=false. */
  approveRequiresPassingChecks?: boolean;
  /** Model services: answer-length cap in tokens (reasoning counts), so a runaway reply fails fast. */
  maxTokens?: number;
  /** Keep NOT_VERIFIED calls for training too (negatives) — checker services only (owner, 2026-10-09). */
  keepNegatives?: boolean;
  /** Caller's verification spec the owner approved (e.g. manifold-claude docs/contracts/...). */
  verificationSpec?: string;
  notes?: string;
}

export interface HostFacts {
  label: string;
  memoryGb: number;
  maxLoadedModels?: number;
  /** Hosts with the same value are apps on one machine sharing its memory (Mac: Ollama + LM Studio). */
  machine?: string;
  notes?: string;
  reservedWindows?: Array<{ name: string; from: string; to: string; tz: string }>;
  /** One-off owner override of reservedWindows, until this time (ISO), with who/why. */
  windowOverride?: { until: string; by: string; why: string };
}

/** "HH:MM" now in a time zone. */
function clock(tz: string, now: Date): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
}

export function activeWindow(facts: HostFacts, now = new Date()) {
  return (facts.reservedWindows ?? []).find((w) => {
    const t = clock(w.tz, now);
    return w.from <= w.to ? t >= w.from && t < w.to : t >= w.from || t < w.to;
  }) ?? null;
}

const REGISTRY_PATH = process.env.NEXUSHUB_MODEL_REGISTRY || path.join(ROOT_DIR, 'config', 'model-registry.json');

let cache: { mtimeMs: number; data: ModelRegistry } | null = null;
/** Step 10: the use cases of products made in NexusHub (server/services/customProducts.ts). The git-tracked registry wins. */
export type RegistryExtras = { services: Record<string, ServiceCard>; useCases: ModelRegistry['useCases']; deployments: Record<string, Deployment>; localOnlyUseCases: string[] };
let extrasOf: () => RegistryExtras = () => ({ services: {}, useCases: {}, deployments: {}, localOnlyUseCases: [] });
export const setRegistryExtras = (f: () => RegistryExtras) => { extrasOf = f; };

/** Read the registry (re-read when the file changes, so edits need no restart). */
/** A repo-relative JSON schema file (outputSchema / exam schemaFile), without its $comment. */
export function loadSchema(rel: string): Record<string, unknown> {
  const s = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8'));
  delete s.$comment;
  return s;
}

export function modelRegistry(): ModelRegistry {
  try {
    const { mtimeMs } = fs.statSync(REGISTRY_PATH);
    if (!cache || cache.mtimeMs !== mtimeMs) {
      const raw = JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8'));
      cache = { mtimeMs, data: { models: raw.models ?? {}, useCases: raw.useCases ?? {}, hosts: raw.hosts ?? {}, services: raw.services ?? {}, layaEndpoints: raw.layaEndpoints ?? {}, localOnlyUseCases: raw.localOnlyUseCases ?? [] } };
    }
    const x = extrasOf(), d = cache.data;
    return Object.keys(x.services).length ? { ...d, useCases: { ...x.useCases, ...d.useCases }, services: { ...x.services, ...d.services }, localOnlyUseCases: [...(d.localOnlyUseCases ?? []), ...x.localOnlyUseCases] } : d;
  } catch {
    return { models: {}, useCases: {} };
  }
}

/** Owner rule: YUGA's models are never loaded, unloaded, freed or reused by NexusHub.
 *  qwen3-koinon-t1 (role-locked yuga.*) and qwen3:30b-a3b (YUGA's code calls it; shares koinon's file). */
export function isYugaModel(name: string): boolean {
  if (/koinon|qwen3:30b-a3b/i.test(name)) return true;
  const m = modelRegistry().models[name] ?? modelRegistry().models[name.replace(/:latest$/, '')];
  return !!m?.roleLock?.some((u) => u.startsWith('yuga.'));
}

/** Strip tag/quant suffixes so "qwen3-koinon-t1:latest" matches "qwen3-koinon-t1". */
function baseName(modelId: string): string {
  return modelId.trim().toLowerCase().split(':')[0];
}

/** Phase 9: throws when the owner keeps `modelId` off this job (registry excludeJobs, e.g. Inkling off manifold.*). */
export function assertNotExcluded(modelId: string, ...jobs: Array<string | undefined>): void {
  const m = modelRegistry().models[modelId] ?? modelRegistry().models[modelId.replace(/:latest$/, '')];
  const hit = (m?.excludeJobs ?? []).find((x) => jobs.some((j) => j?.startsWith(x)));
  if (hit) throw new Error(`The owner keeps ${m?.label ?? modelId} off ${hit}* jobs (registry excludeJobs), so it can't serve "${jobs[0]}".`);
}
/** A model's registry entry, by its id with or without ":latest". */
export const modelEntry = (modelId: string) => modelRegistry().models[modelId] ?? modelRegistry().models[modelId.replace(/:latest$/, '')];
export const isExcluded = (modelId: string, ...jobs: Array<string | undefined>) => { try { assertNotExcluded(modelId, ...jobs); return false; } catch { return true; } };

/** Throws when `modelId` is role-locked and `useCase` is not one of its jobs. */
export function assertModelAllowed(modelId: string | undefined, useCase: string): void {
  if (!modelId) return;
  const entry = Object.entries(modelRegistry().models).find(([id]) => baseName(id) === baseName(modelId));
  if (!entry) return;
  const [id, m] = entry;
  if (m.roleLock && !m.roleLock.includes(useCase)) {
    throw new Error(
      `Model "${modelId}" is role-locked to ${m.roleLock.join(', ')} (${m.label ?? id}) and may not be used for "${useCase}". Pick another model for this agent.`,
    );
  }
}

// ---------------------------------------------------------------
// Local-only rule (Manifold requirement 5, owner 15 Nov): Manifold data never leaves the owner's machines.
// Every manifold.* use case, service, deployment, seat and exam refuses a cloud provider. The prefix rule is
// code, so a wrong edit of the registry can't switch it off; localOnlyUseCases can only add to it.
// ---------------------------------------------------------------

/** Loopback, private LAN, the tailnet, and .local / .ts.net names. Everything else counts as the internet. */
function isLocalHost(raw: string): boolean {
  const host = raw.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host === '::1' || host.endsWith('.local') || host.endsWith('.ts.net')) return true;
  if (net.isIP(host) !== 4) return false;
  const [a, b] = host.split('.').map(Number);
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

/** A cloud provider: flagged cloud, Kimi/Gemini, a cloud network route, or any host off the owner's machines (fails closed on a bad URL). */
export function isCloudProvider(p: Pick<ProviderView, 'cloud' | 'type' | 'baseUrl' | 'networkRoute'>): boolean {
  if (p.cloud === true) return true;
  if (p.type === 'simulation') return false;
  if (p.type === 'kimi' || p.type === 'gemini' || p.networkRoute === 'cloud_internet') return true;
  if (!p.baseUrl) return false;
  try {
    return !isLocalHost(new URL(p.baseUrl).hostname);
  } catch {
    return true;
  }
}

export function isLocalOnlyUseCase(useCase: string | undefined): boolean {
  if (!useCase) return false;
  return useCase.toLowerCase().startsWith('manifold.') || (modelRegistry().localOnlyUseCases ?? []).includes(useCase);
}

/** Throws when a local-only use case (every manifold.*) is about to reach a cloud provider. */
export function assertLocalOnly(useCase: string | undefined, provider: Pick<ProviderView, 'id' | 'cloud' | 'type' | 'baseUrl' | 'networkRoute'> | undefined): void {
  if (!provider || !isLocalOnlyUseCase(useCase) || !isCloudProvider(provider)) return;
  throw new Error(`"${useCase}" is local-only (Manifold data never leaves the owner's machines) and may not use cloud provider "${provider.id}".`);
}

// ---------------------------------------------------------------
// Deployment map: what serves each use case / panel seat.
// ---------------------------------------------------------------

export interface DeploymentTarget {
  provider: string;
  model: string;
  layer?: string;
  /** One of the model's own prompt modes (models[model].modes), sent only when this target serves,
   *  so a fallback to another model never gets it. */
  modeTag?: string;
  /** Phase 8a (MD-2): the thinking level this job runs the model at (one of models[model].thinkLevels). */
  think?: string;
}

/** Whether `mode` is one of the model's documented prompt modes. */
export function hasMode(model: string, mode: string): boolean {
  const m = modelRegistry().models[model]?.modes;
  if (!m) return false;
  const base = m.instructPrefix && mode.startsWith(m.instructPrefix) ? mode.slice(m.instructPrefix.length) : mode;
  return m.list.includes(mode) || m.list.includes(base);
}

/** Write a target's prompt mode into the prompt with the model's own syntax; no mode, or one the model doesn't list, leaves it as it is. */
export function withMode(model: string, modeTag: string | undefined, prompt: string): string {
  if (!modeTag || !hasMode(model, modeTag)) return prompt;
  return modelRegistry().models[model]!.modes!.syntax.replace('{mode}', modeTag).replace('{prompt}', () => prompt);
}

export interface Deployment {
  useCase?: string;
  primary: DeploymentTarget | null;
  fallbacks?: DeploymentTarget[];
  stage: 'planned' | 'shadow' | 'canary' | 'live';
  notes?: string;
  layer_plan?: string;
  candidates?: Array<DeploymentTarget & { stage: string; notes?: string }>;
}

/** NH-2: owner promotions live in data/deployment-overrides.json on top of the git-tracked map, so a promotion never
 *  dirties the repo (deploy.sh refuses uncommitted changes) and a crash mid-write can't corrupt the registry. */
const OVERRIDES_PATH = () => process.env.NEXUSHUB_DEPLOYMENT_OVERRIDES || path.join(ROOT_DIR, 'data', 'deployment-overrides.json');

function readOverrides(): Record<string, Deployment> {
  try {
    return JSON.parse(fs.readFileSync(OVERRIDES_PATH(), 'utf8'));
  } catch {
    return {};
  }
}

/** Write via a temp file and rename: readers see the old file or the new one, never half of it. */
export function writeJsonAtomic(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

export function deployments(): Record<string, Deployment> {
  try {
    const raw = JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8'));
    return { ...extrasOf().deployments, ...(raw.deployments ?? {}), ...readOverrides() };
  } catch {
    return {};
  }
}

/**
 * Owner promotes a version (docs/MODEL-LIFECYCLE.md §3): `target` becomes the primary and the
 * previous primary moves to fallbacks[0], so rollback is the reverse one-line swap.
 * Throws when the deployment or the model is unknown, or the target already serves it.
 */
export function promoteDeployment(key: string, target: DeploymentTarget, knownProviders?: string[]): Deployment {
  const raw = JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8'));
  const d: Deployment | undefined = deployments()[key];
  if (!d) throw new Error(`Unknown deployment "${key}"`);
  if (!raw.models?.[target.model] && !raw.models?.[target.model.replace(/:latest$/, '')]) throw new Error(`Unknown model "${target.model}" — add it to the registry first`);
  if (knownProviders && !knownProviders.includes(target.provider)) throw new Error(`Unknown provider "${target.provider}" — connect it first`);
  // Phase 8b: the same model at another thinking level is a different row, so it may be promoted over itself.
  const same = (a?: DeploymentTarget | null) => a?.provider === target.provider && a?.model === target.model && (a?.think ?? null) === (target.think ?? null);
  if (same(d.primary)) throw new Error(`${target.model} on ${target.provider} already serves "${key}"`);
  const fallbacks = (d.fallbacks ?? []).filter((f) => !same(f));
  if (d.primary) fallbacks.unshift(d.primary);
  const next = { ...d, primary: { provider: target.provider, model: target.model, ...(target.think ? { think: target.think } : {}) }, fallbacks };
  writeJsonAtomic(OVERRIDES_PATH(), { ...readOverrides(), [key]: next });
  return next;
}

/** Studio v2 Models (owner, 19 Nov): a candidate joins a deployment as its last backup; `remove` takes it out again. */
export function setFallback(key: string, target: DeploymentTarget, remove = false, knownProviders?: string[]): Deployment {
  const raw = JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8'));
  const d: Deployment | undefined = deployments()[key];
  if (!d) throw new Error(`Unknown deployment "${key}"`);
  if (!raw.models?.[target.model] && !raw.models?.[target.model.replace(/:latest$/, '')]) throw new Error(`Unknown model "${target.model}" — add it to the registry first`);
  if (knownProviders && !knownProviders.includes(target.provider)) throw new Error(`Unknown provider "${target.provider}" — connect it first`);
  // Phase 8b: the same model at another thinking level is a different row, so it may be promoted over itself.
  const same = (a?: DeploymentTarget | null) => a?.provider === target.provider && a?.model === target.model && (a?.think ?? null) === (target.think ?? null);
  if (same(d.primary)) throw new Error(`${target.model} is already the main for "${key}"`);
  const rest = (d.fallbacks ?? []).filter((f) => !same(f));
  if (!remove && rest.length !== (d.fallbacks ?? []).length) throw new Error(`${target.model} is already a backup for "${key}"`);
  const next = { ...d, fallbacks: remove ? rest : [...rest, { provider: target.provider, model: target.model, ...(target.think ? { think: target.think } : {}) }] };
  writeJsonAtomic(OVERRIDES_PATH(), { ...readOverrides(), [key]: next });
  return next;
}

/** Takes a removed provider out of the owner's deployment overrides (candidates and backups; an override it serves is
 *  dropped, so the git-tracked map serves again). Returns what changed, one line each. */
export function dropProviderFromOverrides(providerId: string): string[] {
  const all = readOverrides();
  const changes: string[] = [];
  const not = (t: DeploymentTarget) => t.provider !== providerId;
  for (const [key, d] of Object.entries(all)) {
    if (d.primary?.provider === providerId) {
      delete all[key];
      changes.push(`${key}: override served by ${providerId} dropped`);
      continue;
    }
    const fallbacks = (d.fallbacks ?? []).filter(not);
    const candidates = (d.candidates ?? []).filter(not);
    const n = (d.fallbacks?.length ?? 0) - fallbacks.length + (d.candidates?.length ?? 0) - candidates.length;
    if (n === 0) continue;
    all[key] = { ...d, ...(d.fallbacks ? { fallbacks } : {}), ...(d.candidates ? { candidates } : {}) };
    changes.push(`${key}: ${n} ${providerId} backup/candidate(s) removed`);
  }
  if (changes.length > 0) writeJsonAtomic(OVERRIDES_PATH(), all);
  return changes;
}

/** Owner status changes (retire / bring back), on top of the git-tracked registry, like deployment overrides. */
const STATUS_PATH = () => process.env.NEXUSHUB_MODEL_STATUS || path.join(ROOT_DIR, 'data', 'model-status.json');
export function statusOverrides(): Record<string, string> {
  try { return JSON.parse(fs.readFileSync(STATUS_PATH(), 'utf8')); } catch { return {}; }
}
export function setStatusOverride(model: string, status: string | null): void {
  const all = statusOverrides();
  if (status === null) delete all[model]; else all[model] = status;
  writeJsonAtomic(STATUS_PATH(), all);
}

/** Undo the last promotion: fallbacks[0] becomes the primary again. */
export function rollbackDeployment(key: string, knownProviders?: string[]): Deployment {
  const back = deployments()[key]?.fallbacks?.[0];
  if (!back) {
    // Phase 8b: a job that had no main before (e.g. the drafter, served by the local brain until promoted) goes back to that.
    const raw = JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8')), all = readOverrides();
    if (raw.deployments?.[key] && !raw.deployments[key].primary && all[key]) {
      delete all[key];
      writeJsonAtomic(OVERRIDES_PATH(), all);
      return raw.deployments[key];
    }
    throw new Error(`Deployment "${key}" has no previous version to roll back to`);
  }
  return promoteDeployment(key, back, knownProviders);
}

export interface ProviderView {
  id: string;
  status: string;
  enabled?: boolean;
  availableModels?: string[];
  type?: string;
  baseUrl?: string;
  cloud?: boolean;
  networkRoute?: string;
  dailyTokenCap?: number;
}

export interface Resolution {
  key: string;
  provider: string;
  model: string;
  usedFallback: boolean;
  /** Why the primary was skipped, when a fallback served. */
  reason?: string;
  modeTag?: string;
  think?: string;
}

function usable(t: DeploymentTarget, providers: ProviderView[], localOnly = false): string | null {
  const p = providers.find((x) => x.id === t.provider);
  if (!p) return `provider ${t.provider} does not exist`;
  if (p.enabled === false) return `provider ${t.provider} is disabled`;
  if (p.status === 'offline') return `provider ${t.provider} is offline`;
  if (localOnly && isCloudProvider(p)) return `provider ${t.provider} is a cloud provider and this use case is local-only`;
  if (isCloudProvider(p) && capReached(p)) return `provider ${t.provider}: ${CAP_REACHED}`;
  // Unknown model lists (e.g. Kimi via CLI) are not treated as "missing".
  if ((p.availableModels?.length ?? 0) > 0 && !p.availableModels!.includes(t.model)) return `${t.model} is not installed on ${t.provider}`;
  return null;
}

/** Local-only when the key, its use case, or the caller's use case (e.g. the service id) is. */
const localOnlyDeployment = (key: string, d: Deployment | undefined, useCase?: string) =>
  isLocalOnlyUseCase(key) || isLocalOnlyUseCase(d?.useCase) || isLocalOnlyUseCase(useCase);

/**
 * Resolve a deployment key to the model that should serve it right now:
 * the primary if usable, else the first usable fallback. Throws (loudly) when
 * nothing can serve it — never silently picks an arbitrary model.
 * A local-only deployment (manifold.*) treats every cloud target as unusable, fallbacks included.
 */
export function resolveDeployment(key: string, providers: ProviderView[], useCase?: string): Resolution {
  const d = deployments()[key];
  if (!d) throw new Error(`Unknown deployment "${key}" — add it to config/model-registry.json`);
  if (!d.primary) throw new Error(`Deployment "${key}" is ${d.stage} and has no model yet`);
  const localOnly = localOnlyDeployment(key, d, useCase);
  const why = usable(d.primary, providers, localOnly);
  if (!why) return { key, provider: d.primary.provider, model: d.primary.model, usedFallback: false, modeTag: d.primary.modeTag, think: d.primary.think };
  for (const f of d.fallbacks ?? []) {
    if (!usable(f, providers, localOnly)) return { key, provider: f.provider, model: f.model, usedFallback: true, reason: why, modeTag: f.modeTag, think: f.think };
  }
  throw new Error(`Deployment "${key}": ${why}, and no fallback is usable`);
}

/**
 * A caller pins one of the deployment's own models (maker-checker: each role on a named model).
 * Returns null when `model` is not one of them; throws when it is listed but cannot serve now —
 * a pinned call never falls back, so two roles can never end up on the same model silently.
 */
export function pinDeployment(key: string, model: string, providers: ProviderView[], useCase?: string): Resolution | null {
  const d = deployments()[key];
  const t = [d?.primary, ...(d?.fallbacks ?? [])].find((x) => x?.model === model);
  if (!t) return null;
  const why = usable(t, providers, localOnlyDeployment(key, d, useCase));
  if (why) throw new Error(`Deployment "${key}": pinned model ${model} cannot serve (${why})`);
  return { key, provider: t.provider, model: t.model, usedFallback: false, reason: 'pinned by caller', modeTag: t.modeTag, think: t.think };
}

/** Which seat deployment a template agent's (provider, model) default maps to. */
const SEAT_BY_MODEL: Record<string, string> = {
  'lmstudio-macbook|poolside/laguna-s-2.1': 'seat.laguna',
  'ollama-419c|ornith-1.5:35b': 'seat.ornith',
  'ollama-419c|qwen3.8-fixed:27b': 'seat.qwen', // retired name (same weights) 2026-10-08
  'ollama-419c|qwen3.8:27b': 'seat.qwen-base',
  'ollama-419c|nemotron-3.5-lightning:30b': 'seat.gemma', // Nemotron removed 2026-10-08
  'ollama-419c|gemma4:31b': 'seat.gemma',
  'ollama-macbook|qwen3:30b-a3b-q4_K_M': 'seat.qwen3-mac',
  // Owner 2026-10-07: rebuild the demo panels on installed models.
  'ollama-419c|mistral:latest': 'seat.gemma',
  'ollama-419c|qwen2.5:7b': 'seat.qwen3-mac',
};

/**
 * Give every built-in template seat a deployment key (owner decision 2026-10-07:
 * role-based templates; demo panels rebuilt on installed models). Seats already
 * carrying a key, and user-made templates, are left alone. Returns a log of changes.
 */
export function assignSeatDeployments(
  templates: Array<{ id: string; title: string; isBuiltIn?: boolean; agents: Array<{ name: string; providerId: string; modelId: string; deployment?: string }> }>,
): string[] {
  const deps = deployments();
  const changes: string[] = [];
  for (const t of templates) {
    if (!t.isBuiltIn) continue;
    for (const a of t.agents) {
      if (a.deployment === 'seat.nemotron') a.deployment = undefined; // renamed seat.gemma (2026-10-08): re-assign
      if (a.deployment) continue;
      const key = a.providerId === 'kimi-cloud' ? 'seat.coordinator' : SEAT_BY_MODEL[`${a.providerId}|${a.modelId}`];
      if (!key || !deps[key]?.primary) continue;
      const p = deps[key].primary!;
      if (p.provider !== a.providerId || p.model !== a.modelId) {
        changes.push(`${t.title} / ${a.name}: ${a.providerId}/${a.modelId} → ${key} (${p.provider}/${p.model})`);
        a.providerId = p.provider;
        a.modelId = p.model;
      }
      a.deployment = key;
    }
  }
  return changes;
}
