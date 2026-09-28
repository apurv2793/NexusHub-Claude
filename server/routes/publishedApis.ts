import type { Express, Request, Response } from 'express';
import { state } from '../state.ts';
import type { OrchestratorRequest, PublishedApi } from '../../src/types/index.ts';
import { executeOrchestratedWorkflowRequest } from '../engine/requests.ts';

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
  const { name, slug, description, workflowTemplateId, authType, rateLimitPerMinute, concurrencyLimit, tags } = req.body;
  if (!name || !workflowTemplateId) {
    res.status(400).json({ error: 'name and workflowTemplateId are required' });
    return;
  }

  const template = state.workflows.find((w) => w.id === workflowTemplateId);
  const cleanSlug = (slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-')).replace(/^-|-$/g, '');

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

// Autonomous Request Execution with Hand-Off Management & Timeline Tracking
}
