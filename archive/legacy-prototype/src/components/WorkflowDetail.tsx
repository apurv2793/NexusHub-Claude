import React, { useState } from 'react';
import {
  Workflow,
  DebateRound,
  ArgumentTurn,
  PairwiseAgreement,
} from '../types/index.ts';
import {
  Play,
  Pause,
  RotateCcw,
  CheckCircle2,
  Clock,
  AlertTriangle,
  FileText,
  Terminal,
  ChevronDown,
  ChevronUp,
  Cpu,
  Layers,
  ArrowLeft,
  Share2,
  ShieldAlert,
  Sparkles,
  GitBranch,
  Network,
  Maximize2,
  Copy,
  Check,
  BarChart3,
} from 'lucide-react';

interface WorkflowDetailProps {
  workflow: Workflow;
  onBack: () => void;
  onStart: () => void;
  onPause: () => void;
  onRestart: () => void;
  onOpenExport: () => void;
  onOpenApiExplorer: () => void;
  onOpenAnalytics: () => void;
  isStreamingTurn?: boolean;
  currentStreamingAgent?: string;
}

export const WorkflowDetail: React.FC<WorkflowDetailProps> = ({
  workflow,
  onBack,
  onStart,
  onPause,
  onRestart,
  onOpenExport,
  onOpenApiExplorer,
  onOpenAnalytics,
  isStreamingTurn,
  currentStreamingAgent,
}) => {
  const [activeTab, setActiveTab] = useState<'arena' | 'consensus' | 'topology' | 'logs'>('arena');
  const [expandedTurns, setExpandedTurns] = useState<Record<string, boolean>>({});
  const [logFilter, setLogFilter] = useState<'all' | 'debate' | 'info' | 'error'>('all');
  const [logSearch, setLogSearch] = useState('');
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);

  const toggleTurnExpand = (turnId: string) => {
    setExpandedTurns((prev) => ({ ...prev, [turnId]: !prev[turnId] }));
  };

  const copyTurnContent = (turnId: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedTurnId(turnId);
    setTimeout(() => setCopiedTurnId(null), 1800);
  };

  const isCompleted = workflow.status === 'completed';
  const isRunning = workflow.status === 'running';
  const rounds = workflow.rounds || [];
  const agents = workflow.agents || [];
  const logs = workflow.logs || [];
  const latestRound = rounds.length > 0 ? rounds[rounds.length - 1] : undefined;
  const currentConsensusScore =
    workflow.consensusReport?.finalScore ?? latestRound?.roundConsensusScore ?? 0;

  const filteredLogs = logs.filter((log) => {
    const matchesFilter = logFilter === 'all' || log.level === logFilter;
    const matchesSearch =
      (log.message || '').toLowerCase().includes(logSearch.toLowerCase()) ||
      (log.source || '').toLowerCase().includes(logSearch.toLowerCase());
    return matchesFilter && matchesSearch;
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-6">
      {/* Breadcrumb Navigation & Top Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="flex items-center gap-1 text-xs text-slate-400 hover:text-white transition-colors bg-slate-900 border border-slate-800 px-2.5 py-1.5 rounded-lg"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Workflows</span>
          </button>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>/</span>
            <span className="text-slate-300 font-medium truncate max-w-xs sm:max-w-md">
              {workflow.title}
            </span>
            <span>/</span>
            <span className="text-indigo-400 font-mono">Arena</span>
          </div>
        </div>

        {/* Primary Controls */}
        <div className="flex items-center gap-2">
          {isRunning ? (
            <button
              onClick={onPause}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-300 bg-amber-950/60 border border-amber-800/80 rounded-lg hover:bg-amber-900/60 transition-colors"
            >
              <Pause className="h-3.5 w-3.5 fill-current" />
              <span>Pause Debate</span>
            </button>
          ) : (
            <button
              onClick={onStart}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-500 transition-colors shadow-xs"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>{isCompleted ? 'Restart Debate' : 'Resume Debate'}</span>
            </button>
          )}

          <button
            onClick={onOpenAnalytics}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-indigo-300 bg-indigo-950/50 border border-indigo-800/70 rounded-lg hover:bg-indigo-900/60 transition-colors"
            title="D3 Consensus & Token Analytics"
          >
            <BarChart3 className="h-3.5 w-3.5 text-indigo-400" />
            <span className="hidden sm:inline">D3 Analytics</span>
          </button>

          <button
            onClick={onOpenExport}
            className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-300 bg-slate-900 border border-slate-800 rounded-lg hover:bg-slate-800 transition-colors"
            title="Export Report"
          >
            <FileText className="h-3.5 w-3.5 text-slate-400" />
            <span className="hidden sm:inline">Export Report</span>
          </button>

          <button
            onClick={onOpenApiExplorer}
            className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-300 bg-slate-900 border border-slate-800 rounded-lg hover:bg-slate-800 transition-colors"
            title="API Trigger & Monitor"
          >
            <Terminal className="h-3.5 w-3.5 text-indigo-400" />
            <span className="hidden sm:inline">API Hook</span>
          </button>
        </div>
      </div>

      {/* Workflow Header Card */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span className="font-mono uppercase font-semibold text-indigo-400 tracking-wider">
                {workflow.protocol.replace('_', ' ')} PROTOCOL
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">Threshold: {workflow.consensusThreshold}%</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">
                Round {workflow.currentRound} of {workflow.maxRounds}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-400">
                Duration: {Math.round((workflow.executionDurationMs || 0) / 1000)}s
              </span>
            </div>

            <h1 className="text-xl font-bold text-white tracking-tight">
              {workflow.title}
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed max-w-4xl">
              {workflow.taskDescription}
            </p>
          </div>

          {/* Consensus Convergence Indicator */}
          <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-3.5 min-w-[220px] shrink-0">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
              <span>Convergence Score</span>
              <span className="font-mono text-xs font-semibold text-slate-200">
                Target: {workflow.consensusThreshold}%
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold tabular-nums text-white">
                {currentConsensusScore}%
              </span>
              <span className="text-xs text-slate-400 capitalize">
                {isCompleted ? 'Consensus Certified' : 'Convergence in Progress'}
              </span>
            </div>
            <div className="w-full bg-slate-800 h-2 rounded-full mt-2 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-700 ${
                  currentConsensusScore >= workflow.consensusThreshold
                    ? 'bg-emerald-500'
                    : currentConsensusScore >= 60
                    ? 'bg-indigo-500'
                    : 'bg-amber-500'
                }`}
                style={{ width: `${currentConsensusScore}%` }}
              />
            </div>
          </div>
        </div>

        {/* Participating Agents List */}
        <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center gap-3 text-xs">
          <span className="text-slate-500 font-medium">Orchestrated Agents:</span>
          {agents.map((agent) => (
            <div
              key={agent.id}
              className="flex items-center gap-2 px-2.5 py-1 rounded-md bg-slate-950/60 border border-slate-800/80"
            >
              <div
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: agent.avatarColor || '#6366f1' }}
              />
              <span className="font-semibold text-slate-200">{agent.name}</span>
              <span className="text-slate-500">·</span>
              <span className="text-slate-400 font-mono text-[11px]">{agent.modelId}</span>
              <span className="text-slate-500 font-mono text-[10px] capitalize">
                ({agent.stance})
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Main View Segmented Navigation */}
      <div className="flex items-center justify-between border-b border-slate-800">
        <div className="flex items-center gap-1 sm:gap-2">
          <button
            onClick={() => setActiveTab('arena')}
            className={`pb-3 px-3 text-sm font-medium border-b-2 transition-colors flex items-center gap-1.5 ${
              activeTab === 'arena'
                ? 'border-indigo-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="h-4 w-4" />
            <span>Debate Arena</span>
            <span className="font-mono text-xs text-slate-500 ml-1">
              ({rounds.reduce((acc, r) => acc + (r.turns || []).length, 0)})
            </span>
          </button>

          <button
            onClick={() => setActiveTab('consensus')}
            className={`pb-3 px-3 text-sm font-medium border-b-2 transition-colors flex items-center gap-1.5 ${
              activeTab === 'consensus'
                ? 'border-indigo-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>Consensus Synthesis</span>
            {workflow.consensusReport?.achieved && (
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            )}
          </button>

          <button
            onClick={() => setActiveTab('topology')}
            className={`pb-3 px-3 text-sm font-medium border-b-2 transition-colors flex items-center gap-1.5 ${
              activeTab === 'topology'
                ? 'border-indigo-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <GitBranch className="h-4 w-4" />
            <span>Dialectic Topology</span>
          </button>

          <button
            onClick={() => setActiveTab('logs')}
            className={`pb-3 px-3 text-sm font-medium border-b-2 transition-colors flex items-center gap-1.5 ${
              activeTab === 'logs'
                ? 'border-indigo-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Terminal className="h-4 w-4" />
            <span>Audit Logs</span>
            <span className="font-mono text-xs text-slate-500 ml-1">
              ({logs.length})
            </span>
          </button>
        </div>

        {isStreamingTurn && (
          <div className="flex items-center gap-2 pb-2 text-xs text-indigo-400 font-mono animate-pulse">
            <span className="h-2 w-2 rounded-full bg-indigo-500" />
            <span>{currentStreamingAgent || 'Autonomous Agent'} deliberating...</span>
          </div>
        )}
      </div>

      {/* TAB 1: DEBATE ARENA */}
      {activeTab === 'arena' && (
        <div className="space-y-8">
          {rounds.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 p-12 text-center bg-slate-900/30">
              <Clock className="mx-auto h-10 w-10 text-slate-600 mb-3" />
              <h3 className="text-base font-semibold text-slate-300">Debate Not Started</h3>
              <p className="text-sm text-slate-500 mt-1 max-w-sm mx-auto">
                Trigger the autonomous debate workflow to begin turn-by-turn argumentation across your local LLM models.
              </p>
              <button
                onClick={onStart}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Launch Round 1</span>
              </button>
            </div>
          ) : (
            rounds.map((round) => (
              <div key={round.roundNumber} className="space-y-4">
                {/* Round Header Bar */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-xs font-bold text-indigo-400 bg-indigo-950/60 border border-indigo-800/80 px-2 py-0.5 rounded">
                      ROUND {round.roundNumber}
                    </span>
                    <h3 className="text-base font-bold text-white tracking-tight">
                      {round.title}
                    </h3>
                  </div>

                  <div className="flex items-center gap-3 text-xs text-slate-400">
                    <span>Round Alignment:</span>
                    <span className="font-mono font-bold text-slate-200 tabular-nums">
                      {round.roundConsensusScore}%
                    </span>
                  </div>
                </div>

                {/* Round Focus Kicker */}
                <div className="text-xs text-slate-400 font-mono bg-slate-950/40 border-l-2 border-indigo-500 px-3 py-1.5">
                  Focus: {round.focusTopic}
                </div>

                {/* Turns List in this Round */}
                <div className="space-y-4">
                  {(round.turns || []).map((turn) => {
                    const isExpanded = !!expandedTurns[turn.id];
                    const argumentTypeColors = {
                      claim: 'border-blue-500/40 bg-blue-950/20 text-blue-400',
                      evidence: 'border-emerald-500/40 bg-emerald-950/20 text-emerald-400',
                      rebuttal: 'border-rose-500/40 bg-rose-950/20 text-rose-400',
                      concession: 'border-amber-500/40 bg-amber-950/20 text-amber-400',
                      synthesis: 'border-purple-500/40 bg-purple-950/20 text-purple-400',
                    };

                    return (
                      <div
                        key={turn.id}
                        className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4 hover:border-slate-700/80 transition-all shadow-xs"
                      >
                        {/* Turn Header: Agent Identity & Model Info */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800/60 pb-3">
                          <div className="flex items-center gap-3">
                            <div
                              className="h-3 w-3 rounded-full shrink-0"
                              style={{ backgroundColor: turn.avatarColor }}
                            />
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-white text-sm">
                                  {turn.agentName}
                                </span>
                                <span className="text-xs text-slate-400 font-mono">
                                  ({turn.agentRole})
                                </span>
                              </div>
                              <div className="flex items-center gap-2 text-xs text-slate-500 font-mono">
                                <span>Platform: {turn.providerType.toUpperCase()}</span>
                                <span>·</span>
                                <span>Model: {turn.modelId}</span>
                                {turn.tailscaleNodeName && (
                                  <>
                                    <span>·</span>
                                    <span
                                      className="inline-flex items-center gap-1 text-[10px] text-emerald-400 bg-emerald-950/50 border border-emerald-900/60 px-1.5 py-0.5 rounded"
                                      title={`Inference executed over Tailscale: ${turn.networkRoute || 'tailscale_direct'}`}
                                    >
                                      <Network className="h-2.5 w-2.5" />
                                      <span>{turn.tailscaleNodeName.split(' ')[0]}</span>
                                      {turn.tailscaleIp && <span>({turn.tailscaleIp})</span>}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Dialectic Argument Type Pill */}
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-[11px] font-mono uppercase font-semibold px-2 py-0.5 rounded border ${
                                argumentTypeColors[turn.argumentNode.type] || 'text-slate-400'
                              }`}
                            >
                              {turn.argumentNode.type}
                            </span>
                            <span className="text-xs text-slate-500 font-mono tabular-nums">
                              {turn.executionTimeMs}ms
                            </span>
                            <button
                              onClick={() => copyTurnContent(turn.id, turn.content)}
                              className="p-1 text-slate-500 hover:text-slate-300 transition-colors"
                              title="Copy argument"
                            >
                              {copiedTurnId === turn.id ? (
                                <Check className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>

                        {/* Argument Content */}
                        <div className="text-sm text-slate-200 leading-relaxed whitespace-pre-line">
                          {turn.content}
                        </div>

                        {/* Structured Argument Assertions Card */}
                        {turn.argumentNode.keyAssertions && turn.argumentNode.keyAssertions.length > 0 && (
                          <div className="rounded-lg bg-slate-950/70 border border-slate-800/80 p-3.5 space-y-2">
                            <div className="flex items-center justify-between text-xs text-slate-400">
                              <span className="font-semibold text-slate-300">
                                Verified Core Assertions:
                              </span>
                              <span className="font-mono text-indigo-400">
                                Confidence: {turn.argumentNode.confidence}%
                              </span>
                            </div>
                            <ul className="space-y-1.5 text-xs text-slate-300">
                              {turn.argumentNode.keyAssertions.map((assertion, idx) => (
                                <li key={idx} className="flex items-start gap-2">
                                  <span className="text-indigo-400 font-mono text-[11px]">[{idx + 1}]</span>
                                  <span>{assertion}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {/* Concessions Highlight if present */}
                        {turn.argumentNode.concessions && turn.argumentNode.concessions.length > 0 && (
                          <div className="rounded-lg bg-amber-950/20 border border-amber-800/40 p-3 space-y-1">
                            <span className="text-xs font-semibold text-amber-300">
                              Consensus Concessions Granted:
                            </span>
                            <ul className="list-disc list-inside text-xs text-amber-200/90 space-y-1">
                              {turn.argumentNode.concessions.map((c, idx) => (
                                <li key={idx}>{c}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {/* Raw Prompt / Debug Toggle */}
                        <div className="pt-2">
                          <button
                            onClick={() => toggleTurnExpand(turn.id)}
                            className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-300 transition-colors font-mono"
                          >
                            {isExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                            <span>{isExpanded ? 'Hide Raw Trace' : 'Inspect Prompt & Telemetry Trace'}</span>
                          </button>

                          {isExpanded && (
                            <div className="mt-2 p-3 bg-slate-950 border border-slate-800 rounded-lg text-xs font-mono text-slate-400 space-y-2 overflow-x-auto">
                              <div>
                                <span className="text-indigo-400"># Model:</span> {turn.modelId} via {turn.providerType}
                              </div>
                              <div>
                                <span className="text-indigo-400"># Latency:</span> {turn.executionTimeMs}ms · <span className="text-indigo-400">Tokens:</span> {turn.tokenCount}
                              </div>
                              <div>
                                <span className="text-indigo-400"># Node ID:</span> {turn.argumentNode.id}
                              </div>
                              <div className="text-slate-500 text-[11px]">
                                Full prompt context was assembled with multi-turn dialectic history and persona constraints.
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 2: CONSENSUS SYNTHESIS */}
      {activeTab === 'consensus' && (
        <div className="space-y-6">
          {workflow.consensusReport ? (
            <div className="space-y-6">
              {/* Verdict Card */}
              <div className="rounded-xl border border-emerald-800/60 bg-emerald-950/20 p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-emerald-800/40 pb-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400 border border-emerald-500/40">
                      <CheckCircle2 className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-lg font-bold text-white">
                        Consensus Certified & Ratified
                      </h2>
                      <span className="text-xs text-emerald-400 font-mono uppercase">
                        Protocol Status: {workflow.consensusReport.status}
                      </span>
                    </div>
                  </div>

                  <div className="text-left sm:text-right">
                    <div className="text-xs text-slate-400">Convergence Rating</div>
                    <div className="font-mono text-3xl font-bold text-white tabular-nums">
                      {workflow.consensusReport.finalScore}%
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider font-mono">
                    Synthesized Architecture & Decision Summary
                  </h4>
                  <p className="text-sm text-slate-200 leading-relaxed font-sans bg-slate-950/60 p-4 rounded-lg border border-slate-800">
                    {workflow.consensusReport.synthesisedSolution}
                  </p>
                </div>
              </div>

              {/* Key Agreements & Dissents Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* Certified Key Agreements */}
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-emerald-400 border-b border-slate-800 pb-2">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Ratified Invariants & Agreements</span>
                  </div>
                  <ul className="space-y-2 text-xs text-slate-300">
                    {workflow.consensusReport.keyAgreements.map((agreement, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="text-emerald-400 font-mono font-bold">✓</span>
                        <span className="leading-relaxed">{agreement}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Unresolved Dissents / Edge Case Caveats */}
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-amber-400 border-b border-slate-800 pb-2">
                    <AlertTriangle className="h-4 w-4" />
                    <span>Recorded Dissent & Boundary Caveats</span>
                  </div>
                  <ul className="space-y-2 text-xs text-slate-300">
                    {workflow.consensusReport.unresolvedDissents.map((dissent, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="text-amber-400 font-mono font-bold">!</span>
                        <span className="leading-relaxed">{dissent}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Action Plan */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-indigo-400 border-b border-slate-800 pb-2">
                  <Sparkles className="h-4 w-4" />
                  <span>Consensus-Driven Execution Plan</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {workflow.consensusReport.actionPlan.map((step, idx) => (
                    <div
                      key={idx}
                      className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg space-y-1"
                    >
                      <span className="text-[11px] font-mono font-bold text-indigo-400 uppercase">
                        Phase {idx + 1}
                      </span>
                      <p className="text-xs text-slate-300 leading-relaxed">{step}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Pairwise Inter-Agent Agreement Matrix */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <div>
                    <h3 className="text-sm font-semibold text-white">
                      Pairwise Inter-Agent Agreement Matrix
                    </h3>
                    <p className="text-xs text-slate-400">
                      Empirical alignment measurements calculated across cross-model turns
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {(workflow.pairwiseAgreements || []).map((pair, idx) => (
                    <div
                      key={idx}
                      className="p-3.5 bg-slate-950/80 border border-slate-800 rounded-lg space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-xs text-slate-200 font-medium">
                          <span>{(pair.agentAName || '').split(' ')[0]}</span>
                          <span className="text-slate-600">⇄</span>
                          <span>{(pair.agentBName || '').split(' ')[0]}</span>
                        </div>
                        <span className="font-mono text-sm font-bold text-indigo-400 tabular-nums">
                          {pair.agreementScore}%
                        </span>
                      </div>
                      <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden">
                        <div
                          className="bg-indigo-500 h-full rounded-full"
                          style={{ width: `${pair.agreementScore}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-slate-400 line-clamp-2">
                        Shared: {(pair.sharedPremises || [])[0] || 'High theoretical alignment'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-800 p-12 text-center bg-slate-900/30">
              <Clock className="mx-auto h-10 w-10 text-slate-600 mb-3" />
              <h3 className="text-base font-semibold text-slate-300">
                Consensus Synthesis Incomplete
              </h3>
              <p className="text-sm text-slate-500 mt-1 max-w-sm mx-auto">
                Consensus synthesis will be generated automatically once debate rounds reach the required threshold ({workflow.consensusThreshold}%) or conclude.
              </p>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: DIALECTIC TOPOLOGY */}
      {activeTab === 'topology' && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 space-y-6">
          <div className="border-b border-slate-800 pb-3">
            <h3 className="text-base font-bold text-white">
              Argumentation DAG & Dialectic Convergence Tree
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Structural mapping of claims, rebuttals, concessions, and synthesized outcomes
            </p>
          </div>

          <div className="relative border-l-2 border-slate-800 ml-4 pl-6 space-y-8">
            {rounds.map((round) => (
              <div key={round.roundNumber} className="relative space-y-4">
                <div className="absolute -left-[31px] top-0 flex h-6 w-6 items-center justify-center rounded-full bg-indigo-900 border-2 border-indigo-500 text-[11px] font-mono font-bold text-white">
                  {round.roundNumber}
                </div>

                <div>
                  <h4 className="text-sm font-bold text-slate-200">
                    {round.title}
                  </h4>
                  <p className="text-xs text-slate-400">{round.focusTopic}</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {(round.turns || []).map((turn) => (
                    <div
                      key={turn.id}
                      className="p-3 bg-slate-950/80 border border-slate-800/80 rounded-lg space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-300 flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: turn.avatarColor }}
                          />
                          {turn.agentName}
                        </span>
                        <span className="font-mono text-[10px] uppercase text-indigo-400">
                          {turn.argumentNode?.type || 'argument'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 font-medium line-clamp-2">
                        {turn.argumentNode?.title || 'Argument step'}
                      </p>
                      <div className="text-[11px] text-slate-500 font-mono">
                        Confidence: {turn.argumentNode?.confidence ?? 85}% · {turn.executionTimeMs}ms
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}

            {workflow.consensusReport && (
              <div className="relative pt-2">
                <div className="absolute -left-[31px] top-2 flex h-6 w-6 items-center justify-center rounded-full bg-emerald-900 border-2 border-emerald-500 text-[11px] font-bold text-white">
                  ✓
                </div>
                <div className="p-4 bg-emerald-950/30 border border-emerald-800/60 rounded-xl space-y-1.5">
                  <h4 className="text-sm font-bold text-emerald-400">
                    Terminal Node: Consensus Synthesis Ratified ({workflow.consensusReport.finalScore}%)
                  </h4>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {workflow.consensusReport.verdictSummary}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: AUDIT LOGS */}
      {activeTab === 'logs' && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-indigo-400" />
              <h3 className="text-sm font-semibold text-white">
                Real-Time Execution & Dialectic Telemetry
              </h3>
            </div>

            <div className="flex items-center gap-3">
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Search log messages..."
                className="bg-slate-950 border border-slate-800 rounded-md px-2.5 py-1 text-xs text-slate-300 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />

              <div className="flex items-center gap-1 text-xs bg-slate-950 p-1 border border-slate-800 rounded-md">
                {(['all', 'debate', 'info', 'error'] as const).map((level) => (
                  <button
                    key={level}
                    onClick={() => setLogFilter(level)}
                    className={`px-2 py-0.5 rounded uppercase text-[10px] font-mono transition-colors ${
                      logFilter === level
                        ? 'bg-slate-800 text-white font-bold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="h-[460px] overflow-y-auto rounded-lg bg-slate-950 p-3 font-mono text-xs text-slate-300 space-y-1.5 border border-slate-800/80">
            {filteredLogs.length === 0 ? (
              <div className="text-slate-600 text-center py-10">No matching log entries found</div>
            ) : (
              filteredLogs.map((log) => {
                const levelColors = {
                  info: 'text-blue-400',
                  debate: 'text-purple-400',
                  warn: 'text-amber-400',
                  error: 'text-rose-400 font-bold',
                };

                return (
                  <div key={log.id} className="flex items-start gap-2 hover:bg-slate-900/80 px-1.5 py-0.5 rounded">
                    <span className="text-slate-600 shrink-0 text-[11px] tabular-nums">
                      {new Date(log.timestamp).toLocaleTimeString()}
                    </span>
                    <span className={`uppercase font-bold text-[10px] shrink-0 ${levelColors[log.level]}`}>
                      [{log.level}]
                    </span>
                    <span className="text-slate-500 shrink-0 font-medium">
                      {log.source === 'TailscaleMeshOrchestrator' ? (
                        <span className="text-indigo-400 font-semibold bg-indigo-950/60 px-1 py-0.5 rounded border border-indigo-900/60 inline-flex items-center gap-1">
                          <Network className="h-2.5 w-2.5" />
                          [TailscaleMesh]
                        </span>
                      ) : (
                        `[${log.source}]:`
                      )}
                    </span>
                    <span className="text-slate-200 leading-tight">
                      {log.message}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
