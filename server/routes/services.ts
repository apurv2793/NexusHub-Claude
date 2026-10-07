import type { Express, Request, Response } from 'express';
import { config } from '../config.ts';
import { state } from '../state.ts';
import { authenticate, dispatchApiRequest, findApiBySlug, GatewayError, waitForRequest } from '../services/apiGateway.ts';
import { abortWorkflowExecution } from '../engine/orchestrator.ts';
import { modelRegistry, type ServiceCard } from '../modelRegistry.ts';
import type { OrchestratorRequest } from '../../shared/types.ts';

// -------------------------------------------------------------
// Use-case services (docs/SERVICES.md): one card per use case in
// config/model-registry.json → "services", one envelope for every reply.
//   GET  /v1/services                     the cards callers can use
//   POST /v1/services/:id                 run (workflow kind → 202 + job link)
//   GET  /v1/services/:id/jobs/:jobId     job status / result
// Workflow services ride on a published API (its key, rate limit and
// concurrency cap); the card adds the time limit and the standard envelope.
// -------------------------------------------------------------

function card(id: string): ServiceCard {
  const c = modelRegistry().services?.[id];
  if (!c) throw new GatewayError(404, `No service "${id}". GET /v1/services lists them.`, 'not_found_error');
  if (c.kind !== 'workflow' || !c.api) throw new GatewayError(501, `Service "${id}" (${c.kind}) is not available yet.`, 'not_implemented_error');
  const api = findApiBySlug(c.api);
  if (!api) throw new GatewayError(503, `Service "${id}" is not set up on this NexusHub (published API "${c.api}" missing).`, 'api_error');
  return { ...c, apiId: api.id };
}

const STATUS: Record<string, string> = { queued: 'queued', executing: 'running', running: 'running', completed: 'ok', failed: 'failed', cancelled: 'failed' };

/** The standard reply (docs/SERVICES.md §2). Every number is measured or null. */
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

function fail(res: Response, err: unknown): void {
  const e = err instanceof GatewayError ? err : new GatewayError(500, err instanceof Error ? err.message : 'Internal error', 'api_error');
  res.status(e.statusCode).json({ status: 'failed', error: { type: e.errorType, message: e.message } });
}

export function registerServiceRoutes(app: Express) {
  app.get('/v1/services', (_req: Request, res: Response) => {
    const services = Object.entries(modelRegistry().services ?? {}).map(([id, c]) => ({
      id, label: c.label, kind: c.kind, stage: c.stage, deadlineSeconds: c.deadlineSeconds, dataRule: c.dataRule,
      available: c.kind === 'workflow' && !!c.api && !!findApiBySlug(c.api),
    }));
    res.json({ services });
  });

  app.post('/v1/services/:id', async (req: Request, res: Response) => {
    try {
      const c = card(req.params.id);
      const api = state.publishedApis.find((a) => a.id === c.apiId)!;
      authenticate(req, api);
      const input = req.body?.input ?? {};
      const question = typeof input.question === 'string' ? input.question.trim() : '';
      if (!question) throw new GatewayError(400, 'input.question (text) is required.');
      const context = typeof input.context === 'string' && input.context.trim() ? `\n\nContext:\n${input.context.trim()}` : '';
      const opts = req.body?.options ?? {};
      const deadlineSeconds = Math.min(Number(opts.deadlineSeconds) || c.deadlineSeconds, c.deadlineSeconds);

      const { request, done } = dispatchApiRequest(api, {
        taskTitle: question.slice(0, 120),
        customParameters: { task: question + context, callerRef: opts.callerRef },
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
        if (finished) return void res.status(200).json(envelope(req.params.id, finished));
      }
      res.status(202).json(envelope(req.params.id, request));
    } catch (err) {
      fail(res, err);
    }
  });

  app.get('/v1/services/:id/jobs/:jobId', (req: Request, res: Response) => {
    try {
      const c = card(req.params.id);
      const api = state.publishedApis.find((a) => a.id === c.apiId)!;
      authenticate(req, api);
      const job = state.orchestratorRequests.find((r) => r.id === req.params.jobId && r.apiId === api.id);
      if (!job) throw new GatewayError(404, 'No such job for this service.', 'not_found_error');
      res.json(envelope(req.params.id, job));
    } catch (err) {
      fail(res, err);
    }
  });
}
