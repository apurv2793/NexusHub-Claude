import { ROOT_DIR } from '../config.ts';
import { productFor, recordDecision } from '../services/productHistory.ts';
import { ownerBookings } from './machines.ts';
import fs from 'fs';
import express from 'express';
import path from 'path';
import type { Express, Request, Response } from '../http.ts';
import { config } from '../config.ts';
import { state } from '../state.ts';
import {
  assertNotThrottled,
  authenticate,
  dispatchApiRequest,
  findApiBySlug,
  GatewayError,
  noteAuthFailure,
  presentedKey,
  waitForRequest,
} from '../services/apiGateway.ts';
import { generateApiKey, keyPrefix, safeEqual, sha256 } from '../auth.ts';
import { abortWorkflowExecution, debatesInFlight } from '../engine/orchestrator.ts';
import { examsInFlight } from '../exams/runner.ts';
import { localCallsInFlight, localComplete } from '../services/brain.ts';
import { assertLocalOnly, assertModelAllowed, deployments, isCloudProvider, isExcluded, isLocalOnlyUseCase, isYugaModel, loadSchema, modelRegistry, pinDeployment, resolveDeployment, withMode, type ServiceCard } from '../modelRegistry.ts';
import { answererFor } from '../services/productSettings.ts';
import { answering, runRecipeLive } from '../services/recipeExec.ts';
import { createTicket, ticketOf } from '../services/planner.ts';
import { laneOf } from './planner.ts';
import { compileGreyspace, projectScripts } from '../greyspace/compile.ts';
import { unityRulesBroken } from '../exams/scoring.ts';
import { ashboundPathOk, ashboundSystemPrompt, checkAshboundFile } from '../exams/ashbound.ts';
import { runShadow } from '../services/shadow.ts';
import type { ContentJob, OrchestratorRequest, PublishedApi } from '../../shared/types.ts';
import { activeCalls, beginCall, endCall } from '../services/activeWork.ts';
import { cancelJob, createJob, fileFor, jobFor, putFile, queuePosition, resultFile, UPLOAD_MAX_BYTES, UPLOAD_MIME } from '../services/content.ts';
import { uid } from '../util.ts';
import { notForTraining, expired, feedbackProblem, LADDER, trainingRows, type FeedbackLevel, type ServiceCall } from '../services/retention.ts';
import { toTrash } from '../trash.ts';
import { addWork } from '../services/productGallery.ts';
import { addRequest, noticeUnknown } from '../services/productRequests.ts';
import { requestFields } from './requests.ts';
import { isPaused } from '../services/productState.ts';
import { PRODUCT_LIST } from '../../shared/products.ts';

// -------------------------------------------------------------
// Use-case services (docs/SERVICES.md): one card per use case in
// config/model-registry.json → "services", one envelope for every reply.
//   GET  /v1/services                      the cards callers can use
//   POST /v1/services/:id                  model kind → one answer;
//                                          workflow kind → 202 + job link
//   GET  /v1/services/:id/jobs/:jobId      workflow job status / result
//   POST /v1/services/:id/feedback         caller marks a call VERIFIED / BACKTESTED / NOT_VERIFIED
//   GET  /api/v1/services/:id/calls/stats  (admin) kept calls, verification rate
//   GET  /api/v1/services/:id/training-export?level=VERIFIED|BACKTESTED  (admin) JSONL
//   POST /api/v1/services/:id/keys         (admin) new caller key, shown once
//   GET  /api/v1/services/keys             (admin) keys, redacted
//   DELETE /api/v1/services/keys/:keyId    (admin) revoke
// Workflow services ride on a published API (its key, rate limit and
// concurrency cap); model services use per-caller service keys.
// -------------------------------------------------------------

function cardOf(id: string): ServiceCard {
  const c = modelRegistry().services?.[id];
  if (!c) throw new GatewayError(404, `No service "${id}". GET /v1/services lists them.`, 'not_found_error');
  return c;
}

/** Step 8: a product's own key asking for a use case that doesn't exist is noticed (only with a valid key). */
function noteUnknownUse(req: Request) {
  if (modelRegistry().services?.[req.params.id]) return;
  const presented = presentedKey(req), k = presented ? state.serviceKeys.find((x) => safeEqual(sha256(presented), x.keyHash)) : undefined;
  if (k) noticeUnknown(productFor(k.service), req.params.id, k.caller);
}

function workflowApi(id: string, c: ServiceCard): PublishedApi {
  const api = c.api ? findApiBySlug(c.api) : undefined;
  if (!api) throw new GatewayError(503, `Service "${id}" is not set up on this NexusHub (published API "${c.api}" missing).`, 'api_error');
  return api;
}

/** A caller key for this service, or (workflow services) the published API's own key. */
function authorise(req: Request, id: string, api?: PublishedApi): string {
  const presented = presentedKey(req);
  const key = presented ? state.serviceKeys.find((k) => k.service === id && safeEqual(sha256(presented), k.keyHash)) : undefined;
  if (key) {
    assertNotThrottled(req);
    key.lastUsedAt = new Date().toISOString();
    return key.caller;
  }
  if (api) {
    authenticate(req, api);
    return 'published-api';
  }
  assertNotThrottled(req);
  noteAuthFailure(req);
  throw new GatewayError(401, presented ? 'Invalid key for this service.' : 'Missing key. Send it as "x-api-key" or "Authorization: Bearer <key>".', 'authentication_error');
}

function isAvailable(id: string, c: ServiceCard): boolean {
  if (c.kind === 'check') return true; // no model; the reply says when the compiler isn't on this machine
  if (c.kind === 'content') return true; // accepts jobs at once; a job waits (waiting_window + reason) until its engine runs
  if (c.kind === 'workflow') return !!c.api && !!findApiBySlug(c.api);
  if (c.kind === 'model' && c.deployment) {
    try {
      resolveDeployment(c.deployment, state.providers, id);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

// ---------------------------------------------------------------- check services (no model)

/** greyspace.check: house-rule lint per file + one compile of the project with the files overlaid. */
async function runCheck(req: Request, res: Response, id: string) {
  authorise(req, id);
  const files = req.body?.input?.files;
  const okPath = (f: any) => f.path === undefined || (typeof f.path === 'string' && /^Assets\/[\w ./-]+\.cs$/.test(f.path) && !f.path.includes('..') && f.path.endsWith('/' + f.name));
  if (!Array.isArray(files) || !files.length || files.length > 20 || files.some((f: any) => typeof f?.name !== 'string' || !/^[\w.-]+\.cs$/.test(f.name) || typeof f?.code !== 'string' || f.code.length > 200_000 || !okPath(f))) {
    throw new GatewayError(400, 'input.files must be 1–20 items of {name: "Something.cs", code: "<C#>", path?: "Assets/…/Something.cs"} (each under 200 KB).');
  }
  const started = Date.now();
  const compile = await compileGreyspace(files.map((f: any) => ({ name: f.name, code: f.code })));
  // A draft without a path takes the path of the project file it replaces, so path-scoped rules still apply.
  const existing = projectScripts();
  const lint: Record<string, string[]> = Object.fromEntries(files.map((f: any) => {
    const same = existing.filter((p) => p.endsWith('/' + f.name));
    const broken = unityRulesBroken(f.code, f.path ?? same[0] ?? '');
    const clash = f.path && same.find((p) => p !== f.path);
    if (clash) broken.push(`file name clash with ${clash} (Unity needs unique script names)`);
    return [f.name, broken];
  }));
  const clean = Object.values(lint).every((r) => r.length === 0);
  res.json({
    service: id, requestId: uid('req'), status: 'ok',
    result: { pass: clean && compile.ok === true, lint, compile },
    confidence: null, provenance: { model: null, provider: null, layer: 'rules + Unity C# compiler', latencyMs: Date.now() - started }, error: null,
  });
}

/** ashbound.check: one engine file → block, engine rules, type check inside a throwaway copy of the game. */
async function runAshboundCheck(req: Request, res: Response, id: string) {
  authorise(req, id);
  const { path: filePath, text } = req.body?.input ?? {};
  if (typeof filePath !== 'string' || typeof text !== 'string' || text.length > 200_000) {
    throw new GatewayError(400, 'input must be {path: "src/…/file.ts", text: "<answer with one ```ts block>"} (under 200 KB).');
  }
  const started = Date.now();
  let result;
  try {
    result = await checkAshboundFile(text, filePath);
  } catch (e) {
    throw new GatewayError(400, e instanceof Error ? e.message : String(e));
  }
  res.json({
    service: id, requestId: uid('req'), status: 'ok', result,
    confidence: null, provenance: { model: null, provider: null, layer: 'engine rules + game TypeScript', latencyMs: Date.now() - started }, error: null,
  });
}

// ---------------------------------------------------------------- workflow services

const STATUS: Record<string, string> = { queued: 'queued', executing: 'running', running: 'running', completed: 'ok', failed: 'failed', cancelled: 'failed' };

/** The standard reply for a workflow job (docs/SERVICES.md §2). Every number is measured or null. */
export function envelope(serviceId: string, req: OrchestratorRequest) {
  const wf = state.workflows.find((w) => w.id === req.workflowId);
  const report = wf?.consensusReport;
  const turns = wf?.rounds.flatMap((r) => r.turns) ?? [];
  const panel = [...new Map(turns.map((t) => [`${t.agentName}|${t.providerId}|${t.modelId}`, { agent: t.agentName, provider: t.providerId ?? null, model: t.modelId }])).values()];
  const fallbacks = wf?.logs.filter((l) => l.source === 'Deployment' && l.level === 'warn').map((l) => l.message) ?? [];
  let status = STATUS[req.status] ?? req.status;
  // The panel finished but did not sign off: an honest "unsure", not a fake "ok".
  if (status === 'ok' && report && !report.achieved) status = 'unsure';
  const measured = report && report.scoringSource && !['unavailable', 'dry_run'].includes(report.scoringSource);
  return {
    service: serviceId,
    requestId: req.id,
    status,
    result: report
      ? {
          answer: report.synthesisedSolution,
          summary: report.verdictSummary,
          agreedPoints: report.keyAgreements,
          openIssues: wf?.draft?.issues.filter((i) => i.status === 'open').map((i) => i.question) ?? [],
          dissent: report.unresolvedDissents,
          nextSteps: report.actionPlan,
          ratification: report.ratification ?? null,
          stopReason: report.stopReason ?? null,
        }
      : null,
    confidence: measured ? Math.round(report!.finalScore) / 100 : null,
    provenance: {
      panel,
      usedFallback: fallbacks.length > 0,
      reason: fallbacks.length ? fallbacks.join(' | ') : null,
      latencyMs: req.durationMs ?? null,
      queueMs: req.queueWaitMs ?? null,
      rounds: wf?.rounds.length ?? null,
    },
    error: req.error ?? null,
    statusUrl: `/v1/services/${serviceId}/jobs/${req.id}`,
  };
}

async function runWorkflow(req: Request, res: Response, id: string, c: ServiceCard) {
  const api = workflowApi(id, c);
  authorise(req, id, api);
  const input = req.body?.input ?? {};
  const question = typeof input.question === 'string' ? input.question.trim() : '';
  if (!question) throw new GatewayError(400, 'input.question (text) is required.');
  const context = typeof input.context === 'string' && input.context.trim() ? `\n\nContext:\n${input.context.trim()}` : '';
  const opts = req.body?.options ?? {};
  const deadlineSeconds = Math.min(Number(opts.deadlineSeconds) || c.deadlineSeconds, c.deadlineSeconds);

  const { request, done } = dispatchApiRequest(api, {
    taskTitle: question.slice(0, 120),
    customParameters: { task: question + context, callerRef: opts.callerRef, useCase: id }, // useCase: manifold.* keeps every seat local
    callerIp: req.ip,
  });
  // Time limit: past it the run is stopped and reported as failed — never left hanging.
  const timer = setTimeout(() => {
    if (request.workflowId && abortWorkflowExecution(request.workflowId)) {
      request.error = `Stopped at the service time limit (${deadlineSeconds} s).`;
    }
  }, deadlineSeconds * 1000);
  void done.finally(() => clearTimeout(timer));

  if (opts.wait === true) {
    const finished = await waitForRequest(done, Math.min(deadlineSeconds * 1000, config.gateway.waitTimeoutMs));
    if (finished) return void res.status(200).json(envelope(id, finished));
  }
  res.status(202).json(envelope(id, request));
}

// ---------------------------------------------------------------- model services

const keepsNegatives = (service: string) => modelRegistry().services?.[service]?.keepNegatives === true;
const keepsForever = (service: string) => modelRegistry().services?.[service]?.keepForever === true;

const inFlight = new Map<string, number>();
/** Model-service calls running right now (scripts/deploy.sh waits for 0 before restarting). */
/** NH-4: while a deploy drains, new service calls answer 503 + Retry-After so the caller retries after the restart
 *  instead of being cut off mid-call. Lapses by itself, so an aborted deploy can't leave NexusHub refusing work. */
let drainUntil = 0;
export const DRAIN_RETRY_AFTER_S = 15;
export function startDrain(seconds: number, now = Date.now()): number {
  drainUntil = now + Math.min(Math.max(seconds, 1), 600) * 1000;
  return drainUntil;
}
export const draining = (now = Date.now()) => now < drainUntil;

export const serviceCallsInFlight = () => [...inFlight.values()].reduce((a, b) => a + b, 0);

/** Take one of `id`'s `limit` call slots: waits up to 30 s for a free one, then 429. Returns the wait (ms).
 *  The caller must releaseSlot(id) when the call ends. Counts toward serviceCallsInFlight (deploy drain, exams yield). */
export async function acquireSlot(id: string, limit: number): Promise<number> {
  const queuedAt = Date.now();
  while ((inFlight.get(id) ?? 0) >= limit) {
    if (Date.now() - queuedAt > 30_000) throw new GatewayError(429, `Service "${id}" is busy (${limit} call(s) running for 30 s). Retry shortly.`, 'rate_limit_error');
    await new Promise((r) => setTimeout(r, 200));
  }
  inFlight.set(id, (inFlight.get(id) ?? 0) + 1); // nothing awaits between the check and here, so the slot is ours
  return Date.now() - queuedAt;
}
export function releaseSlot(id: string): void {
  inFlight.set(id, Math.max(0, (inFlight.get(id) ?? 1) - 1));
}

/** Live service calls running right now (exams yield to them: live first, docs/OPERATING-MODEL.md). */
export function liveCallsInFlight(): number {
  let n = 0;
  for (const v of inFlight.values()) n += v;
  return n;
}

/** Everything a shadow answer gives way to: service calls, the chat doorway, debates, exams, any other model call, and a
 *  deploy's drain. Open Claude sessions are left out: they use no machine of ours, and one of them is the Ashbound caller. */
const liveWork = () => Number(draining()) + serviceCallsInFlight() + activeCalls().length + debatesInFlight() + examsInFlight() + localCallsInFlight();

/** The shadow candidates this service may ask: never YUGA's models, a role-locked or excluded model, a cloud or disabled
 *  provider, or the model that already serves the job. */
export function shadowTargets(id: string, key: string) {
  const d = deployments()[key];
  return (d?.candidates ?? []).filter((t) => {
    const p = state.providers.find((x) => x.id === t.provider);
    if (t.stage !== 'shadow' || !p || p.enabled === false || isCloudProvider(p) || isYugaModel(t.model) || isExcluded(t.model, id, key, d!.useCase)) return false;
    if (d!.primary?.provider === t.provider && d!.primary.model === t.model) return false;
    try { assertModelAllowed(t.model, id); return true; } catch { return false; }
  });
}

async function runModel(req: Request, res: Response, id: string, c: ServiceCard) {
  const caller = authorise(req, id);
  const input = req.body?.input ?? {};
  const opts = req.body?.options ?? {};
  const messages: Array<{ role: string; content: string }> = Array.isArray(input.messages) ? input.messages : [];
  const prompt = typeof input.prompt === 'string' ? input.prompt : messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n\n');
  const sent = typeof input.system === 'string' ? input.system : messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  // The Ashbound maker's default instructions are the exam's (one source, so exam scores describe live behaviour).
  const system = (sent.trim() || c.systemFromExam !== 'ashbound') ? sent : ashboundSystemPrompt();
  const filePath = typeof input.path === 'string' ? input.path : null;
  if (c.shadowCheck && filePath !== null && !ashboundPathOk(filePath)) throw new GatewayError(400, 'input.path must be a .ts/.tsx file under src/ (e.g. src/engine/xpCurve.ts).');
  if (!prompt.trim()) throw new GatewayError(400, 'input.prompt (or input.messages with a user message) is required.');

  const limit = c.concurrency ?? 2;
  // Busy: wait for a slot (up to 30 s) instead of refusing at once; still busy → 429.
  const queuedAt = Date.now();
  while ((inFlight.get(id) ?? 0) >= limit) {
    if (Date.now() - queuedAt > 30_000) throw new GatewayError(429, `Service "${id}" is busy (${limit} call(s) running for 30 s). Retry shortly.`, 'rate_limit_error');
    await new Promise((r) => setTimeout(r, 200));
  }
  const queueMs = Date.now() - queuedAt;
  // Pick the model now: primary if usable, else a listed fallback (named in the reply), else a loud error.
  const pin = typeof opts.model === 'string' && opts.model.trim() ? opts.model.trim() : null;
  // A caller's own answer shape (e.g. Manifold's heartbeat schema); the card's schema is the default.
  const callerSchema = opts.schema && typeof opts.schema === 'object' && !Array.isArray(opts.schema) ? (opts.schema as Record<string, unknown>) : null;
  if (opts.schema !== undefined && (!callerSchema || JSON.stringify(callerSchema).length > 20_000)) {
    throw new GatewayError(400, 'options.schema must be a JSON-schema object under 20 KB.');
  }
  // Product extras step 2 (design §2.1): a use case the owner switched to a recipe tries the recipe first, inside its
  // time limit; if it fails or runs late, the use case's model answers and the reply says so (a fallback).
  const ans = pin ? null : answererFor(c.deployment);
  let recipeMiss: string | null = null, missed: { beforeMs?: number } = {};
  // Step 4 (§2.1 queued): a ticket at once; the planner runs the recipe in the next free window; the product collects
  // the answer at statusUrl (the model answers instead if the recipe can't, marked as a fallback).
  if (ans && ans.a.mode === 'queued') {
    const rec = answering(ans.a, c.deployment!);
    if (typeof rec === 'string') throw new GatewayError(503, `The recipe for this use case can't run: ${rec}`, 'api_error');
    const t = createTicket({ service: id, deployment: c.deployment!, caller, product: ans.product, recipeId: ans.a.recipeId, title: ans.a.title, system, prompt, deadlineSeconds: c.deadlineSeconds,
      lane: laneOf('recipe', { body: rec.body }) });
    logTiming({ service: id, model: `recipe:${ans.a.recipeId}`, provider: 'recipe', caller, callerRef: typeof opts.callerRef === 'string' ? opts.callerRef : null, pinned: false, outcome: 'queued', latencyMs: 0, deadlineSeconds: c.deadlineSeconds, answeredBy: 'recipe' });
    return void res.status(202).json({ service: id, requestId: t.id, status: 'queued', result: null, confidence: null, error: null, statusUrl: `/v1/services/${id}/jobs/${t.id}`,
      provenance: { model: `⛓ ${ans.a.title}`, provider: 'recipe', answeredBy: 'recipe', queued: true } });
  }
  if (ans) {
    const t0 = Date.now(), limit = Math.min(ans.a.limitSec, Number(opts.deadlineSeconds) || c.deadlineSeconds, c.deadlineSeconds);
    const callerRef = typeof opts.callerRef === 'string' ? opts.callerRef : null;
    inFlight.set(id, (inFlight.get(id) ?? 0) + 1);
    try {
      const rec = answering(ans.a, c.deployment!); // the approved version and lessons, never a newer one
      if (typeof rec === 'string') throw new Error(rec);
      const out = await runRecipeLive(rec.body, system ? `${system}\n\n${prompt}` : prompt, limit * 1000, id, { recipeId: ans.a.recipeId, via: 'live' }, rec.lessons);
      let json: unknown = null;
      if (opts.json === true) { try { json = JSON.parse(out.text.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { json = null; } }
      if (opts.json === true && json === null) throw new Error('JSON was asked for, but the recipe did not return valid JSON');
      const requestId = uid('req'), latencyMs = Date.now() - t0;
      if (c.retainDays) {
        const at = new Date();
        state.serviceCalls.push({ id: requestId, service: id, caller, callerRef, at: at.toISOString(), expiresAt: new Date(at.getTime() + c.retainDays * 86_400_000).toISOString(),
          model: `recipe:${ans.a.recipeId}`, provider: 'recipe', usedFallback: false, input: { system, prompt }, options: { json: opts.json === true, temperature: null, think: null }, output: out.text, latencyMs, recipeLabel: rec.label,
          writtenBy: [...new Set(out.stages.map((s) => s.by ?? 'unknown'))] });
      }
      logTiming({ service: id, model: `recipe:${ans.a.recipeId}`, provider: 'recipe', caller, callerRef, pinned: false, outcome: 'ok', latencyMs, deadlineSeconds: limit, answeredBy: 'recipe' });
      return void res.json({ service: id, requestId, status: 'ok', result: { text: out.text, json }, confidence: null, error: null,
        provenance: { model: `⛓ ${ans.a.title}`, provider: 'recipe', layer: null, usedFallback: false, reason: null, latencyMs, loadMs: null, tokens: null, queueMs, think: null, answeredBy: 'recipe', stages: out.stages } });
    } catch (e) {
      recipeMiss = `the recipe ${ans.a.title} did not answer (${(e instanceof Error ? e.message : String(e)).slice(0, 160)}), so the use case's model answered`;
      logTiming({ service: id, model: `recipe:${ans.a.recipeId}`, provider: 'recipe', caller, callerRef, pinned: false, outcome: /limit|time/i.test(recipeMiss) ? 'timeout' : 'error', latencyMs: Date.now() - t0, deadlineSeconds: limit, reason: recipeMiss.slice(0, 200), answeredBy: 'recipe', attempt: true });
      missed = { beforeMs: Date.now() - t0 };
    } finally { inFlight.set(id, Math.max(0, (inFlight.get(id) ?? 1) - 1)); }
  }
  let r;
  try {
    // The service id counts too: a manifold.* service stays local even if its card points at a non-manifold deployment.
    r = pin ? pinDeployment(c.deployment!, pin, state.providers, id) : resolveDeployment(c.deployment!, state.providers, id);
  } catch (e) {
    // Logged too: an unreachable machine is part of a model's real availability (the benchmark counts it).
    logTiming({ service: id, model: pin, provider: null, caller, callerRef: typeof opts.callerRef === 'string' ? opts.callerRef : null, pinned: Boolean(pin), outcome: 'unavailable', latencyMs: 0, deadlineSeconds: c.deadlineSeconds ?? null, ...missed });
    throw new GatewayError(503, e instanceof Error ? e.message : String(e), 'api_error');
  }
  if (!r) throw new GatewayError(400, `options.model "${pin}" is not one of this service's models.`);
  const refusedAfterMiss = () => { if (recipeMiss) logTiming({ service: id, model: r!.model, provider: r!.provider, caller, callerRef: typeof opts.callerRef === 'string' ? opts.callerRef : null, pinned: false, outcome: 'refused', latencyMs: 0, deadlineSeconds: c.deadlineSeconds, ...missed }); };
  try { assertModelAllowed(r.model, id); } catch (e) { refusedAfterMiss(); throw e; } // role locks: e.g. koinon can never serve this
  const provider = state.providers.find((p) => p.id === r.provider)!;
  try {
    assertLocalOnly(id, provider); // W6: Manifold data never reaches a cloud provider (resolution already skips them)
    assertLocalOnly(c.deployment, provider);
  } catch (e) {
    refusedAfterMiss();
    throw new GatewayError(403, e instanceof Error ? e.message : String(e), 'permission_error');
  }
  const deadlineSeconds = Math.min(Number(opts.deadlineSeconds) || c.deadlineSeconds, c.deadlineSeconds);
  if (opts.think !== undefined && typeof opts.think !== 'boolean') throw new GatewayError(400, 'options.think must be true or false.');
  // Phase 8a (MD-2): the job's thinking level when it names one; the caller's own on/off still wins.
  const think: boolean | string | undefined = opts.think ?? r.think ?? c.defaultThink;
  // A caller may ask for a shorter answer than the card allows, never a longer one (like deadlineSeconds).
  const askedTokens = Number(opts.maxTokens);
  const maxTokens = Number.isInteger(askedTokens) && askedTokens > 0 ? Math.min(askedTokens, c.maxTokens ?? askedTokens) : c.maxTokens;
  const requestId = uid('req');
  const started = Date.now();
  const meta: { loadMs?: number; tokens?: number } = {};
  const provenance = () => ({
    model: r.model, provider: r.provider, layer: null, usedFallback: r.usedFallback || !!recipeMiss, reason: recipeMiss ?? r.reason ?? null,
    latencyMs: Date.now() - started, loadMs: meta.loadMs ?? null, tokens: meta.tokens ?? null, queueMs, think: think ?? null,
  });

  inFlight.set(id, (inFlight.get(id) ?? 0) + 1); // nothing awaits between the wait loop and here, so the slot is ours
  const active = beginCall(id, r.provider, r.model); // Today page: what each machine is doing now
  try {
    const schema = opts.json === true ? (callerSchema ?? (c.outputSchema ? loadSchema(c.outputSchema) : undefined)) : undefined;
    const text = await localComplete(provider, r.model, system || 'You are a helpful assistant.', withMode(r.model, r.modeTag, prompt), {
      useCase: id,
      timeoutMs: deadlineSeconds * 1000,
      temperature: typeof opts.temperature === 'number' ? opts.temperature : undefined,
      json: opts.json === true,
      maxTokens,
      // Caller's choice of reasoning (owner 2026-10-15: Ornith thinking on/off comparison). Unset = the model's default.
      think,
      // The card's answer format is enforced at generation time, not just checked afterwards.
      schema,
      meta,
    });
    let json: unknown = null;
    if (opts.json === true) {
      try {
        json = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
      } catch {
        json = null;
      }
    }
    const badJson = opts.json === true && json === null;
    // A checker that works out a failing rule and approves anyway is not a usable check (2026-10-08 trial).
    const failed = c.approveRequiresPassingChecks && json && typeof json === 'object' && (json as any).verdict === 'APPROVE' && Array.isArray((json as any).checks)
      ? (json as any).checks.filter((k: any) => k?.pass === false).map((k: any) => String(k?.rule ?? '?'))
      : [];
    const inconsistent = failed.length > 0;
    // Data rule: keep the call text for `retainDays` so the caller can verify it (only answers that are "ok").
    if (c.retainDays && !badJson) {
      const at = new Date();
      state.serviceCalls.push({
        id: requestId, service: id, caller, callerRef: typeof opts.callerRef === 'string' ? opts.callerRef : null,
        at: at.toISOString(), expiresAt: new Date(at.getTime() + c.retainDays * 86_400_000).toISOString(),
        model: r.model, provider: r.provider, usedFallback: r.usedFallback,
        input: { system, prompt }, options: { json: opts.json === true, temperature: typeof opts.temperature === 'number' ? opts.temperature : null, think: think ?? null },
        output: text, latencyMs: Date.now() - started,
      });
    }
    logTiming({ service: id, model: r.model, provider: r.provider, caller, callerRef: typeof opts.callerRef === 'string' ? opts.callerRef : null, pinned: Boolean(pin), ...missed, outcome: badJson ? 'bad_json' : inconsistent ? 'inconsistent' : 'ok', latencyMs: Date.now() - started, deadlineSeconds, think: think ?? null });
    res.json({
      service: id, requestId,
      status: badJson || inconsistent ? 'failed' : 'ok',
      result: { text, json },
      confidence: null,
      provenance: provenance(),
      error: badJson ? 'JSON was requested but the model did not return valid JSON.'
        : inconsistent ? `Checker approved although its own check failed (${failed.join(', ')}); not a usable approval.` : null,
    });
    // Shadow (owner, 25 Nov 2026): listed candidates answer the same request, at the same settings, after the caller has
    // this answer. Only the main model's kept answers are shadowed (and, where the service has a check, only checkable ones).
    const primary = state.serviceCalls.find((x) => x.id === requestId);
    if (primary && !pin && !r.usedFallback && (!c.shadowCheck || filePath)) {
      const sys = system || 'You are a helpful assistant.', temperature = typeof opts.temperature === 'number' ? opts.temperature : undefined;
      const targets = shadowTargets(id, c.deployment!).map((t) => ({ ...t, think: opts.think ?? t.think ?? c.defaultThink }));
      setImmediate(() => void runShadow(
        { serviceId: id, deploymentKey: c.deployment!, useCase: deployments()[c.deployment!]?.useCase, primaryId: requestId, primaryOutput: text, system: sys, prompt,
          retainDays: c.retainDays!, json: opts.json === true, temperature: temperature ?? null, targets },
        {
          complete: (t, signal) => localComplete(state.providers.find((x) => x.id === t.provider)!, t.model, sys, withMode(t.model, t.modeTag, prompt),
            { useCase: id, timeoutMs: deadlineSeconds * 1000, temperature, json: opts.json === true, maxTokens, think: t.think, schema, signal, background: true }),
          save: (sh) => { state.shadowCalls.push(sh); },
          busy: liveWork,
          check: c.shadowCheck && filePath ? (t, signal) => checkAshboundFile(t, filePath, signal) : undefined,
        },
      ).then((x) => { if (x.primaryCheck) primary.check = x.primaryCheck; }).catch((e) => console.warn(`[shadow] ${id}: ${e instanceof Error ? e.message : String(e)}`)));
    }
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
    logTiming({ service: id, model: r?.model ?? null, provider: r?.provider ?? null, caller, callerRef: typeof opts.callerRef === 'string' ? opts.callerRef : null, pinned: Boolean(pin), ...missed, outcome: timedOut ? 'timeout' : 'error', latencyMs: Date.now() - started, deadlineSeconds, think: think ?? null,
      ...(timedOut ? {} : { reason: (e instanceof Error ? e.message : String(e)).slice(0, 200) }) }); // why it failed (never the call text)
    res.status(timedOut ? 504 : 502).json({
      service: id, requestId, status: 'failed', result: null, confidence: null, provenance: provenance(),
      error: timedOut ? `No answer within the service time limit (${deadlineSeconds} s).` : e instanceof Error ? e.message : String(e),
    });
  } finally {
    endCall(active);
    inFlight.set(id, Math.max(0, (inFlight.get(id) ?? 1) - 1));
  }
}

/** Delete unverified calls past their retention date; every batch is logged (count + ids, never text). */
export function purgeExpiredCalls(now = new Date()): number {
  // Shadow answers have no feedback, so they always go on their date (each lives as long as the call it shadows).
  const old = new Set(state.shadowCalls.filter((c) => Date.parse(c.expiresAt) <= now.getTime()));
  for (let i = state.shadowCalls.length - 1; i >= 0; i--) if (old.has(state.shadowCalls[i])) state.shadowCalls.splice(i, 1);
  const gone = expired(state.serviceCalls, now, keepsNegatives).filter((c) => !keepsForever(c.service)), purged = [...gone, ...old];
  if (!purged.length) return 0;
  const ids = new Set(gone.map((c) => c.id));
  for (let i = state.serviceCalls.length - 1; i >= 0; i--) if (ids.has(state.serviceCalls[i].id)) state.serviceCalls.splice(i, 1);
  try {
    fs.appendFileSync(path.join(path.dirname(config.dbPath), 'service-calls-purge.log'), JSON.stringify({ at: now.toISOString(), deleted: purged.length, ids: purged.map((c) => c.id) }) + '\n');
  } catch {
    /* the deletion happened; a missing log line is reported in the server log */
    console.warn(`[services] purged ${purged.length} expired call(s); could not write the purge log`);
  }
  return purged.length;
}

function fail(res: Response, err: unknown): void {
  const e = err instanceof GatewayError ? err : new GatewayError(500, err instanceof Error ? err.message : 'Internal error', 'api_error');
  res.status(e.statusCode).json({ status: 'failed', error: { type: e.errorType, message: e.message } });
}

/** Read-only calendar: bookings and recurring slots from config/bookings.json, plus who is up now. */
export function calendarSnapshot() {
  let bookings: unknown[] = [];
  let recurring: unknown[] = [];
  try {
    const f = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'config', 'bookings.json'), 'utf8'));
    bookings = f.bookings ?? [];
    recurring = f.recurring ?? [];
  } catch {
    bookings = [];
  }
  bookings = [...bookings, ...ownerBookings()]; // + windows the owner booked in the Studio (Machines)
  const now = state.providers.filter((p) => p.id === 'ollama-419c' || p.id === 'lmstudio-macbook')
    .map((p) => ({ provider: p.id, available: p.enabled !== false && p.status !== 'offline', status: p.status, enabled: p.enabled !== false }));
  return {
    timezone: 'Asia/Dubai',
    now,
    bookings,
    recurring,
  };
}

/**
 * Timing log for model services: one line per call, ok or not (owner 2026-10-11: "observe the average time
 * taken by Ornith to make its own benchmark"). Successful-only records would hide timeouts, so this logs every
 * outcome. No call text, only service, model, caller, outcome and time. File: <db dir>/service-timings.jsonl;
 * report: scripts/model-latency.py → docs/benchmarks/strategy-latency.md.
 */
export const TIMINGS_FILE = () => path.join(path.dirname(config.dbPath), 'service-timings.jsonl');

/** Owner 25 Oct: provisioned rotation. At 50 MB (≈ 3 years at today's rate) the log moves to
 *  service-timings-<date>.jsonl and a new one starts; readers (live metrics, scripts/model-latency.py, the backup)
 *  read every service-timings*.jsonl. Checked every 200 writes. */
export const TIMING_LOG_MAX_BYTES = 50 * 1024 * 1024;
let timingWrites = 0;
export function rotateTimingLog(file = TIMINGS_FILE(), maxBytes = TIMING_LOG_MAX_BYTES, today = new Date().toISOString().slice(0, 10)): string | null {
  try {
    if (fs.statSync(file).size < maxBytes) return null;
    let dest = file.replace(/\.jsonl$/, `-${today}.jsonl`);
    for (let i = 2; fs.existsSync(dest); i++) dest = file.replace(/\.jsonl$/, `-${today}-${i}.jsonl`);
    fs.renameSync(file, dest);
    return dest;
  } catch {
    return null;
  }
}
/** Token counts a provider reported (OpenAI `usage`), numbers only; null when it sent none. */
export interface TimingUsage { promptTokens: number | null; completionTokens: number | null; totalTokens: number | null }
export function logTiming(e: { service: string; model: string | null; provider: string | null; caller: string; callerRef: string | null; pinned: boolean;
  outcome: 'ok' | 'unavailable' | 'bad_json' | 'inconsistent' | 'timeout' | 'error' | 'refused' | 'cancelled' | 'queued'; latencyMs: number; reason?: string; think?: boolean | string | null; deadlineSeconds: number;
  stream?: boolean; usage?: TimingUsage | null; /** Product extras step 2: 'recipe' when a recipe answered (or tried to). */ answeredBy?: 'recipe';
  /** The recipe's failed try (the model's own line follows) */ attempt?: boolean; /** how long that try took */ beforeMs?: number; /** a ticket's wait for its planner slot (not in latencyMs) */ waitMs?: number }) {
  // NH-3: async (one small O_APPEND write per call stays whole), never blocks the reply.
  fs.promises.appendFile(TIMINGS_FILE(), JSON.stringify({ at: new Date().toISOString(), ...e }) + '\n')
    .then(() => { if (++timingWrites % 200 === 0) rotateTimingLog(); })
    .catch((err) => console.warn('[services] timing log write failed:', err));
}

// ---------------------------------------------------------------- content services (E2/E3)

/** Which caller a content request comes from: a key for any content service (uploads are shared across them). */
function contentCaller(req: Request, service?: string): string {
  const presented = presentedKey(req);
  const contentServices = Object.entries(modelRegistry().services ?? {}).filter(([, c]) => c.kind === 'content').map(([id]) => id);
  const key = presented
    ? state.serviceKeys.find((k) => (service ? k.service === service : contentServices.includes(k.service)) && safeEqual(sha256(presented), k.keyHash))
    : undefined;
  assertNotThrottled(req);
  if (!key) {
    noteAuthFailure(req);
    throw new GatewayError(401, presented ? 'Invalid key for this service.' : 'Missing key. Send it as "x-api-key" or "Authorization: Bearer <key>".', 'authentication_error');
  }
  key.lastUsedAt = new Date().toISOString();
  return key.caller;
}

function contentJobOr404(req: Request): ContentJob {
  const caller = contentCaller(req, String(req.params.id));
  const job = jobFor(String(req.params.id), String(req.params.jobId), caller);
  if (!job) throw new GatewayError(404, 'No such job for this service.', 'not_found_error');
  return job;
}

function contentEnvelope(job: ContentJob) {
  return {
    service: job.service, jobId: job.id, callerRef: job.callerRef, status: job.status,
    queuePosition: queuePosition(job), window: job.window, etaSeconds: job.etaSeconds,
    createdAt: job.createdAt, startedAt: job.startedAt, finishedAt: job.finishedAt, attempts: job.attempts,
    result: job.result, error: job.error,
    statusUrl: `/v1/services/${job.service}/jobs/${job.id}`,
  };
}

/**
 * Engines that may never make publishable output. Since the owner's 27 Oct engine decision LTX-2.5 is the only video
 * engine and no draft-only engine remains (AUDIT-HANDOFF); MiniMax H3 ("h3", licence excludes US/EU/UK/South Korea)
 * was removed then and stays refused for publish, so an old caller asking for it gets a clear answer.
 */
export const DRAFT_ONLY_ENGINES = new Set(['h3']);

function runContent(req: Request, res: Response, id: string) {
  const caller = contentCaller(req, id);
  const input = req.body?.input;
  const options = req.body?.options ?? {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new GatewayError(400, 'input (object) is required.');
  if (typeof (input as Record<string, unknown>).prompt !== 'string' || !(input as Record<string, unknown>).prompt) throw new GatewayError(400, 'input.prompt (text) is required.');
  if (options.purpose !== undefined && options.purpose !== 'draft' && options.purpose !== 'publish') throw new GatewayError(400, 'options.purpose must be "draft" or "publish".');
  if (options.purpose === 'publish' && DRAFT_ONLY_ENGINES.has(String(options.engine))) {
    throw new GatewayError(400, `Engine "${options.engine}" is draft-only (its licence does not cover worldwide publishing); leave options.engine unset (or "auto": LTX-2.5) for purpose "publish".`, 'invalid_request_error');
  }
  for (const f of Array.isArray(input.refFileIds) ? (input.refFileIds as unknown[]) : []) {
    if (typeof f !== 'string' || !fileFor(f, caller)) throw new GatewayError(400, `Reference file "${String(f)}" not found for this caller (upload it with POST /v1/files).`);
  }
  const { job, existing } = createJob(id, caller, input as Record<string, unknown>, options as Record<string, unknown>);
  res.status(existing ? 200 : 202).json(contentEnvelope(job));
}

export function registerServiceRoutes(app: Express) {
  // Read-only calendar (Manifold asked, 2026-10-09): when each machine is booked, so callers can skip or reroute
  // ahead of time instead of collecting 503s. Bookings and recurring slots come from config/bookings.json.
  // N10: public BY DESIGN, like /v1/services below: callers (Manifold, Greyspace) read them before they
  // hold a key, and neither returns secrets: names, stages, limits, bookings. Calls still need a key.
  // The server is loopback/tailnet-only (S1); if it is ever exposed publicly, put these behind a key.
  app.get('/v1/calendar', (_req: Request, res: Response) => {
    res.json(calendarSnapshot());
  });

  app.get('/v1/services', (_req: Request, res: Response) => {
    const services = Object.entries(modelRegistry().services ?? {}).map(([id, c]) => ({
      id, label: c.label, kind: c.kind, stage: c.stage, deadlineSeconds: c.deadlineSeconds, dataRule: c.dataRule, available: isAvailable(id, c),
    }));
    res.json({ services });
  });

  app.post('/v1/services/:id', async (req: Request, res: Response) => {
    if (draining()) {
      res.setHeader('Retry-After', String(DRAIN_RETRY_AFTER_S));
      res.status(503).json({ status: 'failed', error: { type: 'draining', message: `NexusHub is restarting for an update; retry in ${DRAIN_RETRY_AFTER_S} s.` } });
      return;
    }
    try {
      noteUnknownUse(req);
      const c = cardOf(req.params.id);
      if (c.kind === 'workflow') return await runWorkflow(req, res, req.params.id, c);
      if (c.kind === 'model' && c.deployment) return await runModel(req, res, req.params.id, c);
      if (c.kind === 'check') return await (req.params.id === 'ashbound.check' ? runAshboundCheck : runCheck)(req, res, req.params.id);
      if (c.kind === 'content') return runContent(req, res, req.params.id);
      throw new GatewayError(501, `Service "${req.params.id}" (${c.kind}) is not available yet.`, 'not_implemented_error');
    } catch (err) {
      fail(res, err);
    }
  });

  app.get('/v1/services/:id/jobs/:jobId', (req: Request, res: Response) => {
    try {
      const c = cardOf(req.params.id);
      if (c.kind === 'content') {
        res.json(contentEnvelope(contentJobOr404(req)));
        return;
      }
      if (c.kind === 'model') {
        // Step 4: a queued ticket, for the caller that asked.
        const caller = authorise(req, req.params.id), t = ticketOf(req.params.jobId);
        if (!t || t.service !== req.params.id || t.caller !== caller) throw new GatewayError(404, 'No such ticket for this service.', 'not_found_error');
        if (t.status === 'done' && t.text === undefined) throw new GatewayError(410, 'This answer is no longer held: queued answers are kept 24 hours after they are ready. Ask again.', 'gone_error');
        res.json({ service: t.service, requestId: t.id, status: t.status === 'done' ? 'ok' : t.status, result: t.status === 'done' ? { text: t.text ?? '', json: null } : null, confidence: null,
          error: t.status === 'failed' ? t.error ?? 'failed' : null, createdAt: t.createdAt, startedAt: t.startedAt ?? null, finishedAt: t.finishedAt ?? null,
          provenance: { model: t.model ?? `⛓ ${t.title}`, provider: t.usedFallback ? t.provider ?? null : 'recipe', answeredBy: t.usedFallback ? 'model' : 'recipe', queued: true, usedFallback: !!t.usedFallback, reason: t.reason ?? null } });
        return;
      }
      if (c.kind !== 'workflow') throw new GatewayError(404, 'Only workflow and content services have jobs.', 'not_found_error');
      const api = workflowApi(req.params.id, c);
      authorise(req, req.params.id, api);
      const job = state.orchestratorRequests.find((r) => r.id === req.params.jobId && r.apiId === api.id);
      if (!job) throw new GatewayError(404, 'No such job for this service.', 'not_found_error');
      res.json(envelope(req.params.id, job));
    } catch (err) {
      fail(res, err);
    }
  });

  // ---- content jobs (E2): cancel, result files (E3) ----
  app.post('/v1/services/:id/jobs/:jobId/cancel', (req: Request, res: Response) => {
    try {
      res.json(contentEnvelope(cancelJob(contentJobOr404(req))));
    } catch (err) {
      fail(res, err);
    }
  });
  app.get('/v1/services/:id/jobs/:jobId/files/:name', (req: Request, res: Response) => {
    try {
      const job = contentJobOr404(req);
      const file = resultFile(job, String(req.params.name));
      if (!file) throw new GatewayError(404, 'No such result file for this job.', 'not_found_error');
      const meta = job.result!.files.find((f) => f.name === req.params.name)!;
      res.setHeader('Content-Type', meta.mime);
      res.setHeader('X-Content-SHA256', meta.sha256);
      res.sendFile(file);
    } catch (err) {
      fail(res, err);
    }
  });

  // ---- reference uploads (E3): raw bytes, content-addressed, scoped to the uploading caller, 50 MB cap ----
  app.post('/v1/files', express.raw({ type: () => true, limit: UPLOAD_MAX_BYTES }), (req: Request, res: Response) => {
    try {
      const caller = contentCaller(req);
      const mime = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
      if (!UPLOAD_MIME.test(mime)) throw new GatewayError(415, 'Send the raw file with Content-Type image/png|jpeg|webp, video/mp4|webm or audio/wav|mpeg|mp4.', 'invalid_request_error');
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new GatewayError(400, 'Empty upload.', 'invalid_request_error');
      const f = putFile(req.body, mime, caller);
      res.status(201).json({ fileId: f.id, sha256: f.sha256, bytes: f.bytes, mime: f.mime, expiresAt: f.expiresAt });
    } catch (err) {
      fail(res, err);
    }
  });
  app.get('/v1/files/:fileId', (req: Request, res: Response) => {
    try {
      const f = fileFor(String(req.params.fileId), contentCaller(req));
      if (!f) throw new GatewayError(404, 'No such file for this caller.', 'not_found_error');
      res.json({ fileId: f.id, sha256: f.sha256, bytes: f.bytes, mime: f.mime, expiresAt: f.expiresAt });
    } catch (err) {
      fail(res, err);
    }
  });

  // ---- caller feedback: the caller's own verification of a call (e.g. Manifold's spec v1) ----
  /** A product speaking for itself: any caller key of one of its own services. */
  const productCaller = (req: Request) => {
    const p = PRODUCT_LIST.find((x) => x.id === req.params.id);
    if (!p) throw new GatewayError(404, `No product "${req.params.id}".`, 'not_found_error');
    const presented = presentedKey(req);
    const k = presented ? state.serviceKeys.find((x) => productFor(x.service) === p.id && safeEqual(sha256(presented), x.keyHash)) : undefined;
    if (!k) { assertNotThrottled(req); noteAuthFailure(req); throw new GatewayError(401, `Send one of ${p.name}'s caller keys as "x-api-key".`, 'authentication_error'); }
    assertNotThrottled(req);
    return { p, k };
  };
  // Product extras step 8 (§5 T1): the product's ask address. A request waits for the owner; nothing starts by itself.
  app.post('/v1/products/:id/requests', (req: Request, res: Response) => {
    try {
      const { p, k } = productCaller(req);
      if (isPaused(p.id)) throw new GatewayError(409, `${p.name} is paused in NexusHub: requests are not taken now.`, 'conflict_error');
      const f = requestFields({ ...(req.body ?? {}), from: k.caller });
      if (typeof f === 'string') throw new GatewayError(400, f);
      k.lastUsedAt = new Date().toISOString();
      const r = addRequest({ product: p.id, source: 'sent', ...f, from: k.caller });
      if (typeof r === 'string') throw new GatewayError(429, r, 'rate_limit_error');
      res.status(201).json({ id: r.id, at: r.at, product: p.id, status: r.status });
    } catch (err) {
      fail(res, err);
    }
  });
  // Product extras step 7 (design §4, W3): a product sends back its finished work for its Gallery, with any caller key
  // of one of its own services. Text up to 20 000 characters and/or an http(s) link; `ref` names the requestId it built on.
  app.post('/v1/products/:id/work', (req: Request, res: Response) => {
    try {
      const { p, k } = productCaller(req);
      const b = req.body ?? {}, title = typeof b.title === 'string' ? b.title.trim() : '', text = typeof b.text === 'string' ? b.text : null, url = typeof b.url === 'string' ? b.url.trim() : null;
      if (!title || title.length > 200) throw new GatewayError(400, 'title (1 to 200 characters) is required.');
      if (!text && !url) throw new GatewayError(400, 'Send text, url, or both.');
      if (text && text.length > 20_000) throw new GatewayError(400, 'text is at most 20 000 characters.');
      if (url && (!/^https?:\/\/\S+$/.test(url) || url.length > 2000)) throw new GatewayError(400, 'url must be an http(s) link.');
      const ref = typeof b.ref === 'string' ? b.ref.slice(0, 100) : null;
      k.lastUsedAt = new Date().toISOString();
      const w = addWork(p.id, { caller: k.caller, service: k.service, title, text, url, ref });
      res.status(201).json({ id: w.id, at: w.at, product: p.id });
    } catch (err) {
      fail(res, err);
    }
  });

  app.post('/v1/services/:id/feedback', (req: Request, res: Response) => {
    try {
      cardOf(req.params.id);
      const caller = authorise(req, req.params.id);
      const shape = feedbackProblem(req.body);
      if (shape) throw new GatewayError(400, shape);
      const call = state.serviceCalls.find((x) => x.id === req.body.requestId && x.service === req.params.id);
      if (!call) throw new GatewayError(404, 'No kept call with that requestId (unknown, failed, or already past its retention date).', 'not_found_error');
      if (call.caller !== caller) throw new GatewayError(403, 'Only the caller that made this call can verify it.', 'permission_error');
      const order = feedbackProblem(req.body, call.feedback?.level);
      if (order) throw new GatewayError(409, order, 'conflict_error');
      const prev = call.feedback;
      const paper = req.body.paper;
      call.feedback = {
        level: req.body.level,
        failedCheck: req.body.failedCheck ?? null,
        runId: req.body.runId ?? null,
        // Owner rule: only out-of-sample results are kept; in-sample numbers are dropped at the door.
        // An upgrade (PAPER_HELD, GRADUATED) keeps the out-of-sample results it was given before.
        outOfSample: req.body.level === 'BACKTESTED' ? req.body.results?.outOfSample ?? null : prev?.outOfSample ?? null,
        paper: paper && (req.body.level === 'PAPER_HELD' || req.body.level === 'GRADUATED')
          ? { paperFrom: paper.paperFrom, paperTo: paper.paperTo, perYearPct: paper.perYearPct, maxDrawdownPct: paper.maxDrawdownPct }
          : null,
        at: new Date().toISOString(),
      };
      const use = (what: string) => (notForTraining(call) ? 'kept, never used for training (Claude or Kimi helped write it, or who wrote it was not recorded)' : `kept for training (${what})`);
      res.json({ requestId: call.id, recorded: call.feedback.level,
        keptUntil: call.feedback.level !== 'NOT_VERIFIED' ? use('verified') : keepsNegatives(call.service) ? use('negative example') : keepsForever(call.service) ? 'kept indefinitely' : call.expiresAt });
    } catch (err) {
      fail(res, err);
    }
  });

  // ---- admin: one summary per service for the Studio "Services" page ----
  app.get('/api/v1/services/overview', (_req: Request, res: Response) => {
    const out = Object.entries(modelRegistry().services ?? {}).map(([id, c]) => {
      let servedBy: Record<string, unknown> | null = null;
      let problem: string | null = null;
      let usage: Record<string, unknown> | null = null;
      if (c.kind === 'model' && c.deployment) {
        try {
          const r = resolveDeployment(c.deployment, state.providers, id);
          servedBy = { ...r, modelLabel: modelRegistry().models[r.model]?.label ?? null };
        } catch (e) {
          problem = e instanceof Error ? e.message : String(e);
        }
        const calls = state.serviceCalls.filter((x) => x.service === id);
        const level = (l: string) => calls.filter((x) => (x.feedback?.level ?? 'NONE') === l).length;
        const week = calls.filter((x) => x.feedback && Date.parse(x.at) >= Date.now() - 7 * 86_400_000);
        usage = {
          keptCalls: calls.length, verified: level('VERIFIED'), backtested: level('BACKTESTED'), paperHeld: level('PAPER_HELD'), graduated: level('GRADUATED'), notVerified: level('NOT_VERIFIED'), awaitingFeedback: level('NONE'),
          verifiedRate7d: week.length ? Math.round((week.filter((x) => x.feedback!.level !== 'NOT_VERIFIED').length / week.length) * 100) / 100 : null,
          medianLatencyMs: calls.length ? calls.map((x) => x.latencyMs).sort((a, b) => a - b)[Math.floor(calls.length / 2)] : null,
        };
      } else if (c.kind === 'workflow' && c.api) {
        const api = findApiBySlug(c.api);
        const wf = api ? state.workflows.find((w) => w.id === api.workflowTemplateId) : undefined;
        if (!api) problem = `Published API "${c.api}" is missing.`;
        servedBy = api ? { api: api.slug, panel: (wf?.agents ?? []).map((a) => {
          let model = a.modelId;
          try {
            if (a.deployment) model = resolveDeployment(a.deployment, state.providers).model; // what serves the seat now
          } catch {
            /* seat unusable right now — show its configured model */
          }
          return { name: a.name, deployment: a.deployment ?? null, model, modelLabel: modelRegistry().models[model]?.label ?? null };
        }) } : null;
        usage = api ? { runs: api.totalRequests, succeeded: api.successfulRequests, failed: api.failedRequests, avgLatencyMs: api.avgLatencyMs || null, apiKeyPrefix: api.apiKeyPrefix ?? null } : null;
      }
      const keys = state.serviceKeys.filter((k) => k.service === id).map(({ keyHash: _h, ...k }) => k);
      return { id, ...c, available: isAvailable(id, c), servedBy, problem, usage, keys };
    });
    res.json({ services: out });
  });

  // ---- admin: what is kept, how much is verified, and the training export ----
  app.get('/api/v1/services/:id/calls/stats', (req: Request, res: Response) => {
    const calls = state.serviceCalls.filter((c) => c.service === req.params.id);
    const by = (l: string | undefined) => calls.filter((c) => (c.feedback?.level ?? 'NO_FEEDBACK_YET') === l).length;
    const weekAgo = Date.now() - 7 * 86_400_000;
    const week = calls.filter((c) => c.feedback && Date.parse(c.at) >= weekAgo);
    const weekVerified = week.filter((c) => c.feedback!.level !== 'NOT_VERIFIED').length;
    res.json({
      service: req.params.id, kept: calls.length,
      levels: { VERIFIED: by('VERIFIED'), BACKTESTED: by('BACKTESTED'), PAPER_HELD: by('PAPER_HELD'), GRADUATED: by('GRADUATED'), NOT_VERIFIED: by('NOT_VERIFIED'), NO_FEEDBACK_YET: by('NO_FEEDBACK_YET') },
      verifiedRate7d: week.length ? Math.round((weekVerified / week.length) * 100) / 100 : null,
      oldestExpiry: keepsForever(req.params.id) ? null : calls.filter((c) => !c.feedback || c.feedback.level === 'NOT_VERIFIED').map((c) => c.expiresAt).sort()[0] ?? null,
    });
  });

  app.get('/api/v1/services/:id/training-export', (req: Request, res: Response) => {
    const q = String(req.query.level ?? '');
    const level = (LADDER as readonly string[]).includes(q) ? (q as FeedbackLevel) : q === 'NOT_VERIFIED' && keepsNegatives(req.params.id) ? 'NOT_VERIFIED' : null;
    if (!level) return void res.status(400).json({ error: 'level=VERIFIED (format training), BACKTESTED / PAPER_HELD / GRADUATED (quality: that level or above; out-of-sample and paper results only), or NOT_VERIFIED (negatives; checker services only)' });
    const rows = trainingRows(state.serviceCalls.filter((c) => c.service === req.params.id), level);
    res.type('application/x-ndjson').send(rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
  });

  const sweep = setInterval(() => purgeExpiredCalls(), 3_600_000);
  sweep.unref();

  // ---- admin: caller keys (behind requireAdmin like every /api route) ----
  app.post('/api/v1/services/:id/keys', (req: Request, res: Response) => {
    if (!modelRegistry().services?.[req.params.id]) return void res.status(404).json({ error: `No service "${req.params.id}"` });
    const caller = typeof req.body?.caller === 'string' ? req.body.caller.trim() : '';
    if (!caller) return void res.status(400).json({ error: 'caller (who will use the key) is required' });
    const apiKey = generateApiKey();
    const k = { id: uid('skey'), service: req.params.id, caller, keyHash: sha256(apiKey), keyPrefix: keyPrefix(apiKey), createdAt: new Date().toISOString() };
    state.serviceKeys.push(k);
    recordDecision(productFor(k.service), `Caller key made for ${caller} (${k.service}, ${k.keyPrefix})`);
    // The plaintext key is returned exactly once, here. Only its hash is stored.
    res.status(201).json({ key: { id: k.id, service: k.service, caller: k.caller, keyPrefix: k.keyPrefix, createdAt: k.createdAt }, apiKey });
  });

  app.get('/api/v1/services/keys', (_req: Request, res: Response) => {
    res.json({ keys: state.serviceKeys.map(({ keyHash: _h, ...k }) => k) });
  });

  app.delete('/api/v1/services/keys/:keyId', (req: Request, res: Response) => {
    const i = state.serviceKeys.findIndex((k) => k.id === req.params.keyId);
    if (i < 0) return void res.status(404).json({ error: 'No such key' });
    toTrash('service-key', req.params.keyId, state.serviceKeys[i]);
    recordDecision(productFor(state.serviceKeys[i].service), `Caller key for ${state.serviceKeys[i].caller} revoked (${state.serviceKeys[i].service}, ${state.serviceKeys[i].keyPrefix})`);
    state.serviceKeys.splice(i, 1);
    res.json({ revoked: req.params.keyId });
  });
}
