import type { Express, Request, Response } from '../http.ts';
import { config } from '../config.ts';
import { state } from '../state.ts';
import {
  assertNotThrottled,
  authenticate,
  dispatchApiRequest,
  keyMatches,
  noteAuthFailure,
  presentedKey,
  findApiBySlug,
  GatewayError,
  waitForRequest,
} from '../services/apiGateway.ts';
import type { OrchestratorRequest, PublishedApi } from '../../shared/types.ts';
import { abortWorkflowExecution } from '../engine/orchestrator.ts';
import { localChatCaller, localChatModelList } from './localChat.ts';

// -------------------------------------------------------------
// External-facing gateway (the "published" surface of NexusHub):
//   POST /v1/run/:slug                    async invocation (or ?wait=true)
//   GET  /v1/run/:slug/requests/:id       status/result polling
//   POST /v1/messages                     Anthropic Messages API compatible
//   GET  /v1/models                       Anthropic-style model listing (OpenAI-style for a local.chat key)
// Auth (x-api-key / Bearer), rate limits, and concurrency caps are
// enforced for real by the gateway service.
// -------------------------------------------------------------

function gatewayError(res: Response, err: unknown, anthropicShape = false): void {
  const e =
    err instanceof GatewayError
      ? err
      : new GatewayError(500, err instanceof Error ? err.message : 'Internal gateway error', 'api_error');
  if (anthropicShape) {
    res.status(e.statusCode).json({ type: 'error', error: { type: e.errorType, message: e.message } });
  } else {
    res.status(e.statusCode).json({ error: { type: e.errorType, message: e.message } });
  }
}

function requestStatusView(req: OrchestratorRequest) {
  return {
    id: req.id,
    api_id: req.apiId,
    status: req.status,
    queued_at: req.queuedAt,
    started_at: req.startedAt,
    completed_at: req.completedAt,
    duration_ms: req.durationMs,
    consensus_score: req.consensusScore,
    result_summary: req.resultSummary,
    result: req.resultPayload,
    error: req.error,
    workflow_id: req.workflowId,
    turns: req.totalTurnsEmitted,
  };
}

export function registerGatewayRoutes(app: Express) {
  // ---- Async (or waitable) invocation of a published workflow API ----
  app.post('/v1/run/:slug', async (req: Request, res: Response) => {
    try {
      const api = findApiBySlug(req.params.slug);
      if (!api) throw new GatewayError(404, `No published API with slug "${req.params.slug}".`, 'not_found_error');
      authenticate(req, api);

      const task =
        (req.body?.task as string) ||
        (req.body?.prompt as string) ||
        (req.body?.input as string);
      if (!task) throw new GatewayError(400, 'Body must include "task" (or "prompt"/"input") text.');

      const { request, done } = dispatchApiRequest(api, {
        taskTitle: task.slice(0, 120),
        customParameters: { ...req.body?.parameters, task },
        priority: req.body?.priority,
        callerIp: req.ip,
        dryRun: req.body?.dry_run === true,
      });

      const wantsWait = req.query.wait === 'true' || req.body?.wait === true;
      if (wantsWait) {
        const finished = await waitForRequest(done, config.gateway.waitTimeoutMs);
        if (finished) {
          res.status(finished.status === 'completed' ? 200 : 502).json(requestStatusView(finished));
          return;
        }
        // Fall through to 202 with the live status URL.
      }

      res.status(202).json({
        ...requestStatusView(request),
        status_url: `/v1/run/${api.slug}/requests/${request.id}`,
      });
    } catch (err) {
      gatewayError(res, err);
    }
  });

  // ---- Poll a dispatched request ----
  app.get('/v1/run/:slug/requests/:requestId', (req: Request, res: Response) => {
    try {
      const api = findApiBySlug(req.params.slug);
      if (!api) throw new GatewayError(404, `No published API with slug "${req.params.slug}".`, 'not_found_error');
      authenticate(req, api);
      const request = state.orchestratorRequests.find(
        (r) => r.id === req.params.requestId && r.apiId === api.id,
      );
      if (!request) throw new GatewayError(404, 'Request not found for this API.', 'not_found_error');
      res.json(requestStatusView(request));
    } catch (err) {
      gatewayError(res, err);
    }
  });

  // ---- Anthropic Messages API compatible endpoint ----
  // Point any Anthropic SDK at baseURL=http://<host>:3000 with apiKey=<nx_live_...>
  // and model=<published slug>; the workflow's synthesised consensus is the reply.
  app.post('/v1/messages', async (req: Request, res: Response) => {
    try {
      const model = req.body?.model as string;
      if (!model) throw new GatewayError(400, 'Body must include "model" (a published API slug).');
      const api: PublishedApi | undefined =
        findApiBySlug(model) || state.publishedApis.find((a) => a.id === model);
      if (!api) {
        throw new GatewayError(404, `Model "${model}" not found. Use a published API slug (see GET /v1/models).`, 'not_found_error');
      }
      authenticate(req, api);

      // Honest contract: token streaming is not implemented, so say so instead
      // of silently returning a non-streamed body to a client expecting SSE.
      if (req.body?.stream === true) {
        throw new GatewayError(400, 'stream: true is not supported by this endpoint yet. Send stream: false (or omit it).');
      }

      const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
      if (messages.length === 0) throw new GatewayError(400, 'Body must include a non-empty "messages" array.');

      const system = typeof req.body?.system === 'string' ? req.body.system : '';
      const transcript = messages
        .map((m: any) => {
          const text = Array.isArray(m.content)
            ? m.content.filter((c: any) => c?.type === 'text').map((c: any) => c.text).join('\n')
            : String(m.content ?? '');
          return `${m.role || 'user'}: ${text}`;
        })
        .join('\n');
      const task = `${system ? `System context: ${system}\n\n` : ''}${transcript}`;

      const { request, done } = dispatchApiRequest(api, {
        taskTitle: task.slice(0, 120),
        customParameters: { task, anthropic_messages: messages.length },
        callerIp: req.ip,
        // NexusHub extension header (not part of the Anthropic spec) for cheap integration tests.
        dryRun: req.get('x-nexushub-dry-run') === 'true',
      });

      // The caller is holding this connection for the answer. If they hang up
      // before it arrives, stop the run — nobody is left to receive it.
      res.on('close', () => {
        if (!res.writableEnded && (request.status === 'queued' || request.status === 'executing')) {
          request.status = 'cancelled';
          if (request.workflowId) abortWorkflowExecution(request.workflowId);
        }
      });

      const finished = await waitForRequest(done, config.gateway.syncTimeoutMs);
      if (!finished) {
        throw new GatewayError(
          503,
          `Workflow did not finish within ${Math.round(config.gateway.syncTimeoutMs / 1000)}s. ` +
            `The run continues asynchronously: poll GET /v1/run/${api.slug}/requests/${request.id}.`,
          'overloaded_error',
        );
      }
      if (finished.status !== 'completed' || !finished.resultPayload) {
        throw new GatewayError(502, finished.error || 'Workflow failed to produce a consensus.', 'api_error');
      }
      // Never ship a placeholder as a successful answer (honesty contract).
      const rp = finished.resultPayload;
      if (
        !rp.synthesisedSolution ||
        rp.synthesisedSolution.startsWith('(no synthesis') ||
        rp.generationMethod === 'extraction_fallback'
      ) {
        throw new GatewayError(
          502,
          `No validated synthesis available (report method: ${rp.generationMethod ?? 'unknown'}, scoring: ${rp.scoringSource ?? 'unknown'}). The debate ran but the judge could not produce a verified consensus — retry or inspect the workflow transcript.`,
          'api_error',
        );
      }
      const isDryRun = rp.generationMethod === 'dry_run';

      const workflow = state.workflows.find((w) => w.id === finished.workflowId);
      const outputTokens =
        workflow?.rounds.reduce((n, r) => n + r.turns.reduce((m, t) => m + (t.tokenCount || 0), 0), 0) ?? 0;
      const inputTokens = Math.ceil(task.length / 4); // documented estimate; providers don't report prompt tokens uniformly

      const dissentNote =
        rp.unresolvedDissents.length > 0
          ? `\n\nUnresolved dissents (${rp.unresolvedDissents.length}):\n` +
            rp.unresolvedDissents.map((d) => `- ${d}`).join('\n')
          : '';

      res.json({
        id: `msg_${finished.id.replace(/^req-/, '')}`,
        type: 'message',
        role: 'assistant',
        model: api.slug,
        content: [{ type: 'text', text: `${isDryRun ? '[DRY-RUN — simulated turns, consensus not measured]\n\n' : ''}${rp.synthesisedSolution}${dissentNote}` }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: inputTokens, output_tokens: outputTokens },
        nexushub: {
          request_id: finished.id,
          consensus_score: finished.consensusScore,
          consensus_status: rp.status,
          scoring_source: rp.scoringSource,
          dry_run: isDryRun,
          duration_ms: finished.durationMs,
          agents: workflow?.agents.length ?? 0,
          rounds: workflow?.rounds.length ?? 0,
        },
      });
    } catch (err) {
      gatewayError(res, err, true);
    }
  });

  // ---- Anthropic-style model discovery over published APIs ----
  app.get('/v1/models', (req: Request, res: Response) => {
    // Auth: any valid key works; unauthenticated callers see only ids/status.
    // Wrong keys count toward the failed-auth throttle so this endpoint
    // cannot be used to test keys at full speed.
    const anyKey = presentedKey(req);
    let authed = false;
    if (anyKey) {
      try {
        assertNotThrottled(req);
      } catch (err) {
        gatewayError(res, err, true);
        return;
      }
      // Qwen Code (docs/QWEN-CODE.md): a local.chat key sees the models it may ask for, OpenAI-style.
      if (localChatCaller(anyKey)) {
        res.json(localChatModelList());
        return;
      }
      authed = state.publishedApis.some((a) => keyMatches(a, anyKey));
      if (!authed) {
        noteAuthFailure(req);
        gatewayError(res, new GatewayError(401, 'Invalid API key.', 'authentication_error'), true);
        return;
      }
    }
    const data = state.publishedApis
      .filter((a) => a.status === 'active')
      .map((a) => ({
        type: 'model',
        id: a.slug,
        display_name: a.name,
        created_at: a.createdAt,
        ...(authed
          ? {
              description: a.description,
              rate_limit_per_minute: a.rateLimitPerMinute,
              concurrency_limit: a.concurrencyLimit,
              total_requests: a.totalRequests,
            }
          : {}),
      }));
    res.json({ data, has_more: false, first_id: data[0]?.id ?? null, last_id: data.at(-1)?.id ?? null });
  });
}
