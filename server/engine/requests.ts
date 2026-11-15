import type { OrchestratorRequest, PublishedApi, Workflow } from '../../shared/types.ts';
import { state } from '../state.ts';
import { runWorkflowExecution } from './orchestrator.ts';
import { uid } from '../util.ts';

/**
 * Executes an orchestrator request against a published API by cloning its
 * template workflow and driving it through the REAL S2 engine
 * (runWorkflowExecution): real provider turns, Laya referee scoring,
 * pairwise agreement, Kimi judge report. No fabricated scores or latencies —
 * every number on the request is derived from the actual run.
 */
export async function executeOrchestratedWorkflowRequest(
  request: OrchestratorRequest,
  api: PublishedApi,
  template: Workflow,
  opts?: { dryRun?: boolean; resume?: Workflow },
): Promise<OrchestratorRequest> {
  try {
    // Slot acquisition and ALL setup live inside the try so a malformed
    // request can never leak a concurrency slot (the finally always runs).
    api.activeExecutions += 1;
    // R1: a debate resumed after a restart keeps its own workflow and the request's original timings.
    const clonedWorkflow = opts?.resume ?? startRun(request, api, template, opts);

    // D3 retention: bound the request log and gateway-cloned workflows so the
    // SQLite snapshot stays small over months of API traffic.
    enforceRetention();

    await runWorkflowExecution(clonedWorkflow.id);

    // Await returns after the engine loop exits; re-read status (cancel/fail paths).
    if ((request.status as string) === 'cancelled') {
      clonedWorkflow.status = 'cancelled' as Workflow['status'];
      clonedWorkflow.updatedAt = new Date().toISOString();
    } else if (clonedWorkflow.status === 'completed' && clonedWorkflow.consensusReport) {
      const report = clonedWorkflow.consensusReport;
      request.status = 'completed';
      request.consensusScore = report.finalScore;
      request.resultSummary = report.verdictSummary;
      request.resultPayload = {
        synthesisedSolution: report.synthesisedSolution,
        keyAgreements: report.keyAgreements,
        unresolvedDissents: report.unresolvedDissents,
        actionPlan: report.actionPlan,
        scoringSource: report.scoringSource,
        generationMethod: report.generationMethod,
        status: report.status,
      };
      api.successfulRequests += 1;
    } else {
      request.status = 'failed';
      request.error =
        clonedWorkflow.logs.filter((l) => l.level === 'error').pop()?.message ||
        'Workflow did not reach completion';
      api.failedRequests += 1;
    }

    request.completedAt = new Date().toISOString();
    request.durationMs = Date.now() - new Date(request.queuedAt).getTime();
    request.totalTurnsEmitted = clonedWorkflow.rounds.reduce((n, r) => n + r.turns.length, 0);
    request.activeProcessingMs = clonedWorkflow.rounds.reduce(
      (n, r) => n + r.turns.reduce((m, t) => m + (t.executionTimeMs || 0), 0),
      0,
    );
    api.avgLatencyMs = api.totalRequests > 0
      ? Math.round(
          (api.avgLatencyMs * (api.totalRequests - 1) + request.durationMs) / api.totalRequests,
        )
      : request.durationMs;

    // Timeline rebuilt from the real turns that actually executed.
    if (request.timelineBreakdown) {
      for (const round of clonedWorkflow.rounds) {
        for (const turn of round.turns) {
          const offset = Math.max(
            0,
            new Date(turn.timestamp).getTime() - new Date(request.queuedAt).getTime(),
          );
          request.timelineBreakdown.events.push({
            id: `ev-turn-${turn.id}`,
            timestamp: turn.timestamp,
            type: 'turn_execution',
            label: `Round ${round.roundNumber}: ${turn.agentName} (${turn.modelId})`,
            agentName: turn.agentName,
            nodeName: turn.tailscaleNodeName,
            details: `${turn.tokenCount ?? '?'} tokens in ${turn.executionTimeMs ?? '?'}ms via ${turn.networkRoute ?? 'local'}`,
            offsetMs: offset,
            durationMs: turn.executionTimeMs || 0,
            color: '#6366f1',
          });
        }
      }
      request.timelineBreakdown.activeProcessingMs = request.activeProcessingMs;
      request.timelineBreakdown.totalDurationMs = request.durationMs;
      request.timelineBreakdown.events.push({
        id: `ev-end-${request.id}`,
        timestamp: request.completedAt,
        type: request.status === 'completed' ? 'completed' : 'failed',
        label:
          request.status === 'completed'
            ? `Completed: real consensus score ${request.consensusScore}% (${clonedWorkflow.consensusReport?.scoringSource ?? 'unavailable'})`
            : `Failed: ${request.error}`,
        details: request.resultSummary,
        offsetMs: request.durationMs,
        durationMs: 0,
        color: request.status === 'completed' ? '#10b981' : '#ef4444',
      });
    }
  } catch (err: any) {
    request.status = 'failed';
    request.error = err.message || 'Execution failed';
    request.completedAt = new Date().toISOString();
    request.durationMs = Date.now() - new Date(request.queuedAt).getTime();
    api.failedRequests += 1;
  } finally {
    api.activeExecutions = Math.max(0, api.activeExecutions - 1);
    // Trim again now that this request is terminal: the start-of-run pass
    // cannot drop a burst that is still executing, which left the log over cap.
    enforceRetention();
  }

  // Update associated batch task if part of a batch
  if (request.batchId && request.batchTaskId) {
    const parentBatch = state.batchJobs.find((b) => b.id === request.batchId);
    if (parentBatch) {
      const bTask = parentBatch.tasks.find((t) => t.id === request.batchTaskId);
      if (bTask) {
        bTask.status = request.status === 'completed' ? 'completed' : 'failed';
        bTask.resultSummary = request.resultSummary;
        bTask.error = request.error;
        bTask.completedAt = request.completedAt;
        bTask.durationMs = request.durationMs;
        parentBatch.completedTasks = parentBatch.tasks.filter((t) => t.status === 'completed').length;
        parentBatch.failedTasks = parentBatch.tasks.filter((t) => t.status === 'failed' || t.status === 'skipped').length;
      }
    }
  }

  return request;
}

// -------------------------------------------------------------
// D3 retention: bound unbounded growth from API traffic.
// -------------------------------------------------------------
const MAX_REQUESTS = 500;          // orchestrator request records
const MAX_EXEC_WORKFLOWS = 100;    // gateway-cloned workflows (wf-exec-*)

export function enforceRetention(): void {
  // Requests: drop oldest terminal records first; never drop queued/executing.
  if (state.orchestratorRequests.length > MAX_REQUESTS) {
    const terminal = state.orchestratorRequests
      .filter((r) => ['completed', 'failed', 'cancelled'].includes(r.status))
      .sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
    const excess = state.orchestratorRequests.length - MAX_REQUESTS;
    const drop = new Set(terminal.slice(0, excess).map((r) => r.id));
    if (drop.size > 0) {
      state.orchestratorRequests = state.orchestratorRequests.filter((r) => !drop.has(r.id));
    }
  }

  // Cloned execution workflows: same policy. Interactive workflows are untouched.
  const clones = state.workflows.filter((w) => w.id.startsWith('wf-exec-'));
  if (clones.length > MAX_EXEC_WORKFLOWS) {
    const terminal = clones
      .filter((w) => ['completed', 'failed', 'cancelled'].includes(w.status))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const drop = new Set(terminal.slice(0, clones.length - MAX_EXEC_WORKFLOWS).map((w) => w.id));
    if (drop.size > 0) {
      state.workflows = state.workflows.filter((w) => !drop.has(w.id));
    }
  }
}

/**
 * R1, at boot: gateway requests whose debate a restart cut off carry on and settle (status, answer, timings) as if
 * nothing happened; debates started from Studio just resume. Index.ts has already marked a second cut-off failed.
 * ponytail: the service time limit (deadlineSeconds) lived in a timer and is not re-armed; maxRounds still bounds the run.
 */
export function resumeAfterRestart(): void {
  for (const r of state.orchestratorRequests) {
    if (r.status !== 'executing' && r.status !== 'queued') continue;
    const wf = state.workflows.find((w) => w.id === r.workflowId);
    const api = state.publishedApis.find((a) => a.id === r.apiId);
    if (wf && api) {
      void executeOrchestratedWorkflowRequest(r, api, wf, { resume: wf });
      continue;
    }
    r.status = 'failed';
    r.error = 'NexusHub restarted before this request started. Send it again.';
    r.completedAt = new Date().toISOString();
  }
  for (const w of state.workflows) if (w.status === 'running') void runWorkflowExecution(w.id);
}

/** Sets the request running and creates the workflow that carries its debate. */
function startRun(request: OrchestratorRequest, api: PublishedApi, template: Workflow, opts?: { dryRun?: boolean }): Workflow {
  const priority = typeof request.priority === 'string' ? request.priority : 'normal';
  request.priority = priority as OrchestratorRequest['priority'];
  request.status = 'executing';
  request.startedAt = new Date().toISOString();
  request.queueWaitMs = Math.max(
    0,
    new Date(request.startedAt).getTime() - new Date(request.queuedAt).getTime(),
  );

  request.timelineBreakdown = {
    queueWaitMs: request.queueWaitMs,
    activeProcessingMs: 0,
    handoffLatencyMs: 0,
    totalDurationMs: request.queueWaitMs,
    events: [
      {
        id: `ev-q-${request.id}`,
        timestamp: request.queuedAt,
        type: 'queued',
        label: `Enqueued in ${priority.toUpperCase()} priority queue`,
        details: `Dispatched to API "${api.name}".`,
        offsetMs: 0,
        durationMs: request.queueWaitMs,
        color: priority === 'critical' ? '#ef4444' : priority === 'high' ? '#f59e0b' : '#6366f1',
      },
    ],
  };

  // Caller input becomes the task; template description is the fallback.
  const callerTask =
    (request.customParameters?.task as string) ||
    (request.customParameters?.prompt as string) ||
    request.taskTitle;

  const clonedWorkflow: Workflow = {
    id: `wf-exec-${request.id}`,
    title: request.taskTitle,
    taskDescription: callerTask || template.taskDescription,
    protocol: template.protocol,
    status: 'running',
    agents: template.agents || [],
    rounds: [],
    maxRounds: template.maxRounds || 3,
    consensusThreshold: template.consensusThreshold || 80,
    currentRound: 1,
    dryRun: opts?.dryRun === true ? true : undefined,
    templateId: template.templateId || template.id,
    useCase: typeof request.customParameters?.useCase === 'string' ? request.customParameters.useCase : undefined,
    humanInLoop: false, // gateway callers are async — clarification pauses are UI-driven only
    logs: [
      {
        id: uid('log'),
        timestamp: new Date().toISOString(),
        level: 'info',
        source: 'RequestOrchestrator',
        message: `Dispatched request ${request.id} for API "${api.name}" through the real workflow engine${opts?.dryRun ? ' (DRY-RUN)' : ''}.`,
      },
    ],
    pairwiseAgreements: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  state.workflows.unshift(clonedWorkflow);
  request.workflowId = clonedWorkflow.id;
  return clonedWorkflow;
}
