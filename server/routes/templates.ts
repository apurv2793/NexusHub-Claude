import type { Express, Request, Response } from '../http.ts';
import { state } from '../state.ts';
import { runWorkflowExecution } from '../engine/orchestrator.ts';
import type { AgentConfig, WorkflowTemplate, WorkflowTemplateEdge, WorkflowTemplateNode } from '../../shared/types.ts';
import { pick, uid } from '../util.ts';
import { deployments } from '../modelRegistry.ts';
import { toTrash } from '../trash.ts';

/** Fields an operator may edit on a template. id, isBuiltIn, stats, and version lineage are server-owned. */
const TEMPLATE_EDITABLE = [
  'title', 'category', 'description', 'detailedOverview', 'protocol', 'defaultRounds',
  'consensusThreshold', 'agents', 'nodes', 'edges', 'exampleFlow', 'tags', 'serviceContract',
] as const satisfies readonly (keyof WorkflowTemplate)[];

/** A generated panel seat on the model the deployment map serves it with today (fallback: the named default). */
function seat(key: string, provider: string, model: string): { providerId: string; modelId: string; deployment: string } {
  const p = deployments()[key]?.primary;
  return { providerId: p?.provider ?? provider, modelId: p?.model ?? model, deployment: key };
}

export function registerTemplateRoutes(app: Express) {
// -------------------------------------------------------------
// Workflow Templates Library Endpoints
// -------------------------------------------------------------

// List all state.templates
app.get('/api/v1/templates', (req: Request, res: Response) => {
  res.json({ templates: state.templates });
});

// Get template by ID
app.get('/api/v1/templates/:id', (req: Request, res: Response) => {
  const template = state.templates.find((t) => t.id === req.params.id);
  if (!template) {
    res.status(404).json({ error: 'Template not found' });
    return;
  }
  res.json({ template });
});

// Create new custom template
app.post('/api/v1/templates', (req: Request, res: Response) => {
  const payload = req.body;
  if (!payload.title || !payload.description) {
    res.status(400).json({ error: 'title and description are required' });
    return;
  }

  const newTemplate: WorkflowTemplate = {
    id: uid('template-custom'),
    title: payload.title,
    category: payload.category || 'custom',
    description: payload.description,
    detailedOverview: payload.detailedOverview || payload.description,
    protocol: payload.protocol || 'dialectic',
    defaultRounds: payload.defaultRounds || 3,
    consensusThreshold: payload.consensusThreshold || 80,
    agents: payload.agents || [],
    nodes: payload.nodes || [],
    edges: payload.edges || [],
    exampleFlow: payload.exampleFlow || {
      title: payload.title,
      sampleScenario: payload.description,
      sampleSteps: [
        {
          stepNumber: 1,
          speaker: (payload.agents && payload.agents[0]?.name) || 'Lead Agent',
          role: 'Proponent',
          action: 'Initial Claim',
          previewContent: 'Formulates baseline proposition.',
          argumentType: 'claim',
        },
      ],
    },
    tags: payload.tags || ['Custom'],
    createdAt: new Date().toISOString(),
    isBuiltIn: false,
    humanInLoop: payload.humanInLoop === true,
    maxClarifications: payload.maxClarifications ?? 2,
    serviceContract: payload.serviceContract,
  };

  state.templates.unshift(newTemplate);
  res.status(201).json({ template: newTemplate });
});

// Update template
app.put('/api/v1/templates/:id', (req: Request, res: Response) => {
  const { id } = req.params;
  const index = state.templates.findIndex((t) => t.id === id);
  if (index === -1) {
    res.status(404).json({ error: 'Template not found' });
    return;
  }
  Object.assign(state.templates[index], pick<WorkflowTemplate>(req.body, TEMPLATE_EDITABLE));
  res.json({ template: state.templates[index] });
});

// Delete template
app.delete('/api/v1/templates/:id', (req: Request, res: Response) => {
  const { id } = req.params;
  const index = state.templates.findIndex((t) => t.id === id);
  if (index === -1) {
    res.status(404).json({ error: 'Template not found' });
    return;
  }
  if (state.templates[index].isBuiltIn) {
    res.status(403).json({ error: 'Built-in templates cannot be deleted' });
    return;
  }
  toTrash('template', id, state.templates[index]);
  state.templates.splice(index, 1);
  res.json({ success: true });
});

// Free-Text Understanding to Dialectic Workflow Template Synthesis.
// N9: rule-based (no model call). Seats come from the real deployment map (the fleet that exists today),
// and the preview describes each step instead of inventing an agreement figure.
app.post('/api/v1/templates/generate-from-prompt', async (req: Request, res: Response) => {
  const { prompt } = req.body;
  if (!prompt || typeof prompt !== 'string') {
    res.status(400).json({ error: 'Prompt string is required' });
    return;
  }

  const cleanPrompt = prompt.trim();
  const lowerPrompt = cleanPrompt.toLowerCase();

  // Determine category & protocol
  let category: 'dialectic_debate' | 'consensus_seeking' | 'brainstorming' | 'red_teaming' | 'custom' = 'custom';
  let protocol: 'dialectic' | 'red_teaming' | 'task_decomposition' | 'delphi' = 'dialectic';

  if (lowerPrompt.includes('security') || lowerPrompt.includes('attack') || lowerPrompt.includes('red team') || lowerPrompt.includes('jailbreak') || lowerPrompt.includes('vulnerability')) {
    category = 'red_teaming';
    protocol = 'red_teaming';
  } else if (lowerPrompt.includes('brainstorm') || lowerPrompt.includes('ideat') || lowerPrompt.includes('creative') || lowerPrompt.includes('feature')) {
    category = 'brainstorming';
    protocol = 'task_decomposition';
  } else if (lowerPrompt.includes('delphi') || lowerPrompt.includes('consensus') || lowerPrompt.includes('converge') || lowerPrompt.includes('multi-stakeholder')) {
    category = 'consensus_seeking';
    protocol = 'delphi';
  } else {
    category = 'dialectic_debate';
    protocol = 'dialectic';
  }

  // Derive synthesized title
  let title = cleanPrompt.length > 50 ? cleanPrompt.substring(0, 47) + '...' : cleanPrompt;
  if (!title.toLowerCase().startsWith('dialectic') && !title.toLowerCase().startsWith('consensus') && !title.toLowerCase().startsWith('architecture')) {
    title = `Orchestrated ${category === 'red_teaming' ? 'Red-Team Audit' : category === 'brainstorming' ? 'Ideation Protocol' : category === 'consensus_seeking' ? 'Delphi Consensus' : 'Dialectic Debate'}: ${title}`;
  }

  // Synthesize customized agents based on prompt themes
  const customAgents: AgentConfig[] = [
    {
      id: uid('ag-gen-1'),
      name: category === 'red_teaming' ? 'Adversarial Probe Specialist' : category === 'brainstorming' ? 'Divergent Concept Architect' : 'Domain Proposal Lead',
      role: category === 'red_teaming' ? 'Offensive Exploit Researcher' : category === 'brainstorming' ? 'Unconstrained Solutions Engineer' : 'Primary Solution Architect',
      stance: category === 'red_teaming' ? 'skeptic' : 'proponent',
      systemPrompt: `You are the lead domain specialist addressing: "${cleanPrompt}". Propose bold technical arguments grounded in architectural mechanics and concrete empirical premises.`,
      ...seat('seat.qwen-base', 'ollama-419c', 'qwen3.8:27b'),
      temperature: category === 'brainstorming' ? 0.85 : 0.6,
      avatarColor: '#3b82f6',
    },
    {
      id: uid('ag-gen-2'),
      name: category === 'red_teaming' ? 'Hardening & Defense Engineer' : category === 'brainstorming' ? 'Feasibility & Unit Economics Auditor' : 'Operational & Reliability Skeptic',
      role: category === 'red_teaming' ? 'Defensive Boundary Architect' : category === 'brainstorming' ? 'Pragmatic Constraint Auditor' : 'Failure Mode & Risk Analyst',
      stance: category === 'red_teaming' ? 'proponent' : 'skeptic',
      systemPrompt: `You examine proposals regarding "${cleanPrompt}" for latent failure modes, bottleneck races, security regressions, or operational complexity. Demand concessions.`,
      ...seat('seat.laguna', 'lmstudio-macbook', 'poolside/laguna-s-2.1'),
      temperature: 0.35,
      avatarColor: '#f97316',
    },
    {
      id: uid('ag-gen-3'),
      name: category === 'red_teaming' ? 'Compliance & Blast-Radius Judge' : 'Dialectic Consensus Arbiter',
      role: 'Consensus Arbiter & Protocol Synthesizer',
      stance: 'arbiter',
      systemPrompt: `You synthesize concessions and debate transcripts regarding "${cleanPrompt}" to forge an unassailable, actionable consensus decision.`,
      ...seat('seat.gemma', 'ollama-419c', 'gemma4:31b'),
      temperature: 0.2,
      avatarColor: '#10b981',
    },
  ];

  // Synthesize Archify-style diagrammatic nodes
  const customNodes: WorkflowTemplateNode[] = [
    {
      id: 'node-gen-1',
      name: customAgents[0].name,
      role: customAgents[0].role,
      stance: customAgents[0].stance,
      phase: 'Phase 1: Ingress & Thesis',
      inputDescription: `Task Objective: ${cleanPrompt.substring(0, 45)}`,
      outputDescription: 'Structured Proposals & Initial Hypotheses',
      preferredModel: customAgents[0].modelId,
      color: customAgents[0].avatarColor,
      coordinates: { x: 80, y: 150 },
    },
    {
      id: 'node-gen-2',
      name: customAgents[1].name,
      role: customAgents[1].role,
      stance: customAgents[1].stance,
      phase: 'Phase 2: Adversarial Audit',
      inputDescription: 'Proposal Hypotheses & Performance Assumptions',
      outputDescription: 'Failure Mode Vectors & Demanded Concessions',
      preferredModel: customAgents[1].modelId,
      color: customAgents[1].avatarColor,
      coordinates: { x: 420, y: 150 },
    },
    {
      id: 'node-gen-3',
      name: customAgents[2].name,
      role: customAgents[2].role,
      stance: customAgents[2].stance,
      phase: 'Phase 3: Binding Synthesis',
      inputDescription: 'Inter-Agent Concessions & Verified Invariants',
      outputDescription: 'Finalized Actionable Consensus Verdict',
      preferredModel: customAgents[2].modelId,
      color: customAgents[2].avatarColor,
      coordinates: { x: 760, y: 150 },
    },
  ];

  // Synthesize diagrammatic connection edges
  const customEdges: WorkflowTemplateEdge[] = [
    {
      id: 'edge-gen-1',
      fromNodeId: 'node-gen-1',
      toNodeId: 'node-gen-2',
      label: 'Delivers Core Assertions',
      type: 'thesis',
    },
    {
      id: 'edge-gen-2',
      fromNodeId: 'node-gen-2',
      toNodeId: 'node-gen-1',
      label: 'Stress-Tests & Requests Revisions',
      type: 'critique',
    },
    {
      id: 'edge-gen-3',
      fromNodeId: 'node-gen-1',
      toNodeId: 'node-gen-3',
      label: 'Submits Reconciled Premises',
      type: 'concession',
    },
    {
      id: 'edge-gen-4',
      fromNodeId: 'node-gen-2',
      toNodeId: 'node-gen-3',
      label: 'Audits Residual Risk Limits',
      type: 'handoff',
    },
    {
      id: 'edge-gen-5',
      fromNodeId: 'node-gen-3',
      toNodeId: 'node-gen-1',
      label: 'Binding Consensus Ratification',
      type: 'synthesis',
    },
  ];

  // Synthesize customized applied example flow tailored to the prompt
  const customExampleFlow = {
    title: `Applied Demonstration: ${title}`,
    sampleScenario: `Concrete agent dialectic simulation executing on: "${cleanPrompt}"`,
    sampleSteps: [
      {
        stepNumber: 1,
        speaker: `${customAgents[0].name} (${customAgents[0].role})`,
        role: customAgents[0].stance,
        action: 'Formulates Initial Core Proposal',
        previewContent: `Formulates structured proposal for "${cleanPrompt}". Recommends modular execution with high-throughput local inference and deterministic error boundaries.`,
        argumentType: 'claim' as const,
      },
      {
        stepNumber: 2,
        speaker: `${customAgents[1].name} (${customAgents[1].role})`,
        role: customAgents[1].stance,
        action: 'Applies Adversarial Stress-Test',
        previewContent: `Counters with structural trade-offs: Identifies latency bottlenecks, edge-case failure states, and dependency risks under unexpected load bursts.`,
        argumentType: 'rebuttal' as const,
      },
      {
        stepNumber: 3,
        speaker: `${customAgents[2].name} (${customAgents[2].role})`,
        role: customAgents[2].stance,
        action: 'Synthesizes Reconciled Consensus',
        previewContent: `Reconciles the positions into one answer. How much the panel agrees is measured when the debate runs, not predicted here.`,
        argumentType: 'synthesis' as const,
      },
    ],
  };

  const synthesizedTemplate: WorkflowTemplate = {
    id: uid('template-gen'),
    title,
    category,
    description: `Synthesized multi-agent architecture derived from: "${cleanPrompt}". Structures collaborative reasoning with ${customAgents.length} specialized local agents.`,
    detailedOverview: `Automated dialectic template generated from user brief. Coordinates ${customAgents[0].name}, ${customAgents[1].name}, and ${customAgents[2].name} through an iterative convergence loop.`,
    protocol,
    defaultRounds: 3,
    consensusThreshold: 80,
    agents: customAgents,
    nodes: customNodes,
    edges: customEdges,
    exampleFlow: customExampleFlow,
    tags: [category.replace('_', ' ').toUpperCase(), 'AI Synthesized', 'Custom Template'],
    createdAt: new Date().toISOString(),
    isBuiltIn: false,
  };

  state.templates.unshift(synthesizedTemplate);
  res.status(201).json({ template: synthesizedTemplate });
});


// Instantiate a workflow from a template (records lineage for the feedback loop)
app.post('/api/v1/templates/:id/instantiate', (req: Request, res: Response) => {
  const template = state.templates.find((x) => x.id === req.params.id);
  if (!template) {
    res.status(404).json({ error: 'Template not found' });
    return;
  }
  const { title, taskDescription, autoStart, dryRun } = req.body || {};
  const workflow = {
    id: uid('wf'),
    title: title || `${template.title} (run)`,
    taskDescription: taskDescription || template.exampleFlow?.sampleScenario || template.description,
    protocol: template.protocol,
    status: 'pending',
    agents: template.agents.map((a) => ({ ...a, id: uid(a.id) })),
    rounds: [],
    maxRounds: template.defaultRounds,
    consensusThreshold: template.consensusThreshold,
    currentRound: 1,
    logs: [{ id: uid('log'), timestamp: new Date().toISOString(), level: 'info', source: 'API', message: `Instantiated from template "${template.title}" v${template.version ?? 1}` }],
    pairwiseAgreements: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    templateId: template.id,
    dryRun: dryRun === true,
    humanInLoop: template.humanInLoop === true,
    maxClarifications: template.maxClarifications ?? 2,
    clarifications: [],
  } as any;
  state.workflows.unshift(workflow);
  if (autoStart) {
    workflow.status = 'running';
    runWorkflowExecution(workflow.id);
  }
  res.status(201).json({ workflow });
});

}
