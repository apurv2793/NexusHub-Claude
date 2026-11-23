import type { Express, Request, Response } from '../http.ts';
import { state } from '../state.ts';
import type { OrchestratorRequest, PublishedApi } from '../../shared/types.ts';
import { executeOrchestratedWorkflowRequest } from '../engine/requests.ts';
import { findAcceptedTestCases, runContractTests } from '../services/contractTestService.ts';
import { config } from '../config.ts';
import { pick, uid } from '../util.ts';
import { generateApiKey, keyPrefix, sha256 } from '../auth.ts';
import { abortWorkflowExecution } from '../engine/orchestrator.ts';
import { toTrash } from '../trash.ts';

/** Never send key material to a client. */
export function redactApi(api: PublishedApi) {
  const { apiKey: _plain, apiKeyHash, ...rest } = api;
  return { ...rest, hasKey: Boolean(apiKeyHash) };
}

/** Fields an operator may change after publishing. Everything else (id, key hash, counters) is server-owned. */
const API_EDITABLE = [
  'name', 'description', 'status', 'authType', 'rateLimitPerMinute', 'concurrencyLimit',
  'tags', 'webhookCallbackUrl', 'prerequisites', 'clarificationPolicy', 'reviewNotes', 'version',
] as const satisfies readonly (keyof PublishedApi)[];

/**
 * N4: limits must be whole numbers 1..10000. 0 would make every call 429 (`stamps.length >= 0`).
 * Returns an error message, or null when every limit present is valid.
 */
export function badLimit(body: Record<string, unknown>): string | null {
  for (const k of ['rateLimitPerMinute', 'concurrencyLimit'] as const) {
    const v = body?.[k];
    if (v === undefined || v === null) continue;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 10000) return `${k} must be a whole number from 1 to 10000`;
  }
  return null;
}

export function registerPublishedApiRoutes(app: Express) {
// -------------------------------------------------------------
// Published APIs & Request Orchestrator Endpoints
// -------------------------------------------------------------

// List published APIs
app.get('/api/v1/published-apis', (req: Request, res: Response) => {
  res.json({ apis: state.publishedApis.map(redactApi) });
});

// Publish a new API based on a workflow structure
app.post('/api/v1/published-apis', (req: Request, res: Response) => {
  const { name, slug, description, workflowTemplateId, authType, rateLimitPerMinute, concurrencyLimit, tags, prerequisites, clarificationPolicy } = req.body;
  if (!name || !workflowTemplateId) {
    res.status(400).json({ error: 'name and workflowTemplateId are required' });
    return;
  }
  const limitError = badLimit(req.body);
  if (limitError) {
    res.status(400).json({ error: limitError });
    return;
  }

  const template = state.workflows.find((w) => w.id === workflowTemplateId);
  const sourceTemplate = state.templates.find((t) => t.id === workflowTemplateId)
    || state.templates.find((t) => t.id === (template as any)?.templateId);
  const cleanSlug = (slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-')).replace(/^-|-$/g, '');
  if (!cleanSlug) {
    res.status(400).json({ error: 'slug is empty after sanitization — pass an explicit slug' });
    return;
  }
  if (state.publishedApis.some((a) => a.slug === cleanSlug)) {
    res.status(409).json({ error: `Slug "${cleanSlug}" is already in use by another published API` });
    return;
  }

  const apiKey = generateApiKey();
  const newApi: PublishedApi = {
    id: uid('api'),
    name,
    slug: cleanSlug,
    description: description || template?.taskDescription || 'Published agentic consensus API endpoint',
    workflowTemplateId,
    version: '1.0.0',
    status: 'active',
    authType: authType || 'api_key',
    apiKeyHash: sha256(apiKey),
    apiKeyPrefix: keyPrefix(apiKey),
    rateLimitPerMinute: rateLimitPerMinute || 60,
    totalRequests: 0,
    successfulRequests: 0,
    failedRequests: 0,
    avgLatencyMs: 0,
    createdAt: new Date().toISOString(),
    concurrencyLimit: concurrencyLimit || 3,
    activeExecutions: 0,
    tags: tags || ['Custom', 'Agentic'],
    prerequisites: prerequisites || sourceTemplate?.serviceContract?.prerequisites,
    clarificationPolicy: clarificationPolicy || sourceTemplate?.serviceContract?.clarificationPolicy,
  };

  state.publishedApis.unshift(newApi);
  // The plaintext key is returned exactly once, here. Only its hash is stored.
  res.status(201).json({ api: { ...redactApi(newApi), apiKey }, apiKey });
});

// Update published API
app.put('/api/v1/published-apis/:id', (req: Request, res: Response) => {
  const { id } = req.params;
  const index = state.publishedApis.findIndex((a) => a.id === id);
  if (index === -1) {
    res.status(404).json({ error: 'Published API not found' });
    return;
  }
  const api = state.publishedApis[index];
  const changes = pick<PublishedApi>(req.body, API_EDITABLE);
  if (changes.status && !['active', 'paused', 'deprecated'].includes(changes.status)) {
    res.status(400).json({ error: 'status must be active, paused, or deprecated' });
    return;
  }
  if (changes.authType && !['api_key', 'bearer', 'none'].includes(changes.authType)) {
    res.status(400).json({ error: 'authType must be api_key, bearer, or none' });
    return;
  }
  const limitError = badLimit(changes as Record<string, unknown>);
  if (limitError) {
    res.status(400).json({ error: limitError });
    return;
  }
  // Mutate in place: in-flight executions hold a reference to this object
  // (activeExecutions is decremented on it), so it must not be replaced.
  Object.assign(api, changes);
  res.json({ api: redactApi(api) });
});

// Rotate the gateway key: the old key stops working immediately; the new one
// is returned once.
app.post('/api/v1/published-apis/:id/rotate-key', (req: Request, res: Response) => {
  const api = state.publishedApis.find((a) => a.id === req.params.id);
  if (!api) {
    res.status(404).json({ error: 'Published API not found' });
    return;
  }
  const apiKey = generateApiKey();
  api.apiKeyHash = sha256(apiKey);
  api.apiKeyPrefix = keyPrefix(apiKey);
  res.json({ api: redactApi(api), apiKey });
});

// Delete published API
app.delete('/api/v1/published-apis/:id', (req: Request, res: Response) => {
  const { id } = req.params;
  const index = state.publishedApis.findIndex((a) => a.id === id);
  if (index === -1) {
    res.status(404).json({ error: 'Published API not found' });
    return;
  }
  toTrash('published-api', id, state.publishedApis[index]);
  state.publishedApis.splice(index, 1);
  res.json({ success: true });
});

// List all orchestrator requests
app.get('/api/v1/orchestrator/requests', (req: Request, res: Response) => {
  res.json({ requests: state.orchestratorRequests });
});

// Dispatch / trigger a request to a published API
app.post('/api/v1/orchestrator/dispatch', async (req: Request, res: Response) => {
  const { apiId, taskTitle, customParameters, priority } = req.body || {};
  const api = state.publishedApis.find((a) => a.id === apiId);
  if (!api) {
    res.status(404).json({ error: 'Published API not found' });
    return;
  }

  // No silent fallback to "the first workflow": running the wrong thing quietly
  // is worse than failing loudly.
  const templateWorkflow = state.workflows.find((w) => w.id === api.workflowTemplateId);
  if (!templateWorkflow) {
    res.status(409).json({ error: `Backing workflow ${api.workflowTemplateId} no longer exists` });
    return;
  }

  const newRequest: OrchestratorRequest = {
    id: uid('req'),
    apiId: api.id,
    apiName: api.name,
    taskTitle: taskTitle || `Execution: ${api.name}`,
    customParameters: customParameters || {},
    status: 'queued',
    priority: priority || 'normal',
    queuedAt: new Date().toISOString(),
    handoffCount: 0,
    totalTurnsEmitted: 0,
    callerIp: req.ip || '127.0.0.1',
  };

  state.orchestratorRequests.unshift(newRequest);
  api.totalRequests += 1;
  api.lastInvokedAt = new Date().toISOString();

  // Trigger autonomous orchestrated execution with agent handoff
  executeOrchestratedWorkflowRequest(newRequest, api, templateWorkflow)
    .catch((err) => console.error('[dispatch]', err));

  res.status(202).json({ request: newRequest });
});

// Cancel a request
app.post('/api/v1/orchestrator/requests/:id/cancel', (req: Request, res: Response) => {
  const { id } = req.params;
  const request = state.orchestratorRequests.find((r) => r.id === id);
  if (!request) {
    res.status(404).json({ error: 'Request not found' });
    return;
  }
  if (request.status !== 'queued' && request.status !== 'executing') {
    res.status(409).json({ error: `Request is already ${request.status}` });
    return;
  }
  // Mark first (the request engine reads this after its run returns), then
  // abort the live workflow loop so the in-flight model call actually stops.
  request.status = 'cancelled';
  const aborted = request.workflowId ? abortWorkflowExecution(request.workflowId) : false;
  res.json({ request, aborted });
});

// Contract test rig: list accepted cases + last results
app.get('/api/v1/published-apis/:id/contract-tests', (req: Request, res: Response) => {
  const api = state.publishedApis.find((a) => a.id === req.params.id);
  if (!api) {
    res.status(404).json({ error: 'Published API not found' });
    return;
  }
  res.json({
    acceptedCases: findAcceptedTestCases(api),
    results: api.contractTests || [],
  });
});

// Contract test rig: execute all accepted cases as dry-runs, judged by Kimi
app.post('/api/v1/published-apis/:id/contract-tests/run', async (req: Request, res: Response) => {
  try {
    const { api, results, casesFound } = await runContractTests(req.params.id);
    res.json({
      apiId: api.id,
      casesFound,
      passed: results.filter((r) => r.status === 'passed').length,
      failed: results.filter((r) => r.status === 'failed').length,
      errored: results.filter((r) => r.status === 'error').length,
      results,
    });
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Contract test run failed' });
  }
});

// OpenAPI 3.0 export for the external gateway surface of this API
app.get('/api/v1/published-apis/:id/openapi.json', (req: Request, res: Response) => {
  const api = state.publishedApis.find((a) => a.id === req.params.id);
  if (!api) {
    res.status(404).json({ error: 'Published API not found' });
    return;
  }
  res.json(buildOpenApiDoc(api, req));
});

// Autonomous Request Execution with Hand-Off Management & Timeline Tracking
}

/** Generate a real OpenAPI 3.0 document for an API's external surface. */
function buildOpenApiDoc(api: PublishedApi, req: Request) {
  const base = `${req.protocol}://${req.get('host')}`;
  const runStatusSchema = {
    type: 'object',
    properties: {
      id: { type: 'string' },
      status: { type: 'string', enum: ['queued', 'executing', 'completed', 'failed', 'cancelled'] },
      consensus_score: { type: 'number', description: 'Real consensus score (0-100) measured by the Laya referee or judge LLM' },
      result_summary: { type: 'string' },
      result: {
        type: 'object',
        properties: {
          synthesisedSolution: { type: 'string' },
          keyAgreements: { type: 'array', items: { type: 'string' } },
          unresolvedDissents: { type: 'array', items: { type: 'string' } },
          actionPlan: { type: 'array', items: { type: 'string' } },
          status: { type: 'string', enum: ['reached', 'partial', 'impasse'] },
        },
      },
      error: { type: 'string' },
      duration_ms: { type: 'number' },
    },
  };
  return {
    openapi: '3.0.3',
    info: {
      title: api.name,
      version: api.version,
      description: `${api.description}\n\nBacked by NexusHub workflow \`${api.workflowTemplateId}\` — a multi-agent debate whose consensus is measured, not assumed.`,
    },
    servers: [{ url: base }],
    paths: {
      [`/v1/run/${api.slug}`]: {
        post: {
          summary: `Invoke ${api.name}`,
          description: 'Dispatches a task through the backing multi-agent workflow. Async by default (202 + status_url); pass `?wait=true` to hold the connection up to the gateway wait timeout.',
          security: [{ ApiKeyAuth: [] }, { BearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['task'],
                  properties: {
                    task: { type: 'string', description: 'The question or task for the agent panel' },
                    priority: { type: 'string', enum: ['low', 'normal', 'high', 'critical'] },
                    parameters: { type: 'object' },
                    dry_run: { type: 'boolean', description: 'Run on the local simulator (visibly labeled, no model inference)' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Completed (wait=true)', content: { 'application/json': { schema: runStatusSchema } } },
            '202': { description: 'Accepted; poll status_url', content: { 'application/json': { schema: runStatusSchema } } },
            '401': { description: 'Missing or invalid API key' },
            '429': { description: `Rate limit (${api.rateLimitPerMinute}/min) or concurrency cap (${api.concurrencyLimit}) exceeded` },
          },
        },
      },
      [`/v1/run/${api.slug}/requests/{requestId}`]: {
        get: {
          summary: 'Poll an invocation',
          security: [{ ApiKeyAuth: [] }, { BearerAuth: [] }],
          parameters: [{ name: 'requestId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Request status and result', content: { 'application/json': { schema: runStatusSchema } } },
            '401': { description: 'Missing or invalid API key' },
            '404': { description: 'Request not found' },
          },
        },
      },
      '/v1/messages': {
        post: {
          summary: 'Anthropic Messages API compatible invocation',
          description: `Use any Anthropic SDK with baseURL=${base} and model="${api.slug}". The workflow's synthesised consensus is returned as the assistant message. Synchronous; holds up to ${Math.round(config.gateway.syncTimeoutMs / 1000)}s.`,
          security: [{ ApiKeyAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['model', 'messages', 'max_tokens'],
                  properties: {
                    model: { type: 'string', enum: [api.slug] },
                    max_tokens: { type: 'integer' },
                    system: { type: 'string' },
                    messages: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: { role: { type: 'string', enum: ['user', 'assistant'] }, content: { type: 'string' } },
                      },
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Anthropic message object (with a `nexushub` extension block carrying consensus metadata)' },
            '401': { description: 'authentication_error' },
            '503': { description: 'overloaded_error — workflow exceeded the sync timeout; use async /v1/run' },
          },
        },
      },
    },
    components: {
      securitySchemes: {
        ApiKeyAuth: { type: 'apiKey', in: 'header', name: 'x-api-key' },
        BearerAuth: { type: 'http', scheme: 'bearer' },
      },
    },
  };
}
