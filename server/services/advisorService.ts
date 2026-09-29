import { state } from '../state.ts';
import { config } from '../config.ts';
import { PROTOCOLS } from '../engine/protocols.ts';
import type {
  AdvisorSession,
  AdvisorSuggestion,
  AgentConfig,
  SuggestionAction,
  Workflow,
  WorkflowTemplate,
  PublishedApi,
} from '../../src/types/index.ts';

/**
 * AdvisorService — the Kimi brain of NexusHub.
 *
 * Four capabilities: design advisory, run refinement, adversarial test
 * generation, publish review. Every call is grounded in the REAL current
 * fleet (providers/models/status), real protocols, and real run data.
 * Suggestions are structured, persisted, and only applied on explicit accept.
 */

const KIMI_TIMEOUT_MS = 150000;

export async function kimiChat(system: string, user: string): Promise<string> {
  if (!config.kimi.apiKey) throw new Error('KIMI_API_KEY not configured');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), KIMI_TIMEOUT_MS);
  try {
    const res = await fetch(`${config.kimi.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.kimi.apiKey}` },
      // Kimi coding endpoint rejects temperature != 1 — omit it.
      body: JSON.stringify({
        model: config.kimi.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Kimi returned ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    return data?.choices?.[0]?.message?.content || '';
  } finally {
    clearTimeout(timeout);
  }
}

export function extractJson(text: string): any {
  const match = text.match(/```(?:json)?\s*([\s\S]*?)```/) || [null, text];
  const candidate = (match[1] || text).match(/\{[\s\S]*\}|\[[\s\S]*\]/);
  if (!candidate) throw new Error('No JSON found in Kimi response');
  return JSON.parse(candidate[0]);
}

/** Real fleet snapshot for grounding prompts — no stale assumptions. */
function fleetContext(): string {
  const lines = state.providers
    .filter((p) => p.enabled && p.type !== 'simulation')
    .map((p) => {
      const models = p.availableModels.join(', ') || '(none discovered)';
      return `- provider "${p.id}" (${p.name}), type ${p.type}, status ${p.status}, latency ${p.latencyMs ?? '?'}ms, models: ${models}`;
    });
  return `AVAILABLE FLEET (live):\n${lines.join('\n')}`;
}

function protocolContext(): string {
  return `AVAILABLE PROTOCOLS:\n${Object.entries(PROTOCOLS)
    .map(([k, d]) => `- ${k}: ${d.description}`)
    .join('\n')}`;
}

const JSON_INSTRUCTION =
  'Output ONLY valid JSON (no markdown fences, no commentary). Use null for unknown values.';

// ---------------------------------------------------------------
// Session lifecycle
// ---------------------------------------------------------------

function newSession(kind: AdvisorSession['kind'], prompt: string, subjectId?: string): AdvisorSession {
  const session: AdvisorSession = {
    id: `adv-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    kind,
    subjectId,
    status: 'running',
    prompt,
    suggestions: [],
    createdAt: new Date().toISOString(),
  };
  state.advisorSessions.unshift(session);
  return session;
}

function finishSession(session: AdvisorSession, raw: string, suggestions: AdvisorSuggestion[]): void {
  session.rawResponse = raw;
  session.suggestions = suggestions;
  session.status = 'completed';
  session.completedAt = new Date().toISOString();
  session.modelUsed = config.kimi.model;
}

function failSession(session: AdvisorSession, err: any): void {
  session.status = 'failed';
  session.error = err.message;
  session.completedAt = new Date().toISOString();
}

let seq = 0;
const sid = () => `sug-${Date.now()}-${seq++}`;

// Engine expects consensusThreshold as an integer percent (0-100); LLMs
// sometimes answer with a 0-1 fraction. Normalize both, default 80.
function normalizeThreshold(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 80;
  const pct = v <= 1 ? v * 100 : v;
  return Math.min(100, Math.max(5, Math.round(pct)));
}

// ---------------------------------------------------------------
// 1. Design advisory: goal → workflow draft
// ---------------------------------------------------------------

export async function runDesignAdvisory(goal: string): Promise<AdvisorSession> {
  const session = newSession('design', goal);
  try {
    const system = `You are the NexusHub workflow architect. Design a multi-agent debate workflow for the user's goal.
${JSON_INSTRUCTION}
Schema: { "title": string, "protocol": "dialectic"|"red_teaming"|"task_decomposition"|"delphi", "maxRounds": number, "consensusThreshold": number, "rationale": string, "agents": [{ "name": string, "role": string, "stance": "contributor"|"proponent"|"skeptic"|"arbiter"|"empiricist"|"safety_auditor", "systemPrompt": string, "providerId": string, "modelId": string, "temperature": number }] }
Rules: only use providerIds and modelIds from the fleet list below; stance must ALWAYS be "contributor" (owner policy: all agents are neutral contributor-debaters until the owner explicitly assigns roles — propose descriptive labels in "role" only); 2-5 agents; temperatures 0.2-0.8; consensusThreshold must be an integer percent in the 0-100 range (e.g. 80), never a fraction.`;
    const user = `${fleetContext()}\n\n${protocolContext()}\n\nUSER GOAL: ${goal}`;
    const raw = await kimiChat(system, user);
    const parsed = extractJson(raw);

    const agents = (parsed.agents || []).map((a: any, i: number) => ({
      id: `ag-adv-${Date.now()}-${i}`,
      name: String(a.name || `Agent ${i + 1}`),
      role: String(a.role || 'Contributor-Debater'),
      stance: 'contributor' as const, // owner-locked: no assigned roles until explicitly set
      systemPrompt: String(a.systemPrompt || ''),
      providerId: String(a.providerId || ''),
      modelId: String(a.modelId || ''),
      temperature: typeof a.temperature === 'number' ? a.temperature : 0.5,
      avatarColor: ['#3b82f6', '#f97316', '#10b981', '#a855f7', '#f43f5e'][i % 5],
    }));

    const suggestion: AdvisorSuggestion = {
      id: sid(),
      title: parsed.title || 'Advisory workflow draft',
      rationale: String(parsed.rationale || ''),
      status: 'pending',
      action: {
        type: 'create_workflow_draft',
        draft: {
          title: parsed.title || goal.slice(0, 80),
          taskDescription: goal,
          protocol: parsed.protocol || 'dialectic',
          agents,
          maxRounds: parsed.maxRounds || 3,
          consensusThreshold: normalizeThreshold(parsed.consensusThreshold),
        },
      },
    };
    finishSession(session, raw, [suggestion]);
  } catch (err) {
    failSession(session, err);
  }
  return session;
}

// ---------------------------------------------------------------
// 2. Refinement: analyze a completed run → diff-style suggestions
// ---------------------------------------------------------------

export async function runRefinement(workflowId: string): Promise<AdvisorSession> {
  const workflow = state.workflows.find((w) => w.id === workflowId);
  const session = newSession('refine', `Refine workflow ${workflowId}`, workflowId);
  if (!workflow) {
    failSession(session, new Error('Workflow not found'));
    return session;
  }
  try {
    const transcript = workflow.rounds
      .flatMap((r) => r.turns.map((t) => `[R${r.roundNumber} ${t.agentName}]: ${t.content.slice(0, 500)}`))
      .join('\n')
      .slice(-7000);
    const scores = workflow.rounds.map((r) => `R${r.roundNumber}: ${r.roundConsensusScore}% (${r.scoringSource ?? 'n/a'})`).join(', ');
    const agentsDesc = workflow.agents
      .map((a) => `{ id: "${a.id}", name: "${a.name}", role: "${a.role}", stance: "${a.stance}", model: "${a.modelId}", provider: "${a.providerId}", temp: ${a.temperature} }`)
      .join('\n');

    const system = `You are the NexusHub workflow optimizer. Analyze a completed debate run and suggest concrete improvements.
${JSON_INSTRUCTION}
Schema: { "suggestions": [{ "title": string, "rationale": string, "action": one of:
  { "type": "update_agent", "agentId": string, "changes": { "systemPrompt"?: string, "temperature"?: number, "modelId"?: string, "providerId"?: string, "stance"?: string } },
  { "type": "add_agent", "agent": { "name": string, "role": string, "stance": string, "systemPrompt": string, "providerId": string, "modelId": string, "temperature": number } },
  { "type": "remove_agent", "agentId": string },
  { "type": "update_workflow_settings", "changes": { "maxRounds"?: number, "consensusThreshold"?: number, "protocol"?: string } } }] }
Rules: base every suggestion on evidence in the transcript/scores; only use providerIds/modelIds from the fleet; 1-5 suggestions, highest impact first.`;
    const user = `${fleetContext()}\n\nWORKFLOW: "${workflow.title}" (protocol ${workflow.protocol}, threshold ${workflow.consensusThreshold}%, maxRounds ${workflow.maxRounds})\nStatus: ${workflow.status}, final score: ${workflow.consensusReport?.finalScore ?? 'n/a'}%\nRound scores: ${scores}\n\nAGENTS:\n${agentsDesc}\n\nTRANSCRIPT (truncated):\n${transcript}`;
    const raw = await kimiChat(system, user);
    const parsed = extractJson(raw);

    const suggestions: AdvisorSuggestion[] = (parsed.suggestions || []).slice(0, 5).map((s: any) => ({
      id: sid(),
      title: String(s.title || 'Suggestion'),
      rationale: String(s.rationale || ''),
      status: 'pending' as const,
      action: normalizeAction(s.action),
    })).filter((s: { action: SuggestionAction | null }) => s.action !== null) as AdvisorSuggestion[];

    finishSession(session, raw, suggestions);
  } catch (err) {
    failSession(session, err);
  }
  return session;
}

// ---------------------------------------------------------------
// 2b. Template evolution: accumulated run stats → improved next version
// ---------------------------------------------------------------

export async function runTemplateRefinement(templateId: string): Promise<AdvisorSession> {
  const template = state.templates.find((t) => t.id === templateId);
  const session = newSession('refine', `Refine template ${templateId}`, templateId);
  if (!template) {
    failSession(session, new Error('Template not found'));
    return session;
  }
  try {
    const stats = template.stats ?? { usageCount: 0, successCount: 0, avgConsensusScore: 0, avgRounds: 0 };
    const recentRuns = state.workflows
      .filter((w) => w.templateId === templateId && w.status === 'completed')
      .slice(0, 5)
      .map((w) => ({
        title: w.title,
        score: w.consensusReport?.finalScore ?? null,
        rounds: w.currentRound,
        achieved: w.consensusReport?.achieved ?? false,
        clarifications: (w.clarifications || []).length,
        dissents: w.consensusReport?.unresolvedDissents ?? [],
      }));

    const system = `You are the NexusHub template optimizer. A workflow template has accumulated real run outcomes. Propose the NEXT VERSION that reaches consensus in fewer rounds and/or at a higher score.
${JSON_INSTRUCTION}
Schema: { "suggestions": [{ "title": string, "rationale": string, "action": { "type": "create_template", "template": { "title": string, "description": string, "category": string, "protocol": "dialectic"|"red_teaming"|"task_decomposition"|"delphi", "defaultRounds": number, "consensusThreshold": number, "agents": [{ "name": string, "role": string, "stance": "contributor", "systemPrompt": string, "providerId": string, "modelId": string, "temperature": number }] } } }] }
Rules: ground every change in the stats/runs below (e.g. convergence stalls → sharpen prompts or adjust threshold; early consensus → fewer rounds). Keep the same fleet providers/models unless a swap is clearly justified by the evidence. stance must be "contributor". Preserve humanInLoop behavior — do not remove clarification affordances. Exactly 1 suggestion.`;
    const user = `${fleetContext()}\n\nTEMPLATE: "${template.title}" v${template.version ?? 1} (protocol ${template.protocol}, threshold ${template.consensusThreshold}%, defaultRounds ${template.defaultRounds}, humanInLoop ${template.humanInLoop === true})
LIFETIME STATS: ${stats.usageCount} runs, ${stats.successCount} reached consensus, avg score ${stats.avgConsensusScore}%, avg rounds ${stats.avgRounds}
CURRENT AGENTS:
${template.agents.map((a) => `- ${a.name} (${a.providerId}/${a.modelId}, temp ${a.temperature}): ${a.role}`).join('\n')}
RECENT RUNS:
${recentRuns.length > 0 ? JSON.stringify(recentRuns, null, 1) : '(no completed runs yet — propose conservative hardening only)'}`;

    const raw = await kimiChat(system, user);
    const parsed = extractJson(raw);

    const suggestions: AdvisorSuggestion[] = (parsed.suggestions || []).slice(0, 1).map((s: any) => {
      const t = s.action?.template;
      if (!t || s.action?.type !== 'create_template') return null;
      return {
        id: sid(),
        title: String(s.title || `v${(template.version ?? 1) + 1} proposal`),
        rationale: String(s.rationale || ''),
        status: 'pending' as const,
        action: {
          type: 'create_template',
          template: {
            ...t,
            title: String(t.title || `${template.title} v${(template.version ?? 1) + 1}`),
            humanInLoop: template.humanInLoop === true,
            maxClarifications: template.maxClarifications ?? 2,
          },
        } as SuggestionAction,
      };
    }).filter(Boolean) as AdvisorSuggestion[];

    finishSession(session, raw, suggestions);
  } catch (err) {
    failSession(session, err);
  }
  return session;
}

function normalizeAction(raw: any): SuggestionAction | null {
  if (!raw?.type) return null;
  switch (raw.type) {
    case 'update_agent':
      return { type: 'update_agent', agentId: String(raw.agentId || ''), changes: raw.changes || {} };
    case 'add_agent':
      return {
        type: 'add_agent',
        agent: {
          id: `ag-adv-${Date.now()}`,
          name: String(raw.agent?.name || 'Advisor Agent'),
          role: String(raw.agent?.role || 'Contributor-Debater'),
          stance: 'contributor' as const, // owner-locked until roles are explicitly assigned
          systemPrompt: String(raw.agent?.systemPrompt || ''),
          providerId: String(raw.agent?.providerId || ''),
          modelId: String(raw.agent?.modelId || ''),
          temperature: typeof raw.agent?.temperature === 'number' ? raw.agent.temperature : 0.5,
          avatarColor: '#a855f7',
        },
      };
    case 'remove_agent':
      return { type: 'remove_agent', agentId: String(raw.agentId || '') };
    case 'update_workflow_settings': {
      const changes = { ...(raw.changes || {}) };
      if ('consensusThreshold' in changes) {
        changes.consensusThreshold = normalizeThreshold(changes.consensusThreshold);
      }
      return { type: 'update_workflow_settings', changes };
    }
    default:
      return null;
  }
}

// ---------------------------------------------------------------
// 3. Test generation: adversarial test tasks for a workflow/template
// ---------------------------------------------------------------

export async function runTestGeneration(subjectId: string, count = 3): Promise<AdvisorSession> {
  const workflow = state.workflows.find((w) => w.id === subjectId);
  const template = state.templates.find((t) => t.id === subjectId);
  const subjectName = workflow?.title || template?.title || subjectId;
  const subjectDesc = workflow?.taskDescription || template?.description || '';
  const session = newSession('testgen', `Generate tests for ${subjectName}`, subjectId);
  try {
    const system = `You are the NexusHub adversarial test designer. Generate test tasks that stress a multi-agent debate workflow.
${JSON_INSTRUCTION}
Schema: { "cases": [{ "title": string, "taskDescription": string, "passCriteria": string }] }
Rules: ${count} cases; cover: (1) a topic prone to superficial agreement, (2) a genuinely contested trade-off, (3) an edge case with hidden coupling. Each passCriteria must be objectively checkable from the workflow's consensus report (e.g. "consensus below 60% indicates the panel correctly refuses to rubber-stamp").`;
    const user = `${fleetContext()}\n\nSUBJECT: "${subjectName}"\nDescription: ${subjectDesc}\nProtocol: ${workflow?.protocol || template?.protocol || 'dialectic'}`;
    const raw = await kimiChat(system, user);
    const parsed = extractJson(raw);

    const suggestion: AdvisorSuggestion = {
      id: sid(),
      title: `${(parsed.cases || []).length} adversarial test cases for "${subjectName}"`,
      rationale: 'Accepting creates dry-run workflows for each case so you can validate panel behavior cheaply before real runs.',
      status: 'pending',
      action: { type: 'test_cases', cases: parsed.cases || [] },
    };
    finishSession(session, raw, [suggestion]);
  } catch (err) {
    failSession(session, err);
  }
  return session;
}

// ---------------------------------------------------------------
// 4. Publish review: lint an API contract + generate docs
// ---------------------------------------------------------------

export async function runPublishReview(apiId: string): Promise<AdvisorSession> {
  const api = state.publishedApis.find((a) => a.id === apiId);
  const session = newSession('publish_review', `Review API ${apiId}`, apiId);
  if (!api) {
    failSession(session, new Error('Published API not found'));
    return session;
  }
  try {
    const template = state.templates.find((t) => t.id === api.workflowTemplateId);
    const system = `You are the NexusHub API publisher's reviewer. Review a workflow-backed API contract before publication.
${JSON_INSTRUCTION}
Schema: { "verdict": "ready"|"needs_work", "notes": string[] (concrete findings), "openApiSnippet": string (a valid OpenAPI 3.1 path object YAML for POST /v1/run/{slug}), "examplePayload": object, "clientSnippet": string (curl) }
Rules: check auth fit, rate limit sanity, concurrency, naming, description quality, webhook hygiene; notes must be specific and actionable.`;
    const user = `API: name="${api.name}" slug="${api.slug}" version=${api.version} status=${api.status}\nauth=${api.authType} rateLimit=${api.rateLimitPerMinute}/min concurrency=${api.concurrencyLimit}\ndescription: ${api.description}\nBacking template: ${template?.title ?? 'unknown'} (protocol ${template?.protocol ?? '?'}, ${template?.agents?.length ?? '?'} agents)\nStats so far: ${api.totalRequests} requests, avg latency ${api.avgLatencyMs}ms`;
    const raw = await kimiChat(system, user);
    const parsed = extractJson(raw);

    const notes: string[] = [`Verdict: ${parsed.verdict || 'needs_work'}`, ...(parsed.notes || []).map(String)];
    if (parsed.clientSnippet) notes.push(`Client example: ${parsed.clientSnippet}`);

    const suggestion: AdvisorSuggestion = {
      id: sid(),
      title: `Publish review for "${api.name}" — ${parsed.verdict || 'needs_work'}`,
      rationale: 'Review findings; accepting attaches the review notes and OpenAPI snippet to the API record.',
      status: 'pending',
      action: {
        type: 'publish_notes',
        notes,
        openApiSnippet: typeof parsed.openApiSnippet === 'string' ? parsed.openApiSnippet : undefined,
      },
    };
    finishSession(session, raw, [suggestion]);
  } catch (err) {
    failSession(session, err);
  }
  return session;
}

// ---------------------------------------------------------------
// Suggestion application (explicit human accept only)
// ---------------------------------------------------------------

export function applySuggestion(
  session: AdvisorSession,
  suggestion: AdvisorSuggestion
): { applied: string } {
  const action = suggestion.action;
  switch (action.type) {
    case 'create_workflow_draft': {
      const wf = {
        id: `wf-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        title: action.draft.title,
        taskDescription: action.draft.taskDescription,
        protocol: action.draft.protocol,
        status: 'pending',
        agents: action.draft.agents,
        rounds: [],
        maxRounds: action.draft.maxRounds || 3,
        consensusThreshold: action.draft.consensusThreshold || 80,
        currentRound: 1,
        logs: [{ id: `log-${Date.now()}`, timestamp: new Date().toISOString(), level: 'info', source: 'Advisor', message: `Created from advisory session ${session.id}` }],
        pairwiseAgreements: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        dryRun: action.draft.dryRun === true,
      } as Workflow;
      state.workflows.unshift(wf);
      return { applied: `workflow ${wf.id} created` };
    }
    case 'update_agent': {
      const wf = state.workflows.find((w) => w.id === session.subjectId);
      const agent = wf?.agents.find((a) => a.id === action.agentId);
      if (!agent) throw new Error(`Agent ${action.agentId} not found in subject workflow`);
      Object.assign(agent, action.changes);
      return { applied: `agent ${action.agentId} updated` };
    }
    case 'add_agent': {
      const wf = state.workflows.find((w) => w.id === session.subjectId);
      if (!wf) throw new Error('Subject workflow not found');
      wf.agents.push(action.agent);
      return { applied: `agent ${action.agent.id} added` };
    }
    case 'remove_agent': {
      const wf = state.workflows.find((w) => w.id === session.subjectId);
      if (!wf) throw new Error('Subject workflow not found');
      wf.agents = wf.agents.filter((a) => a.id !== action.agentId);
      return { applied: `agent ${action.agentId} removed` };
    }
    case 'update_workflow_settings': {
      const wf = state.workflows.find((w) => w.id === session.subjectId);
      if (!wf) throw new Error('Subject workflow not found');
      Object.assign(wf, action.changes);
      wf.updatedAt = new Date().toISOString();
      return { applied: `workflow settings updated` };
    }
    case 'test_cases': {
      const source = state.workflows.find((w) => w.id === session.subjectId);
      const template = state.templates.find((t) => t.id === session.subjectId);
      const agents = source?.agents ?? template?.agents ?? [];
      const protocol = source?.protocol ?? template?.protocol ?? 'dialectic';
      let created = 0;
      for (const c of action.cases) {
        state.workflows.unshift({
          id: `wf-test-${Date.now()}-${created}`,
          title: `[TEST] ${c.title}`,
          taskDescription: `${c.taskDescription}\n\nPass criteria: ${c.passCriteria}`,
          protocol,
          status: 'pending',
          agents: agents.map((a) => ({ ...a })),
          rounds: [],
          maxRounds: source?.maxRounds ?? template?.defaultRounds ?? 2,
          consensusThreshold: source?.consensusThreshold ?? template?.consensusThreshold ?? 80,
          currentRound: 1,
          logs: [{ id: `log-${Date.now()}-${created}`, timestamp: new Date().toISOString(), level: 'info', source: 'Advisor', message: 'Adversarial test case (dry-run)' }],
          pairwiseAgreements: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          templateId: template?.id,
          dryRun: true,
        } as Workflow);
        created++;
      }
      return { applied: `${created} dry-run test workflows created` };
    }
    case 'publish_notes': {
      const api = state.publishedApis.find((a) => a.id === session.subjectId);
      if (!api) throw new Error('Subject API not found');
      (api as any).reviewNotes = action.notes;
      if (action.openApiSnippet) (api as any).openApiSnippet = action.openApiSnippet;
      return { applied: `review attached to API ${api.slug}` };
    }
    case 'create_template': {
      const t = action.template;
      if (!t.title) throw new Error('create_template requires a title');
      const agents: AgentConfig[] = (t.agents || []).map((a: any, i: number) => ({
        id: a.id || `ag-tpl-${Date.now()}-${i}`,
        name: String(a.name || `Agent ${i + 1}`),
        role: String(a.role || 'Contributor-Debater'),
        stance: 'contributor' as const, // owner-locked: contributors/debaters until roles assigned
        systemPrompt: String(a.systemPrompt || ''),
        providerId: String(a.providerId || 'simulation-dryrun'),
        modelId: String(a.modelId || ''),
        temperature: typeof a.temperature === 'number' ? a.temperature : 0.5,
        avatarColor: a.avatarColor || a.color || '#22d3ee',
      }));
      const template: WorkflowTemplate = {
        id: `template-adv-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        title: String(t.title),
        category: t.category || 'custom',
        description: String(t.description || t.title),
        detailedOverview: String(t.detailedOverview || t.description || t.title),
        protocol: t.protocol || 'dialectic',
        defaultRounds: typeof t.defaultRounds === 'number' ? t.defaultRounds : 3,
        consensusThreshold: normalizeThreshold(t.consensusThreshold),
        agents,
        nodes: t.nodes || [],
        edges: t.edges || [],
        exampleFlow: t.exampleFlow || {
          title: String(t.title),
          sampleScenario: String(t.description || ''),
          sampleSteps: [],
        },
        tags: t.tags || ['Advisor', 'Custom'],
        createdAt: new Date().toISOString(),
        isBuiltIn: false,
        version: 1,
        stats: { usageCount: 0, successCount: 0, avgConsensusScore: 0, avgRounds: 0 },
      };
      state.templates.unshift(template);
      return { applied: `template ${template.id} created` };
    }
    default:
      throw new Error('Unknown suggestion action');
  }
}
