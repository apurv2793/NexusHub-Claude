import type { BatchJob, BatchTask, OrchestratorRequest, PublishedApi, Workflow } from '../../shared/types.ts';
import { state } from '../state.ts';
import { executeOrchestratedWorkflowRequest } from './requests.ts';
import { admit, GatewayError } from '../services/apiGateway.ts';
import { uid } from '../util.ts';

// -------------------------------------------------------------
// Batch Processing Execution Engine
// -------------------------------------------------------------

// One execution loop per batch. A paused batch whose loop is still awaiting a
// task must not be entered a second time by /start.
const inFlight = new Set<string>();

export function isBatchExecuting(batchId: string): boolean {
  return inFlight.has(batchId);
}

/**
 * Resolve a task's API and backing workflow. No "first one in the list"
 * fallback — running the wrong API quietly is worse than failing the task.
 */
function resolveTarget(task: BatchTask): { api: PublishedApi; templateWorkflow: Workflow } | string {
  const api = state.publishedApis.find((a) => a.id === task.apiId);
  if (!api) return `Published API "${task.apiId}" no longer exists`;
  const templateWorkflow = state.workflows.find((w) => w.id === api.workflowTemplateId);
  if (!templateWorkflow) return `Backing workflow "${api.workflowTemplateId}" of API "${api.name}" no longer exists`;
  return { api, templateWorkflow };
}

function failTask(task: BatchTask, error: string): void {
  task.status = 'failed';
  task.error = error;
  task.completedAt = new Date().toISOString();
}

export async function executeBatchJob(batch: BatchJob) {
  if (inFlight.has(batch.id)) return;
  inFlight.add(batch.id);
  try {
    await runBatch(batch);
  } finally {
    inFlight.delete(batch.id);
  }
}

/** N3: wait (up to `maxWaitMs`) for the API's own limits to admit one more call; returns an error or null. */
async function admitted(api: PublishedApi, maxWaitMs = 120_000): Promise<string | null> {
  const until = Date.now() + maxWaitMs;
  for (;;) {
    try {
      admit(api);
      return null;
    } catch (e) {
      const saturated = e instanceof GatewayError && e.statusCode === 429;
      if (!saturated || Date.now() > until) return e instanceof Error ? e.message : String(e);
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

async function runBatch(batch: BatchJob) {
  batch.status = 'running';
  batch.startedAt = new Date().toISOString();

  if (batch.executionMode === 'sequential') {
    for (let i = 0; i < batch.tasks.length; i++) {
      if ((batch.status as string) === 'paused' || (batch.status as string) === 'cancelled') break;
      const task = batch.tasks[i];
      // Resuming a paused batch: do not re-run what already finished.
      if (task.status === 'completed' || task.status === 'failed' || task.status === 'skipped') continue;

      // Check priority dependency
      if (task.dependsOnTaskId) {
        const depTask = batch.tasks.find((t) => t.id === task.dependsOnTaskId);
        if (!depTask || depTask.status !== 'completed') {
          task.status = 'skipped';
          task.error = depTask
            ? `Prerequisite task "${depTask.taskTitle}" did not succeed (status: ${depTask.status})`
            : `Prerequisite task "${task.dependsOnTaskId}" does not exist in this batch`;
          continue;
        }
      }

      const target = resolveTarget(task);
      if (typeof target === 'string') {
        failTask(task, target);
        continue;
      }
      const { api, templateWorkflow } = target;
      const refused = await admitted(api);
      if (refused) {
        failTask(task, `Not admitted by the API's limits: ${refused}`);
        continue;
      }

      task.status = 'executing';
      task.startedAt = new Date().toISOString();

      const reqId = uid('req-seq');
      const newRequest: OrchestratorRequest = {
        id: reqId,
        batchId: batch.id,
        batchTaskId: task.id,
        apiId: api.id,
        apiName: api.name,
        taskTitle: task.taskTitle,
        customParameters: task.customParameters || {},
        status: 'queued',
        priority: task.priority,
        queuedAt: new Date().toISOString(),
        handoffCount: 0,
        totalTurnsEmitted: 0,
        callerIp: '127.0.0.1 (Sequential Batch)',
      };
      task.requestId = newRequest.id;
      state.orchestratorRequests.unshift(newRequest);
      api.totalRequests += 1;
      api.lastInvokedAt = new Date().toISOString();

      await executeOrchestratedWorkflowRequest(newRequest, api, templateWorkflow);

      task.status = newRequest.status === 'completed' ? 'completed' : 'failed';
      task.resultSummary = newRequest.resultSummary;
      task.error = newRequest.error;
      task.completedAt = newRequest.completedAt;
      task.durationMs = newRequest.durationMs;
    }
  } else {
    // Concurrent execution respecting concurrencyLimit and priority dependencies
    const concurrency = Math.max(1, Math.min(6, batch.concurrencyLimit || 2));
    const priorityWeight: Record<string, number> = { critical: 4, high: 3, normal: 2, low: 1 };

    while (batch.status === 'running') {
      const remainingUnfinished = batch.tasks.filter(
        (t) => t.status !== 'completed' && t.status !== 'failed' && t.status !== 'skipped'
      );

      if (remainingUnfinished.length === 0) {
        break; // All tasks finished!
      }

      // Check dependencies for failure propagation
      for (const t of remainingUnfinished) {
        if (t.status === 'waiting_dependency' || t.status === 'pending') {
          if (t.dependsOnTaskId) {
            const parent = batch.tasks.find((p) => p.id === t.dependsOnTaskId);
            if (!parent) {
              t.status = 'skipped';
              t.error = `Prerequisite task "${t.dependsOnTaskId}" does not exist in this batch`;
            } else if (parent.status === 'failed' || parent.status === 'skipped') {
              t.status = 'skipped';
              t.error = `Prerequisite task "${parent.taskTitle}" failed or was skipped`;
            }
          }
        }
      }

      const activeRunningCount = batch.tasks.filter((t) => t.status === 'executing').length;

      // Find ready candidates whose parent task is completed (or has no dependency)
      const readyTasks = batch.tasks.filter((t) => {
        if (t.status !== 'pending' && t.status !== 'waiting_dependency') return false;
        if (!t.dependsOnTaskId) return true;
        const parent = batch.tasks.find((p) => p.id === t.dependsOnTaskId);
        return parent && parent.status === 'completed';
      });

      // Sort ready tasks by priority
      readyTasks.sort((a, b) => (priorityWeight[b.priority] || 0) - (priorityWeight[a.priority] || 0));

      // Deadlock guard: nothing running and nothing can start (e.g. a
      // dependency cycle) — the remaining tasks can never become ready.
      if (activeRunningCount === 0 && readyTasks.length === 0) {
        for (const t of batch.tasks) {
          if (t.status === 'pending' || t.status === 'waiting_dependency') {
            t.status = 'skipped';
            t.error = 'Unsatisfiable dependency (cycle or prerequisite that can never complete)';
          }
        }
        break;
      }

      const availableSlots = concurrency - activeRunningCount;
      if (availableSlots > 0 && readyTasks.length > 0) {
        const toLaunch = readyTasks.slice(0, availableSlots);
        for (const task of toLaunch) {
          const target = resolveTarget(task);
          if (typeof target === 'string') {
            failTask(task, target);
            continue;
          }
          const { api, templateWorkflow } = target;
          try {
            admit(api);
          } catch (e) {
            // Saturated: leave the task pending and try again on the next tick. Anything else fails it.
            if (e instanceof GatewayError && e.statusCode === 429) break;
            failTask(task, e instanceof Error ? e.message : String(e));
            continue;
          }

          task.status = 'executing';
          task.startedAt = new Date().toISOString();

          const reqId = uid('req-cnc');
          const newRequest: OrchestratorRequest = {
            id: reqId,
            batchId: batch.id,
            batchTaskId: task.id,
            apiId: api.id,
            apiName: api.name,
            taskTitle: task.taskTitle,
            customParameters: task.customParameters || {},
            status: 'queued',
            priority: task.priority,
            queuedAt: new Date().toISOString(),
            handoffCount: 0,
            totalTurnsEmitted: 0,
            callerIp: '127.0.0.1 (Concurrent Batch)',
          };
          task.requestId = newRequest.id;
          state.orchestratorRequests.unshift(newRequest);
          api.totalRequests += 1;
          api.lastInvokedAt = new Date().toISOString();

          // Launch concurrently in background
          executeOrchestratedWorkflowRequest(newRequest, api, templateWorkflow).then(() => {
            task.status = newRequest.status === 'completed' ? 'completed' : 'failed';
            task.resultSummary = newRequest.resultSummary;
            task.error = newRequest.error;
            task.completedAt = newRequest.completedAt;
            task.durationMs = newRequest.durationMs;
          }).catch((err) => failTask(task, err?.message || 'Execution failed'));
        }
      }

      await new Promise((r) => setTimeout(r, 600));
    }
  }

  batch.completedAt = new Date().toISOString();
  batch.durationMs = Date.now() - new Date(batch.startedAt!).getTime();
  batch.completedTasks = batch.tasks.filter((t) => t.status === 'completed').length;
  batch.failedTasks = batch.tasks.filter((t) => t.status === 'failed' || t.status === 'skipped').length;
  if ((batch.status as string) !== 'paused') {
    batch.status = batch.failedTasks > 0 ? (batch.completedTasks > 0 ? 'partial_failure' : 'failed') : 'completed';
  }
}

