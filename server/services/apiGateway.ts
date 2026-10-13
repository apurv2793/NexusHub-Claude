import type { Request } from '../http.ts';
import type { OrchestratorRequest, PublishedApi, Workflow } from '../../shared/types.ts';
import { state } from '../state.ts';
import { executeOrchestratedWorkflowRequest } from '../engine/requests.ts';
import { uid } from '../util.ts';
import { safeEqual, sha256 } from '../auth.ts';

// ---------------------------------------------------------------
// API Gateway core: auth, rate limiting, concurrency, dispatch.
// Everything here is enforced for real — the declared values on
// PublishedApi are no longer decorative.
// ---------------------------------------------------------------

export class GatewayError extends Error {
  constructor(
    public statusCode: number,
    message: string,
    public errorType = 'invalid_request_error',
  ) {
    super(message);
  }
}

/** Sliding-window request timestamps per API id (in-memory; window is 60s). */
const rateWindows = new Map<string, number[]>();

export function checkRateLimit(api: PublishedApi): void {
  const now = Date.now();
  const windowStart = now - 60_000;
  const stamps = (rateWindows.get(api.id) || []).filter((t) => t > windowStart);
  if (stamps.length >= api.rateLimitPerMinute) {
    const retryAfterSec = Math.max(1, Math.ceil((stamps[0] + 60_000 - now) / 1000));
    throw new GatewayError(
      429,
      `Rate limit exceeded: ${api.rateLimitPerMinute} requests/minute for this API. Retry in ~${retryAfterSec}s.`,
      'rate_limit_error',
    );
  }
  stamps.push(now);
  rateWindows.set(api.id, stamps);
}

/**
 * Failed-auth throttle, per caller IP (in-memory, 60s window). Without it a
 * caller can guess keys at full speed, since the per-API rate limit only
 * counts requests that already authenticated.
 */
const MAX_AUTH_FAILURES_PER_MINUTE = 10;
const authFailures = new Map<string, number[]>();

function recentFailures(ip: string): number[] {
  const windowStart = Date.now() - 60_000;
  return (authFailures.get(ip) || []).filter((t) => t > windowStart);
}

export function assertNotThrottled(req: Request): void {
  if (recentFailures(req.ip || 'unknown').length >= MAX_AUTH_FAILURES_PER_MINUTE) {
    throw new GatewayError(429, 'Too many failed authentication attempts. Retry in a minute.', 'rate_limit_error');
  }
}

export function noteAuthFailure(req: Request): void {
  const ip = req.ip || 'unknown';
  authFailures.set(ip, [...recentFailures(ip), Date.now()]);
}

export function presentedKey(req: Request): string {
  return req.get('x-api-key') || req.get('authorization')?.replace(/^Bearer\s+/i, '') || '';
}

/** True when `key` is the gateway key of `api` (constant-time, hash compare). */
export function keyMatches(api: PublishedApi, key: string): boolean {
  return Boolean(key) && Boolean(api.apiKeyHash) && safeEqual(sha256(key), api.apiKeyHash!);
}

/** Validate caller credentials against the API's declared authType. */
export function authenticate(req: Request, api: PublishedApi): void {
  if (api.authType === 'none') return;
  assertNotThrottled(req);
  const presented = presentedKey(req);
  if (!presented) {
    noteAuthFailure(req);
    throw new GatewayError(
      401,
      `Missing credentials. Send the API key via "x-api-key" header${api.authType === 'bearer' ? ' or "Authorization: Bearer <key>"' : ''}.`,
      'authentication_error',
    );
  }
  if (!keyMatches(api, presented)) {
    noteAuthFailure(req);
    throw new GatewayError(401, 'Invalid API key.', 'authentication_error');
  }
}

export function findApiBySlug(slug: string): PublishedApi | undefined {
  return state.publishedApis.find((a) => a.slug === slug);
}

export interface DispatchInput {
  taskTitle: string;
  customParameters?: Record<string, any>;
  priority?: OrchestratorRequest['priority'];
  callerIp?: string;
  dryRun?: boolean;
}

export interface DispatchResult {
  request: OrchestratorRequest;
  /** Resolves when the underlying workflow finishes (completed/failed/cancelled). */
  done: Promise<OrchestratorRequest>;
}

/**
 * N3: the one admission check for a published API — status, concurrency, rate limit — used by the
 * gateway, services, exams and batch jobs alike, so no path can exceed an API's declared limits.
 * Throws GatewayError (409 not active, 429 saturated); on success the call is counted in the rate window.
 */
export function admit(api: PublishedApi): void {
  if (api.status !== 'active') {
    throw new GatewayError(409, `API "${api.slug}" is ${api.status}; only active APIs accept runs.`);
  }
  if (api.activeExecutions >= api.concurrencyLimit) {
    throw new GatewayError(
      429,
      `Concurrency limit reached (${api.concurrencyLimit} in-flight). Retry shortly.`,
      'rate_limit_error',
    );
  }
  checkRateLimit(api);
}

/**
 * Enforce concurrency, create the request record, and dispatch it through
 * the real workflow engine. Throws GatewayError(429) when saturated.
 */
export function dispatchApiRequest(api: PublishedApi, input: DispatchInput): DispatchResult {
  const PRIORITIES = ['low', 'normal', 'high', 'critical'];
  if (input.priority !== undefined && !PRIORITIES.includes(input.priority as string)) {
    throw new GatewayError(400, `priority must be one of: ${PRIORITIES.join(', ')}.`);
  }
  admit(api);

  const template = state.workflows.find((w) => w.id === api.workflowTemplateId);
  if (!template) {
    throw new GatewayError(500, `Backing workflow ${api.workflowTemplateId} no longer exists.`);
  }

  const request: OrchestratorRequest = {
    id: uid('req'),
    apiId: api.id,
    apiName: api.name,
    taskTitle: input.taskTitle || `Invocation: ${api.name}`,
    customParameters: input.customParameters || {},
    status: 'queued',
    priority: input.priority || 'normal',
    queuedAt: new Date().toISOString(),
    handoffCount: 0,
    totalTurnsEmitted: 0,
    callerIp: input.callerIp,
  };

  state.orchestratorRequests.unshift(request);
  api.totalRequests += 1;
  api.lastInvokedAt = new Date().toISOString();

  const done = executeOrchestratedWorkflowRequest(request, api, template, {
    dryRun: input.dryRun,
  });
  // Prevent unhandled rejection surfacing as a crash; the request record
  // already carries failure state.
  done.catch(() => undefined);

  return { request, done };
}

/** Race a dispatch against a timeout; resolves null when the timeout wins. */
export async function waitForRequest(
  done: Promise<OrchestratorRequest>,
  timeoutMs: number,
): Promise<OrchestratorRequest | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  const result = await Promise.race([done, expired]);
  if (timer) clearTimeout(timer);
  return result;
}
