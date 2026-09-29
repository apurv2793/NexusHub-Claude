import type { Response } from 'express';
import type { WorkflowStreamEvent } from '../../src/types/index.ts';

// Subscribers for workflow SSE streams
export const sseSubscribers = new Map<string, Set<Response>>();

// -------------------------------------------------------------
// SSE Broadcast Utility
// -------------------------------------------------------------

export function broadcastWorkflowEvent(workflowId: string, event: WorkflowStreamEvent) {
  const subs = sseSubscribers.get(workflowId);
  if (!subs || subs.size === 0) return;

  const payload = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
  for (const client of subs) {
    try {
      client.write(payload);
    } catch (e) {
      subs.delete(client);
    }
  }
}
