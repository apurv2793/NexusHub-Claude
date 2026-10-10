import {
  Workflow,
  CreateWorkflowPayload,
  ModelProvider,
  WorkflowStreamEvent,
  PublishedApi,
  OrchestratorRequest,
  WorkflowTemplate,
  TailscaleNode,
  BatchJob,
} from '../types/index.ts';

const BASE_URL = '/api/v1';

export async function fetchWorkflows(): Promise<Workflow[]> {
  const res = await fetch(`${BASE_URL}/workflows`);
  if (!res.ok) throw new Error('Failed to fetch workflows');
  const data = await res.json();
  return data.workflows;
}

export async function fetchWorkflowById(id: string): Promise<Workflow> {
  const res = await fetch(`${BASE_URL}/workflows/${id}`);
  if (!res.ok) throw new Error(`Failed to fetch workflow ${id}`);
  const data = await res.json();
  return data.workflow;
}

export async function createWorkflow(payload: CreateWorkflowPayload): Promise<Workflow> {
  const res = await fetch(`${BASE_URL}/workflows`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to create workflow');
  }
  const data = await res.json();
  return data.workflow;
}

export async function startWorkflow(id: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/workflows/${id}/start`, { method: 'POST' });
  if (!res.ok) throw new Error('Failed to start workflow');
}

export async function pauseWorkflow(id: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/workflows/${id}/pause`, { method: 'POST' });
  if (!res.ok) throw new Error('Failed to pause workflow');
}

export async function cancelWorkflow(id: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/workflows/${id}/cancel`, { method: 'POST' });
  if (!res.ok) throw new Error('Failed to cancel workflow');
}

export async function deleteWorkflow(id: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/workflows/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to delete workflow');
}

export async function fetchProviders(): Promise<ModelProvider[]> {
  const res = await fetch(`${BASE_URL}/providers`);
  if (!res.ok) throw new Error('Failed to fetch providers');
  const data = await res.json();
  return data.providers;
}

export async function testProvider(id: string): Promise<any> {
  const res = await fetch(`${BASE_URL}/providers/${id}/test`, { method: 'POST' });
  if (!res.ok) throw new Error('Failed to test provider');
  return await res.json();
}

export async function updateProvider(id: string, updates: Partial<ModelProvider>): Promise<ModelProvider> {
  const res = await fetch(`${BASE_URL}/providers/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  if (!res.ok) throw new Error('Failed to update provider');
  const data = await res.json();
  return data.provider;
}

export function subscribeToWorkflowStream(
  workflowId: string,
  onEvent: (event: WorkflowStreamEvent) => void,
  onError?: (err: any) => void
): () => void {
  const eventSource = new EventSource(`${BASE_URL}/workflows/${workflowId}/stream`);

  eventSource.onmessage = (e) => {
    try {
      const parsed = JSON.parse(e.data);
      onEvent(parsed);
    } catch (err) {
      console.error('Error parsing SSE message', err);
    }
  };

  const eventTypes = [
    'workflow_started',
    'round_started',
    'turn_started',
    'turn_completed',
    'round_completed',
    'workflow_completed',
    'workflow_error',
    'log',
    'initial_state',
  ];

  eventTypes.forEach((type) => {
    eventSource.addEventListener(type, (e: any) => {
      try {
        const parsed = JSON.parse(e.data);
        // Engine events arrive as complete { type, workflowId, timestamp, data }
        // objects — pass them through. Only the bare initial_state snapshot
        // needs wrapping. (Re-wrapping everything hid event.data.turn one
        // level too deep, so live turns never rendered.)
        onEvent(parsed?.type ? parsed : { type: type as any, workflowId, data: parsed, timestamp: new Date().toISOString() });
      } catch (err) {
        console.error(`Error parsing SSE event ${type}`, err);
      }
    });
  });

  eventSource.onerror = (err) => {
    if (onError) onError(err);
  };

  return () => {
    eventSource.close();
  };
}

// -------------------------------------------------------------
// Published APIs & Request Orchestrator Client Functions
// -------------------------------------------------------------

export async function fetchPublishedApis(): Promise<PublishedApi[]> {
  const res = await fetch(`${BASE_URL}/published-apis`);
  if (!res.ok) throw new Error('Failed to fetch published APIs');
  const data = await res.json();
  return data.apis;
}

export async function publishApi(payload: {
  name: string;
  slug?: string;
  description?: string;
  workflowTemplateId: string;
  authType?: string;
  rateLimitPerMinute?: number;
  concurrencyLimit?: number;
  tags?: string[];
}): Promise<PublishedApi> {
  const res = await fetch(`${BASE_URL}/published-apis`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to publish API');
  }
  const data = await res.json();
  return data.api;
}

export async function updatePublishedApi(id: string, updates: Partial<PublishedApi>): Promise<PublishedApi> {
  const res = await fetch(`${BASE_URL}/published-apis/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  if (!res.ok) throw new Error('Failed to update published API');
  const data = await res.json();
  return data.api;
}

export async function deletePublishedApi(id: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/published-apis/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to delete published API');
}

export async function fetchOrchestratorRequests(): Promise<OrchestratorRequest[]> {
  const res = await fetch(`${BASE_URL}/orchestrator/requests`);
  if (!res.ok) throw new Error('Failed to fetch orchestrator requests');
  const data = await res.json();
  return data.requests;
}

export async function dispatchOrchestratorRequest(payload: {
  apiId: string;
  taskTitle?: string;
  customParameters?: Record<string, any>;
  priority?: string;
}): Promise<OrchestratorRequest> {
  const res = await fetch(`${BASE_URL}/orchestrator/dispatch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to dispatch request');
  }
  const data = await res.json();
  return data.request;
}

export async function cancelOrchestratorRequest(id: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/orchestrator/requests/${id}/cancel`, { method: 'POST' });
  if (!res.ok) throw new Error('Failed to cancel request');
}

export async function fetchBatchJobs(): Promise<BatchJob[]> {
  const res = await fetch(`${BASE_URL}/orchestrator/batches`);
  if (!res.ok) throw new Error('Failed to fetch batch jobs');
  const data = await res.json();
  return data.batches;
}

export async function createBatchJob(payload: {
  title: string;
  description?: string;
  executionMode: 'concurrent' | 'sequential';
  concurrencyLimit?: number;
  tasks: Array<{
    taskTitle: string;
    apiId: string;
    priority: 'low' | 'normal' | 'high' | 'critical';
    dependsOnTaskId?: string;
    customParameters?: Record<string, any>;
  }>;
}): Promise<BatchJob> {
  const res = await fetch(`${BASE_URL}/orchestrator/batches`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to create batch job');
  }
  const data = await res.json();
  return data.batch;
}

export async function startBatchJob(id: string): Promise<BatchJob> {
  const res = await fetch(`${BASE_URL}/orchestrator/batches/${id}/start`, { method: 'POST' });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to start batch job');
  }
  const data = await res.json();
  return data.batch;
}

export async function pauseBatchJob(id: string): Promise<BatchJob> {
  const res = await fetch(`${BASE_URL}/orchestrator/batches/${id}/pause`, { method: 'POST' });
  if (!res.ok) throw new Error('Failed to pause batch job');
  const data = await res.json();
  return data.batch;
}

export async function resetBatchJob(id: string): Promise<BatchJob> {
  const res = await fetch(`${BASE_URL}/orchestrator/batches/${id}/reset`, { method: 'POST' });
  if (!res.ok) throw new Error('Failed to reset batch job');
  const data = await res.json();
  return data.batch;
}

export async function deleteBatchJob(id: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/orchestrator/batches/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to delete batch job');
}

// -------------------------------------------------------------
// Workflow Templates & System Monitor Client Functions
// -------------------------------------------------------------

export async function fetchTemplates(): Promise<WorkflowTemplate[]> {
  const res = await fetch(`${BASE_URL}/templates`);
  if (!res.ok) throw new Error('Failed to fetch templates');
  const data = await res.json();
  return data.templates;
}

export async function fetchTemplateById(id: string): Promise<WorkflowTemplate> {
  const res = await fetch(`${BASE_URL}/templates/${id}`);
  if (!res.ok) throw new Error('Failed to fetch template');
  const data = await res.json();
  return data.template;
}

export async function createTemplate(payload: Partial<WorkflowTemplate>): Promise<WorkflowTemplate> {
  const res = await fetch(`${BASE_URL}/templates`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to create template');
  }
  const data = await res.json();
  return data.template;
}

export async function updateTemplate(id: string, updates: Partial<WorkflowTemplate>): Promise<WorkflowTemplate> {
  const res = await fetch(`${BASE_URL}/templates/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  if (!res.ok) throw new Error('Failed to update template');
  const data = await res.json();
  return data.template;
}

export async function deleteTemplate(id: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/templates/${id}`, { method: 'DELETE' });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to delete template');
  }
}

export async function generateTemplateFromPrompt(prompt: string): Promise<WorkflowTemplate> {
  const res = await fetch(`${BASE_URL}/templates/generate-from-prompt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to synthesize template from prompt');
  }
  const data = await res.json();
  return data.template;
}

export interface SystemMonitorData {
  timestamp: string;
  overallStatus: 'healthy' | 'warning' | 'critical';
  statusMessage: string;
  summary: {
    totalVramUsedMb: number;
    totalVramAllocatedMb: number;
    vramPercent: number;
    totalRamUsedMb: number;
    totalRamAllocatedMb: number;
    ramPercent: number;
    avgGpuPercent: number;
    avgCpuPercent: number;
    totalLoadedModels: number;
    onlineProvidersCount: number;
    totalProvidersCount: number;
  };
  tailscaleMesh?: {
    totalNodes: number;
    connectedNodes: number;
    directP2PCount: number;
    derpRelayCount: number;
    totalMeshVramMb: number;
    usedMeshVramMb: number;
    meshVramPercent: number;
    totalMeshRamMb: number;
    usedMeshRamMb: number;
    nodes: TailscaleNode[];
  };
  providers: ModelProvider[];
}

export async function fetchSystemMonitor(): Promise<SystemMonitorData> {
  const res = await fetch(`${BASE_URL}/system/monitor`);
  if (!res.ok) throw new Error('Failed to fetch system monitor telemetry');
  return await res.json();
}

export async function fetchTailscaleNodes(): Promise<TailscaleNode[]> {
  const res = await fetch(`${BASE_URL}/tailscale/nodes`);
  if (!res.ok) throw new Error('Failed to fetch Tailscale nodes');
  const data = await res.json();
  return data.nodes;
}

export async function addTailscaleNode(payload: Partial<TailscaleNode>): Promise<TailscaleNode> {
  const res = await fetch(`${BASE_URL}/tailscale/nodes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to add Tailscale node');
  }
  const data = await res.json();
  return data.node;
}

export async function pingTailscaleNode(nodeId: string): Promise<{
  nodeId: string;
  name: string;
  tailscaleIp: string;
  pingMs: number;
  meshType: string;
  status: string;
  message: string;
}> {
  const res = await fetch(`${BASE_URL}/tailscale/nodes/${nodeId}/ping`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error('Failed to ping Tailscale node');
  return await res.json();
}

export async function deleteTailscaleNode(nodeId: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/tailscale/nodes/${nodeId}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error('Failed to delete Tailscale node');
}

export async function benchmarkProvider(providerId: string): Promise<{
  providerId: string;
  providerName: string;
  testedAt: string;
  latencyMs: number;
  inferenceSpeedTps: number;
  status: string;
  message: string;
}> {
  const res = await fetch(`${BASE_URL}/system/benchmark`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ providerId }),
  });
  if (!res.ok) throw new Error('Failed to run benchmark');
  return await res.json();
}

export async function unloadProviderModels(providerId: string): Promise<{ success: boolean; message: string }> {
  const res = await fetch(`${BASE_URL}/system/providers/${providerId}/unload`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error('Failed to unload models');
  return await res.json();
}

export async function addProvider(payload: Partial<ModelProvider>): Promise<ModelProvider> {
  const res = await fetch(`${BASE_URL}/providers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to add provider');
  }
  const data = await res.json();
  return data.provider;
}

export async function deleteProvider(providerId: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/providers/${providerId}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error('Failed to delete provider');
}

export async function refreshTailscaleNode(nodeId: string): Promise<TailscaleNode> {
  const res = await fetch(`${BASE_URL}/tailscale/nodes/${nodeId}/refresh`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error('Failed to refresh Tailscale node');
  const data = await res.json();
  return data.node;
}

export async function benchmarkTailscaleNode(nodeId: string): Promise<{
  nodeId: string;
  name: string;
  latencyMs: number;
  inferenceSpeedTps: number;
  message: string;
}> {
  const res = await fetch(`${BASE_URL}/tailscale/nodes/${nodeId}/benchmark`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error('Failed to benchmark Tailscale node');
  return await res.json();
}

export async function purgeTailscaleNodeVram(nodeId: string): Promise<{
  success: boolean;
  message: string;
  node: TailscaleNode;
}> {
  const res = await fetch(`${BASE_URL}/tailscale/nodes/${nodeId}/purge-vram`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error('Failed to purge Tailscale node VRAM');
  return await res.json();
}
