import type { Express, Request, Response } from 'express';
import { state } from '../state.ts';
import type { AgentConfig, CreateWorkflowPayload, Workflow } from '../../src/types/index.ts';
import { sseSubscribers, broadcastWorkflowEvent } from '../engine/sse.ts';
import { runWorkflowExecution } from '../engine/orchestrator.ts';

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

  const defaultAgents: AgentConfig[] = [
    {
      id: `ag-prop-${Date.now()}`,
      name: 'Agent Alpha (Lead Proponent)',
      role: 'Domain Architect & Solution Proponent',
      stance: 'proponent',
      systemPrompt: 'You build coherent, structured proposals emphasizing scalability, modularity, and operational velocity.',
      providerId: 'ollama-local',
      modelId: 'llama3.2:latest',
      temperature: 0.7,
      avatarColor: '#3b82f6',
    },
    {
      id: `ag-skep-${Date.now()}`,
      name: 'Agent Beta (Adversarial Critic)',
      role: 'Failure Mode & Security Auditor',
      stance: 'skeptic',
      systemPrompt: 'You dissect assumptions, identify attack vectors, race conditions, and hidden trade-offs.',
      providerId: 'lmstudio-local',
      modelId: 'deepseek-r1-distill-qwen-7b',
      temperature: 0.4,
      avatarColor: '#f97316',
    },
    {
      id: `ag-arbi-${Date.now()}`,
      name: 'Agent Gamma (Consensus Arbiter)',
      role: 'Dialectic Synthesizer & Arbiter',
      stance: 'arbiter',
      systemPrompt: 'You dispassionately score claims, identify valid concessions, and forge an unassailable synthesis.',
      providerId: 'local-simulated',
      modelId: 'synthesizer-arbiter-14b',
      temperature: 0.2,
      avatarColor: '#10b981',
    },
  ];

  const newWorkflow: Workflow = {
    id: `wf-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    title: payload.title,
    taskDescription: payload.taskDescription,
    protocol: payload.protocol || 'dialectic',
    status: 'pending',
    agents: payload.agents && payload.agents.length > 0 ? payload.agents : defaultAgents,
    rounds: [],
    maxRounds: payload.maxRounds || 3,
    consensusThreshold: payload.consensusThreshold || 80,
    currentRound: 1,
    logs: [
      {
        id: `log-${Date.now()}`,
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
  workflow.status = 'cancelled';
  res.json({ status: 'cancelled', workflowId: workflow.id });
});

app.delete('/api/v1/workflows/:id', (req: Request, res: Response) => {
  const index = state.workflows.findIndex((w) => w.id === req.params.id);
  if (index === -1) {
    res.status(404).json({ error: 'Workflow not found' });
    return;
  }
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

  req.on('close', () => {
    const subs = sseSubscribers.get(id);
    if (subs) {
      subs.delete(res);
      if (subs.size === 0) sseSubscribers.delete(id);
    }
  });
});

}
