import React, { useState } from 'react';
import {
  Workflow,
  DebateProtocol,
} from '../types/index.ts';
import {
  Play,
  CheckCircle2,
  Clock,
  AlertCircle,
  Trash2,
  Search,
  Filter,
  Plus,
  Cpu,
  Layers,
  ArrowRight,
  TrendingUp,
  BarChart3,
  Compass,
  Activity,
} from 'lucide-react';

interface WorkflowListProps {
  workflows: Workflow[];
  onSelectWorkflow: (id: string) => void;
  onNewWorkflow: () => void;
  onStartWorkflow: (id: string) => void;
  onDeleteWorkflow: (id: string) => void;
  onOpenAnalytics?: (workflow: Workflow) => void;
  onOpenTemplates?: () => void;
  onOpenSystemMonitor?: () => void;
}

export const WorkflowList: React.FC<WorkflowListProps> = ({
  workflows,
  onSelectWorkflow,
  onNewWorkflow,
  onStartWorkflow,
  onDeleteWorkflow,
  onOpenAnalytics,
  onOpenTemplates,
  onOpenSystemMonitor,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [protocolFilter, setProtocolFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const filteredWorkflows = workflows.filter((w) => {
    const q = searchQuery.toLowerCase().trim();
    
    // Check title & description
    const titleMatch = (w.title || '').toLowerCase().includes(q);
    const descMatch = (w.taskDescription || '').toLowerCase().includes(q);

    // Check status match
    const statusMatch = (w.status || '').toLowerCase().includes(q);

    // Check participating agent names, roles, or model IDs
    const agentMatch = (w.agents || []).some(
      (a) =>
        (a.name || '').toLowerCase().includes(q) ||
        (a.role || '').toLowerCase().includes(q) ||
        (a.modelId || '').toLowerCase().includes(q)
    );

    const matchesSearch = !q || titleMatch || descMatch || statusMatch || agentMatch;
    const matchesProtocol = protocolFilter === 'all' || w.protocol === protocolFilter;
    const matchesStatus = statusFilter === 'all' || w.status === statusFilter;
    return matchesSearch && matchesProtocol && matchesStatus;
  });

  const completedCount = workflows.filter((w) => w.status === 'completed').length;
  const runningCount = workflows.filter((w) => w.status === 'running').length;
  const avgConsensusScore =
    completedCount > 0
      ? Math.round(
          workflows
            .filter((w) => w.consensusReport)
            .reduce((acc, w) => acc + (w.consensusReport?.finalScore || 0), 0) / completedCount
        )
      : 88;

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 py-6">
      {/* Top Banner & Quick Metrics */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Autonomous Agent Orchestration
          </h1>
          <p className="text-sm text-slate-400 mt-1 max-w-2xl">
            Multi-platform local LLM execution arena for structured argumentation, dialectic thesis-antithesis synthesis, and verifiable consensus protocols.
          </p>
        </div>

        {/* Quick Stats Grid */}
        <div className="flex items-center gap-6 text-sm">
          <div className="flex flex-col">
            <span className="text-xs text-slate-400">Active Debates</span>
            <span className="font-mono text-xl font-bold text-indigo-400 tabular-nums">
              {runningCount}
            </span>
          </div>
          <div className="h-8 w-px bg-slate-800" />
          <div className="flex flex-col">
            <span className="text-xs text-slate-400">Total Workflows</span>
            <span className="font-mono text-xl font-bold text-slate-200 tabular-nums">
              {workflows.length}
            </span>
          </div>
          <div className="h-8 w-px bg-slate-800" />
          <div className="flex flex-col">
            <span className="text-xs text-slate-400">Avg Consensus</span>
            <span className="font-mono text-xl font-bold text-emerald-400 tabular-nums">
              {avgConsensusScore}%
            </span>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="relative flex-1 max-w-lg">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by title, status (e.g. running, completed), or agent name..."
              className="w-full rounded-lg border border-slate-800 bg-slate-900/80 pl-9 pr-8 py-2 text-sm text-slate-200 placeholder-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-2.5 text-slate-500 hover:text-slate-300 text-xs font-mono"
              >
                ✕
              </button>
            )}
          </div>

          {/* Status Quick Filters */}
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-slate-500 font-mono text-[11px] hidden md:inline">Status:</span>
            {(['all', 'running', 'completed', 'pending', 'paused'] as const).map((status) => (
              <button
                key={status}
                onClick={() => setStatusFilter(status)}
                className={`px-2.5 py-1 rounded-md text-xs font-mono transition-colors capitalize ${
                  statusFilter === status
                    ? 'bg-indigo-600/30 text-indigo-300 border border-indigo-500/50'
                    : 'bg-slate-900/80 text-slate-400 hover:text-slate-200 border border-slate-800'
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        </div>

        {/* Segmented Protocol Filter */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
          <span className="text-slate-500 font-mono text-[11px] shrink-0">Protocol:</span>
          <div className="flex items-center p-1 bg-slate-900 border border-slate-800 rounded-lg text-xs">
            <button
              onClick={() => setProtocolFilter('all')}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                protocolFilter === 'all'
                  ? 'bg-slate-800 text-white font-medium shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              All Protocols
            </button>
            <button
              onClick={() => setProtocolFilter('dialectic')}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                protocolFilter === 'dialectic'
                  ? 'bg-slate-800 text-white font-medium shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Dialectic
            </button>
            <button
              onClick={() => setProtocolFilter('red_teaming')}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                protocolFilter === 'red_teaming'
                  ? 'bg-slate-800 text-white font-medium shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Red-Teaming
            </button>
            <button
              onClick={() => setProtocolFilter('task_decomposition')}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                protocolFilter === 'task_decomposition'
                  ? 'bg-slate-800 text-white font-medium shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Decomposition
            </button>
            <button
              onClick={() => setProtocolFilter('delphi')}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                protocolFilter === 'delphi'
                  ? 'bg-slate-800 text-white font-medium shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Delphi
            </button>
          </div>

          <div className="flex items-center gap-2">
            {onOpenTemplates && (
              <button
                onClick={onOpenTemplates}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-950/60 hover:bg-indigo-900/60 border border-indigo-800/70 text-indigo-300 text-xs font-medium transition-colors"
                title="Browse and spin up workflows from templates"
              >
                <Compass className="h-3.5 w-3.5 text-indigo-400" />
                <span>Templates Library</span>
              </button>
            )}
            {onOpenSystemMonitor && (
              <button
                onClick={onOpenSystemMonitor}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 text-xs font-mono transition-colors"
                title="Inspect local model VRAM/RAM utilization"
              >
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                <span className="hidden sm:inline">VRAM HUD</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Workflows List Grid */}
      {filteredWorkflows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 p-12 text-center bg-slate-900/30">
          <Layers className="mx-auto h-10 w-10 text-slate-600 mb-3" />
          <h3 className="text-base font-semibold text-slate-300">No debate tasks found</h3>
          <p className="text-sm text-slate-500 mt-1 max-w-sm mx-auto">
            {searchQuery
              ? 'Try modifying your search or protocol filter criteria.'
              : 'Launch your first multi-model consensus debate to get started.'}
          </p>
          <div className="flex items-center justify-center gap-3 mt-4">
            <button
              onClick={onNewWorkflow}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors"
            >
              <Plus className="h-4 w-4" />
              <span>Create Debate Task</span>
            </button>
            {onOpenTemplates && (
              <button
                onClick={onOpenTemplates}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition-colors"
              >
                <Compass className="h-4 w-4 text-indigo-400" />
                <span>Browse Reusable Templates</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filteredWorkflows.map((workflow) => {
            const consensusScore = workflow.consensusReport?.finalScore ?? 
              ((workflow.rounds && workflow.rounds.length > 0)
                ? workflow.rounds[workflow.rounds.length - 1]?.roundConsensusScore ?? 0
                : 0);

            const isCompleted = workflow.status === 'completed';
            const isRunning = workflow.status === 'running';

            return (
              <div
                key={workflow.id}
                onClick={() => onSelectWorkflow(workflow.id)}
                className="group relative rounded-xl border border-slate-800/80 bg-slate-900/60 p-5 hover:border-slate-700 hover:bg-slate-900/90 transition-all duration-200 cursor-pointer shadow-xs"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* Left Column: Title & Description & Metadata */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs text-slate-400 mb-1.5">
                      <span className="font-mono uppercase text-indigo-400 font-semibold tracking-wider">
                        {workflow.protocol?.replace('_', ' ') || 'DIALECTIC'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">
                        Round {workflow.currentRound || 1} of {workflow.maxRounds || 3}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{(workflow.agents || []).length} Autonomous Agents</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {workflow.createdAt ? new Date(workflow.createdAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        }) : 'Recent'}
                      </span>
                    </div>

                    <h2 className="text-base font-semibold text-white group-hover:text-indigo-300 transition-colors leading-snug">
                      {workflow.title}
                    </h2>

                    <p className="text-sm text-slate-400 mt-1 line-clamp-2 leading-relaxed">
                      {workflow.taskDescription}
                    </p>

                    {/* Agent Model Badges (clean unboxed text with subtle separator) */}
                    <div className="mt-3 flex items-center flex-wrap gap-2 text-xs text-slate-400">
                      <span className="text-slate-500 font-medium">Participants:</span>
                      {(workflow.agents || []).map((agent, i) => (
                        <span key={agent.id || i} className="inline-flex items-center gap-1 font-mono text-xs">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: agent.avatarColor || '#6366f1' }}
                          />
                          <span className="text-slate-300">{agent.name}</span>
                          <span className="text-slate-500">({agent.modelId})</span>
                          {i < (workflow.agents?.length || 0) - 1 && <span className="text-slate-600">·</span>}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Right Column: Status & Consensus Score & Actions */}
                  <div className="flex items-center gap-6 lg:border-l lg:border-slate-800 lg:pl-6 shrink-0 justify-between lg:justify-end">
                    {/* Consensus Score Gauge */}
                    <div className="flex flex-col items-start lg:items-end">
                      <div className="flex items-center gap-2">
                        {isCompleted ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                        ) : isRunning ? (
                          <Clock className="h-4 w-4 text-amber-400 animate-spin" />
                        ) : (
                          <AlertCircle className="h-4 w-4 text-slate-400" />
                        )}
                        <span className="text-xs font-mono capitalize text-slate-300">
                          {workflow.status}
                        </span>
                      </div>

                      <div className="mt-1 flex items-baseline gap-1">
                        <span className="font-mono text-2xl font-bold tabular-nums text-white">
                          {consensusScore}%
                        </span>
                        <span className="text-xs text-slate-400">
                          {isCompleted ? 'Consensus' : 'Alignment'}
                        </span>
                      </div>
                      
                      <div className="w-28 h-1.5 bg-slate-800 rounded-full mt-1.5 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            consensusScore >= workflow.consensusThreshold
                              ? 'bg-emerald-500'
                              : consensusScore >= 60
                              ? 'bg-indigo-500'
                              : 'bg-amber-500'
                          }`}
                          style={{ width: `${consensusScore}%` }}
                        />
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                      {!isRunning && !isCompleted && (
                        <button
                          onClick={() => onStartWorkflow(workflow.id)}
                          className="flex items-center gap-1 rounded-lg bg-indigo-600/90 hover:bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white transition-colors"
                          title="Start Debate"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          <span>Start</span>
                        </button>
                      )}

                      {onOpenAnalytics && (
                        <button
                          onClick={() => onOpenAnalytics(workflow)}
                          className="flex items-center gap-1 rounded-lg bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-xs font-medium text-indigo-300 transition-colors"
                          title="View D3 Analytics"
                        >
                          <BarChart3 className="h-3.5 w-3.5 text-indigo-400" />
                          <span className="hidden sm:inline">Analytics</span>
                        </button>
                      )}

                      <button
                        onClick={() => onSelectWorkflow(workflow.id)}
                        className="flex items-center gap-1 rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors"
                      >
                        <span>Arena</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>

                      <button
                        onClick={() => onDeleteWorkflow(workflow.id)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-950/20 transition-colors"
                        title="Delete Workflow"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
