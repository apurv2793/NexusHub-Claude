import type { Express, Request, Response } from '../http.ts';
import { state } from '../state.ts';
import type { AgentConfig, CreateWorkflowPayload, Workflow } from '../../shared/types.ts';
import { sseSubscribers, broadcastWorkflowEvent } from '../engine/sse.ts';
import { runWorkflowExecution, abortWorkflowExecution, isWorkflowExecuting } from '../engine/orchestrator.ts';
import { promoteWorkflowToTemplate } from '../services/templateService.ts';
import { uid } from '../util.ts';
import { assertWebhookUrl } from '../net.ts';
import { toTrash } from '../trash.ts';

/** Bound a numeric input; the UI's min/max are only hints, this is the gate. */
function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
}

const PROTOCOLS = ['dialectic', 'red_teaming', 'task_decomposition', 'delphi', 'converge'];

/**
 * N8: reject a bad debate up front instead of failing mid-run. Checks the protocol and, when a
 * roster is sent, each agent's name, provider (must exist) and model. Returns a message or null.
 */
export function workflowInputError(p: Partial<CreateWorkflowPayload>): string | null {
  if (p.protocol !== undefined && !PROTOCOLS.includes(p.protocol as string)) return `protocol must be one of: ${PROTOCOLS.join(', ')}`;
  if (p.agents === undefined) return null;
  if (!Array.isArray(p.agents) || p.agents.length > 12) return 'agents must be a list of at most 12 agents';
  for (const [i, a] of p.agents.entries()) {
    const at = `agents[${i}]`;
    if (!a || typeof a.name !== 'string' || !a.name.trim()) return `${at}.name is required`;
    if (typeof a.providerId !== 'string' || !state.providers.some((x) => x.id === a.providerId)) return `${at}.providerId "${a?.providerId}" is not a known provider`;
    if (typeof a.modelId !== 'string' || !a.modelId.trim()) return `${at}.modelId is required`;
    if (a.temperature !== undefined && (typeof a.temperature !== 'number' || a.temperature < 0 || a.temperature > 2)) return `${at}.temperature must be between 0 and 2`;
  }
  return null;
}

export function registerWorkflowRoutes(app: Express) {
app.get('/api/v1/workflows', (req: Request, res: Response) => {
  res.json({
    workflows: state.workflows.map((w) => ({
      ...w,
      agentCount: (w.agents || []).length,
      agents: w.agents || [],
      rounds: w.rounds || [],
      logs: w.logs || [],
      pairwiseAgreements: w.pairwiseAgreements || [],
    })),
  });
});

app.post('/api/v1/workflows', (req: Request, res: Response) => {
  const payload: CreateWorkflowPayload = req.body;
  if (!payload.title || !payload.taskDescription) {
    res.status(400).json({ error: 'title and taskDescription are required' });
    return;
  }
  const invalid = workflowInputError(payload);
  if (invalid) {
    res.status(400).json({ error: invalid });
    return;
  }
  if (payload.webhookUrl) {
    try {
      payload.webhookUrl = assertWebhookUrl(payload.webhookUrl);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
      return;
    }
  }

  // Default panel: the real roster, all neutral contributors (owner policy:
  // no roles until the user assigns them).
  const defaultAgents: AgentConfig[] = [
    {
      id: uid('ag-alpha'),
      name: 'Contributor Alpha',
      role: 'Contributor-Debater',
      stance: 'contributor',
      systemPrompt: 'You are a rigorous contributor in a structured multi-agent debate. Ground every claim in domain mechanics and evidence; acknowledge and address prior arguments directly.',
      providerId: 'ollama-419c',
      modelId: 'qwen3.8:27b',
      temperature: 0.6,
      avatarColor: '#3b82f6',
    },
    {
      id: uid('ag-beta'),
      name: 'Contributor Beta',
      role: 'Contributor-Debater',
      stance: 'contributor',
      systemPrompt: 'You are a rigorous contributor in a structured multi-agent debate. Stress-test claims, surface edge cases, and engage prior arguments on their merits.',
      providerId: 'lmstudio-macbook',
      modelId: 'poolside/laguna-s-2.1',
      temperature: 0.5,
      avatarColor: '#f97316',
    },
    {
      id: uid('ag-gamma'),
      name: 'Contributor Gamma',
      role: 'Contributor-Debater',
      stance: 'contributor',
      systemPrompt: 'You are a rigorous contributor in a structured multi-agent debate. Synthesize where arguments converge; sharpen disagreements where they do not.',
      providerId: 'ollama-419c',
      modelId: 'gemma4:31b',
      temperature: 0.4,
      avatarColor: '#10b981',
    },
  ];

  const newWorkflow: Workflow = {
    id: uid('wf'),
    title: payload.title,
    taskDescription: payload.taskDescription,
    protocol: payload.protocol || 'dialectic',
    status: 'pending',
    agents: payload.agents && payload.agents.length > 0 ? payload.agents : defaultAgents,
    rounds: [],
    maxRounds: clamp(payload.maxRounds, 1, 10, 3),
    ...(payload.contextTurns !== undefined ? { contextTurns: clamp(payload.contextTurns, 1, 60, 6) } : {}),
    consensusThreshold: clamp(payload.consensusThreshold, 5, 100, 80),
    currentRound: 1,
    logs: [
      {
        id: uid('log'),
        timestamp: new Date().toISOString(),
        level: 'info',
        source: 'API',
        message: `Workflow "${payload.title}" created via REST API.`,
      },
    ],
    pairwiseAgreements: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    webhookUrl: payload.webhookUrl,
    dryRun: payload.dryRun === true,
    humanInLoop: payload.humanInLoop === true,
    maxClarifications: payload.maxClarifications ?? 2,
    clarifications: [],
  };

  state.workflows.unshift(newWorkflow);

  if (payload.autoStart) {
    newWorkflow.status = 'running';
    runWorkflowExecution(newWorkflow.id);
  }

  res.status(201).json({ workflow: newWorkflow });
});

app.get('/api/v1/workflows/:id', (req: Request, res: Response) => {
  const workflow = state.workflows.find((w) => w.id === req.params.id);
  if (!workflow) {
    res.status(404).json({ error: 'Workflow not found' });
    return;
  }
  res.json({ workflow });
});

app.post('/api/v1/workflows/:id/start', (req: Request, res: Response) => {
  const workflow = state.workflows.find((w) => w.id === req.params.id);
  if (!workflow) {
    res.status(404).json({ error: 'Workflow not found' });
    return;
  }
  // Double-start guard: reject if an execution loop is already live for this
  // workflow (status can lie after a crash; the in-flight set cannot).
  if (workflow.status === 'running' || workflow.status === 'awaiting_input' || isWorkflowExecuting(workflow.id)) {
    res.status(409).json({ error: `Workflow is already ${workflow.status}` });
    return;
  }
  if (workflow.status === 'completed') {
    // Reset rounds to restart
    workflow.rounds = [];
    workflow.currentRound = 1;
    workflow.consensusReport = undefined;
  }
  workflow.status = 'running';
  workflow.updatedAt = new Date().toISOString();
  runWorkflowExecution(workflow.id);
  res.json({ status: 'running', workflowId: workflow.id });
});

// Owner rating of a finished answer — the training signal for Think Tank (docs/TRAINING-PLAN.md §3).
app.post('/api/v1/workflows/:id/rating', (req: Request, res: Response) => {
  const workflow = state.workflows.find((w) => w.id === req.params.id);
  if (!workflow) return void res.status(404).json({ error: 'Workflow not found' });
  if (!workflow.consensusReport) return void res.status(409).json({ error: 'Only a finished debate with an answer can be rated' });
  const value = req.body?.value;
  if (value !== 'up' && value !== 'down') return void res.status(400).json({ error: 'value must be "up" or "down"' });
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 1000) : '';
  workflow.ownerRating = { value, ...(note ? { note } : {}), at: new Date().toISOString() };
  res.json({ ownerRating: workflow.ownerRating });
});

app.post('/api/v1/workflows/:id/pause', (req: Request, res: Response) => {
  const workflow = state.workflows.find((w) => w.id === req.params.id);
  if (!workflow) {
    res.status(404).json({ error: 'Workflow not found' });
    return;
  }
  workflow.status = 'paused';
  res.json({ status: 'paused', workflowId: workflow.id });
});

app.post('/api/v1/workflows/:id/cancel', (req: Request, res: Response) => {
  const workflow = state.workflows.find((w) => w.id === req.params.id);
  if (!workflow) {
    res.status(404).json({ error: 'Workflow not found' });
    return;
  }
  // Abort the live execution loop (in-flight provider call included) — setting
  // the status alone left the loop running to completion.
  const wasExecuting = abortWorkflowExecution(workflow.id);
  workflow.status = 'cancelled';
  workflow.updatedAt = new Date().toISOString();
  res.json({ status: 'cancelled', workflowId: workflow.id, aborted: wasExecuting });
});

// Operator answers (or declines) the agents' clarifying questions.
// Resumes execution; the answer becomes authoritative context for all agents.
app.post('/api/v1/workflows/:id/respond', (req: Request, res: Response) => {
  const workflow = state.workflows.find((w) => w.id === req.params.id);
  if (!workflow) {
    res.status(404).json({ error: 'Workflow not found' });
    return;
  }
  if (workflow.status !== 'awaiting_input') {
    res.status(409).json({ error: `Workflow is ${workflow.status}, not awaiting input` });
    return;
  }
  const pending = (workflow.clarifications || []).find((c) => !c.answer);
  if (!pending) {
    res.status(409).json({ error: 'No pending clarification exchange' });
    return;
  }

  const skipped = req.body?.skip === true;
  const answer = skipped ? '' : String(req.body?.answer || '').trim();
  if (!skipped && !answer) {
    res.status(400).json({ error: 'answer is required (or pass skip: true)' });
    return;
  }

  pending.answer = skipped
    ? '(operator declined to answer — proceed with the information available)'
    : answer;
  pending.declined = skipped;
  pending.answeredAt = new Date().toISOString();
  workflow.status = 'running';
  workflow.updatedAt = new Date().toISOString();

  workflow.logs.push({
    id: uid('log'),
    timestamp: new Date().toISOString(),
    level: 'info',
    source: 'Operator',
    message: skipped
      ? `Operator skipped clarification for round ${pending.roundNumber}; resuming.`
      : `Operator answered ${pending.questions.length} question(s) from round ${pending.roundNumber}; resuming.`,
  } as any);

  broadcastWorkflowEvent(workflow.id, {
    type: 'clarification_answered',
    workflowId: workflow.id,
    timestamp: new Date().toISOString(),
    data: { exchange: pending },
  } as any);

  runWorkflowExecution(workflow.id);
  res.json({ status: 'running', workflowId: workflow.id, exchange: pending });
});

app.delete('/api/v1/workflows/:id', (req: Request, res: Response) => {
  const index = state.workflows.findIndex((w) => w.id === req.params.id);
  if (index === -1) {
    res.status(404).json({ error: 'Workflow not found' });
    return;
  }
  toTrash('workflow', req.params.id, state.workflows[index]);
  state.workflows.splice(index, 1);
  res.json({ success: true });
});

// Real-Time Server-Sent Events (SSE) Stream
app.get('/api/v1/workflows/:id/stream', (req: Request, res: Response) => {
  const { id } = req.params;
  const workflow = state.workflows.find((w) => w.id === id);
  if (!workflow) {
    res.status(404).json({ error: 'Workflow not found' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  if (!sseSubscribers.has(id)) {
    sseSubscribers.set(id, new Set());
  }
  sseSubscribers.get(id)!.add(res);

  // Send initial snapshot
  res.write(`event: initial_state\ndata: ${JSON.stringify({ workflow })}\n\n`);
  // N8: a comment line every 20 s keeps proxies and browsers from dropping a quiet stream.
  const keepalive = setInterval(() => res.write(': ping\n\n'), 20_000);
  keepalive.unref?.();

  req.on('close', () => {
    clearInterval(keepalive);
    const subs = sseSubscribers.get(id);
    if (subs) {
      subs.delete(res);
      if (subs.size === 0) sseSubscribers.delete(id);
    }
  });
});


// Promote a completed workflow into a new template version (feedback loop)
app.post('/api/v1/workflows/:id/promote-to-template', (req: Request, res: Response) => {
  const workflow = state.workflows.find((w) => w.id === req.params.id);
  if (!workflow) {
    res.status(404).json({ error: 'Workflow not found' });
    return;
  }
  if (workflow.status !== 'completed') {
    res.status(400).json({ error: 'Only completed workflows can be promoted to templates' });
    return;
  }
  const template = promoteWorkflowToTemplate(workflow, req.body || {});
  res.status(201).json({ template });
});

}
