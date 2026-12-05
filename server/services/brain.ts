import { config } from '../config.ts';
import { state } from '../state.ts';
import type { ModelProvider } from '../../shared/types.ts';
import { kimiComplete, type KimiCompleteOpts } from './kimiCli.ts';
import { keyFor, openAiBaseUrl } from './providerService.ts';
import { assertLocalOnly, isCloudProvider, modelRegistry, resolveDeployment } from '../modelRegistry.ts';
import { assertUnderCap, recordCloudUsage } from '../cloudSpend.ts';

// ---------------------------------------------------------------
// The "brain": the model behind every non-agent LLM job — writing the
// final answer, the judge-model fallback score, the advisor — plus any
// agent seat assigned to Kimi.
//
// Default: Kimi (local CLI, cloud fallback) — upstream behaviour.
// NEXUSHUB_LOCAL_ONLY=true: Kimi is never called; all of the above runs on
// one local model (LOCAL_BRAIN_PROVIDER / LOCAL_BRAIN_MODEL).
// ---------------------------------------------------------------

export const LOCAL_ONLY_REASON = 'Switched off: this NexusHub runs local models only (NEXUSHUB_LOCAL_ONLY=true).';

/** The local provider + model standing in for Kimi. Throws with a fixable message. */
export function localBrain(): { provider: ModelProvider; model: string } {
  const provider = state.providers.find((p) => p.id === config.localBrain.providerId);
  if (!provider) {
    throw new Error(`Local brain provider "${config.localBrain.providerId}" does not exist — set LOCAL_BRAIN_PROVIDER to a provider id from Fleet.`);
  }
  if (provider.type === 'kimi' || provider.type === 'simulation' || provider.type === 'gemini') {
    throw new Error(`LOCAL_BRAIN_PROVIDER "${provider.id}" is a ${provider.type} provider; local-only mode needs an Ollama, LM Studio or OpenAI-compatible one.`);
  }
  // The brain stays on the owner's machines.
  if (isCloudProvider(provider)) throw new Error(`LOCAL_BRAIN_PROVIDER "${provider.id}" is a cloud provider; the brain must be a local model.`);
  const model = config.localBrain.model || provider.defaultModel;
  if (!model) throw new Error(`No LOCAL_BRAIN_MODEL set and provider "${provider.id}" has no default model.`);
  return { provider, model };
}

/** Phase 8b (MD-1): the drafter / summariser job (lesson drafts, recipe prompt drafts, turn summaries). Its deployment
 *  serves once the owner promotes a model there (with its thinking level); until then, or when its machine is out,
 *  the local brain does. Never a cloud model. */
export function drafter(): { provider: ModelProvider; model: string; think?: string } {
  try {
    const r = resolveDeployment('nexushub.drafter', state.providers);
    const provider = state.providers.find((p) => p.id === r.provider);
    if (provider && !isCloudProvider(provider)) return { provider, model: r.model, ...(r.think ? { think: r.think } : {}) };
  } catch { /* planned (no model yet) or its machine is out: the local brain drafts */ }
  return localBrain();
}
/** Call options for a drafter call: no thinking unless the job names a level, and then room for the thinking too. */
export const drafterOpts = (d: { think?: string }, maxTokens: number) => (d.think ? { think: d.think, maxTokens: maxTokens + 3000 } : { think: false as const, maxTokens });

/** Human-readable name of whatever model the brain currently is. */
export function brainLabel(): string {
  if (!config.localOnly) return config.kimiCli.model || 'kimi-code/k3 (cli default)';
  try {
    const { provider, model } = localBrain();
    return `${model} on ${provider.name}`;
  } catch {
    return 'local model (not configured)';
  }
}

function withTimeout(timeoutMs: number, outer?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  if (!outer) return timeout;
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([timeout, outer]) : timeout;
}

/** Reasoning models (qwen3, etc.) may wrap their working in <think> tags. */
export function stripThinking(text: string): string {
  // A block the word limit cut off (no closing tag) is thinking too, never the answer (phase 6b SIT, 26 Nov).
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<think>[\s\S]*$/i, '').trim();
}

/** Caller text can never open or close a turn: literal chat-template markers become plain text (study 2, 15 Nov). */
const defuseChatml = (text: string) => text.replace(/<\|im_(start|end)\|>/g, '<im_$1>');

/**
 * Qwen's chat layout, for Ollama raw mode (no template, no tool-call reader). `think === false` adds the vendor's
 * non-thinking form, an empty think block (docs/models/prompt-controls.md); unset keeps the model's default.
 */
export function chatmlPrompt(system: string, user: string, think?: boolean): string {
  return `${system ? `<|im_start|>system\n${defuseChatml(system)}<|im_end|>\n` : ''}<|im_start|>user\n${defuseChatml(user)}<|im_end|>\n<|im_start|>assistant\n${think === false ? '<think>\n\n</think>\n\n' : ''}`;
}

let localCalls = 0;
/** Model calls running right now, shadow answers (`background`) left out: a shadow answer gives way to any of them. */
export const localCallsInFlight = () => localCalls;

/** One completion on a local provider (Ollama native API or OpenAI-compatible). */
export async function localComplete(...[provider, model, system, user, opts]: Parameters<typeof completeOnce>): Promise<string> {
  const n = opts?.background ? 0 : 1;
  localCalls += n;
  try { return await completeOnce(provider, model, system, user, opts); } finally { localCalls -= n; }
}

async function completeOnce(
  provider: ModelProvider,
  model: string,
  system: string,
  user: string,
  opts: KimiCompleteOpts & { /** A shadow answer: not counted as live work. */ background?: boolean; temperature?: number; json?: boolean; schema?: Record<string, unknown>; maxTokens?: number; think?: boolean | string; meta?: { loadMs?: number; tokens?: number };
    /** The job this call serves. Required for a cloud provider: manifold.* (local-only) use cases are refused there. */
    useCase?: string } = {},
): Promise<string> {
  const cloud = isCloudProvider(provider);
  if (cloud) {
    // Fail closed: a cloud call that doesn't say what it is for is never made.
    if (!opts.useCase) throw new Error(`${provider.name} is a cloud provider; a call to it must name its use case.`);
    assertLocalOnly(opts.useCase, provider);
    assertUnderCap(provider);
  }
  const signal = withTimeout(opts.timeoutMs ?? 120_000, opts.signal);
  const temperature = opts.temperature ?? 0.2;
  const messages = [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content: user }];
  let text = '';
  if (provider.type === 'ollama' && modelRegistry().models[model]?.promptFormat === 'chatml-raw') {
    // Ollama's built-in Qwen tool-call reader crashes ("EOF", HTTP 500) on replies that contain
    // <tool_call>; raw mode hands back the model's exact text instead (2026-10-08 finding).
    const res = await fetch(`${provider.baseUrl.replace(/\/+$/, '')}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt: chatmlPrompt(system, user, opts.think === false ? false : undefined), raw: true, stream: false, options: { temperature, ...(opts.maxTokens ? { num_predict: opts.maxTokens } : {}) }, ...(opts.schema ? { format: opts.schema } : opts.json ? { format: 'json' } : {}) }),
      signal,
    });
    if (!res.ok) throw new Error(`${provider.name} returned status ${res.status}`);
    const data: any = await res.json();
    text = data?.response ?? '';
    if (opts.meta) {
      if (typeof data?.load_duration === 'number') opts.meta.loadMs = Math.round(data.load_duration / 1e6);
      if (typeof data?.eval_count === 'number') opts.meta.tokens = data.eval_count;
    }
  } else if (provider.type === 'ollama') {
    const res = await fetch(`${provider.baseUrl.replace(/\/+$/, '')}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // A schema forces the exact answer shape (Ollama structured outputs); plain JSON mode only forces valid JSON.
      // `think` (Ollama chat): reasoning on/off, or a level ("high", "medium") for a model that takes one (phase 8a);
      // unset keeps the model's default.
      body: JSON.stringify({ model, messages, stream: false, options: { temperature, ...(opts.maxTokens ? { num_predict: opts.maxTokens } : {}) }, ...(opts.schema ? { format: opts.schema } : opts.json ? { format: 'json' } : {}), ...(opts.think !== undefined ? { think: opts.think } : {}) }),
      signal,
    });
    if (!res.ok) throw new Error(`${provider.name} returned status ${res.status}`);
    const data: any = await res.json();
    text = data?.message?.content ?? '';
    if (opts.meta) {
      if (typeof data?.load_duration === 'number') opts.meta.loadMs = Math.round(data.load_duration / 1e6);
      if (typeof data?.eval_count === 'number') opts.meta.tokens = data.eval_count;
    }
  } else {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const key = keyFor(provider);
    if (key) headers.Authorization = `Bearer ${key}`;
    const res = await fetch(`${openAiBaseUrl(provider.baseUrl)}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model, messages, temperature, max_tokens: opts.maxTokens ?? 4096,
        ...(modelRegistry().models[model]?.noThinking ? { chat_template_kwargs: { enable_thinking: false } } : {}),
        ...(typeof opts.think === 'string' ? { reasoning_effort: opts.think } : {}), // phase 8a: a level, OpenAI-style
        // LM Studio rejects 'json_object'; a JSON-schema object works on LM Studio and OpenAI-style servers alike.
        ...(opts.schema ? { response_format: { type: 'json_schema', json_schema: { name: 'reply', schema: opts.schema, strict: true } } }
          : opts.json ? { response_format: { type: 'json_schema', json_schema: { name: 'reply', schema: { type: 'object' } } } } : {}) }),
      signal,
    });
    if (!res.ok) throw new Error(`${provider.name} returned status ${res.status}`);
    const data: any = await res.json();
    if (cloud) recordCloudUsage(provider.id, model, data?.usage);
    const msg = data?.choices?.[0]?.message;
    // A JSON answer must be the answer itself: never hand back the model's reasoning in its place
    // (Laguna once spent its whole budget thinking and the reasoning came back as "the reply", 2026-10-08).
    if ((opts.json || opts.schema) && !msg?.content && msg?.reasoning_content) {
      throw new Error(`${provider.name} (${model}) used its whole answer budget reasoning and gave no answer`);
    }
    text = msg?.content || msg?.reasoning_content || '';
  }
  text = stripThinking(text);
  if (!text) throw new Error(`${provider.name} (${model}) returned an empty completion`);
  return text;
}

/** Every brain job goes through here, so the Kimi/local policy lives in one place. */
export async function brainComplete(system: string, user: string, opts: KimiCompleteOpts = {}): Promise<string> {
  if (!config.localOnly) return kimiComplete(system, user, opts);
  const { provider, model } = localBrain();
  return localComplete(provider, model, system, user, opts);
}
