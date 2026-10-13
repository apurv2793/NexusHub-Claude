import type { AgentConfig, ArgumentTurn, ClarificationExchange, ConsensusReport, PairwiseAgreement, Workflow } from '../../shared/types.ts';
import { state } from '../state.ts';
import { broadcastWorkflowEvent } from './sse.ts';
import { executeAgentTurn } from './executor.ts';
import { getProtocolDriver } from './protocols.ts';
import { unconfirmedPoints } from './converge.ts';
import {
  scoreRoundConsensus,
  scorePairwiseAgreement,
  gateTurnQuality,
  needsIntervention,
} from '../services/layaReferee.ts';
import { brainComplete, brainLabel } from '../services/brain.ts';
import { config } from '../config.ts';
import { recordWorkflowOutcome } from '../services/templateService.ts';
import { uid } from '../util.ts';
import { assertWebhookTarget } from '../net.ts';

// -------------------------------------------------------------
// Workflow Execution Orchestrator (v2)
// Protocol-driven rounds, Laya-refereed consensus, honest reports.
// -------------------------------------------------------------

// One execution loop per workflow, ever. Double-starts are dropped here;
// abort controllers make cancel immediate (in-flight model call included).
const inFlight = new Set<string>();
/** Debates running right now (scripts/deploy.sh waits for 0 before restarting). */
export const debatesInFlight = () => inFlight.size;
const abortControllers = new Map<string, AbortController>();

export function abortWorkflowExecution(workflowId: string): boolean {
  const controller = abortControllers.get(workflowId);
  if (!controller) return false;
  controller.abort();
  return true;
}

export function isWorkflowExecuting(workflowId: string): boolean {
  return inFlight.has(workflowId);
}

export async function runWorkflowExecution(workflowId: string) {
  const workflow = state.workflows.find((w) => w.id === workflowId);
  if (!workflow || workflow.status !== 'running') return;
  if (inFlight.has(workflowId)) return; // already running — refuse a second loop
  inFlight.add(workflowId);
  const controller = new AbortController();
  abortControllers.set(workflowId, controller);

  const startTime = Date.now();
  const driver = getProtocolDriver(workflow.protocol);
  const scoreHistory: number[] = workflow.rounds.map((r) => r.roundConsensusScore);

  try {
    while (workflow.status === 'running' && workflow.currentRound <= workflow.maxRounds) {
      const roundNum = workflow.currentRound;

      let currentRound = workflow.rounds.find((r) => r.roundNumber === roundNum);
      if (!currentRound) {
        currentRound = {
          roundNumber: roundNum,
          title: driver.roundTitle(roundNum, workflow.maxRounds),
          focusTopic: driver.focusTopic(roundNum, workflow.maxRounds),
          turns: [],
          roundConsensusScore: 0,
        };
        workflow.rounds.push(currentRound);

        broadcastWorkflowEvent(workflowId, {
          type: 'round_started',
          workflowId,
          timestamp: new Date().toISOString(),
          data: { roundNumber: roundNum, title: currentRound.title, protocol: workflow.protocol },
        });

        workflow.logs.push({
          id: uid('log'),
          timestamp: new Date().toISOString(),
          level: 'info',
          source: 'Orchestrator',
          message: `Initiated ${currentRound.title} [protocol: ${workflow.protocol}]`,
        });
      }

      const promptModifier = driver.promptModifier(roundNum);

      // Execute turns for all agents
      for (const agent of workflow.agents) {
        if (workflow.status !== 'running' || controller.signal.aborted) break;
        // N2: resuming a paused round — agents who already spoke in it do not speak again.
        if (currentRound.turns.some((t) => t.agentId === agent.id)) continue;

        broadcastWorkflowEvent(workflowId, {
          type: 'turn_started',
          workflowId,
          timestamp: new Date().toISOString(),
          data: { roundNumber: roundNum, agentId: agent.id, agentName: agent.name },
        });

        const turnResult = await executeAgentTurn(agent, workflow, roundNum, currentRound.focusTopic, {
          anonymize: driver.anonymizeContext,
          promptModifier,
          signal: controller.signal,
          contextOverride: driver.contextFor?.(workflow, roundNum) ?? undefined,
          formatRules: driver.formatRules?.(roundNum),
          allowQuestions: driver.allowsQuestions?.(roundNum) ?? true,
        });

        // The model that actually answered (local-only mode reroutes Kimi seats).
        const provider = state.providers.find((p) => p.id === (turnResult.providerUsed ?? agent.providerId));
        const tsNode = state.tailscaleNodes.find((n) => n.id === provider?.tailscaleNodeId);

        const turn: ArgumentTurn = {
          id: uid('turn'),
          roundNumber: roundNum,
          agentId: agent.id,
          agentName: agent.name,
          agentRole: agent.role,
          avatarColor: agent.avatarColor,
          modelId: turnResult.modelUsed || agent.modelId || 'default',
          providerType: provider ? provider.type : 'simulation',
          providerId: provider?.id,
          tailscaleNodeId: tsNode?.id,
          tailscaleNodeName: tsNode?.name,
          tailscaleIp: tsNode?.tailscaleIp || provider?.tailscaleIp,
          networkRoute: (tsNode?.meshType === 'derp_relay' ? 'tailscale_derp' : tsNode ? 'tailscale_direct' : provider?.networkRoute || 'local_loopback') as any,
          timestamp: new Date().toISOString(),
          content: turnResult.content,
          argumentNode: turnResult.argumentNode,
          executionTimeMs: turnResult.executionTimeMs,
          loadMs: turnResult.loadMs,
          tokenCount: turnResult.tokenCount,
        };

        // Laya turn-quality gate (calibrated; skipped silently if referee offline)
        const quality = await gateTurnQuality(turn.content);
        if (quality) {
          turn.argumentNode.quality = { ...quality, source: 'laya' };
          if (quality.flag !== 'clean') {
            workflow.logs.push({
              id: uid('log-q'),
              timestamp: new Date().toISOString(),
              level: 'warn',
              source: 'LayaReferee',
              message: `Turn quality gate: ${agent.name} flagged "${quality.flag}" (slop ${quality.slopScore.toFixed(1)}/4)`,
              payload: { turnId: turn.id, quality },
            });
          }
        }

        currentRound.turns.push(turn);

        workflow.logs.push({
          id: uid('log'),
          timestamp: new Date().toISOString(),
          level: 'debate',
          source: agent.name,
          message: `Submitted ${turn.argumentNode.type.toUpperCase()}: "${turn.argumentNode.title}" (${turn.executionTimeMs}ms, ${turn.tokenCount} tokens${turn.content.startsWith('[DRY-RUN]') ? ', DRY-RUN' : ''})`,
          payload: { turnId: turn.id, confidence: turn.argumentNode.confidence },
        });

        broadcastWorkflowEvent(workflowId, {
          type: 'turn_completed',
          workflowId,
          timestamp: new Date().toISOString(),
          data: { turn },
        });
      }

      if (workflow.status !== 'running') break;

      // Protocol step between rounds (converge: tally sign-off votes, coordinator drafts).
      if (driver.afterRound) await driver.afterRound(workflow, currentRound, controller.signal);

      // ---- Consensus scoring via Laya referee (judge-LLM fallback) ----
      // Dry-runs never call real judges: scoring is skipped and honestly
      // labeled 'dry_run' instead of measuring synthetic content with Kimi.
      const roundScore: { score: number; source: 'laya' | 'judge_llm' | 'unavailable' | 'dry_run'; confidence: number } = workflow.dryRun
        ? { score: 0, source: 'dry_run', confidence: 0 }
        : driver.roundScore?.(workflow, currentRound) ??
          (await scoreRoundConsensus(workflow, currentRound.turns, driver.scoringDigest?.(workflow, currentRound)));
      currentRound.roundConsensusScore = roundScore.score;
      currentRound.scoringSource = roundScore.source;
      currentRound.scoringConfidence = roundScore.confidence;
      currentRound.synthesisSummary =
        roundScore.source === 'dry_run'
          ? `Round ${roundNum} completed (dry-run — consensus intentionally not scored).`
          : roundScore.source === 'unavailable'
          ? `Round ${roundNum} completed but consensus could not be scored (referee and judge unreachable).`
          : `Round ${roundNum}: ${roundScore.score}% measured agreement (scored by ${roundScore.source === 'laya' ? 'Laya referee' : 'judge LLM'}, confidence ${(roundScore.confidence * 100).toFixed(0)}%).`;
      scoreHistory.push(roundScore.score);

      workflow.logs.push({
        id: uid('log-score'),
        timestamp: new Date().toISOString(),
        level: roundScore.source === 'unavailable' ? 'warn' : 'info',
        source: 'ConsensusEngine',
        message: currentRound.synthesisSummary,
        payload: { score: roundScore.score, source: roundScore.source, confidence: roundScore.confidence },
      });

      // ---- Real pairwise agreements from latest turns ----
      workflow.pairwiseAgreements = await computePairwiseAgreements(workflow.agents, currentRound.turns);

      broadcastWorkflowEvent(workflowId, {
        type: 'round_completed',
        workflowId,
        timestamp: new Date().toISOString(),
        data: { round: currentRound, pairwiseAgreements: workflow.pairwiseAgreements },
      });

      // ---- Human-in-the-loop: pause for operator clarification ----
      // Agents (incl. the Kimi coordinator) may end turns with a
      // QUESTIONS_FOR_OPERATOR section. If any were raised this round and we
      // still have clarification budget, park the workflow in awaiting_input.
      if (workflow.humanInLoop && roundNum < workflow.maxRounds && driver.allowsQuestions?.(roundNum) !== false) {
        // Never pause for a question the operator has already been asked.
        const asked = new Set((workflow.clarifications || []).flatMap((c) => c.questions.map((q) => normaliseQuestion(q.question))));
        const questions = extractOperatorQuestions(currentRound.turns).filter((q) => !asked.has(normaliseQuestion(q.question)));
        const askedSoFar = (workflow.clarifications || []).length;
        const budget = workflow.maxClarifications ?? 2;
        if (questions.length > 0 && askedSoFar < budget) {
          const exchange: ClarificationExchange = {
            id: uid('clar'),
            roundNumber: roundNum,
            questions,
            askedAt: new Date().toISOString(),
          };
          (workflow.clarifications ||= []).push(exchange);
          workflow.status = 'awaiting_input';
          workflow.currentRound = roundNum + 1; // resume into the next round
          workflow.updatedAt = new Date().toISOString();

          workflow.logs.push({
            id: uid('log'),
            timestamp: new Date().toISOString(),
            level: 'info',
            source: 'Orchestrator',
            message: `Awaiting operator input: ${questions.length} clarifying question(s) raised in round ${roundNum}. Reply via POST /workflows/${workflowId}/respond.`,
          });

          broadcastWorkflowEvent(workflowId, {
            type: 'clarification_requested',
            workflowId,
            timestamp: new Date().toISOString(),
            data: { exchange },
          } as any);
          return; // execution resumes when the operator answers
        }
      }

      // ---- Termination: threshold, protocol-specific early stop, or max rounds ----
      // A protocol with its own stop rule (converge) decides consensus from the
      // panel's sign-off, not from the referee score alone.
      const decision = workflow.dryRun ? undefined : driver.stopDecision?.(workflow);
      const thresholdReached = decision
        ? decision.consensus
        : roundScore.source !== 'unavailable' && roundScore.score >= workflow.consensusThreshold;
      const protocolStop = decision ? decision.stop : driver.shouldTerminateEarly(workflow, scoreHistory);
      const maxedOut = roundNum >= workflow.maxRounds;
      const stopReason = decision?.stop
        ? decision.reason
        : thresholdReached
          ? `Measured agreement reached the ${workflow.consensusThreshold}% target.`
          : protocolStop
            ? 'Agreement scores stabilised, so further rounds were unlikely to help.'
            : `Reached the ${workflow.maxRounds}-round limit.`;

      if (thresholdReached || protocolStop || maxedOut) {
        // Stall check on unscored/failed convergence (skipped for dry-runs:
        // they must not call the referee/judge at all)
        let interventionP: number | null = null;
        if (!thresholdReached && !workflow.dryRun) {
          interventionP = await needsIntervention(workflow);
        }

        workflow.consensusReport = await compileConsensusReport(workflow, roundScore, interventionP);
        // Converge: be explicit when the final draft is newer than the one the panel voted on.
        const lastReview = [...workflow.rounds].reverse().find((r) => r.ratification);
        const unvoted =
          workflow.protocol === 'converge' && workflow.draft && lastReview && lastReview.draftVersion !== workflow.draft.version
            ? ` The answer shown is draft v${workflow.draft.version}, which folds in the last round's amendments; the panel's sign-off scores are for v${lastReview.draftVersion}.`
            : '';
        workflow.consensusReport.stopReason = stopReason + unvoted;
        workflow.status = 'completed';
        workflow.executionDurationMs = Date.now() - startTime;
        workflow.updatedAt = new Date().toISOString();

        workflow.logs.push({
          id: uid('log'),
          timestamp: new Date().toISOString(),
          level: 'info',
          source: 'ConsensusEngine',
          message: `Workflow completed. Final score: ${workflow.consensusReport.finalScore}% (${workflow.consensusReport.scoringSource}). Status: ${workflow.consensusReport.status.toUpperCase()}. Reason: ${thresholdReached ? 'threshold reached' : protocolStop ? 'protocol early-stop' : 'max rounds'}.`,
        });

        broadcastWorkflowEvent(workflowId, {
          type: 'workflow_completed',
          workflowId,
          timestamp: new Date().toISOString(),
          data: { workflow },
        });

        // Template feedback loop: record this run's outcome
        recordWorkflowOutcome(workflow);

        if (workflow.webhookUrl) {
          void triggerWebhookNotification(workflow); // fire-and-forget; it catches its own errors
        }
        break;
      }

      workflow.currentRound += 1;
      workflow.updatedAt = new Date().toISOString();
    }
  } catch (err: any) {
    const aborted = controller.signal.aborted || err?.name === 'AbortError';
    workflow.status = aborted ? 'cancelled' : 'failed';
    workflow.logs.push({
      id: uid('log'),
      timestamp: new Date().toISOString(),
      level: aborted ? 'warn' : 'error',
      source: 'Orchestrator',
      message: aborted
        ? 'Workflow cancelled — in-flight model call aborted.'
        : `Workflow halted with error: ${err.message}`,
    });

    broadcastWorkflowEvent(workflowId, {
      type: 'workflow_error',
      workflowId,
      timestamp: new Date().toISOString(),
      data: { error: aborted ? 'cancelled' : err.message },
    });
  } finally {
    inFlight.delete(workflowId);
    abortControllers.delete(workflowId);
  }
}

// -------------------------------------------------------------
// Real pairwise agreement via Laya (per pair, from latest turns)
// -------------------------------------------------------------

async function computePairwiseAgreements(agents: AgentConfig[], turns: ArgumentTurn[]): Promise<PairwiseAgreement[]> {
  const pairs: PairwiseAgreement[] = [];
  const latestByAgent = new Map<string, ArgumentTurn>();
  for (const t of turns) latestByAgent.set(t.agentId, t);

  for (let i = 0; i < agents.length; i++) {
    for (let j = i + 1; j < agents.length; j++) {
      const a = agents[i];
      const b = agents[j];
      const ta = latestByAgent.get(a.id);
      const tb = latestByAgent.get(b.id);

      let agreementScore = 0;
      let scored = false;
      if (ta && tb) {
        const result = await scorePairwiseAgreement(ta, tb);
        if (result) {
          agreementScore = result.agreementScore;
          scored = true;
        }
      }

      pairs.push({
        agentAId: a.id,
        agentAName: a.name,
        agentBId: b.id,
        agentBName: b.name,
        agreementScore,
        // Textual premises require a generative judge; left empty rather than fabricated.
        sharedPremises: [],
        contestedPoints: [],
        ...(scored ? {} : { unscored: true }),
      } as PairwiseAgreement);
    }
  }
  return pairs;
}

// -------------------------------------------------------------
// Consensus report: Kimi judge writes it from the real transcript;
// extraction fallback when Kimi is unreachable (honestly labeled).
// -------------------------------------------------------------

async function compileConsensusReport(
  workflow: Workflow,
  roundScore: { score: number; source: string },
  interventionP: number | null
): Promise<ConsensusReport> {
  // Converge: the answer IS the ratified draft — no separate write-up call.
  if (workflow.protocol === 'converge' && workflow.draft && !workflow.dryRun) {
    const d = workflow.draft;
    const unconfirmed = unconfirmedPoints(workflow);
    const sign = [...workflow.rounds].reverse().find((r) => r.ratification)?.ratification;
    const ratified = sign?.ratified === true;
    return {
      finalScore: roundScore.score,
      achieved: ratified,
      status: ratified ? 'reached' : (sign?.mean ?? 0) >= 60 ? 'partial' : 'impasse',
      verdictSummary: d.summary,
      synthesisedSolution: d.answer,
      keyAgreements: d.points.map((p) => (unconfirmed.has(p.text) ? `${p.text} (the referee could not confirm every reviewer accepts this)` : p.text)),
      unresolvedDissents: d.issues
        .filter((i) => i.status !== 'resolved')
        .map((i) => `${i.status === 'dissent' ? 'Recorded dissent' : 'Still open'}: ${i.question}`),
      actionPlan: d.nextSteps,
      scoringSource: roundScore.source as any,
      generationMethod: config.localOnly ? 'local_judge' : 'kimi_judge',
      writtenBy: d.writtenBy,
      ratification: sign,
    } as ConsensusReport;
  }

  // Dry-runs never call the judge — report is honest about what happened.
  if (workflow.dryRun) {
    return {
      finalScore: 0,
      achieved: false,
      status: 'partial',
      verdictSummary: `Dry-run completed ${workflow.currentRound} round(s) on the local simulator. Consensus was intentionally not measured and no real model was consulted for this report.`,
      synthesisedSolution: '(dry-run — no synthesis; turns were simulated)',
      keyAgreements: [],
      unresolvedDissents: [],
      actionPlan: [],
      scoringSource: 'dry_run',
      generationMethod: 'dry_run',
    } as ConsensusReport;
  }
  const achieved = roundScore.source !== 'unavailable' && roundScore.score >= workflow.consensusThreshold;
  const status: ConsensusReport['status'] =
    roundScore.source === 'unavailable' ? 'impasse' : achieved ? 'reached' : roundScore.score >= 65 ? 'partial' : 'impasse';

  const transcript = workflow.rounds
    .flatMap((r) => r.turns)
    .map((t) => `[Round ${t.roundNumber} | ${t.agentName}]: ${t.content}`)
    .join('\n\n')
    .slice(-6000);

  const fallbackReport = (): ConsensusReport => {
    // Extraction fallback: derive from actual turn metadata, no invented prose.
    const synthesisTurns = transcript ? workflow.rounds.flatMap((r) => r.turns).filter((t) => t.argumentNode.type === 'synthesis' || t.argumentNode.type === 'concession') : [];
    const keyAgreements = [...new Set(synthesisTurns.flatMap((t) => t.argumentNode.keyAssertions || []))].slice(0, 5);
    const weakPairs = (workflow.pairwiseAgreements || []).filter((p) => p.agreementScore < 60);
    return {
      finalScore: roundScore.score,
      achieved,
      status,
      verdictSummary:
        roundScore.source === 'unavailable'
          ? `Workflow finished ${workflow.currentRound} round(s) but consensus could not be measured (referee and judge unreachable).${interventionP !== null ? ` Laya intervention probability: ${(interventionP * 100).toFixed(0)}%.` : ''}`
          : `${achieved ? 'Consensus achieved' : 'Consensus not fully achieved'} at ${roundScore.score}% measured agreement across ${workflow.agents.length} agents (scored by ${roundScore.source}).`,
      synthesisedSolution: synthesisTurns.length > 0 ? synthesisTurns[synthesisTurns.length - 1].content.split(/QUESTIONS_FOR_OPERATOR:/i)[0].trim() : '(no synthesis turn produced)',
      keyAgreements,
      unresolvedDissents: weakPairs.map((p) => `${p.agentAName} ↔ ${p.agentBName}: ${p.agreementScore}% agreement`),
      actionPlan: [],
      scoringSource: roundScore.source as any,
      generationMethod: 'extraction_fallback',
    } as ConsensusReport;
  };

  try {
    const text = await brainComplete(
      'You are the consensus reporter for a multi-agent debate engine. Given the task and transcript, produce a JSON object with exactly these keys: verdictSummary (1-2 sentences), synthesisedSolution (the converged solution, 1 paragraph), keyAgreements (array of 2-5 strings, only agreements actually present in the transcript), unresolvedDissents (array of strings, empty if none), actionPlan (array of 2-4 concrete next steps). Output ONLY valid JSON.',
      `Task: ${workflow.taskDescription}\n\nMeasured consensus score: ${roundScore.score}%\n\nTranscript:\n${transcript}`,
      { timeoutMs: 90000 },
    );
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return fallbackReport();
    const parsed = JSON.parse(jsonMatch[0]);
    return {
      finalScore: roundScore.score,
      achieved,
      status,
      verdictSummary: String(parsed.verdictSummary || ''),
      synthesisedSolution: String(parsed.synthesisedSolution || ''),
      keyAgreements: Array.isArray(parsed.keyAgreements) ? parsed.keyAgreements.map(String) : [],
      unresolvedDissents: Array.isArray(parsed.unresolvedDissents) ? parsed.unresolvedDissents.map(String) : [],
      actionPlan: Array.isArray(parsed.actionPlan) ? parsed.actionPlan.map(String) : [],
      scoringSource: roundScore.source as any,
      generationMethod: config.localOnly ? 'local_judge' : 'kimi_judge',
      writtenBy: brainLabel(),
    } as ConsensusReport;
  } catch {
    return fallbackReport();
  }
}

// -------------------------------------------------------------
// Extract QUESTIONS_FOR_OPERATOR sections from a round's turns.
// The marker line starts the section; each "- " line is one question.
// -------------------------------------------------------------
function normaliseQuestion(q: string): string {
  return q.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
}

export function extractOperatorQuestions(turns: ArgumentTurn[]): Array<{ agentName: string; question: string }> {
  const out: Array<{ agentName: string; question: string }> = [];
  for (const t of turns) {
    const m = t.content.match(/QUESTIONS_FOR_OPERATOR:([\s\S]*?)(?:\n\s*\n(?!\s*-)|$)/i);
    if (!m) continue;
    for (const line of m[1].split('\n')) {
      const q = line.replace(/^\s*[-*•]\s*/, '').trim();
      if (q.length > 8) out.push({ agentName: t.agentName, question: q });
    }
  }
  return out.slice(0, 6); // bound the Q&A payload
}

export async function triggerWebhookNotification(workflow: Workflow) {
  if (!workflow.webhookUrl) return;
  try {
    // Re-validated at send time (stored URLs predate the guard) and bounded:
    // a slow receiver must not hold the run open.
    await fetch(await assertWebhookTarget(workflow.webhookUrl), {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      headers: { 'Content-Type': 'application/json', 'X-NexusHub-Event': 'workflow.completed' },
      body: JSON.stringify({
        event: 'workflow.completed',
        workflowId: workflow.id,
        title: workflow.title,
        consensusStatus: workflow.consensusReport?.status,
        finalScore: workflow.consensusReport?.finalScore,
        completedAt: workflow.updatedAt,
      }),
    });
  } catch (err) {
    console.error('Webhook dispatch failed:', err);
  }
}
