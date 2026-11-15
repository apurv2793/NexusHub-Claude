import type { Express, Request, Response } from '../http.ts';
import { state } from '../state.ts';
import { assertNotThrottled, GatewayError, noteAuthFailure, presentedKey } from '../services/apiGateway.ts';
import { safeEqual, sha256 } from '../auth.ts';
import { assertLocalOnly, assertModelAllowed, deployments, isCloudProvider, modelRegistry, pinDeployment } from '../modelRegistry.ts';
import { keyFor, openAiBaseUrl } from '../services/providerService.ts';
import { acquireSlot, DRAIN_RETRY_AFTER_S, draining, logTiming, releaseSlot, type TimingUsage } from './services.ts';
import { qwenCodeUsage } from '../services/qwenUsage.ts';
import { beginCall, endCall } from '../services/activeWork.ts';

// -------------------------------------------------------------
// OpenAI-compatible doorway for the owner's Qwen Code CLI (docs/QWEN-CODE.md):
//   POST /v1/chat/completions   pass-through to the chosen local model's own OpenAI endpoint
//                               (body unchanged apart from `model`: tools, tool_choice, stream all go as sent)
//   GET  /v1/models             with a local.chat key: the three models (gateway.ts hands over to localChatModelList)
//   GET  /api/v1/usage/qwen-code  (admin) Qwen Code's own usage from ~/.qwen, read-only
// Key: a local.chat service key, as "Authorization: Bearer" or "x-api-key". Local providers only, in code.
// Every call gets one timing-log line (model, machine, time, outcome, token counts); never the prompt or answer.
// -------------------------------------------------------------

export const LOCAL_CHAT = 'local.chat';
/** Request bodies (a coding agent's whole history) may be large; the app's default JSON limit is 1 MB. */
export const LOCAL_CHAT_BODY_LIMIT = '10mb';

/** The caller behind a local.chat key, or null. No throttle bookkeeping here (callers do that). */
export function localChatCaller(presented: string): string | null {
  if (!presented) return null;
  const key = state.serviceKeys.find((k) => k.service === LOCAL_CHAT && safeEqual(sha256(presented), k.keyHash));
  if (!key) return null;
  key.lastUsedAt = new Date().toISOString();
  return key.caller;
}

/** The deployment's models, primary first: exactly what a local.chat caller may ask for. */
export function localChatModels(): string[] {
  const card = modelRegistry().services?.[LOCAL_CHAT];
  const d = card?.deployment ? deployments()[card.deployment] : undefined;
  return [...new Set([d?.primary, ...(d?.fallbacks ?? [])].filter((t) => t?.model).map((t) => t!.model))];
}

/** OpenAI-style model list for a local.chat key. */
export function localChatModelList() {
  const d = deployments()[modelRegistry().services?.[LOCAL_CHAT]?.deployment ?? ''];
  const by = new Map([d?.primary, ...(d?.fallbacks ?? [])].filter(Boolean).map((t) => [t!.model, t!.provider] as const));
  return { object: 'list', data: localChatModels().map((id) => ({ id, object: 'model', owned_by: `nexushub:${by.get(id)}` })) };
}

function openAiError(res: Response, err: unknown): void {
  const e = err instanceof GatewayError ? err : new GatewayError(500, err instanceof Error ? err.message : 'Internal error', 'api_error');
  if (e.statusCode === 429) res.setHeader('Retry-After', '5');
  res.status(e.statusCode).json({ error: { message: e.message, type: e.errorType, code: null } });
}

/** Numbers from an OpenAI `usage` object; anything else is dropped. */
function usageOf(u: any): TimingUsage | null {
  if (!u || typeof u !== 'object') return null;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return { promptTokens: n(u.prompt_tokens), completionTokens: n(u.completion_tokens), totalTokens: n(u.total_tokens) };
}

/** The short reason an OpenAI-style server gave for an error, for the caller only (never logged). */
function upstreamMessage(text: string): string {
  try {
    const j = JSON.parse(text);
    const m = typeof j?.error === 'string' ? j.error : j?.error?.message;
    if (typeof m === 'string') return m.slice(0, 500);
  } catch {
    /* not JSON */
  }
  return text.slice(0, 500);
}

async function chatCompletions(req: Request, res: Response): Promise<void> {
  const card = modelRegistry().services?.[LOCAL_CHAT];
  if (!card?.deployment) throw new GatewayError(503, 'The local.chat service is not set up on this NexusHub.', 'api_error');
  const presented = presentedKey(req);
  assertNotThrottled(req);
  const caller = localChatCaller(presented);
  if (!caller) {
    noteAuthFailure(req);
    throw new GatewayError(401, presented ? 'Invalid key for local.chat.' : 'Missing key. Send it as "Authorization: Bearer <key>" or "x-api-key".', 'authentication_error');
  }
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new GatewayError(400, 'Send a JSON chat-completions body.', 'invalid_request_error');
  if (!Array.isArray(body.messages) || body.messages.length === 0) throw new GatewayError(400, '"messages" must be a non-empty array.', 'invalid_request_error');
  const allowed = localChatModels();
  const asked = typeof body.model === 'string' ? body.model.trim() : '';
  if (!allowed.includes(asked)) {
    throw new GatewayError(400, `Model "${asked.slice(0, 100)}" is not available here. Allowed models: ${allowed.join(', ')}.`, 'invalid_request_error');
  }
  const stream = body.stream === true;
  const deadlineSeconds = card.deadlineSeconds ?? 600;
  const base = { service: LOCAL_CHAT, caller, callerRef: null, pinned: true, deadlineSeconds, stream };

  // The request's model is the choice; a chosen model never falls back to another one.
  let r;
  try {
    r = pinDeployment(card.deployment, asked, state.providers, LOCAL_CHAT);
  } catch (e) {
    logTiming({ ...base, model: asked, provider: null, outcome: 'unavailable', latencyMs: 0 });
    throw new GatewayError(503, e instanceof Error ? e.message : String(e), 'api_error');
  }
  if (!r) throw new GatewayError(400, `Model "${asked}" is not one of local.chat's models.`, 'invalid_request_error');
  const provider = state.providers.find((p) => p.id === r.provider);
  try {
    assertModelAllowed(r.model, LOCAL_CHAT); // role locks: a locked model never serves this
    // Local only, whatever the registry says: this doorway carries the owner's private code.
    if (!provider || isCloudProvider(provider) || !['ollama', 'lmstudio', 'custom_openai'].includes(provider.type)) {
      throw new Error(`local.chat only reaches local models; provider "${r.provider}" is not one.`);
    }
    assertLocalOnly(LOCAL_CHAT, provider);
    assertLocalOnly(card.deployment, provider);
  } catch (e) {
    logTiming({ ...base, model: r.model, provider: r.provider, outcome: 'refused', latencyMs: 0, reason: 'cloud or role-locked target' });
    throw new GatewayError(403, e instanceof Error ? e.message : String(e), 'permission_error');
  }

  const ac = new AbortController();
  let timedOut = false;
  let hungUp = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      hungUp = true;
      ac.abort();
    }
  });
  await acquireSlot(LOCAL_CHAT, card.concurrency ?? 1);
  const active = beginCall(LOCAL_CHAT, r.provider, r.model); // Today page: what each machine is doing now
  const started = Date.now();
  const timer = setTimeout(() => {
    timedOut = true;
    ac.abort();
  }, deadlineSeconds * 1000);
  let usage: TimingUsage | null = null;
  const done = (outcome: 'ok' | 'timeout' | 'error' | 'cancelled', reason?: string) =>
    logTiming({ ...base, model: r.model, provider: r.provider, outcome, latencyMs: Date.now() - started, usage, ...(reason ? { reason } : {}) });
  try {
    if (hungUp) throw new Error('caller hung up while waiting for a slot');
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: stream ? 'text/event-stream' : 'application/json' };
    const key = keyFor(provider);
    if (key) headers.Authorization = `Bearer ${key}`; // the provider's own key, never the caller's
    const up = await fetch(`${openAiBaseUrl(provider.baseUrl)}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...body, model: r.model }),
      signal: ac.signal,
    });
    if (!up.ok) {
      const msg = upstreamMessage(await up.text());
      done('error', `HTTP ${up.status} from ${provider.id}`);
      res.status(up.status).json({ error: { message: `${provider.name} (${r.model}) answered HTTP ${up.status}: ${msg}`, type: up.status >= 500 ? 'api_error' : 'invalid_request_error', code: null } });
      return;
    }
    res.setHeader('X-NexusHub-Model', r.model);
    res.setHeader('X-NexusHub-Provider', r.provider);
    if (!stream || !up.body) {
      const text = await up.text();
      try {
        usage = usageOf(JSON.parse(text)?.usage);
      } catch {
        /* not JSON: passed on as it is */
      }
      done('ok');
      res.status(up.status).type(up.headers.get('content-type') || 'application/json').send(text);
      return;
    }
    // Streamed: each chunk goes out as it arrives. Lines are read only to catch the final chunk's usage numbers.
    res.status(up.status);
    res.setHeader('Content-Type', up.headers.get('content-type') || 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    const dec = new TextDecoder();
    let carry = '';
    for await (const chunk of up.body as unknown as AsyncIterable<Uint8Array>) {
      if (!res.write(chunk)) await new Promise((ok) => { res.once('drain', ok); res.once('close', ok); });
      carry += dec.decode(chunk, { stream: true });
      const lines = carry.split('\n');
      carry = lines.pop() ?? '';
      if (carry.length > 1_000_000) carry = ''; // a runaway line without a newline is not usage
      for (const l of lines) {
        if (!l.startsWith('data:') || !l.includes('"usage"')) continue;
        try {
          usage = usageOf(JSON.parse(l.slice(5).trim())?.usage) ?? usage;
        } catch {
          /* a partial or non-JSON data line */
        }
      }
    }
    done('ok');
    res.end();
  } catch (e) {
    const outcome = timedOut ? 'timeout' : hungUp ? 'cancelled' : 'error';
    // Never the call text: a network failure's code, or the error's class.
    const code = (e as { cause?: { code?: string } })?.cause?.code;
    done(outcome, outcome === 'error' ? `${code ?? (e instanceof Error ? e.name : 'error')} reaching ${provider.id}` : undefined);
    const message = timedOut ? `No answer within the service time limit (${deadlineSeconds} s).` : `${provider.name} (${r.model}) could not be reached: ${code ?? (e instanceof Error ? e.message : String(e))}`;
    if (res.headersSent) {
      if (!res.writableEnded && !hungUp) res.end(`data: ${JSON.stringify({ error: { message, type: 'api_error', code: null } })}\n\n`);
      return;
    }
    throw new GatewayError(timedOut ? 504 : 502, message, 'api_error');
  } finally {
    clearTimeout(timer);
    endCall(active);
    releaseSlot(LOCAL_CHAT);
  }
}

export function registerLocalChatRoutes(app: Express) {
  app.post('/v1/chat/completions', async (req: Request, res: Response) => {
    if (draining()) {
      res.setHeader('Retry-After', String(DRAIN_RETRY_AFTER_S));
      res.status(503).json({ error: { message: `NexusHub is restarting for an update; retry in ${DRAIN_RETRY_AFTER_S} s.`, type: 'api_error', code: 'draining' } });
      return;
    }
    try {
      await chatCompletions(req, res);
    } catch (err) {
      openAiError(res, err);
    }
  });

  // ---- admin: the owner's own Qwen Code usage (read-only; numbers and model names only) ----
  // ?days=1..62 (default 30); the Token Plan desk asks for 31 so the whole calendar month is in.
  app.get('/api/v1/usage/qwen-code', async (req: Request, res: Response) => {
    const days = Number(req.query.days ?? 30);
    if (!Number.isInteger(days) || days < 1 || days > 62) return void res.status(400).json({ error: 'days must be a whole number from 1 to 62' });
    try {
      res.json(await qwenCodeUsage(undefined, new Date(), days));
    } catch (e) {
      res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });
}
