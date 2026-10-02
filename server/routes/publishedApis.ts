import type { Express, Request, Response } from 'express';
import { state } from '../state.ts';
import type { OrchestratorRequest, PublishedApi } from '../../src/types/index.ts';
import { executeOrchestratedWorkflowRequest } from '../engine/requests.ts';
import { findAcceptedTestCases, runContractTests } from '../services/contractTestService.ts';
import { config } from '../config.ts';

export function registerPublishedApiRoutes(app: Express) {
// -------------------------------------------------------------
// Published APIs & Request Orchestrator Endpoints
// -------------------------------------------------------------

// List published APIs
app.get('/api/v1/published-apis', (req: Request, res: Response) => {
  res.json({ apis: state.publishedApis });
});

// Publish a new API based on a workflow structure
app.post('/api/v1/published-apis', (req: Request, res: Response) => {
  const { name, slug, description, workflowTemplateId, authType, rateLimitPerMinute, concurrencyLimit, tags, prerequisites, clarificationPolicy } = req.body;
  if (!name || !workflowTemplateId) {
    res.status(400).json({ error: 'name and workflowTemplateId are required' });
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

  const newApi: PublishedApi = {
    id: `api-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    name,
    slug: cleanSlug,
    description: description || template?.taskDescription || 'Published agentic consensus API endpoint',
    workflowTemplateId,
    version: '1.0.0',
    status: 'active',
    authType: authType || 'api_key',
    apiKey: `nx_live_${Math.random().toString(36).substring(2, 10)}${Math.random().toString(36).substring(2, 10)}`,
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
  res.status(201).json({ api: newApi });
});

// Update published API
app.put('/api/v1/published-apis/:id', (req: Request, res: Response) => {
  const { id } = req.params;
  const index = state.publishedApis.findIndex((a) => a.id === id);
  if (index === -1) {
    res.status(404).json({ error: 'Published API not found' });
    return;
  }
  state.publishedApis[index] = { ...state.publishedApis[index], ...req.body };
  res.json({ api: state.publishedApis[index] });
});

// Delete published API
app.delete('/api/v1/published-apis/:id', (req: Request, res: Response) => {
  const { id } = req.params;
  const index = state.publishedApis.findIndex((a) => a.id === id);
  if (index === -1) {
    res.status(404).json({ error: 'Published API not found' });
    return;
  }
  state.publishedApis.splice(index, 1);
  res.json({ success: true });
});

// List all orchestrator requests
app.get('/api/v1/orchestrator/requests', (req: Request, res: Response) => {
  res.json({ requests: state.orchestratorRequests });
});

// Dispatch / trigger a request to a published API
app.post('/api/v1/orchestrator/dispatch', async (req: Request, res: Response) => {
  const { apiId, taskTitle, customParameters, priority } = req.body;
  const api = state.publishedApis.find((a) => a.id === apiId);
  if (!api) {
    res.status(404).json({ error: 'Published API not found' });
    return;
  }

  const templateWorkflow = state.workflows.find((w) => w.id === api.workflowTemplateId) || state.workflows[0];

  const newRequest: OrchestratorRequest = {
    id: `req-${Date.now().toString().slice(-5)}`,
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
  executeOrchestratedWorkflowRequest(newRequest, api, templateWorkflow);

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
  request.status = 'cancelled';
  res.json({ request });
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
