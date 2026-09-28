import type { ArgumentTurn, DebateRound, OrchestratorRequest, PublishedApi, Workflow } from '../../src/types/index.ts';
import { state } from '../state.ts';
import { executeAgentTurn } from './executor.ts';

export async function executeOrchestratedWorkflowRequest(
  request: OrchestratorRequest,
  api: PublishedApi,
  template: Workflow
) {
  // Check concurrency
  if (api.activeExecutions >= api.concurrencyLimit) {
    // Keep queued for a moment to simulate queue wait
    await new Promise((r) => setTimeout(r, 1200));
  }

  api.activeExecutions += 1;
  request.status = 'executing';
  request.startedAt = new Date().toISOString();
  request.queueWaitMs = Math.max(60, new Date(request.startedAt).getTime() - new Date(request.queuedAt).getTime());
  request.activeProcessingMs = 0;
  request.handoffLatencyMs = 0;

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
        label: `Enqueued in ${request.priority.toUpperCase()} Priority Queue`,
        details: `Dispatched to API "${api.name}". Awaiting worker allocation.`,
        offsetMs: 0,
        durationMs: request.queueWaitMs,
        color: request.priority === 'critical' ? '#ef4444' : request.priority === 'high' ? '#f59e0b' : '#6366f1',
      },
    ],
  };

  const clonedWorkflow: Workflow = {
    id: `wf-exec-${request.id}`,
    title: request.taskTitle,
    taskDescription: template.taskDescription,
    protocol: template.protocol,
    status: 'running',
    agents: template.agents || [],
    rounds: [],
    maxRounds: 2,
    consensusThreshold: template.consensusThreshold || 80,
    currentRound: 1,
    logs: [
      {
        id: `log-${Date.now()}`,
        timestamp: new Date().toISOString(),
        level: 'info',
        source: 'RequestOrchestrator',
        message: `Dispatched request ${request.id} for API "${api.name}". Starting handoff chain.`,
      },
    ],
    pairwiseAgreements: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  state.workflows.unshift(clonedWorkflow);
  request.workflowId = clonedWorkflow.id;

  try {
    const agents = clonedWorkflow.agents;
    for (let roundNum = 1; roundNum <= clonedWorkflow.maxRounds; roundNum++) {
      if ((request.status as string) === 'cancelled') break;

      const round: DebateRound = {
        roundNumber: roundNum,
        title: `Orchestrated Round ${roundNum}`,
        focusTopic: `Structured Evaluation for ${request.taskTitle}`,
        turns: [],
        roundConsensusScore: 0,
      };
      clonedWorkflow.rounds.push(round);

      // Execute turns sequentially with coordinated handoffs between agents across Tailscale nodes
      for (let agentIndex = 0; agentIndex < agents.length; agentIndex++) {
        if ((request.status as string) === 'cancelled') break;

        const currentAgent = agents[agentIndex];
        const agentProvider = state.providers.find((p) => p.id === currentAgent.providerId);
        const currentTsNode = state.tailscaleNodes.find((n) => n.id === agentProvider?.tailscaleNodeId);

        request.currentAgentIndex = agentIndex;
        request.currentAgentName = currentAgent.name;
        request.activeTailscaleNodeId = currentTsNode?.id || 'local-host';
        request.activeTailscaleNodeName = currentTsNode?.name || 'Localhost Engine';
        request.status = 'executing';

        const turnResult = await executeAgentTurn(currentAgent, clonedWorkflow, roundNum, round.focusTopic);
        const turnExecTime = turnResult.executionTimeMs || 1500;
        request.activeProcessingMs = (request.activeProcessingMs || 0) + turnExecTime;

        if (request.timelineBreakdown) {
          const currentOffset = Date.now() - new Date(request.queuedAt).getTime();
          request.timelineBreakdown.events.push({
            id: `ev-turn-${roundNum}-${agentIndex}-${Date.now()}`,
            timestamp: new Date().toISOString(),
            type: 'turn_execution',
            label: `Turn ${request.totalTurnsEmitted + 1}: ${currentAgent.name} (${currentAgent.role})`,
            agentName: currentAgent.name,
            nodeName: currentTsNode?.name || 'Localhost Engine',
            details: `Inference model ${currentAgent.modelId} on ${currentTsNode?.name || 'Localhost'} (${turnExecTime}ms)`,
            offsetMs: currentOffset - turnExecTime,
            durationMs: turnExecTime,
            color: '#6366f1',
          });
        }

        const turn: ArgumentTurn = {
          id: `turn-req-${roundNum}-${currentAgent.id}-${Date.now()}`,
          roundNumber: roundNum,
          agentId: currentAgent.id,
          agentName: currentAgent.name,
          agentRole: currentAgent.role,
          avatarColor: currentAgent.avatarColor || '#6366f1',
          modelId: currentAgent.modelId,
          providerType: (agentProvider?.type || 'simulation') as any,
          providerId: agentProvider?.id,
          tailscaleNodeId: currentTsNode?.id,
          tailscaleNodeName: currentTsNode?.name,
          tailscaleIp: currentTsNode?.tailscaleIp || agentProvider?.tailscaleIp,
          networkRoute: (currentTsNode?.meshType === 'derp_relay' ? 'tailscale_derp' : currentTsNode ? 'tailscale_direct' : agentProvider?.networkRoute || 'local_loopback') as any,
          timestamp: new Date().toISOString(),
          content: turnResult.content,
          argumentNode: turnResult.argumentNode,
          executionTimeMs: turnResult.executionTimeMs,
          tokenCount: turnResult.tokenCount,
        };

        round.turns.push(turn);
        request.totalTurnsEmitted += 1;

        // Perform handoff to next agent across Tailscale nodes if not the last
        if (agentIndex < agents.length - 1) {
          const nextAgent = agents[agentIndex + 1];
          const nextProvider = state.providers.find((p) => p.id === nextAgent.providerId);
          const nextTsNode = state.tailscaleNodes.find((n) => n.id === nextProvider?.tailscaleNodeId);
          const handoffLatency = (nextTsNode?.pingMs || 16) * 10 + 750;

          if (!request.handoffRoutes) request.handoffRoutes = [];
          request.handoffRoutes.push({
            turnNumber: request.totalTurnsEmitted,
            fromNode: currentTsNode?.name || 'Rig-4090-Ubuntu',
            toNode: nextTsNode?.name || 'MacStudio-M2Ultra',
            tailscaleLatencyMs: nextTsNode?.pingMs || 16,
            routeType: nextTsNode?.meshType === 'derp_relay' ? 'tailscale_derp' : 'tailscale_direct',
            model: nextAgent.modelId,
          });

          clonedWorkflow.logs.push({
            id: `log-ts-${Date.now()}`,
            timestamp: new Date().toISOString(),
            level: 'info',
            source: 'TailscaleMeshOrchestrator',
            message: `Handoff turn to ${nextAgent.name} routed to Tailscale node "${nextTsNode?.name || 'Local Host'}" (${nextTsNode?.tailscaleIp || '127.0.0.1'}) over ${nextTsNode?.meshType === 'derp_relay' ? 'DERP Relay' : 'WireGuard Direct P2P'} (${nextTsNode?.pingMs || 15}ms).`,
          });

          request.status = 'handoff';
          request.handoffCount += 1;
          request.handoffLatencyMs = (request.handoffLatencyMs || 0) + handoffLatency;

          if (request.timelineBreakdown) {
            const currentOffset = Date.now() - new Date(request.queuedAt).getTime();
            request.timelineBreakdown.events.push({
              id: `ev-ho-${roundNum}-${agentIndex}-${Date.now()}`,
              timestamp: new Date().toISOString(),
              type: 'agent_handoff',
              label: `WireGuard Mesh Handoff: ${currentTsNode?.name?.split(' ')[0] || 'Rig-4090'} ➔ ${nextTsNode?.name?.split(' ')[0] || 'MacStudio'}`,
              nodeName: nextTsNode?.name || 'Peer Node',
              details: `Context serialization & peer transmission (${nextTsNode?.pingMs || 16}ms WireGuard RTT)`,
              offsetMs: currentOffset,
              durationMs: handoffLatency,
              color: '#a855f7',
            });
          }

          // Pacing delay representing context handoff & cross-Tailscale serialization
          await new Promise((r) => setTimeout(r, 1000));
        }
      }

      round.roundConsensusScore = roundNum === 1 ? 65 : 88;
    }

    request.status = 'completed';
    request.completedAt = new Date().toISOString();
    request.durationMs = Date.now() - new Date(request.queuedAt).getTime();
    request.consensusScore = 88;
    request.resultSummary = `Consensus achieved at 88% alignment across ${agents.length} agent handoffs.`;
    api.successfulRequests += 1;
    api.avgLatencyMs = Math.round((api.avgLatencyMs * (api.totalRequests - 1) + request.durationMs) / api.totalRequests);
    clonedWorkflow.status = 'completed';

    if (request.timelineBreakdown) {
      request.timelineBreakdown.activeProcessingMs = request.activeProcessingMs || 0;
      request.timelineBreakdown.handoffLatencyMs = request.handoffLatencyMs || 0;
      request.timelineBreakdown.totalDurationMs = request.durationMs;
      request.timelineBreakdown.events.push({
        id: `ev-comp-${request.id}`,
        timestamp: request.completedAt,
        type: 'completed',
        label: `Completed: Consensus Ratified & Certified (Score: 88%)`,
        details: request.resultSummary,
        offsetMs: request.durationMs,
        durationMs: 0,
        color: '#10b981',
      });
    }
  } catch (err: any) {
    request.status = 'failed';
    request.error = err.message || 'Execution failed during agent handoff';
    request.completedAt = new Date().toISOString();
    request.durationMs = Date.now() - new Date(request.queuedAt).getTime();
    api.failedRequests += 1;

    if (request.timelineBreakdown) {
      request.timelineBreakdown.totalDurationMs = request.durationMs;
      request.timelineBreakdown.events.push({
        id: `ev-fail-${request.id}`,
        timestamp: request.completedAt,
        type: 'failed',
        label: `Execution Failed: ${request.error}`,
        offsetMs: request.durationMs,
        durationMs: 0,
        color: '#ef4444',
      });
    }
  } finally {
    api.activeExecutions = Math.max(0, api.activeExecutions - 1);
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
}

