import type { BatchJob, OrchestratorRequest } from '../../src/types/index.ts';
import { state } from '../state.ts';
import { executeOrchestratedWorkflowRequest } from './requests.ts';

// -------------------------------------------------------------
// Batch Processing Execution Engine
// -------------------------------------------------------------

export async function executeBatchJob(batch: BatchJob) {
  batch.status = 'running';
  batch.startedAt = new Date().toISOString();

  if (batch.executionMode === 'sequential') {
    for (let i = 0; i < batch.tasks.length; i++) {
      if ((batch.status as string) === 'paused' || (batch.status as string) === 'cancelled') break;
      const task = batch.tasks[i];

      // Check priority dependency
      if (task.dependsOnTaskId) {
        const depTask = batch.tasks.find((t) => t.id === task.dependsOnTaskId);
        if (depTask && depTask.status !== 'completed') {
          task.status = 'skipped';
          task.error = `Prerequisite task "${depTask.taskTitle}" did not succeed (status: ${depTask.status})`;
          batch.failedTasks += 1;
          continue;
        }
      }

      task.status = 'executing';
      task.startedAt = new Date().toISOString();

      const api = state.publishedApis.find((a) => a.id === task.apiId) || state.publishedApis[0];
      const templateWorkflow = state.workflows.find((w) => w.id === api.workflowTemplateId) || state.workflows[0];
      const reqId = `req-seq-${Date.now().toString().slice(-4)}-${i + 1}`;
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
            if (parent && (parent.status === 'failed' || parent.status === 'skipped')) {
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

      const availableSlots = concurrency - activeRunningCount;
      if (availableSlots > 0 && readyTasks.length > 0) {
        const toLaunch = readyTasks.slice(0, availableSlots);
        for (const task of toLaunch) {
          task.status = 'executing';
          task.startedAt = new Date().toISOString();

          const api = state.publishedApis.find((a) => a.id === task.apiId) || state.publishedApis[0];
          const templateWorkflow = state.workflows.find((w) => w.id === api.workflowTemplateId) || state.workflows[0];
          const reqId = `req-cnc-${Date.now().toString().slice(-4)}-${Math.random().toString(36).substring(2, 5)}`;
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
          });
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

