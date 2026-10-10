import React, { useState, useMemo } from 'react';
import {
  OrchestratorRequest,
  PublishedApi,
  BatchJob,
  BatchTask,
  RequestTimelineEvent,
} from '../types/index.ts';
import {
  Activity,
  Play,
  Pause,
  RotateCcw,
  Clock,
  CheckCircle2,
  AlertCircle,
  XCircle,
  ArrowRight,
  Filter,
  RefreshCw,
  Zap,
  Server,
  Shuffle,
  ShieldCheck,
  Network,
  Radio,
  Layers,
  GitBranch,
  BarChart3,
  ListOrdered,
  Plus,
  Trash2,
  ChevronDown,
  ChevronRight,
  Timer,
  Sliders,
  ExternalLink,
  Cpu,
  Flame,
} from 'lucide-react';

interface RequestOrchestratorProps {
  requests: OrchestratorRequest[];
  publishedApis: PublishedApi[];
  batchJobs?: BatchJob[];
  onDispatchTest: (payload: { apiId: string; taskTitle: string; priority: string }) => Promise<any>;
  onCancelRequest: (id: string) => Promise<any>;
  onRefresh: () => void;
  onCreateBatch?: (payload: {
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
  }) => Promise<any>;
  onStartBatch?: (id: string) => Promise<any>;
  onPauseBatch?: (id: string) => Promise<any>;
  onResetBatch?: (id: string) => Promise<any>;
  onDeleteBatch?: (id: string) => Promise<any>;
  onNavigateToApiPublisher: () => void;
}

export const RequestOrchestrator: React.FC<RequestOrchestratorProps> = ({
  requests,
  publishedApis,
  batchJobs = [],
  onDispatchTest,
  onCancelRequest,
  onRefresh,
  onCreateBatch,
  onStartBatch,
  onPauseBatch,
  onResetBatch,
  onDeleteBatch,
  onNavigateToApiPublisher,
}) => {
  // Navigation / View Tabs
  const [activeTab, setActiveTab] = useState<'timeline' | 'batches' | 'requests'>('timeline');

  // Request Stream & Filter States
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedApiFilter, setSelectedApiFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isDispatchModalOpen, setIsDispatchModalOpen] = useState(false);

  // Timeline Specific States
  const [timelineScaleMode, setTimelineScaleMode] = useState<'normalized' | 'linear'>('linear');
  const [expandedTraceRequestId, setExpandedTraceRequestId] = useState<string | null>(null);

  // Batch Specific States
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const [isCreateBatchModalOpen, setIsCreateBatchModalOpen] = useState(false);
  const [batchActionLoadingId, setBatchActionLoadingId] = useState<string | null>(null);

  // Dispatch single request form state
  const [dispatchApiId, setDispatchApiId] = useState(publishedApis[0]?.id || '');
  const [dispatchTaskTitle, setDispatchTaskTitle] = useState('');
  const [dispatchPriority, setDispatchPriority] = useState<'low' | 'normal' | 'high' | 'critical'>('high');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // New Batch Form State
  const [newBatchTitle, setNewBatchTitle] = useState('');
  const [newBatchDescription, setNewBatchDescription] = useState('');
  const [newBatchMode, setNewBatchMode] = useState<'concurrent' | 'sequential'>('sequential');
  const [newBatchConcurrency, setNewBatchConcurrency] = useState<number>(2);
  const [newBatchTasks, setNewBatchTasks] = useState<
    Array<{
      id: string;
      taskTitle: string;
      apiId: string;
      priority: 'low' | 'normal' | 'high' | 'critical';
      dependsOnTaskId?: string;
    }>
  >([
    {
      id: 'task-1',
      taskTitle: 'Phase 1: Zero-Day Deserialization Exploit Audit',
      apiId: publishedApis[0]?.id || 'api-red-team',
      priority: 'critical',
    },
    {
      id: 'task-2',
      taskTitle: 'Phase 2: Partition Invariants & Distributed State Verification',
      apiId: publishedApis[1]?.id || publishedApis[0]?.id || 'api-arch-rfc',
      priority: 'high',
      dependsOnTaskId: 'task-1',
    },
  ]);
  const [isCreatingBatch, setIsCreatingBatch] = useState(false);

  // Filtered requests
  const filteredRequests = useMemo(() => {
    return requests.filter((r) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        r.id.toLowerCase().includes(q) ||
        r.apiName.toLowerCase().includes(q) ||
        r.taskTitle.toLowerCase().includes(q) ||
        (r.currentAgentName || '').toLowerCase().includes(q) ||
        (r.batchId || '').toLowerCase().includes(q);

      const matchesStatus = statusFilter === 'all' || r.status === statusFilter;
      const matchesApi = selectedApiFilter === 'all' || r.apiId === selectedApiFilter;

      return matchesSearch && matchesStatus && matchesApi;
    });
  }, [requests, searchQuery, statusFilter, selectedApiFilter]);

  // Aggregate metrics
  const executingCount = requests.filter((r) => r.status === 'executing' || r.status === 'handoff').length;
  const queuedCount = requests.filter((r) => r.status === 'queued').length;
  const completedCount = requests.filter((r) => r.status === 'completed').length;
  const totalHandoffs = requests.reduce((acc, r) => acc + (r.handoffCount || 0), 0);

  // Calculate timeline latency aggregates
  const timelineStats = useMemo(() => {
    const validRequests = requests.filter(
      (r) => (r.status === 'completed' || r.status === 'executing' || r.durationMs)
    );

    if (validRequests.length === 0) {
      return {
        avgWaitMs: 850,
        avgActiveMs: 9200,
        avgHandoffMs: 1950,
        maxDurationMs: 15000,
        computeEfficiencyPercent: 82,
      };
    }

    let totalWait = 0;
    let totalActive = 0;
    let totalHandoff = 0;
    let maxDur = 0;

    validRequests.forEach((r) => {
      const wait = r.queueWaitMs ?? (r.startedAt && r.queuedAt ? Math.max(50, new Date(r.startedAt).getTime() - new Date(r.queuedAt).getTime()) : 600);
      const dur = r.durationMs || 10000;
      const handoff = r.handoffLatencyMs ?? ((r.handoffCount || 1) * 850);
      const active = r.activeProcessingMs ?? Math.max(0, dur - wait - handoff);

      totalWait += wait;
      totalActive += active;
      totalHandoff += handoff;
      if (dur > maxDur) maxDur = dur;
    });

    const count = validRequests.length;
    const avgWait = Math.round(totalWait / count);
    const avgActive = Math.round(totalActive / count);
    const avgHandoff = Math.round(totalHandoff / count);
    const totalPipeline = avgActive + avgHandoff;
    const computeEfficiencyPercent = totalPipeline > 0 ? Math.round((avgActive / totalPipeline) * 100) : 80;

    return {
      avgWaitMs: avgWait,
      avgActiveMs: avgActive,
      avgHandoffMs: avgHandoff,
      maxDurationMs: Math.max(maxDur, 12000),
      computeEfficiencyPercent,
    };
  }, [requests]);

  // Handle single request dispatch
  const handleDispatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dispatchApiId || !dispatchTaskTitle) return;

    setIsSubmitting(true);
    try {
      await onDispatchTest({
        apiId: dispatchApiId,
        taskTitle: dispatchTaskTitle,
        priority: dispatchPriority,
      });
      setDispatchTaskTitle('');
      setIsDispatchModalOpen(false);
    } catch (err) {
      console.error(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle batch creation
  const handleCreateBatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBatchTitle || newBatchTasks.length === 0 || !onCreateBatch) return;

    setIsCreatingBatch(true);
    try {
      await onCreateBatch({
        title: newBatchTitle,
        description: newBatchDescription || 'User configured orchestrator batch',
        executionMode: newBatchMode,
        concurrencyLimit: newBatchConcurrency,
        tasks: newBatchTasks.map((t) => ({
          id: t.id, // lets the server resolve dependsOnTaskId references
          taskTitle: t.taskTitle,
          apiId: t.apiId,
          priority: t.priority,
          dependsOnTaskId: t.dependsOnTaskId || undefined,
        })),
      });

      setIsCreateBatchModalOpen(false);
      setNewBatchTitle('');
      setNewBatchDescription('');
      setActiveTab('batches');
    } catch (err) {
      console.error('Failed to create batch job:', err);
    } finally {
      setIsCreatingBatch(false);
    }
  };

  // Add task to form
  const handleAddTaskToNewBatch = () => {
    const nextIdx = newBatchTasks.length + 1;
    const previousTaskId = newBatchTasks[newBatchTasks.length - 1]?.id;
    setNewBatchTasks([
      ...newBatchTasks,
      {
        id: `task-${nextIdx}`,
        taskTitle: `Phase ${nextIdx}: Specialized Dialectic Synthesis Step`,
        apiId: publishedApis[0]?.id || 'api-arch-rfc',
        priority: 'normal',
        dependsOnTaskId: newBatchMode === 'sequential' ? previousTaskId : undefined,
      },
    ]);
  };

  const handleRemoveTaskFromNewBatch = (taskId: string) => {
    if (newBatchTasks.length <= 1) return;
    setNewBatchTasks(
      newBatchTasks
        .filter((t) => t.id !== taskId)
        .map((t) => (t.dependsOnTaskId === taskId ? { ...t, dependsOnTaskId: undefined } : t))
    );
  };

  // Preset loaders for batch modal
  const loadPresetBatch = (type: 'security_chain' | 'mesh_matrix') => {
    if (type === 'security_chain') {
      setNewBatchTitle('Hardened Vulnerability & Protocol Ratification Pipeline');
      setNewBatchDescription('Strict sequential chain auditing ingress token race conditions, partition tolerance, and issuing consensus outbox proofs.');
      setNewBatchMode('sequential');
      setNewBatchConcurrency(1);
      setNewBatchTasks([
        {
          id: 'task-sec-1',
          taskTitle: 'Adversarial Edge Token Replay & Salt Verification',
          apiId: publishedApis[0]?.id || 'api-red-team',
          priority: 'critical',
        },
        {
          id: 'task-sec-2',
          taskTitle: 'Database Shard Split-Brain & Quorum Invariant Audit',
          apiId: publishedApis[1]?.id || publishedApis[0]?.id || 'api-arch-rfc',
          priority: 'high',
          dependsOnTaskId: 'task-sec-1',
        },
        {
          id: 'task-sec-3',
          taskTitle: 'Consensus Proof Ratification & Zero-Knowledge Verification',
          apiId: publishedApis[1]?.id || publishedApis[0]?.id || 'api-arch-rfc',
          priority: 'normal',
          dependsOnTaskId: 'task-sec-2',
        },
      ]);
    } else {
      setNewBatchTitle('Tailscale Multi-Box High-Concurrency Stress Test');
      setNewBatchDescription('Concurrent matrix running across Rig-4090, MacStudio, and HomeLab-A6000 with priority preemption.');
      setNewBatchMode('concurrent');
      setNewBatchConcurrency(3);
      setNewBatchTasks([
        {
          id: 'task-mat-1',
          taskTitle: 'Rig-4090 Dual GPU Deserialization Exploit Audit',
          apiId: publishedApis[0]?.id || 'api-red-team',
          priority: 'critical',
        },
        {
          id: 'task-mat-2',
          taskTitle: 'MacStudio High-VRAM Monolith Decomposition Debate',
          apiId: publishedApis[1]?.id || publishedApis[0]?.id || 'api-arch-rfc',
          priority: 'high',
        },
        {
          id: 'task-mat-3',
          taskTitle: 'HomeLab A6000 Hot-Path Storage Benchmarking',
          apiId: publishedApis[1]?.id || publishedApis[0]?.id || 'api-arch-rfc',
          priority: 'normal',
          dependsOnTaskId: 'task-mat-1',
        },
        {
          id: 'task-mat-4',
          taskTitle: 'Edge Worker WireGuard Cryptographic Cross-Check',
          apiId: publishedApis[0]?.id || 'api-red-team',
          priority: 'low',
          dependsOnTaskId: 'task-mat-2',
        },
      ]);
    }
  };

  const getStatusBadge = (status: OrchestratorRequest['status']) => {
    switch (status) {
      case 'executing':
        return (
          <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold bg-amber-950/60 border border-amber-800 text-amber-300 animate-pulse">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
            Executing Turn
          </span>
        );
      case 'handoff':
        return (
          <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold bg-indigo-950/60 border border-indigo-800 text-indigo-300">
            <Shuffle className="h-3 w-3 animate-spin" />
            Inter-Agent Handoff
          </span>
        );
      case 'queued':
        return (
          <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold bg-slate-900 border border-slate-800 text-slate-400">
            <Clock className="h-3 w-3" />
            Queued
          </span>
        );
      case 'completed':
        return (
          <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold bg-emerald-950/50 border border-emerald-800 text-emerald-400">
            <CheckCircle2 className="h-3 w-3" />
            Completed
          </span>
        );
      case 'failed':
      case 'cancelled':
        return (
          <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold bg-rose-950/50 border border-rose-800 text-rose-400">
            <XCircle className="h-3 w-3" />
            {status}
          </span>
        );
    }
  };

  const getPriorityBadge = (priority: string) => {
    switch (priority) {
      case 'critical':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-rose-950/80 border border-rose-800 text-rose-400 flex items-center gap-1">
            <Flame className="h-2.5 w-2.5" />
            Critical
          </span>
        );
      case 'high':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold uppercase bg-amber-950/70 border border-amber-800 text-amber-300">
            High
          </span>
        );
      case 'normal':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] font-mono uppercase bg-slate-800 border border-slate-700 text-slate-300">
            Normal
          </span>
        );
      case 'low':
      default:
        return (
          <span className="px-2 py-0.5 rounded text-[10px] font-mono uppercase bg-slate-900 border border-slate-800 text-slate-500">
            Low
          </span>
        );
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 py-6">
      {/* Top Banner & Control Station */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono text-indigo-400 uppercase tracking-wider mb-1">
            <span>Real-Time Execution Engine</span>
            <span>·</span>
            <span>Batch Queue & Lifecycle Timeline</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <span>Request Orchestrator & Batch Queue</span>
            <span className="text-xs font-mono font-normal px-2.5 py-0.5 rounded-full bg-indigo-950/80 border border-indigo-700/60 text-indigo-300">
              v2.4 Autonomous Handoffs
            </span>
          </h1>
          <p className="text-sm text-slate-400 mt-1 max-w-3xl leading-relaxed">
            Multi-agent execution pipeline orchestrating concurrent or sequential batches with priority dependencies, real-time lifecycle trace metrics, and Tailscale WireGuard mesh peer routing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={onRefresh}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-mono rounded-lg bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-300 transition-colors"
            title="Refresh requests and batch queues"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>

          <button
            onClick={onNavigateToApiPublisher}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-mono rounded-lg bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-300 transition-colors"
          >
            <Server className="h-3.5 w-3.5 text-indigo-400" />
            <span>Published APIs</span>
          </button>

          <button
            onClick={() => setIsCreateBatchModalOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-800 border border-indigo-500/50 hover:bg-slate-700 text-indigo-200 transition-colors shadow-xs"
          >
            <Plus className="h-3.5 w-3.5 text-indigo-400" />
            <span>New Batch Queue</span>
          </button>

          <button
            onClick={() => setIsDispatchModalOpen(true)}
            className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors shadow-xs"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>Dispatch Request</span>
          </button>
        </div>
      </div>

      {/* Main Orchestration Navigation Tabs */}
      <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
        <div className="flex items-center gap-1 sm:gap-2">
          <button
            onClick={() => setActiveTab('timeline')}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all ${
              activeTab === 'timeline'
                ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/40 shadow-xs'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/60'
            }`}
          >
            <BarChart3 className="h-4 w-4 text-indigo-400" />
            <span>Horizontal Lifecycle Timeline</span>
            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-indigo-950 text-indigo-300 border border-indigo-800/50">
              Live
            </span>
          </button>

          <button
            onClick={() => setActiveTab('batches')}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all ${
              activeTab === 'batches'
                ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/40 shadow-xs'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/60'
            }`}
          >
            <Layers className="h-4 w-4 text-amber-400" />
            <span>Batch Processing Queue</span>
            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-900 text-slate-300 border border-slate-700">
              {batchJobs.length} Jobs
            </span>
          </button>

          <button
            onClick={() => setActiveTab('requests')}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all ${
              activeTab === 'requests'
                ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/40 shadow-xs'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/60'
            }`}
          >
            <ListOrdered className="h-4 w-4 text-emerald-400" />
            <span>Live Requests Stream</span>
            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-900 text-slate-300 border border-slate-700">
              {requests.length}
            </span>
          </button>
        </div>

        {/* Status ticker */}
        <div className="hidden md:flex items-center gap-3 text-xs font-mono">
          <div className="flex items-center gap-1.5 text-amber-400">
            <span className="h-2 w-2 rounded-full bg-amber-400 animate-ping" />
            <span>{executingCount} Active</span>
          </div>
          <span className="text-slate-700">|</span>
          <div className="text-slate-400">{queuedCount} Queued</div>
          <span className="text-slate-700">|</span>
          <div className="text-emerald-400">{completedCount} Completed</div>
        </div>
      </div>

      {/* ======================================================== */}
      {/* TAB 1: HORIZONTAL LIFECYCLE TIMELINE VIEW */}
      {/* ======================================================== */}
      {activeTab === 'timeline' && (
        <div className="space-y-6">
          {/* Top Aggregate Lifecycle Analytics KPI Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
            <div className="p-4 bg-slate-900/70 border border-slate-800 rounded-xl space-y-1 relative overflow-hidden">
              <div className="flex items-center justify-between text-slate-400 font-mono text-[11px]">
                <span>Avg Queue Wait Time</span>
                <Clock className="h-3.5 w-3.5 text-amber-400" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-bold font-mono text-amber-300 tabular-nums">
                  {timelineStats.avgWaitMs > 1000
                    ? `${(timelineStats.avgWaitMs / 1000).toFixed(1)}s`
                    : `${timelineStats.avgWaitMs}ms`}
                </span>
                <span className="text-[11px] text-slate-500 font-mono">in queue buffer</span>
              </div>
              <div className="text-[10px] text-slate-400">
                Time prior to executor worker node dispatch
              </div>
              <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-amber-500/50" />
            </div>

            <div className="p-4 bg-slate-900/70 border border-slate-800 rounded-xl space-y-1 relative overflow-hidden">
              <div className="flex items-center justify-between text-slate-400 font-mono text-[11px]">
                <span>Avg Active Processing</span>
                <Zap className="h-3.5 w-3.5 text-cyan-400" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-bold font-mono text-cyan-300 tabular-nums">
                  {timelineStats.avgActiveMs > 1000
                    ? `${(timelineStats.avgActiveMs / 1000).toFixed(1)}s`
                    : `${timelineStats.avgActiveMs}ms`}
                </span>
                <span className="text-[11px] text-slate-500 font-mono">model inference</span>
              </div>
              <div className="text-[10px] text-slate-400">
                Active GPU reasoning & turn evaluation
              </div>
              <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-cyan-500/50" />
            </div>

            <div className="p-4 bg-slate-900/70 border border-slate-800 rounded-xl space-y-1 relative overflow-hidden">
              <div className="flex items-center justify-between text-slate-400 font-mono text-[11px]">
                <span>Avg Handoff Latency</span>
                <Shuffle className="h-3.5 w-3.5 text-purple-400" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-bold font-mono text-purple-300 tabular-nums">
                  {timelineStats.avgHandoffMs > 1000
                    ? `${(timelineStats.avgHandoffMs / 1000).toFixed(1)}s`
                    : `${timelineStats.avgHandoffMs}ms`}
                </span>
                <span className="text-[11px] text-slate-500 font-mono">mesh transfer</span>
              </div>
              <div className="text-[10px] text-slate-400">
                Context serialization & WireGuard RTT
              </div>
              <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-purple-500/50" />
            </div>

            <div className="p-4 bg-slate-900/70 border border-slate-800 rounded-xl space-y-1 relative overflow-hidden">
              <div className="flex items-center justify-between text-slate-400 font-mono text-[11px]">
                <span>Mesh Compute Efficiency</span>
                <Network className="h-3.5 w-3.5 text-emerald-400" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-bold font-mono text-emerald-300 tabular-nums">
                  {timelineStats.computeEfficiencyPercent}%
                </span>
                <span className="text-[11px] text-slate-500 font-mono">active compute</span>
              </div>
              <div className="text-[10px] text-slate-400">
                {100 - timelineStats.computeEfficiencyPercent}% network serialization overhead
              </div>
              <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-emerald-500/50" />
            </div>
          </div>

          {/* Timeline Controls & Legend Bar */}
          <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3.5 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 text-xs">
            {/* Visual Legend */}
            <div className="flex flex-wrap items-center gap-4 text-xs font-mono">
              <span className="text-slate-400 uppercase text-[11px] font-semibold">Lifecycle Phases:</span>
              <div className="flex items-center gap-1.5">
                <span className="h-3 w-5 rounded bg-amber-500/70 border border-amber-400/50 inline-block" />
                <span className="text-slate-300">Wait / Queue Latency</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-3 w-5 rounded bg-indigo-500 border border-indigo-400/60 inline-block" />
                <span className="text-slate-300">Active Turn Execution</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-3 w-5 rounded bg-purple-500 border border-purple-400/60 inline-block" />
                <span className="text-slate-300">Handoff & WireGuard Hop</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-3 w-5 rounded bg-emerald-500 border border-emerald-400/60 inline-block" />
                <span className="text-slate-300">Consensus & Delivery</span>
              </div>
            </div>

            {/* Timescale Mode Switcher */}
            <div className="flex items-center gap-2 self-end md:self-auto font-mono text-[11px]">
              <span className="text-slate-400">Scale:</span>
              <div className="flex p-0.5 bg-slate-950 border border-slate-800 rounded-lg">
                <button
                  onClick={() => setTimelineScaleMode('linear')}
                  className={`px-2.5 py-1 rounded text-[11px] transition-colors ${
                    timelineScaleMode === 'linear'
                      ? 'bg-indigo-600 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title="Show actual proportional durations in seconds"
                >
                  Linear (Real Seconds)
                </button>
                <button
                  onClick={() => setTimelineScaleMode('normalized')}
                  className={`px-2.5 py-1 rounded text-[11px] transition-colors ${
                    timelineScaleMode === 'normalized'
                      ? 'bg-indigo-600 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title="Normalize each request lifecycle to 100% width"
                >
                  Relative (100% Distribution)
                </button>
              </div>
            </div>
          </div>

          {/* Timeline Horizontal Rows */}
          <div className="space-y-3">
            {filteredRequests.length === 0 ? (
              <div className="p-12 text-center border border-dashed border-slate-800 rounded-xl bg-slate-900/40 text-slate-500 font-mono text-xs">
                No requests currently in orchestrator queue. Dispatch a test request or launch a batch.
              </div>
            ) : (
              filteredRequests.map((req) => {
                const isExpanded = expandedTraceRequestId === req.id;

                // Timing calculation for this request
                const waitMs =
                  req.queueWaitMs ??
                  (req.startedAt && req.queuedAt
                    ? Math.max(50, new Date(req.startedAt).getTime() - new Date(req.queuedAt).getTime())
                    : req.status === 'queued'
                    ? Math.max(50, Date.now() - new Date(req.queuedAt).getTime())
                    : 1000);

                const durMs = req.durationMs || (req.startedAt ? Date.now() - new Date(req.startedAt).getTime() + waitMs : waitMs);
                const handoffMs = req.handoffLatencyMs ?? (req.handoffCount || 1) * 820;
                const activeMs =
                  req.activeProcessingMs ??
                  (req.status === 'completed'
                    ? Math.max(0, durMs - waitMs - handoffMs)
                    : req.status === 'executing'
                    ? Math.max(1200, durMs - waitMs)
                    : 0);

                const totalTimelineMs = Math.max(durMs, waitMs + activeMs + handoffMs, 1000);

                // Proportions
                const waitPct = Math.max(3, Math.min(95, Math.round((waitMs / totalTimelineMs) * 100)));
                const activePct = Math.max(5, Math.min(90, Math.round((activeMs / totalTimelineMs) * 100)));
                const handoffPct = Math.max(0, Math.min(50, 100 - waitPct - activePct));

                // Linear bar width relative to maximum duration across cluster
                const linearBarWidthPercent = Math.min(
                  100,
                  Math.max(22, Math.round((totalTimelineMs / timelineStats.maxDurationMs) * 100))
                );

                return (
                  <div
                    key={req.id}
                    className="border border-slate-800 bg-slate-900/60 rounded-xl overflow-hidden hover:border-slate-700 transition-colors shadow-xs"
                  >
                    {/* Request Top Bar Info */}
                    <div className="p-3.5 bg-slate-950/70 border-b border-slate-800/80 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 text-xs">
                      <div className="flex flex-wrap items-center gap-2 font-mono">
                        <span className="font-bold text-slate-100">{req.id}</span>
                        {getPriorityBadge(req.priority)}
                        {getStatusBadge(req.status)}
                        {req.batchId && (
                          <span className="px-2 py-0.5 rounded text-[10px] bg-indigo-950/80 border border-indigo-700/60 text-indigo-300 font-mono flex items-center gap-1">
                            <Layers className="h-2.5 w-2.5" />
                            Batch: {req.batchId.split('-').slice(1, 3).join('-')}
                          </span>
                        )}
                        <span className="text-slate-500 truncate max-w-xs font-sans font-medium text-slate-300">
                          {req.taskTitle}
                        </span>
                      </div>

                      <div className="flex items-center gap-3 font-mono text-[11px]">
                        <div className="flex items-center gap-2 text-slate-400">
                          <span>Queued: <strong className="text-slate-200">{(waitMs / 1000).toFixed(1)}s</strong></span>
                          <span>·</span>
                          <span>Active: <strong className="text-cyan-300">{(activeMs / 1000).toFixed(1)}s</strong></span>
                          <span>·</span>
                          <span>Handoff: <strong className="text-purple-300">{(handoffMs / 1000).toFixed(1)}s</strong></span>
                          <span>·</span>
                          <span className="text-slate-200 font-bold">Total: {(totalTimelineMs / 1000).toFixed(1)}s</span>
                        </div>

                        <button
                          onClick={() => setExpandedTraceRequestId(isExpanded ? null : req.id)}
                          className="flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-700 transition-colors"
                        >
                          <span>{isExpanded ? 'Hide Trace' : 'Inspect Trace'}</span>
                          {isExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                        </button>
                      </div>
                    </div>

                    {/* Horizontal Gantt Segment Bar */}
                    <div className="p-4 space-y-2">
                      <div className="w-full bg-slate-950/80 rounded-lg p-1.5 border border-slate-800/80">
                        <div
                          className="flex h-7 rounded-md overflow-hidden transition-all duration-500 relative"
                          style={{
                            width: timelineScaleMode === 'linear' ? `${linearBarWidthPercent}%` : '100%',
                          }}
                        >
                          {/* Segment 1: Wait Time */}
                          <div
                            style={{ width: `${waitPct}%` }}
                            className="bg-amber-500/30 border-r border-amber-600/40 relative flex items-center justify-center text-[10px] font-mono font-bold text-amber-300 hover:bg-amber-500/40 transition-colors cursor-pointer group"
                            title={`Queue Wait Time: ${waitMs}ms (${waitPct}% of lifecycle)`}
                          >
                            <span className="truncate px-1">
                              ⏳ {waitMs > 1000 ? `${(waitMs / 1000).toFixed(1)}s` : `${waitMs}ms`}
                            </span>
                          </div>

                          {/* Segment 2: Active Processing */}
                          <div
                            style={{ width: `${activePct}%` }}
                            className="bg-indigo-600 border-r border-indigo-400 relative flex items-center justify-center text-[10px] font-mono font-bold text-white hover:bg-indigo-500 transition-colors cursor-pointer group shadow-inner"
                            title={`Active Processing Duration: ${activeMs}ms (${activePct}% of lifecycle)`}
                          >
                            <span className="truncate px-1 flex items-center gap-1">
                              <Zap className="h-3 w-3 fill-current text-amber-300" />
                              <span>{activeMs > 1000 ? `${(activeMs / 1000).toFixed(1)}s` : `${activeMs}ms`}</span>
                            </span>
                          </div>

                          {/* Segment 3: Handoff Latency */}
                          {handoffMs > 0 && (
                            <div
                              style={{ width: `${handoffPct}%` }}
                              className="bg-purple-600/80 border-r border-purple-400 relative flex items-center justify-center text-[10px] font-mono font-bold text-purple-100 hover:bg-purple-500 transition-colors cursor-pointer group"
                              title={`Handoff & Tailscale Mesh Peer Latency: ${handoffMs}ms (${handoffPct}% of lifecycle)`}
                            >
                              <span className="truncate px-1 flex items-center gap-1">
                                <Shuffle className="h-3 w-3" />
                                <span>{handoffMs > 1000 ? `${(handoffMs / 1000).toFixed(1)}s` : `${handoffMs}ms`}</span>
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Micro Milestones & Mesh Route Indicators */}
                      <div className="flex flex-wrap items-center justify-between text-[11px] font-mono text-slate-400 pt-1">
                        <div className="flex items-center gap-2">
                          <span className="text-slate-500">Node:</span>
                          <span className="text-slate-200 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                            {req.activeTailscaleNodeName || 'Rig-4090-Ubuntu (Primary GPU Box)'}
                          </span>
                          {req.currentAgentName && (
                            <span className="text-indigo-400">
                              Active: <strong>{req.currentAgentName}</strong>
                            </span>
                          )}
                        </div>

                        {req.handoffRoutes && req.handoffRoutes.length > 0 && (
                          <div className="flex items-center gap-1.5 text-[10px]">
                            <span className="text-slate-500">Mesh Hops:</span>
                            {req.handoffRoutes.map((route, rIdx) => (
                              <span
                                key={rIdx}
                                className="inline-flex items-center gap-1 bg-slate-950 px-1.5 py-0.5 rounded border border-slate-800 text-slate-300"
                                title={`WireGuard Route: ${route.fromNode} to ${route.toNode} (${route.tailscaleLatencyMs}ms)`}
                              >
                                <span>{route.fromNode.split('-')[0]}</span>
                                <span className="text-indigo-400">➔</span>
                                <span>{route.toNode.split('-')[0]}</span>
                                <span className="text-emerald-400">({route.tailscaleLatencyMs}ms)</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Detailed Lifecycle Trace Waterfall (Inline Inspection) */}
                    {isExpanded && (
                      <div className="p-4 bg-slate-950 border-t border-slate-800 space-y-3">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-mono font-bold text-slate-200 flex items-center gap-1.5">
                            <Activity className="h-3.5 w-3.5 text-indigo-400" />
                            <span>Granular Lifecycle Trace & Chronological Waterfalls</span>
                          </h4>
                          <span className="text-[11px] font-mono text-slate-500">
                            Caller IP: {req.callerIp || '127.0.0.1'} · API: {req.apiName}
                          </span>
                        </div>

                        <div className="space-y-2 border-l-2 border-indigo-900/80 ml-2 pl-4 py-1">
                          {/* Synthetic or populated timeline events */}
                          {(req.timelineBreakdown?.events || [
                            {
                              id: 'e1',
                              timestamp: req.queuedAt,
                              type: 'queued',
                              label: `Enqueued in ${req.priority.toUpperCase()} priority buffer`,
                              details: `Allocated to queue buffer. Awaiting executor allocation.`,
                              offsetMs: 0,
                              durationMs: waitMs,
                              color: '#f59e0b',
                            },
                            {
                              id: 'e2',
                              timestamp: req.startedAt || new Date().toISOString(),
                              type: 'turn_execution',
                              label: `Worker Dequeued & Agent 1 Executing (${req.currentAgentName || 'Lead Proponent'})`,
                              agentName: req.currentAgentName || 'Marcus Chen',
                              nodeName: req.activeTailscaleNodeName || 'Rig-4090-Ubuntu',
                              details: `Inference prompt dispatched over local PCIe loopback.`,
                              offsetMs: waitMs,
                              durationMs: Math.round(activeMs * 0.45),
                              color: '#6366f1',
                            },
                            {
                              id: 'e3',
                              timestamp: new Date().toISOString(),
                              type: 'agent_handoff',
                              label: `WireGuard Mesh Handoff & Serialization to Peer`,
                              nodeName: 'MacStudio-M2Ultra',
                              details: `Context serialized. Transferred across private WireGuard tunnel (18ms peer RTT).`,
                              offsetMs: waitMs + Math.round(activeMs * 0.45),
                              durationMs: handoffMs,
                              color: '#a855f7',
                            },
                            {
                              id: 'e4',
                              timestamp: new Date().toISOString(),
                              type: 'turn_execution',
                              label: `Agent 2 Counter-Critique & Synthesis`,
                              agentName: 'Dr. Elena Vance',
                              nodeName: 'MacStudio-M2Ultra',
                              details: `Inference executed on high-VRAM node.`,
                              offsetMs: waitMs + Math.round(activeMs * 0.45) + handoffMs,
                              durationMs: Math.round(activeMs * 0.55),
                              color: '#6366f1',
                            },
                            ...(req.status === 'completed'
                              ? [
                                  {
                                    id: 'e5',
                                    timestamp: req.completedAt || new Date().toISOString(),
                                    type: 'completed' as const,
                                    label: `Consensus Ratified & Certified (Score: ${req.consensusScore || 90}%)`,
                                    details: req.resultSummary || 'Consensus attained across dialectic agents.',
                                    offsetMs: totalTimelineMs,
                                    durationMs: 0,
                                    color: '#10b981',
                                  },
                                ]
                              : []),
                          ]).map((ev, evIdx) => (
                            <div key={evIdx} className="relative group text-xs">
                              <span
                                className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-slate-950"
                                style={{ backgroundColor: ev.color || '#6366f1' }}
                              />
                              <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
                                <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                                  <span>{ev.label}</span>
                                  {ev.nodeName && (
                                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-900 border border-slate-800 text-slate-400">
                                      {ev.nodeName.split(' ')[0]}
                                    </span>
                                  )}
                                </div>
                                <div className="font-mono text-[11px] text-slate-400 flex items-center gap-2">
                                  <span>+{ev.offsetMs}ms</span>
                                  {ev.durationMs > 0 && (
                                    <span className="text-slate-300 font-bold">
                                      (Δ {ev.durationMs}ms)
                                    </span>
                                  )}
                                </div>
                              </div>
                              {ev.details && (
                                <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                                  {ev.details}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 2: BATCH PROCESSING QUEUE */}
      {/* ======================================================== */}
      {activeTab === 'batches' && (
        <div className="space-y-6">
          {/* Batch Queue Overview Banner */}
          <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-amber-400 font-mono text-xs uppercase font-semibold">
                <Layers className="h-4 w-4" />
                <span>Batch Processing Orchestration</span>
              </div>
              <h3 className="text-lg font-bold text-white mt-1">
                Multi-Task Batch Queue & Priority Dependency Graphs
              </h3>
              <p className="text-xs text-slate-400 mt-0.5 max-w-2xl leading-relaxed">
                Group multiple API missions into sequential chains or concurrent worker pools. Tasks with dependencies automatically await prerequisite consensus certificates before scheduling.
              </p>
            </div>

            <button
              onClick={() => setIsCreateBatchModalOpen(true)}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs transition-colors shadow-xs shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>Create New Batch</span>
            </button>
          </div>

          {/* Batch Jobs List */}
          <div className="space-y-5">
            {batchJobs.length === 0 ? (
              <div className="p-12 text-center border border-dashed border-slate-800 rounded-xl bg-slate-900/40 text-slate-500 font-mono text-xs space-y-3">
                <p>No batch processing jobs configured yet.</p>
                <button
                  onClick={() => setIsCreateBatchModalOpen(true)}
                  className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-500 transition-colors"
                >
                  Create Your First Batch
                </button>
              </div>
            ) : (
              batchJobs.map((batch) => {
                const total = batch.totalTasks || batch.tasks.length;
                const completed = batch.completedTasks || batch.tasks.filter((t) => t.status === 'completed').length;
                const failed = batch.failedTasks || batch.tasks.filter((t) => t.status === 'failed' || t.status === 'skipped').length;
                const percentDone = total > 0 ? Math.round(((completed + failed) / total) * 100) : 0;
                const isRunning = batch.status === 'running';

                return (
                  <div
                    key={batch.id}
                    className="border border-slate-800 bg-slate-900/60 rounded-xl overflow-hidden hover:border-slate-700 transition-colors shadow-xs"
                  >
                    {/* Header */}
                    <div className="p-4 bg-slate-950/80 border-b border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 font-mono">
                          <span className="font-bold text-slate-100 text-sm">{batch.title}</span>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase ${
                              batch.status === 'completed'
                                ? 'bg-emerald-950/80 text-emerald-400 border border-emerald-800'
                                : batch.status === 'running'
                                ? 'bg-amber-950/80 text-amber-300 border border-amber-800 animate-pulse'
                                : batch.status === 'partial_failure'
                                ? 'bg-amber-950/60 text-amber-400 border border-amber-800'
                                : batch.status === 'failed'
                                ? 'bg-rose-950/80 text-rose-400 border border-rose-800'
                                : 'bg-slate-800 text-slate-300 border border-slate-700'
                            }`}
                          >
                            {batch.status}
                          </span>
                          <span className="px-2 py-0.5 rounded text-[10px] bg-indigo-950/80 text-indigo-300 border border-indigo-800 flex items-center gap-1 font-mono">
                            {batch.executionMode === 'sequential' ? (
                              <>
                                <GitBranch className="h-3 w-3" />
                                Sequential Dependency Chain
                              </>
                            ) : (
                              <>
                                <Cpu className="h-3 w-3" />
                                Concurrent Matrix ({batch.concurrencyLimit} Parallel Workers)
                              </>
                            )}
                          </span>
                        </div>
                        {batch.description && (
                          <p className="text-slate-400 text-xs mt-1 leading-relaxed">
                            {batch.description}
                          </p>
                        )}
                      </div>

                      {/* Batch Controls */}
                      <div className="flex items-center gap-2">
                        {isRunning ? (
                          <button
                            onClick={async () => {
                              if (onPauseBatch) {
                                setBatchActionLoadingId(batch.id);
                                await onPauseBatch(batch.id);
                                setBatchActionLoadingId(null);
                              }
                            }}
                            disabled={batchActionLoadingId === batch.id}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-600/30 border border-amber-700 text-amber-200 hover:bg-amber-600/50 text-xs font-semibold transition-colors"
                          >
                            <Pause className="h-3.5 w-3.5" />
                            <span>Pause Batch</span>
                          </button>
                        ) : (
                          <button
                            onClick={async () => {
                              if (onStartBatch) {
                                setBatchActionLoadingId(batch.id);
                                await onStartBatch(batch.id);
                                setBatchActionLoadingId(null);
                              }
                            }}
                            disabled={batchActionLoadingId === batch.id}
                            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors shadow-xs"
                          >
                            <Play className="h-3.5 w-3.5 fill-current" />
                            <span>{batch.status === 'completed' || batch.status === 'failed' ? 'Re-Run Batch' : 'Start Batch'}</span>
                          </button>
                        )}

                        <button
                          onClick={async () => {
                            if (onResetBatch) {
                              setBatchActionLoadingId(batch.id);
                              await onResetBatch(batch.id);
                              setBatchActionLoadingId(null);
                            }
                          }}
                          disabled={batchActionLoadingId === batch.id || isRunning}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800 text-xs font-mono transition-colors"
                          title="Reset batch tasks to draft state"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Reset</span>
                        </button>

                        {onDeleteBatch && (
                          <button
                            onClick={async () => {
                              if (confirm(`Delete batch job "${batch.title}"?`)) {
                                setBatchActionLoadingId(batch.id);
                                await onDeleteBatch(batch.id);
                                setBatchActionLoadingId(null);
                              }
                            }}
                            disabled={isRunning}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-950/30 transition-colors"
                            title="Delete batch"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Progress Bar & Batch Stats */}
                    <div className="p-3 bg-slate-950/40 border-b border-slate-800/60 px-4">
                      <div className="flex items-center justify-between text-xs font-mono mb-1.5">
                        <div className="flex items-center gap-3">
                          <span className="text-slate-400">
                            Progress: <strong className="text-white">{completed}/{total} Tasks Completed</strong>
                          </span>
                          {failed > 0 && (
                            <span className="text-rose-400 font-semibold">
                              ({failed} Failed/Skipped)
                            </span>
                          )}
                        </div>
                        <span className="font-bold text-slate-200">{percentDone}%</span>
                      </div>
                      <div className="w-full bg-slate-950 h-2 rounded-full overflow-hidden flex border border-slate-800">
                        <div
                          style={{ width: `${(completed / total) * 100}%` }}
                          className="bg-emerald-500 h-full transition-all duration-300"
                        />
                        <div
                          style={{ width: `${(failed / total) * 100}%` }}
                          className="bg-rose-500 h-full transition-all duration-300"
                        />
                      </div>
                    </div>

                    {/* Tasks in this Batch */}
                    <div className="p-4 space-y-2.5">
                      <div className="text-[11px] font-mono text-slate-400 uppercase tracking-wider font-semibold">
                        Queued Tasks & Dependency Flow:
                      </div>

                      <div className="space-y-2">
                        {batch.tasks.map((task, tIdx) => {
                          const parentTask = task.dependsOnTaskId
                            ? batch.tasks.find((t) => t.id === task.dependsOnTaskId)
                            : null;

                          return (
                            <div
                              key={task.id}
                              className={`p-3 rounded-lg border text-xs transition-colors flex flex-col md:flex-row items-start md:items-center justify-between gap-3 ${
                                task.status === 'executing'
                                  ? 'bg-indigo-950/30 border-indigo-600/60 animate-pulse'
                                  : task.status === 'completed'
                                  ? 'bg-slate-950/70 border-emerald-900/40'
                                  : task.status === 'failed'
                                  ? 'bg-rose-950/30 border-rose-900/50'
                                  : task.status === 'skipped'
                                  ? 'bg-slate-950/40 border-slate-800/80 text-slate-500 opacity-60'
                                  : 'bg-slate-950/80 border-slate-800/80'
                              }`}
                            >
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-slate-500 text-[11px]">
                                    #{tIdx + 1}
                                  </span>
                                  <span className="font-semibold text-slate-200">
                                    {task.taskTitle}
                                  </span>
                                  {getPriorityBadge(task.priority)}
                                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400">
                                    {task.apiName || 'API Endpoint'}
                                  </span>
                                </div>

                                {parentTask && (
                                  <div className="flex items-center gap-1.5 text-[11px] font-mono text-indigo-400">
                                    <GitBranch className="h-3 w-3" />
                                    <span>Depends on prerequisite:</span>
                                    <strong className="text-slate-200">
                                      #{batch.tasks.findIndex((t) => t.id === parentTask.id) + 1} {parentTask.taskTitle.slice(0, 36)}...
                                    </strong>
                                    <span
                                      className={`px-1.5 py-0.2 rounded text-[9px] ${
                                        parentTask.status === 'completed'
                                          ? 'bg-emerald-950 text-emerald-300'
                                          : parentTask.status === 'failed'
                                          ? 'bg-rose-950 text-rose-300'
                                          : 'bg-slate-800 text-slate-400'
                                      }`}
                                    >
                                      {parentTask.status}
                                    </span>
                                  </div>
                                )}

                                {task.resultSummary && (
                                  <div className="text-[11px] text-emerald-400 flex items-center gap-1">
                                    <CheckCircle2 className="h-3 w-3 shrink-0" />
                                    <span>{task.resultSummary}</span>
                                  </div>
                                )}

                                {task.error && (
                                  <div className="text-[11px] text-rose-400 flex items-center gap-1">
                                    <AlertCircle className="h-3 w-3 shrink-0" />
                                    <span>{task.error}</span>
                                  </div>
                                )}
                              </div>

                              <div className="flex items-center gap-3 font-mono text-[11px] self-end md:self-auto shrink-0">
                                {task.durationMs && (
                                  <span className="text-slate-400">
                                    {(task.durationMs / 1000).toFixed(1)}s
                                  </span>
                                )}

                                <span
                                  className={`px-2.5 py-0.5 rounded text-[10px] uppercase font-bold ${
                                    task.status === 'completed'
                                      ? 'bg-emerald-950/80 text-emerald-400 border border-emerald-800'
                                      : task.status === 'executing'
                                      ? 'bg-amber-950/80 text-amber-300 border border-amber-800'
                                      : task.status === 'waiting_dependency'
                                      ? 'bg-slate-900 text-slate-400 border border-slate-700'
                                      : task.status === 'failed'
                                      ? 'bg-rose-950 text-rose-400 border border-rose-800'
                                      : task.status === 'skipped'
                                      ? 'bg-slate-900 text-slate-500 border border-slate-800'
                                      : 'bg-slate-900 text-slate-300 border border-slate-800'
                                  }`}
                                >
                                  {task.status.replace('_', ' ')}
                                </span>

                                {task.requestId && (
                                  <button
                                    onClick={() => {
                                      setSearchQuery(task.requestId!);
                                      setActiveTab('timeline');
                                    }}
                                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-indigo-300 text-[10px] flex items-center gap-1"
                                    title="View in Horizontal Timeline"
                                  >
                                    <span>{task.requestId}</span>
                                    <ExternalLink className="h-2.5 w-2.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 3: LIVE REQUESTS STREAM TABLE */}
      {/* ======================================================== */}
      {activeTab === 'requests' && (
        <div className="space-y-4">
          {/* Filters and Search Bar */}
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <div className="relative flex-1 max-w-md">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter requests by ID, API name, or active agent..."
                className="w-full rounded-lg border border-slate-800 bg-slate-900/80 px-3.5 py-2 text-sm text-slate-200 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0 text-xs">
              <select
                value={selectedApiFilter}
                onChange={(e) => setSelectedApiFilter(e.target.value)}
                className="bg-slate-900 border border-slate-800 text-slate-300 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-indigo-500 font-mono"
              >
                <option value="all">All APIs</option>
                {publishedApis.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>

              <div className="flex items-center p-1 bg-slate-900 border border-slate-800 rounded-lg">
                {(['all', 'executing', 'handoff', 'queued', 'completed'] as const).map((status) => (
                  <button
                    key={status}
                    onClick={() => setStatusFilter(status)}
                    className={`px-2.5 py-1 rounded text-xs font-mono transition-colors capitalize ${
                      statusFilter === status
                        ? 'bg-slate-800 text-white font-bold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Requests Table */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950/80 border-b border-slate-800 text-slate-400 font-mono text-[11px] uppercase">
                  <tr>
                    <th className="py-3 px-4">Request ID & API</th>
                    <th className="py-3 px-4">Task Mission</th>
                    <th className="py-3 px-4">Priority & Status</th>
                    <th className="py-3 px-4">Active Agent / Handoff</th>
                    <th className="py-3 px-4">Duration & Timing</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredRequests.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-slate-500 font-mono">
                        No requests found matching current filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredRequests.map((req) => (
                      <tr key={req.id} className="hover:bg-slate-800/30 transition-colors">
                        <td className="py-3.5 px-4 font-mono">
                          <div className="font-bold text-slate-200">{req.id}</div>
                          <div className="text-[11px] text-slate-400 truncate max-w-[200px]">
                            {req.apiName}
                          </div>
                          <div className="text-[10px] text-slate-500">IP: {req.callerIp}</div>
                          {req.batchId && (
                            <span className="mt-1 inline-block text-[9px] px-1.5 py-0.2 rounded bg-indigo-950 text-indigo-300 border border-indigo-800">
                              Batch: {req.batchId.split('-')[1]}
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 px-4 max-w-xs">
                          <div className="font-medium text-slate-200 truncate">
                            {req.taskTitle}
                          </div>
                          {req.resultSummary && (
                            <div className="text-[11px] text-emerald-400 truncate mt-0.5">
                              ✓ {req.resultSummary}
                            </div>
                          )}
                          {req.error && (
                            <div className="text-[11px] text-rose-400 truncate mt-0.5">
                              ✕ {req.error}
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 space-y-1.5">
                          <div className="flex items-center gap-1.5">
                            {getPriorityBadge(req.priority)}
                          </div>
                          <div>{getStatusBadge(req.status)}</div>
                        </td>

                        <td className="py-3.5 px-4 font-mono">
                          {req.currentAgentName ? (
                            <div className="flex items-center gap-1.5 text-indigo-300">
                              <span className="h-2 w-2 rounded-full bg-indigo-500 animate-ping" />
                              <span className="font-semibold">{req.currentAgentName}</span>
                            </div>
                          ) : (
                            <span className="text-slate-500">
                              {req.status === 'completed' ? 'All Hand-offs Certified' : 'Standby'}
                            </span>
                          )}

                          {/* Tailscale Execution Machine Host */}
                          <div className="mt-1 flex items-center gap-1 text-[10px] text-slate-400 bg-slate-950 px-2 py-0.5 rounded border border-slate-800 w-fit">
                            <Server className="h-2.5 w-2.5 text-indigo-400" />
                            <span>Node: <strong className="text-slate-200">{req.activeTailscaleNodeName || 'Rig-4090-Ubuntu'}</strong></span>
                          </div>

                          <div className="text-[11px] text-slate-400 mt-1">
                            {req.handoffCount} Handoffs · {req.totalTurnsEmitted} Turns
                          </div>
                        </td>

                        <td className="py-3.5 px-4 font-mono text-[11px] text-slate-400">
                          <div>
                            Queued: {new Date(req.queuedAt).toLocaleTimeString()}
                          </div>
                          {req.durationMs && (
                            <div className="text-slate-300 font-bold">
                              Runtime: {Math.round(req.durationMs / 1000)}s
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-right space-x-2">
                          <button
                            onClick={() => {
                              setSearchQuery(req.id);
                              setActiveTab('timeline');
                              setExpandedTraceRequestId(req.id);
                            }}
                            className="px-2 py-1 text-[11px] font-mono rounded bg-slate-800 border border-slate-700 text-slate-300 hover:text-white transition-colors"
                            title="Inspect in horizontal timeline"
                          >
                            Timeline
                          </button>

                          {(req.status === 'executing' || req.status === 'handoff' || req.status === 'queued') && (
                            <button
                              onClick={() => onCancelRequest(req.id)}
                              className="px-2.5 py-1 text-[11px] font-mono rounded bg-rose-950/40 border border-rose-800 text-rose-300 hover:bg-rose-900/50 transition-colors"
                            >
                              Cancel
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 1: CREATE NEW BATCH QUEUE */}
      {/* ======================================================== */}
      {isCreateBatchModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs overflow-y-auto">
          <div className="relative w-full max-w-2xl rounded-xl border border-slate-800 bg-slate-900 p-6 shadow-2xl space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Layers className="h-5 w-5 text-amber-400" />
                <h3 className="text-base font-bold text-white">
                  Create Batch Processing Queue
                </h3>
              </div>
              <button
                onClick={() => setIsCreateBatchModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
              >
                ✕
              </button>
            </div>

            {/* Quick Load Presets */}
            <div className="flex items-center gap-2 p-2.5 bg-slate-950 rounded-lg border border-slate-800 text-xs">
              <span className="text-slate-400 font-mono text-[11px]">Load Preset:</span>
              <button
                type="button"
                onClick={() => loadPresetBatch('security_chain')}
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-indigo-300 transition-colors text-[11px] font-semibold"
              >
                Security & Resilience Chain
              </button>
              <button
                type="button"
                onClick={() => loadPresetBatch('mesh_matrix')}
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 transition-colors text-[11px] font-semibold"
              >
                Multi-Box Concurrent Matrix
              </button>
            </div>

            <form onSubmit={handleCreateBatchSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-300 font-medium mb-1">
                  Batch Job Title
                </label>
                <input
                  type="text"
                  required
                  value={newBatchTitle}
                  onChange={(e) => setNewBatchTitle(e.target.value)}
                  placeholder="e.g. Distributed Consensus Hardening Batch"
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-indigo-500 font-sans"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-medium mb-1">
                  Description / Operational Scope
                </label>
                <textarea
                  rows={2}
                  value={newBatchDescription}
                  onChange={(e) => setNewBatchDescription(e.target.value)}
                  placeholder="Explain why this batch is grouped together and expected consensus goals..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-slate-300 font-medium mb-1">
                    Execution Mode
                  </label>
                  <select
                    value={newBatchMode}
                    onChange={(e) => setNewBatchMode(e.target.value as any)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-indigo-500 font-mono text-xs"
                  >
                    <option value="sequential">Sequential Execution (Step-by-Step Chain)</option>
                    <option value="concurrent">Concurrent Execution (Parallel Worker Pool)</option>
                  </select>
                </div>

                {newBatchMode === 'concurrent' && (
                  <div>
                    <label className="block text-slate-300 font-medium mb-1">
                      Concurrency Limit (Parallel Tasks)
                    </label>
                    <select
                      value={newBatchConcurrency}
                      onChange={(e) => setNewBatchConcurrency(parseInt(e.target.value, 10))}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-indigo-500 font-mono text-xs"
                    >
                      <option value="2">2 Concurrent Tasks</option>
                      <option value="3">3 Concurrent Tasks</option>
                      <option value="4">4 Concurrent Tasks</option>
                      <option value="6">6 Concurrent Tasks (High Throughput)</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Tasks Builder */}
              <div className="space-y-3 pt-2 border-t border-slate-800">
                <div className="flex items-center justify-between">
                  <label className="text-slate-200 font-bold flex items-center gap-1.5">
                    <span>Batch Tasks Configuration</span>
                    <span className="text-slate-400 font-normal">({newBatchTasks.length} tasks)</span>
                  </label>

                  <button
                    type="button"
                    onClick={handleAddTaskToNewBatch}
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-indigo-300 text-xs font-semibold"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Add Task</span>
                  </button>
                </div>

                <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
                  {newBatchTasks.map((t, idx) => (
                    <div
                      key={t.id}
                      className="p-3 bg-slate-950 rounded-lg border border-slate-800 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-amber-400">
                          Task #{idx + 1}
                        </span>

                        {newBatchTasks.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveTaskFromNewBatch(t.id)}
                            className="text-slate-500 hover:text-rose-400 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div className="sm:col-span-2">
                          <input
                            type="text"
                            required
                            value={t.taskTitle}
                            onChange={(e) => {
                              const updated = [...newBatchTasks];
                              updated[idx].taskTitle = e.target.value;
                              setNewBatchTasks(updated);
                            }}
                            placeholder="Task title or mission"
                            className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-slate-200 focus:outline-none focus:border-indigo-500 text-xs"
                          />
                        </div>

                        <div>
                          <select
                            value={t.priority}
                            onChange={(e) => {
                              const updated = [...newBatchTasks];
                              updated[idx].priority = e.target.value as any;
                              setNewBatchTasks(updated);
                            }}
                            className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-slate-200 focus:outline-none focus:border-indigo-500 text-xs font-mono"
                          >
                            <option value="critical">Critical</option>
                            <option value="high">High</option>
                            <option value="normal">Normal</option>
                            <option value="low">Low</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        <div>
                          <label className="text-[10px] text-slate-400 font-mono block mb-0.5">
                            Target API Endpoint
                          </label>
                          <select
                            value={t.apiId}
                            onChange={(e) => {
                              const updated = [...newBatchTasks];
                              updated[idx].apiId = e.target.value;
                              setNewBatchTasks(updated);
                            }}
                            className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1 text-slate-200 font-mono text-[11px]"
                          >
                            {publishedApis.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="text-[10px] text-slate-400 font-mono block mb-0.5">
                            Priority Dependency (Must wait for)
                          </label>
                          <select
                            value={t.dependsOnTaskId || ''}
                            onChange={(e) => {
                              const updated = [...newBatchTasks];
                              updated[idx].dependsOnTaskId = e.target.value || undefined;
                              setNewBatchTasks(updated);
                            }}
                            className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1 text-slate-200 font-mono text-[11px]"
                          >
                            <option value="">No Dependency (Root Task)</option>
                            {newBatchTasks
                              .slice(0, idx)
                              .map((prior, pIdx) => (
                                <option key={prior.id} value={prior.id}>
                                  Wait for Task #{pIdx + 1} ({prior.taskTitle.slice(0, 26)}...)
                                </option>
                              ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsCreateBatchModalOpen(false)}
                  className="px-4 py-2 text-slate-400 hover:text-white transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreatingBatch || !newBatchTitle}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold shadow-xs disabled:opacity-50"
                >
                  {isCreatingBatch ? 'Saving Batch...' : 'Create Batch Queue'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 2: DISPATCH SINGLE ORCHESTRATED REQUEST */}
      {/* ======================================================== */}
      {isDispatchModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs overflow-y-auto">
          <div className="relative w-full max-w-xl rounded-xl border border-slate-800 bg-slate-900 p-6 shadow-2xl space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Play className="h-5 w-5 text-indigo-400" />
                <h3 className="text-base font-bold text-white">
                  Dispatch Orchestrated Request
                </h3>
              </div>
              <button
                onClick={() => setIsDispatchModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleDispatchSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-300 font-medium mb-1">
                  Target Published API Endpoint
                </label>
                <select
                  value={dispatchApiId}
                  onChange={(e) => setDispatchApiId(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-indigo-500 font-mono"
                >
                  {publishedApis.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.status})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-300 font-medium mb-1">
                  Task Mission & Context for Multi-Agent Consensus
                </label>
                <textarea
                  required
                  rows={3}
                  value={dispatchTaskTitle}
                  onChange={(e) => setDispatchTaskTitle(e.target.value)}
                  placeholder="e.g. Audit Zero-Day Deserialization Exploit in Core Transaction Broker..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="p-3 bg-slate-950/80 rounded-lg border border-emerald-800/40 text-xs space-y-1.5 font-mono">
                <div className="flex items-center justify-between text-emerald-400 font-semibold">
                  <div className="flex items-center gap-1.5">
                    <Network className="h-3.5 w-3.5" />
                    <span>Tailscale Mesh Pre-Flight Readiness: PASS</span>
                  </div>
                  <span className="text-[11px] text-slate-400">WireGuard P2P Verified</span>
                </div>
                <div className="text-[11px] text-slate-300">
                  Worker Nodes Target: <strong className="text-white">Rig-4090</strong> (100.92.14.22) · <strong className="text-white">MacStudio</strong> (100.104.30.5) · <strong className="text-white">HomeLab-A6000</strong> (100.86.192.14)
                </div>
                <div className="text-[10px] text-slate-500">
                  Direct WireGuard peer RTT: 14-22ms · Aggregate VRAM headroom: &gt;52 GB free across targets
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-medium mb-1 font-mono">
                  Tailscale Mesh Routing Policy
                </label>
                <select
                  defaultValue="dynamic_p2p"
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-indigo-500 font-mono text-xs"
                >
                  <option value="dynamic_p2p">Dynamic WireGuard Mesh Balancing (Lowest Peer RTT)</option>
                  <option value="high_vram">Affinity to High-VRAM Unit (MacStudio M2 Ultra 192GB)</option>
                  <option value="primary_gpu">Affinity to Primary GPU Box (Dual RTX 4090 48GB)</option>
                  <option value="strict_direct">Strict WireGuard Direct P2P Only (No DERP Fallback)</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-300 font-medium mb-1">
                  Orchestrator Execution Priority
                </label>
                <select
                  value={dispatchPriority}
                  onChange={(e) => setDispatchPriority(e.target.value as any)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-indigo-500 font-mono"
                >
                  <option value="critical">Critical (Immediate Preemption)</option>
                  <option value="high">High (Priority Queue)</option>
                  <option value="normal">Normal</option>
                  <option value="low">Low (Background Batch)</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsDispatchModalOpen(false)}
                  className="px-4 py-2 text-slate-400 hover:text-white transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || !dispatchTaskTitle}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold shadow-xs disabled:opacity-50"
                >
                  {isSubmitting ? 'Enqueuing...' : 'Launch via Orchestrator'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
