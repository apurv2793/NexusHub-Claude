import { GoogleGenAI } from '@google/genai';
import type { AgentConfig, Workflow } from '../../shared/types.ts';
import { state } from '../state.ts';
import { config } from '../config.ts';
import { keyFor, openAiBaseUrl } from '../services/providerService.ts';
import { assertUnderCap, recordCloudUsage } from '../cloudSpend.ts';
import { kimiComplete } from '../services/kimiCli.ts';
import { chatmlPrompt, localBrain, stripThinking } from '../services/brain.ts';
import { uid } from '../util.ts';
import { assertLocalOnly, assertModelAllowed, isCloudProvider, modelRegistry, resolveDeployment, withMode } from '../modelRegistry.ts';

const DEFAULT_TIMEOUT_MS = 120000;
/**
 * N12: cap one debate turn, so a runaway model cannot generate for ever. LM Studio keeps its 2048.
 * The cap counts reasoning tokens too: Ornith's past debate turns needed up to 7,740 (median 2,107), and
 * 4,096 left it with no answer at all (4 debates failed, 2026-10-10). 16,384 = twice its longest turn.
 */
export const OLLAMA_TURN_MAX_TOKENS = 16384;

/** NH-9: the registry's per-model cap when set (tag suffix ignored), else the reasoning-sized default. */
export function turnMaxTokens(model: string): number {
  const base = model.toLowerCase().split(':')[0];
  const hit = Object.entries(modelRegistry().models).find(([id]) => id.toLowerCase() === model.toLowerCase() || id.toLowerCase().split(':')[0] === base);
  const cap = hit?.[1].turnMaxTokens;
  return typeof cap === 'number' && cap > 0 ? cap : OLLAMA_TURN_MAX_TOKENS;
}

async function fetchWithRetry(url: string, init: RequestInit, timeoutMs: number, maxRetries: number, outerSignal?: AbortSignal): Promise<globalThis.Response> {
  let lastErr: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (outerSignal?.aborted) throw new DOMException('Workflow cancelled', 'AbortError');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    // Cancel propagates into the in-flight HTTP call. AbortSignal.any needs
    // Node >= 20.3; on older runtimes fall back to a manual listener so the
    // workflow cancel is never silently dropped (found by Code Review Panel).
    let signal = controller.signal;
    if (outerSignal) {
      if (typeof AbortSignal.any === 'function') {
        signal = AbortSignal.any([controller.signal, outerSignal]);
      } else {
        if (outerSignal.aborted) controller.abort();
        else outerSignal.addEventListener('abort', () => controller.abort(), { once: true });
      }
    }
    try {
      const res = await fetch(url, { ...init, signal });
      clearTimeout(timeout);
      return res;
    } catch (err: any) {
      clearTimeout(timeout);
      lastErr = err;
      if (outerSignal?.aborted) throw err; // cancel is not retryable
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      }
    }
  }
  throw lastErr;
}

export interface TurnOptions {
  /** Delphi mode: peer turns are anonymized (stable pseudonyms per workflow). */
  anonymize?: boolean;
  /** Protocol-specific instruction appended to the system prompt. */
  promptModifier?: string;
  /** Workflow-level cancel signal — aborts the in-flight provider call. */
  signal?: AbortSignal;
  /** Protocol-provided context instead of peer turns ('' = none, undefined = default). */
  contextOverride?: string | null;
  /** Protocol-provided output rules replacing the default essay rules. */
  formatRules?: string;
  /** Whether the agent may raise QUESTIONS_FOR_OPERATOR this round. Default true. */
  allowQuestions?: boolean;
}

export async function executeAgentTurn(
  agent: AgentConfig,
  workflow: Workflow,
  currentRoundNumber: number,
  roundFocus: string,
  opts: TurnOptions = {}
): Promise<{ content: string; argumentNode: any; tokenCount: number; executionTimeMs: number; modelUsed: string; providerUsed: string; loadMs?: number }> {
  const startTime = Date.now();
  // Seats with a deployment key are resolved at run time (primary → logged fallback).
  let resolvedModel: string | undefined;
  let resolvedMode: string | undefined;
  let providerId = agent.providerId;
  if (agent.deployment) {
    const r = resolveDeployment(agent.deployment, state.providers, workflow.useCase);
    providerId = r.provider;
    resolvedModel = r.model;
    resolvedMode = r.modeTag;
    if (r.usedFallback) {
      workflow.logs.push({
        id: uid('log'),
        timestamp: new Date().toISOString(),
        level: 'warn',
        source: 'Deployment',
        message: `${agent.name}: ${r.reason} — fallback ${r.model} (${r.provider}) used for this turn.`,
      });
    }
  }
  let provider = state.providers.find((p) => p.id === providerId);
  if (!provider) {
    // Loud failure instead of silently falling back to an arbitrary provider.
    throw new Error(`Agent "${agent.name}" references unknown providerId "${agent.providerId}"`);
  }

  // Assemble contextual dialectic prompt (anonymized for Delphi protocols)
  const pseudonym = (agentId: string) => {
    const idx = workflow.agents.findIndex((a) => a.id === agentId);
    return `Participant ${String.fromCharCode(65 + (idx >= 0 ? idx : 0))}`;
  };
  // N13: show every agent's last two turns (two full rounds), not a fixed 6 — a 4-agent panel lost
  // half of the previous round. `workflow.contextTurns` overrides it per debate.
  // ponytail: a sliding window; summarise older rounds if long delphi runs still drift.
  const contextTurns = workflow.contextTurns ?? Math.max(6, workflow.agents.length * 2);
  const previousTurnsContext = workflow.rounds
    .flatMap((r) => r.turns)
    .slice(-contextTurns)
    .map((t) => opts.anonymize
      ? `[${pseudonym(t.agentId)}]: ${t.content}`
      : `[${t.agentRole} - ${t.agentName}]: ${t.content}`)
    .join('\n\n');

  const stanceLine = agent.stance === 'contributor'
    ? 'Stance: CONTRIBUTOR — neutral debater with no assigned advocacy; argue purely on merit.'
    : `Stance: ${agent.stance.toUpperCase()}.`;

  // HITL: previously answered operator clarifications become shared context.
  // Declined questions are listed separately with an explicit "don't re-ask"
  // (storing them as an answer made agents ask the same questions every round).
  const exchanges = (workflow.clarifications || []).filter((c) => c.answer);
  const declined = exchanges.filter((c) => c.declined);
  const answered = exchanges.filter((c) => !c.declined);
  const clarificationBlock =
    (answered.length > 0
      ? `\nOperator clarifications (authoritative — incorporate these into your reasoning):\n${answered
          .map((c) => `Q: ${c.questions.map((q) => q.question).join(' / ')}\nA: ${c.answer}`)
          .join('\n')}\n`
      : '') +
    (declined.length > 0
      ? `\nThe operator chose NOT to answer these questions. Do NOT ask them again — state the assumption you are making instead:\n${declined
          .flatMap((c) => c.questions.map((q) => `- ${q.question}`))
          .join('\n')}\n`
      : '');

  const hitlInstruction = workflow.humanInLoop && opts.allowQuestions !== false
    ? `\n5. If you genuinely lack information only the human operator can provide (scope, constraints, deadlines, environment facts), end your response with a "QUESTIONS_FOR_OPERATOR:" section — one question per line, each starting with "-". Ask only what materially changes your answer; omit the section entirely if you have nothing blocking.`
    : '';

  const systemInstructions = `You are ${agent.name}, acting as ${agent.role}.
${agent.systemPrompt ? `Agent Instructions: ${agent.systemPrompt}\n` : ''}${stanceLine}
Task Objective: ${workflow.taskDescription}
Current Round: ${currentRoundNumber} of ${workflow.maxRounds}
Round Focus: ${roundFocus}
${opts.promptModifier ? `Protocol Instruction: ${opts.promptModifier}` : ''}
${clarificationBlock}
${opts.formatRules ?? `Rules of Dialectic Reasoning:
1. Ground your arguments in precise domain mechanics, structural trade-offs, and empirical edge cases.
2. If previous agents raised valid objections, explicitly acknowledge them and either refute with counter-evidence or concede and synthesize.
3. Conclude with 2 to 3 concise, high-impact bulleted assertions.
4. Keep response under 280 words, dense, professional, and free of fluff.`}${hitlInstruction}`;

  const userPrompt = withMode(resolvedModel ?? '', resolvedMode, opts.contextOverride === ''
    ? `Give your independent proposal for: ${workflow.taskDescription}`
    : opts.contextOverride
    ? opts.contextOverride
    : previousTurnsContext.length > 0
    ? `Here are the latest arguments in this debate:\n${previousTurnsContext}\n\nDeliver your structured argument for Round ${currentRoundNumber}.`
    : `Open the structured debate with your initial thesis and core technical assertions.`);

  let responseText = '';
  let tokenCount = 350;
  let loadMs: number | undefined;

  const timeoutMs = agent.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = agent.maxRetries ?? 1;
  let modelId = resolvedModel || agent.modelId || provider.defaultModel;
  // Role locks (config/model-registry.json): e.g. MANAS T1 never takes debate turns.
  assertModelAllowed(modelId, 'nexushub.debate');

  // Local-only mode: a seat assigned to Kimi runs on the local brain model.
  // The turn records the model that actually answered, and the run log says so.
  if (config.localOnly && provider.type === 'kimi') {
    const brain = localBrain();
    workflow.logs.push({
      id: uid('log'),
      timestamp: new Date().toISOString(),
      level: 'info',
      source: 'LocalOnly',
      message: `Kimi is switched off: ${agent.name}'s turn runs on ${brain.model} (${brain.provider.name}).`,
    });
    provider = brain.provider;
    modelId = brain.model;
  }

  // W6 local-only rule: a seat on a manifold.* deployment never reaches a cloud provider (resolution already
  // skips cloud targets for it; this also stops a seat that names a cloud provider directly).
  assertLocalOnly(agent.deployment, provider);
  assertLocalOnly(workflow.useCase, provider);
  assertLocalOnly('nexushub.debate', provider);
  const cloud = isCloudProvider(provider);

  // Explicit dry-run: simulator provider OR workflow-level dryRun flag.
  const isDryRun = provider.type === 'simulation' || workflow.dryRun === true;

  try {
    if (isDryRun) {
      responseText = '[DRY-RUN] ' + generateSyntheticArgument(agent, workflow, currentRoundNumber);
      tokenCount = Math.round(responseText.length / 4);
    }
    // 1a. OLLAMA raw mode (Qwen, `promptFormat: chatml-raw`): the same path as every other Qwen call (brain.ts).
    //     Ollama's own Qwen tool-call reader can crash (HTTP 500 "EOF") on a reply containing <tool_call> (study 2, 15 Nov).
    else if (provider.type === 'ollama' && modelRegistry().models[modelId]?.promptFormat === 'chatml-raw') {
      const res = await fetchWithRetry(`${provider.baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: modelId,
          prompt: chatmlPrompt(systemInstructions, userPrompt),
          raw: true,
          stream: false,
          options: { temperature: agent.temperature, num_predict: turnMaxTokens(modelId) },
        }),
      }, timeoutMs, maxRetries, opts.signal);
      if (!res.ok) throw new Error(`Ollama returned status ${res.status}: ${(await res.text().catch(() => '')).slice(0, 300)}`);
      const data = await res.json();
      responseText = data?.response || '';
      // Raw mode returns the reasoning inline; a think block that never closed means the budget ran out mid-thought.
      if (/<think>/i.test(responseText) && !/<\/think>/i.test(responseText)) {
        throw new Error(`used its whole answer budget (${turnMaxTokens(modelId)} tokens) reasoning and gave no answer`);
      }
      tokenCount = data?.eval_count || Math.round(responseText.length / 4);
      if (typeof data?.load_duration === 'number') loadMs = Math.round(data.load_duration / 1e6);
    }
    // 1b. OLLAMA chat API (every other model)
    else if (provider.type === 'ollama') {
      const res = await fetchWithRetry(`${provider.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: modelId,
          messages: [
            { role: 'system', content: systemInstructions },
            { role: 'user', content: userPrompt },
          ],
          stream: false,
          options: { temperature: agent.temperature, num_predict: turnMaxTokens(modelId) },
        }),
      }, timeoutMs, maxRetries, opts.signal);
      if (!res.ok) throw new Error(`Ollama returned status ${res.status}: ${(await res.text().catch(() => '')).slice(0, 300)}`);
      const data = await res.json();
      responseText = data?.message?.content || '';
      if (!responseText && data?.message?.thinking) {
        throw new Error(`used its whole answer budget (${turnMaxTokens(modelId)} tokens) reasoning and gave no answer`);
      }
      tokenCount = data?.eval_count || Math.round(responseText.length / 4);
      // Time Ollama spent loading the model first; over ~1 s means it had to swap a model in.
      if (typeof data?.load_duration === 'number') loadMs = Math.round(data.load_duration / 1e6);
    }
    // 2. KIMI — via the local Kimi Code CLI (user's own login, no API key);
    //    cloud API fallback lives inside kimiComplete.
    else if (provider.type === 'kimi') {
      responseText = await kimiComplete(systemInstructions, userPrompt, {
        timeoutMs,
        signal: opts.signal,
      });
      // The CLI reports no token usage — estimate honestly from text length.
      tokenCount = Math.round(responseText.length / 4);
    }
    // 3. LM STUDIO / CUSTOM OPENAI (OpenAI-compatible chat completions)
    else if (provider.type === 'lmstudio' || provider.type === 'custom_openai') {
      if (cloud) assertUnderCap(provider);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const key = keyFor(provider);
      if (key) headers['Authorization'] = `Bearer ${key}`;

      const res = await fetchWithRetry(`${openAiBaseUrl(provider.baseUrl)}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: modelId,
          messages: [
            { role: 'system', content: systemInstructions },
            { role: 'user', content: userPrompt },
          ],
          max_tokens: 2048,
          temperature: agent.temperature,
        }),
      }, timeoutMs, maxRetries, opts.signal);
      const rawText = await res.text();
      if (!res.ok) throw new Error(`${provider.name} returned status ${res.status}: ${rawText.slice(0, 200)}`);
      let data: any;
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new Error(`${provider.name} returned non-JSON body: ${rawText.slice(0, 200)}`);
      }
      if (cloud) recordCloudUsage(provider.id, modelId, data?.usage);
      if (!Array.isArray(data?.choices) || data.choices.length === 0) {
        throw new Error(`${provider.name} returned no choices: ${rawText.slice(0, 300)}`);
      }
      const msg = data.choices[0].message;
      responseText = msg?.content || '';
      // Reasoning-model fallback (e.g. LM Studio laguna occasionally returns
      // content="" with the payload in reasoning_content or truncated mid-turn).
      if (!responseText && msg?.reasoning_content) responseText = msg.reasoning_content;
      if (!responseText) {
        const finish = data.choices[0].finish_reason;
        throw new Error(
          `empty completion (finish_reason=${finish ?? '?'}, usage=${JSON.stringify(data?.usage ?? null)})`,
        );
      }
      tokenCount = data?.usage?.completion_tokens || data?.usage?.total_tokens || Math.round(responseText.length / 4);
    }
    // 4. GEMINI Integration via SDK (legacy, optional)
    else if (provider.type === 'gemini' && (process.env.GEMINI_API_KEY || config.geminiApiKey)) {
      if (opts.signal?.aborted) throw new DOMException('Workflow cancelled', 'AbortError');
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || config.geminiApiKey });
      // The SDK exposes no per-call timeout; race it against the agent timeout
      // and the workflow cancel signal so a hung call can't block the executor.
      // NOTE (verified by Code Review Panel): the TURN is bounded at timeoutMs,
      // but the abandoned SDK request lives on until the SDK's own internal
      // timeout — bounded behaviour for the workflow, best-effort teardown for
      // the socket. Logged loudly so lingering calls are visible.
      const result = await new Promise<any>((resolve, reject) => {
        const timer = setTimeout(() => {
          console.warn(`[executor] Gemini call abandoned after ${timeoutMs}ms (SDK request may linger until its internal timeout)`);
          reject(new Error(`Gemini timed out after ${timeoutMs}ms`));
        }, timeoutMs);
        const onAbort = () => { clearTimeout(timer); reject(new DOMException('Workflow cancelled', 'AbortError')); };
        opts.signal?.addEventListener('abort', onAbort, { once: true });
        ai.models.generateContent({
          model: modelId || 'gemini-3.8-flash',
          contents: `${systemInstructions}\n\n${userPrompt}`,
        }).then(
          (r) => { clearTimeout(timer); opts.signal?.removeEventListener('abort', onAbort); resolve(r); },
          (e) => { clearTimeout(timer); opts.signal?.removeEventListener('abort', onAbort); reject(e); },
        );
      });
      responseText = result.text || '';
      tokenCount = Math.round(responseText.length / 4);
    } else {
      throw new Error(`Provider "${provider.name}" (${provider.type}) is not reachable or not configured`);
    }
  } catch (err: any) {
    // Honest failure: no silent synthetic content unless dry-run was explicit.
    throw new Error(`Agent "${agent.name}" turn failed via ${provider.name}: ${err.message}`);
  }

  // N1: reasoning models (qwen3, etc.) wrap their working in <think>…</think>; keep it out of the
  // transcript so it neither inflates later turns' context nor confuses the other agents.
  responseText = stripThinking(responseText);
  if (!responseText) {
    throw new Error(`Agent "${agent.name}" produced empty response via ${provider.name} (model: ${modelId})`);
  }

  const executionTimeMs = Date.now() - startTime;

  // Extract structured argument metadata from the response
  const argumentNode = parseArgumentStructure(responseText, agent, currentRoundNumber);

  return {
    content: responseText,
    argumentNode,
    tokenCount,
    executionTimeMs,
    modelUsed: modelId,
    providerUsed: provider.id,
    loadMs,
  };
}

export function parseArgumentStructure(text: string, agent: AgentConfig, roundNumber: number) {
  // Determine argument type based on agent stance and round
  let type: 'claim' | 'evidence' | 'rebuttal' | 'concession' | 'synthesis' = 'claim';
  if (agent.stance === 'arbiter') {
    type = 'synthesis';
  } else if (agent.stance === 'skeptic') {
    type = roundNumber > 1 && text.toLowerCase().includes('concede') ? 'concession' : 'rebuttal';
  } else if (roundNumber > 1) {
    type = text.toLowerCase().includes('concede') || text.toLowerCase().includes('accept') ? 'concession' : 'evidence';
  }

  // Extract bullet points or sentences as key assertions
  // Questions for the operator are not part of the argument.
  const argument = text.split(/QUESTIONS_FOR_OPERATOR\s*:/i)[0];
  const lines = argument.split('\n').map((l) => l.trim()).filter(Boolean);
  const bulletLines = lines.filter((l) => l.startsWith('-') || l.startsWith('*') || /^\d+\./.test(l));
  // Real bullets only ("- x", "* x", "1. x" — not "**Heading**"), markdown
  // stripped. No invented fallback sentences: an empty list is the honest answer.
  const keyAssertions = bulletLines
    .filter((l) => /^([-*]\s|\d+\.\s)/.test(l))
    .map((l) => l.replace(/^([-*]|\d+\.)\s+/, '').replace(/\*\*|__|`/g, '').trim())
    .filter((l) => l.length > 3)
    .slice(0, 3);

  const titleWords = (lines.find((l) => !/^QUESTIONS_FOR_OPERATOR/i.test(l)) ?? '').replace(/[#*_`]/g, '').replace(/^\s*-\s*/, '').trim().slice(0, 80) || `${agent.role} Analysis`;

  return {
    id: uid('arg'),
    type,
    title: titleWords.length > 10 ? titleWords : `${agent.name}: Dialectic Evaluation`,
    content: text.slice(0, 220) + (text.length > 220 ? '...' : ''),
    // Not scored — real per-turn quality comes from the Laya gate, never fabricated here.
    confidence: 0,
    keyAssertions,
  };
}

export function generateSyntheticArgument(agent: AgentConfig, workflow: Workflow, round: number, fallbackReason?: string): string {
  const task = workflow.taskDescription;
  if (agent.stance === 'proponent') {
    if (round === 1) {
      return `For "${workflow.title}", our primary objective requires modular decentralization. By decoupling the execution components, we eliminate critical single-thread bottlenecks and maximize throughput.

Key structural advantages:
- Autonomous fault isolation preventing cascading failures across subdomains.
- High horizontal scalability allowing specialized resources to scale independently.
- Minimized cognitive complexity per bounded context, accelerating release velocity.`;
    } else {
      return `Refining my position in response to the counter-arguments: While synchronous coupling introduces latency penalties, adopting a transactional outbox with event streaming resolves the consistency dilemma.

Key concessions and hardened assertions:
- Concede that multi-phase network round trips must be avoided on critical execution paths.
- Local ACID guarantees remain strictly isolated inside the transaction engine.
- Asynchronous reconciliation safely handles audit, logging, and downstream propagation.`;
    }
  } else if (agent.stance === 'skeptic') {
    if (round === 1) {
      return `Scrutinizing the proposal: The proposed architecture understates distributed failure modes and hidden operational overhead. Network partitioning and eventual consistency traps will degrade determinism under peak load.

Primary vulnerability vectors:
- IPC network serialization overhead adds non-trivial p99 tail latency.
- Unhandled edge cases in asynchronous state reconciliation risk data drift.
- Multi-service operational burden significantly increases debugging complexity for engineering teams.`;
    } else {
      return `Evaluating the proponent's revised architecture: The shift towards local transactional boundaries with an asynchronous CDC pipeline adequately addresses the p99 latency constraint.

Refined assessment:
- Acceptance granted under the condition that outbox processing is strictly non-blocking.
- Formal invariant checks must be enforced at the boundary interfaces.
- Verified telemetry shows the hybrid model satisfies both throughput and fault-isolation requirements.`;
    }
  } else if (agent.stance === 'arbiter') {
    return `Arbitration Analysis for Round ${round}: Both perspectives have converged upon the fundamental trade-off boundary. The debate has successfully filtered unviable extremes in favor of an optimized hybrid architecture.

Consensus Synthesis:
- Structural consensus certified: The system will implement localized transactional invariants for high-frequency operations.
- Operational decoupling verified: Downstream reporting and auxiliary tasks will leverage asynchronous event streams.
- Zero-drift guarantee established through deterministic partition sharding and automated reconciliation.`;
  }

  return `Empirical review of ${workflow.title}: Verified quantitative bounds and operational benchmarks confirm that the proposed hybrid solution satisfies all SLA requirements.`;
}
