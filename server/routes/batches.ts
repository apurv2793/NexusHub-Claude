import type { Express, Request, Response } from 'express';
import { state } from '../state.ts';
import type { BatchJob } from '../../src/types/index.ts';
import { executeBatchJob } from '../engine/batches.ts';

export function registerBatchRoutes(app: Express) {
// -------------------------------------------------------------
// Batch Processing Queue REST Endpoints
// -------------------------------------------------------------

// List all batch jobs
app.get('/api/v1/orchestrator/batches', (req: Request, res: Response) => {
  res.json({ batches: state.batchJobs });
});

// Create a new batch job
app.post('/api/v1/orchestrator/batches', (req: Request, res: Response) => {
  const { title, description, executionMode, concurrencyLimit, tasks, tags } = req.body;
  if (!title || !tasks || !Array.isArray(tasks) || tasks.length === 0) {
    res.status(400).json({ error: 'Title and at least one task are required for a batch' });
    return;
  }

  const newBatch: BatchJob = {
    id: `batch-${Date.now().toString().slice(-6)}`,
    title,
    description: description || 'User-defined multi-agent orchestrated batch job',
    executionMode: executionMode === 'concurrent' ? 'concurrent' : 'sequential',
    concurrencyLimit: concurrencyLimit ? Math.max(1, Math.min(8, parseInt(concurrencyLimit, 10))) : 2,
    status: 'draft',
    totalTasks: tasks.length,
    completedTasks: 0,
    failedTasks: 0,
    createdAt: new Date().toISOString(),
    tags: tags || ['Custom-Batch'],
    tasks: tasks.map((t: any, idx: number) => {
      const api = state.publishedApis.find((a) => a.id === t.apiId) || state.publishedApis[0];
      return {
        id: `btask-${idx + 1}-${Date.now().toString().slice(-4)}`,
        taskTitle: t.taskTitle || `Task #${idx + 1}`,
        apiId: api ? api.id : 'api-arch-rfc',
        apiName: api ? api.name : 'Distributed Ledger Consensus Endpoint',
        priority: t.priority || 'normal',
        dependsOnTaskId: t.dependsOnTaskId || undefined,
        customParameters: t.customParameters || {},
        status: t.dependsOnTaskId ? 'waiting_dependency' : 'pending',
      };
    }),
  };

  state.batchJobs.unshift(newBatch);
  res.status(201).json({ batch: newBatch });
});

// Start a batch job
app.post('/api/v1/orchestrator/batches/:id/start', (req: Request, res: Response) => {
  const { id } = req.params;
  const batch = state.batchJobs.find((b) => b.id === id);
  if (!batch) {
    res.status(404).json({ error: 'Batch job not found' });
    return;
  }

  if (batch.status === 'running') {
    res.status(400).json({ error: 'Batch job is already running' });
    return;
  }

  // Reset tasks if previously finished
  if (batch.status === 'completed' || batch.status === 'failed' || batch.status === 'partial_failure') {
    batch.tasks.forEach((t) => {
      t.status = t.dependsOnTaskId ? 'waiting_dependency' : 'pending';
      t.startedAt = undefined;
      t.completedAt = undefined;
      t.resultSummary = undefined;
      t.error = undefined;
      t.requestId = undefined;
      t.durationMs = undefined;
    });
    batch.completedTasks = 0;
    batch.failedTasks = 0;
  }

  executeBatchJob(batch);
  res.json({ batch, message: `Batch ${batch.id} started execution` });
});

// Pause / cancel a batch job
app.post('/api/v1/orchestrator/batches/:id/pause', (req: Request, res: Response) => {
  const { id } = req.params;
  const batch = state.batchJobs.find((b) => b.id === id);
  if (!batch) {
    res.status(404).json({ error: 'Batch job not found' });
    return;
  }
  batch.status = 'paused';
  res.json({ batch });
});

// Reset a batch job to draft
app.post('/api/v1/orchestrator/batches/:id/reset', (req: Request, res: Response) => {
  const { id } = req.params;
  const batch = state.batchJobs.find((b) => b.id === id);
  if (!batch) {
    res.status(404).json({ error: 'Batch job not found' });
    return;
  }
  batch.status = 'draft';
  batch.startedAt = undefined;
  batch.completedAt = undefined;
  batch.durationMs = undefined;
  batch.completedTasks = 0;
  batch.failedTasks = 0;
  batch.tasks.forEach((t) => {
    t.status = t.dependsOnTaskId ? 'waiting_dependency' : 'pending';
    t.startedAt = undefined;
    t.completedAt = undefined;
    t.resultSummary = undefined;
    t.error = undefined;
    t.requestId = undefined;
    t.durationMs = undefined;
  });
  res.json({ batch });
});

// Delete a batch job
app.delete('/api/v1/orchestrator/batches/:id', (req: Request, res: Response) => {
  const { id } = req.params;
  const index = state.batchJobs.findIndex((b) => b.id === id);
  if (index === -1) {
    res.status(404).json({ error: 'Batch job not found' });
    return;
  }
  state.batchJobs.splice(index, 1);
  res.json({ success: true });
});

}
