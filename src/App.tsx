import React, { useState, useEffect, useRef } from 'react';
import {
  Workflow,
  ModelProvider,
  CreateWorkflowPayload,
  WorkflowStreamEvent,
  PublishedApi,
  OrchestratorRequest,
  WorkflowTemplate,
  BatchJob,
} from './types/index.ts';
import {
  fetchWorkflows,
  fetchWorkflowById,
  createWorkflow,
  startWorkflow,
  pauseWorkflow,
  deleteWorkflow,
  fetchProviders,
  testProvider,
  updateProvider,
  addProvider,
  deleteProvider,
  subscribeToWorkflowStream,
  fetchPublishedApis,
  publishApi,
  updatePublishedApi,
  deletePublishedApi,
  fetchOrchestratorRequests,
  dispatchOrchestratorRequest,
  cancelOrchestratorRequest,
  fetchBatchJobs,
  createBatchJob,
  startBatchJob,
  pauseBatchJob,
  resetBatchJob,
  deleteBatchJob,
} from './services/apiClient.ts';
import { Navbar } from './components/Navbar.tsx';
import { WorkflowList } from './components/WorkflowList.tsx';
import { WorkflowDetail } from './components/WorkflowDetail.tsx';
import { NewWorkflowModal } from './components/NewWorkflowModal.tsx';
import { ProvidersConfigModal } from './components/ProvidersConfigModal.tsx';
import { ApiExplorerModal } from './components/ApiExplorerModal.tsx';
import { ExportReportModal } from './components/ExportReportModal.tsx';
import { AnalyticsModal } from './components/AnalyticsModal.tsx';
import { ApiPublisherManagement } from './components/ApiPublisherManagement.tsx';
import { RequestOrchestrator } from './components/RequestOrchestrator.tsx';
import { WorkflowTemplates } from './components/WorkflowTemplates.tsx';
import { SystemMonitorOverlay } from './components/SystemMonitorOverlay.tsx';

export default function App() {
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [activeWorkflowId, setActiveWorkflowId] = useState<string | null>(null);
  const [activeWorkflow, setActiveWorkflow] = useState<Workflow | null>(null);
  const [providers, setProviders] = useState<ModelProvider[]>([]);
  const [activeNavTab, setActiveNavTab] = useState<'workflows' | 'detail' | 'providers' | 'api' | 'publisher' | 'orchestrator' | 'templates'>('workflows');

  const [publishedApis, setPublishedApis] = useState<PublishedApi[]>([]);
  const [orchestratorRequests, setOrchestratorRequests] = useState<OrchestratorRequest[]>([]);
  const [batchJobs, setBatchJobs] = useState<BatchJob[]>([]);

  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [isProvidersModalOpen, setIsProvidersModalOpen] = useState(false);
  const [isApiModalOpen, setIsApiModalOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isAnalyticsModalOpen, setIsAnalyticsModalOpen] = useState(false);
  const [analyticsWorkflow, setAnalyticsWorkflow] = useState<Workflow | null>(null);
  const [isSystemMonitorOpen, setIsSystemMonitorOpen] = useState(false);

  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingAgentName, setStreamingAgentName] = useState<string>('');

  const streamUnsubscribeRef = useRef<(() => void) | null>(null);

  // Initial data loading
  useEffect(() => {
    loadWorkflows();
    loadProviders();
    loadPublishedApis();
    loadOrchestratorRequests();
    loadBatchJobs();

    // Periodic polling for orchestrator queue updates
    const interval = setInterval(() => {
      loadOrchestratorRequests();
      loadBatchJobs();
    }, 2500);

    return () => clearInterval(interval);
  }, []);

  const loadWorkflows = async () => {
    try {
      const data = await fetchWorkflows();
      setWorkflows(data);
    } catch (err) {
      console.error('Error fetching workflows:', err);
    }
  };

  const loadProviders = async () => {
    try {
      const data = await fetchProviders();
      setProviders(data);
    } catch (err) {
      console.error('Error fetching providers:', err);
    }
  };

  const loadPublishedApis = async () => {
    try {
      const data = await fetchPublishedApis();
      setPublishedApis(data);
    } catch (err) {
      console.error('Error fetching published APIs:', err);
    }
  };

  const loadOrchestratorRequests = async () => {
    try {
      const data = await fetchOrchestratorRequests();
      setOrchestratorRequests(data);
    } catch (err) {
      console.error('Error fetching orchestrator requests:', err);
    }
  };

  const loadBatchJobs = async () => {
    try {
      const data = await fetchBatchJobs();
      setBatchJobs(data);
    } catch (err) {
      console.error('Error fetching batch jobs:', err);
    }
  };

  // Manage active workflow selection and streaming
  useEffect(() => {
    if (!activeWorkflowId) {
      setActiveWorkflow(null);
      if (streamUnsubscribeRef.current) {
        streamUnsubscribeRef.current();
        streamUnsubscribeRef.current = null;
      }
      setIsStreaming(false);
      return;
    }

    const loadActiveWorkflow = async () => {
      try {
        const wf = await fetchWorkflowById(activeWorkflowId);
        setActiveWorkflow(wf);

        // If workflow is running, attach SSE stream listener
        if (wf.status === 'running') {
          setupStreamListener(activeWorkflowId);
        }
      } catch (err) {
        console.error('Error loading workflow detail:', err);
      }
    };

    loadActiveWorkflow();

    return () => {
      if (streamUnsubscribeRef.current) {
        streamUnsubscribeRef.current();
        streamUnsubscribeRef.current = null;
      }
    };
  }, [activeWorkflowId]);

  const setupStreamListener = (workflowId: string) => {
    if (streamUnsubscribeRef.current) {
      streamUnsubscribeRef.current();
    }

    setIsStreaming(true);

    const unsubscribe = subscribeToWorkflowStream(
      workflowId,
      (event: WorkflowStreamEvent) => {
        handleStreamEvent(event);
      },
      (err) => {
        console.warn('SSE stream error, retrying...', err);
      }
    );

    streamUnsubscribeRef.current = unsubscribe;
  };

  const handleStreamEvent = (event: WorkflowStreamEvent) => {
    if (event.type === 'turn_started') {
      setStreamingAgentName(event.data?.agentName || 'Agent');
      setIsStreaming(true);
    } else if (event.type === 'turn_completed') {
      const turn = event.data?.turn;
      if (!turn) return;

      setActiveWorkflow((prev) => {
        if (!prev) return null;
        const updatedRounds = [...(prev.rounds || [])];
        let targetRound = updatedRounds.find((r) => r.roundNumber === turn.roundNumber);
        if (!targetRound) {
          targetRound = {
            roundNumber: turn.roundNumber,
            title: `Round ${turn.roundNumber}`,
            focusTopic: `Dialectic Argumentation Round ${turn.roundNumber}`,
            turns: [turn],
            roundConsensusScore: 0,
          };
          updatedRounds.push(targetRound);
        } else {
          // Avoid duplicate turn insertion
          const existingTurns = targetRound.turns || [];
          if (!existingTurns.some((t) => t.id === turn.id)) {
            targetRound.turns = [...existingTurns, turn];
          }
        }

        const newLog = {
          id: `log-${Date.now()}`,
          timestamp: new Date().toISOString(),
          level: 'debate' as const,
          source: turn.agentName,
          message: `Emitted ${(turn.argumentNode?.type || 'argument').toUpperCase()}: "${turn.argumentNode?.title || 'Argument step'}" (${turn.executionTimeMs}ms)`,
        };

        return {
          ...prev,
          rounds: updatedRounds,
          logs: [...(prev.logs || []), newLog],
        };
      });
    } else if (event.type === 'round_completed') {
      const { round, pairwiseAgreements } = event.data;
      setActiveWorkflow((prev) => {
        if (!prev) return null;
        const currentRounds = prev.rounds || [];
        const updatedRounds = currentRounds.map((r) =>
          r.roundNumber === round.roundNumber ? { ...r, ...round } : r
        );
        return {
          ...prev,
          rounds: updatedRounds,
          pairwiseAgreements: pairwiseAgreements || prev.pairwiseAgreements || [],
        };
      });
    } else if (event.type === 'workflow_completed') {
      const { workflow } = event.data;
      if (workflow) {
        setActiveWorkflow(workflow);
      }
      setIsStreaming(false);
      setStreamingAgentName('');
      loadWorkflows();
      loadOrchestratorRequests();
    } else if (event.type === 'workflow_error') {
      setIsStreaming(false);
      setStreamingAgentName('');
    }
  };

  const handleSelectWorkflow = (id: string) => {
    setActiveWorkflowId(id);
    setActiveNavTab('detail');
  };

  const handleStartWorkflowAction = async (id: string) => {
    try {
      await startWorkflow(id);
      loadWorkflows();
      if (activeWorkflowId === id) {
        setupStreamListener(id);
        const updated = await fetchWorkflowById(id);
        setActiveWorkflow(updated);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handlePauseWorkflowAction = async (id: string) => {
    try {
      await pauseWorkflow(id);
      setIsStreaming(false);
      loadWorkflows();
      if (activeWorkflowId === id) {
        const updated = await fetchWorkflowById(id);
        setActiveWorkflow(updated);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteWorkflowAction = async (id: string) => {
    try {
      await deleteWorkflow(id);
      if (activeWorkflowId === id) {
        setActiveWorkflowId(null);
        setActiveNavTab('workflows');
      }
      loadWorkflows();
    } catch (err) {
      console.error(err);
    }
  };

  const handleCreateWorkflowAction = async (payload: CreateWorkflowPayload) => {
    try {
      const created = await createWorkflow(payload);
      await loadWorkflows();
      setActiveWorkflowId(created.id);
      setActiveNavTab('detail');
      if (payload.autoStart) {
        setupStreamListener(created.id);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleTestProviderAction = async (id: string) => {
    return await testProvider(id);
  };

  const handleUpdateProviderAction = async (id: string, updates: Partial<ModelProvider>) => {
    const updated = await updateProvider(id, updates);
    setProviders((prev) => prev.map((p) => (p.id === id ? updated : p)));
    return updated;
  };

  const handleAddProviderAction = async (payload: Partial<ModelProvider>) => {
    const prov = await addProvider(payload);
    await loadProviders();
    return prov;
  };

  const handleDeleteProviderAction = async (id: string) => {
    await deleteProvider(id);
    await loadProviders();
  };

  // API Publisher Handlers
  const handlePublishApiAction = async (payload: any) => {
    const api = await publishApi(payload);
    await loadPublishedApis();
    return api;
  };

  const handleUpdateApiAction = async (id: string, updates: Partial<PublishedApi>) => {
    const updated = await updatePublishedApi(id, updates);
    setPublishedApis((prev) => prev.map((a) => (a.id === id ? updated : a)));
    return updated;
  };

  const handleDeleteApiAction = async (id: string) => {
    await deletePublishedApi(id);
    await loadPublishedApis();
  };

  // Request Orchestrator Handlers
  const handleDispatchAction = async (payload: { apiId: string; taskTitle: string; priority: string }) => {
    const req = await dispatchOrchestratorRequest(payload);
    await loadOrchestratorRequests();
    await loadPublishedApis();
    setActiveNavTab('orchestrator');
    return req;
  };

  const handleCancelRequestAction = async (id: string) => {
    await cancelOrchestratorRequest(id);
    await loadOrchestratorRequests();
  };

  // Batch Job Handlers
  const handleCreateBatchAction = async (payload: {
    title: string;
    description?: string;
    executionMode: 'concurrent' | 'sequential';
    concurrencyLimit?: number;
    tasks: Array<{
      taskTitle: string;
      apiId: string;
      priority: 'low' | 'normal' | 'high' | 'critical';
      dependsOnTaskId?: string;
      customParameters?: Record<string, any>;
    }>;
  }) => {
    const batch = await createBatchJob(payload);
    await loadBatchJobs();
    return batch;
  };

  const handleStartBatchAction = async (id: string) => {
    await startBatchJob(id);
    await loadBatchJobs();
    await loadOrchestratorRequests();
  };

  const handlePauseBatchAction = async (id: string) => {
    await pauseBatchJob(id);
    await loadBatchJobs();
  };

  const handleResetBatchAction = async (id: string) => {
    await resetBatchJob(id);
    await loadBatchJobs();
  };

  const handleDeleteBatchAction = async (id: string) => {
    await deleteBatchJob(id);
    await loadBatchJobs();
  };

  const handleSpinUpWorkflowFromTemplate = async (template: WorkflowTemplate) => {
    try {
      const newWf = await createWorkflow({
        title: template.title,
        taskDescription: template.detailedOverview || template.description,
        protocol: template.protocol,
        agents: template.agents,
        maxRounds: template.defaultRounds,
        consensusThreshold: template.consensusThreshold,
        autoStart: true,
      });
      await loadWorkflows();
      setActiveWorkflowId(newWf.id);
      setActiveNavTab('detail');
    } catch (err) {
      console.error('Failed to spin up workflow from template:', err);
    }
  };

  const openAnalyticsForWorkflow = (wf: Workflow) => {
    setAnalyticsWorkflow(wf);
    setIsAnalyticsModalOpen(true);
  };

  const activeExecutionsCount = orchestratorRequests.filter(
    (r) => r.status === 'executing' || r.status === 'handoff'
  ).length;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans">
      {/* Top Navigation */}
      <Navbar
        activeTab={activeNavTab}
        setActiveTab={(tab) => {
          setActiveNavTab(tab);
          if (tab === 'workflows') {
            setActiveWorkflowId(null);
          } else if (tab === 'providers') {
            setIsProvidersModalOpen(true);
          } else if (tab === 'api') {
            setIsApiModalOpen(true);
          }
        }}
        onNewWorkflow={() => setIsNewModalOpen(true)}
        onOpenProviders={() => setIsProvidersModalOpen(true)}
        onOpenApiExplorer={() => setIsApiModalOpen(true)}
        onOpenSystemMonitor={() => setIsSystemMonitorOpen(true)}
        isStreaming={isStreaming}
        activeExecutionsCount={activeExecutionsCount}
      />

      {/* Main Content Area */}
      <main className="flex-1">
        {activeNavTab === 'detail' && activeWorkflow ? (
          <WorkflowDetail
            workflow={activeWorkflow}
            onBack={() => {
              setActiveWorkflowId(null);
              setActiveNavTab('workflows');
            }}
            onStart={() => handleStartWorkflowAction(activeWorkflow.id)}
            onPause={() => handlePauseWorkflowAction(activeWorkflow.id)}
            onRestart={() => handleStartWorkflowAction(activeWorkflow.id)}
            onOpenExport={() => setIsExportModalOpen(true)}
            onOpenApiExplorer={() => setIsApiModalOpen(true)}
            onOpenAnalytics={() => openAnalyticsForWorkflow(activeWorkflow)}
            isStreamingTurn={isStreaming}
            currentStreamingAgent={streamingAgentName}
          />
        ) : activeNavTab === 'templates' ? (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
            <WorkflowTemplates
              onSpinUpWorkflow={handleSpinUpWorkflowFromTemplate}
              onOpenSystemMonitor={() => setIsSystemMonitorOpen(true)}
            />
          </div>
        ) : activeNavTab === 'publisher' ? (
          <ApiPublisherManagement
            publishedApis={publishedApis}
            workflows={workflows}
            onPublishApi={handlePublishApiAction}
            onUpdateApi={handleUpdateApiAction}
            onDeleteApi={handleDeleteApiAction}
            onTestDispatch={(apiId) => {
              const api = publishedApis.find((a) => a.id === apiId);
              handleDispatchAction({
                apiId,
                taskTitle: `Orchestrated Execution: ${api?.name || 'Consensus Evaluation'}`,
                priority: 'high',
              });
            }}
            onNavigateToOrchestrator={() => setActiveNavTab('orchestrator')}
          />
        ) : activeNavTab === 'orchestrator' ? (
          <RequestOrchestrator
            requests={orchestratorRequests}
            publishedApis={publishedApis}
            batchJobs={batchJobs}
            onDispatchTest={handleDispatchAction}
            onCancelRequest={handleCancelRequestAction}
            onRefresh={() => {
              loadOrchestratorRequests();
              loadBatchJobs();
            }}
            onCreateBatch={handleCreateBatchAction}
            onStartBatch={handleStartBatchAction}
            onPauseBatch={handlePauseBatchAction}
            onResetBatch={handleResetBatchAction}
            onDeleteBatch={handleDeleteBatchAction}
            onNavigateToApiPublisher={() => setActiveNavTab('publisher')}
          />
        ) : (
          <WorkflowList
            workflows={workflows}
            onSelectWorkflow={handleSelectWorkflow}
            onNewWorkflow={() => setIsNewModalOpen(true)}
            onStartWorkflow={handleStartWorkflowAction}
            onDeleteWorkflow={handleDeleteWorkflowAction}
            onOpenAnalytics={openAnalyticsForWorkflow}
            onOpenTemplates={() => setActiveNavTab('templates')}
            onOpenSystemMonitor={() => setIsSystemMonitorOpen(true)}
          />
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-900 bg-slate-950/60 py-4 px-6 text-center text-xs text-slate-500">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-400">NexusDialectic</span>
            <span>·</span>
            <span>Autonomous Local LLM Agent Orchestration & Consensus Protocol</span>
          </div>
          <div className="flex items-center gap-4 text-slate-400 font-mono text-[11px]">
            <span>Ollama · LM Studio · vLLM · Gemini</span>
            <button
              onClick={() => setActiveNavTab('templates')}
              className="text-indigo-400 hover:text-indigo-300 transition-colors"
            >
              Templates Library
            </button>
            <span>·</span>
            <button
              onClick={() => setIsSystemMonitorOpen(true)}
              className="text-emerald-400 hover:text-emerald-300 transition-colors"
            >
              System Health
            </button>
            <span>·</span>
            <button
              onClick={() => setActiveNavTab('publisher')}
              className="text-indigo-400 hover:text-indigo-300 transition-colors"
            >
              API Publisher
            </button>
            <span>·</span>
            <button
              onClick={() => setActiveNavTab('orchestrator')}
              className="text-indigo-400 hover:text-indigo-300 transition-colors"
            >
              Request Orchestrator
            </button>
            <span>·</span>
            <button
              onClick={() => setIsApiModalOpen(true)}
              className="text-slate-400 hover:text-white transition-colors"
            >
              REST/SSE Docs
            </button>
          </div>
        </div>
      </footer>

      {/* Modals */}
      <NewWorkflowModal
        isOpen={isNewModalOpen}
        onClose={() => setIsNewModalOpen(false)}
        onSubmit={handleCreateWorkflowAction}
        providers={providers}
      />

      <ProvidersConfigModal
        isOpen={isProvidersModalOpen}
        onClose={() => setIsProvidersModalOpen(false)}
        providers={providers}
        onTestProvider={handleTestProviderAction}
        onUpdateProvider={handleUpdateProviderAction}
        onAddProvider={handleAddProviderAction}
        onDeleteProvider={handleDeleteProviderAction}
        onOpenSystemMonitor={() => setIsSystemMonitorOpen(true)}
      />

      <ApiExplorerModal
        isOpen={isApiModalOpen}
        onClose={() => setIsApiModalOpen(false)}
        activeWorkflowId={activeWorkflow?.id}
      />

      <SystemMonitorOverlay
        isOpen={isSystemMonitorOpen}
        onClose={() => setIsSystemMonitorOpen(false)}
      />

      {activeWorkflow && (
        <ExportReportModal
          isOpen={isExportModalOpen}
          onClose={() => setIsExportModalOpen(false)}
          workflow={activeWorkflow}
        />
      )}

      {analyticsWorkflow && (
        <AnalyticsModal
          isOpen={isAnalyticsModalOpen}
          onClose={() => {
            setIsAnalyticsModalOpen(false);
            setAnalyticsWorkflow(null);
          }}
          workflow={analyticsWorkflow}
        />
      )}
    </div>
  );
}
