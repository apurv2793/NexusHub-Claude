import React, { useState } from 'react';
import {
  CreateWorkflowPayload,
  DebateProtocol,
  AgentConfig,
  ModelProvider,
} from '../types/index.ts';
import {
  X,
  Sparkles,
  Layers,
  Shield,
  Zap,
  Users,
  Plus,
  Trash2,
  CheckCircle,
} from 'lucide-react';

interface NewWorkflowModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (payload: CreateWorkflowPayload) => Promise<void>;
  providers: ModelProvider[];
}

export const NewWorkflowModal: React.FC<NewWorkflowModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  providers,
}) => {
  const [title, setTitle] = useState('');
  const [taskDescription, setTaskDescription] = useState('');
  const [protocol, setProtocol] = useState<DebateProtocol>('dialectic');
  const [maxRounds, setMaxRounds] = useState(3);
  const [consensusThreshold, setConsensusThreshold] = useState(85);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [autoStart, setAutoStart] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const defaultAgents: AgentConfig[] = [
    {
      id: 'agent-1',
      name: 'Contributor Alpha',
      role: 'Contributor-Debater',
      stance: 'contributor',
      systemPrompt: 'You are a rigorous contributor in a structured multi-agent debate. Ground every claim in domain mechanics and evidence; engage prior arguments directly.',
      providerId: providers.find((p) => p.id === 'ollama-419c')?.id || providers.find((p) => p.type === 'ollama')?.id || providers[0]?.id || '',
      modelId: 'qwen3.8:27b',
      temperature: 0.6,
      avatarColor: '#3b82f6',
    },
    {
      id: 'agent-2',
      name: 'Contributor Beta',
      role: 'Contributor-Debater',
      stance: 'contributor',
      systemPrompt: 'You are a rigorous contributor in a structured multi-agent debate. Stress-test claims, surface edge cases, and engage prior arguments on their merits.',
      providerId: providers.find((p) => p.id === 'lmstudio-macbook')?.id || providers.find((p) => p.type === 'lmstudio')?.id || providers[0]?.id || '',
      modelId: 'poolside/laguna-s-2.1',
      temperature: 0.5,
      avatarColor: '#f97316',
    },
    {
      id: 'agent-3',
      name: 'Contributor Gamma',
      role: 'Contributor-Debater',
      stance: 'contributor',
      systemPrompt: 'You are a rigorous contributor in a structured multi-agent debate. Synthesize where arguments converge; sharpen disagreements where they do not.',
      providerId: providers.find((p) => p.id === 'ollama-419c')?.id || providers[0]?.id || '',
      modelId: 'nemotron-3.5-lightning:30b',
      temperature: 0.4,
      avatarColor: '#10b981',
    },
  ];

  const [agents, setAgents] = useState<AgentConfig[]>(defaultAgents);

  if (!isOpen) return null;

  const presets = [
    {
      name: 'Architecture RFC',
      protocol: 'dialectic' as DebateProtocol,
      title: 'Ledger Engine: In-Memory Actors vs Distributed Microservices',
      description: 'Debate high-throughput ledger state design. Balance strict ACID transaction boundaries against horizontal partitioning and network partition resilience.',
    },
    {
      name: 'Zero-Day Vulnerability',
      protocol: 'red_teaming' as DebateProtocol,
      title: 'Security Triage: Remote Code Execution Mitigation vs API Deprecation',
      description: 'Analyze urgent mitigation protocols for memory boundary defect in parsing pipeline. Scrutinize customer backward-compatibility against immediate surface shutdown.',
    },
    {
      name: 'Semantic Search Strategy',
      protocol: 'task_decomposition' as DebateProtocol,
      title: 'RAG Pipeline: Hybrid Vector Graph vs Pure Dense Embeddings',
      description: 'Determine indexing strategy for enterprise multi-tenant knowledge retrieval. Evaluate memory footprint, query latency, and cold-start index rebuild times.',
    },
  ];

  const loadPreset = (preset: typeof presets[0]) => {
    setTitle(preset.title);
    setTaskDescription(preset.description);
    setProtocol(preset.protocol);
  };

  const handleUpdateAgent = (index: number, field: keyof AgentConfig, value: any) => {
    const updated = [...agents];
    updated[index] = { ...updated[index], [field]: value };
    setAgents(updated);
  };

  const handleAddAgent = () => {
    const newAgent: AgentConfig = {
      id: `agent-${Date.now()}`,
      name: `Agent ${String.fromCharCode(65 + agents.length)}`,
      role: 'Specialist Auditor',
      stance: 'empiricist',
      systemPrompt: 'Provide concrete empirical citations and validation criteria.',
      providerId: providers[0]?.id || 'ollama-local',
      modelId: providers[0]?.defaultModel || 'llama3.2:latest',
      temperature: 0.5,
      avatarColor: '#a855f7',
    };
    setAgents([...agents, newAgent]);
  };

  const handleRemoveAgent = (index: number) => {
    if (agents.length <= 2) return;
    setAgents(agents.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title || !taskDescription) return;

    setIsSubmitting(true);
    try {
      await onSubmit({
        title,
        taskDescription,
        protocol,
        maxRounds,
        consensusThreshold,
        webhookUrl: webhookUrl.trim() || undefined,
        autoStart,
        agents,
      });
      onClose();
    } catch (err) {
      console.error(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-3xl rounded-xl border border-slate-800 bg-slate-900 p-6 shadow-2xl space-y-6 my-8">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">
                Configure Autonomous Consensus Debate
              </h2>
              <p className="text-xs text-slate-400">
                Orchestrate multi-model dialectic argumentation across your local LLM engines
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Quick Presets */}
        <div className="space-y-2">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider font-mono">
            Load Quick Benchmark Presets:
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {presets.map((p, i) => (
              <button
                key={i}
                type="button"
                onClick={() => loadPreset(p)}
                className="text-left p-2.5 rounded-lg border border-slate-800 bg-slate-950/50 hover:border-indigo-500/50 hover:bg-slate-950 transition-all text-xs"
              >
                <div className="font-semibold text-slate-200">{p.name}</div>
                <div className="text-[11px] text-slate-500 truncate mt-0.5">{p.title}</div>
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Title & Task Description */}
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Debate Objective & Task Title
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Architectural Consensus: Distributed Microservices vs Monolith"
                className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-200 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Context & Analytical Constraints
              </label>
              <textarea
                required
                rows={3}
                value={taskDescription}
                onChange={(e) => setTaskDescription(e.target.value)}
                placeholder="Detail technical requirements, boundary conditions, SLA latency budgets, or trade-offs for agents to scrutinize..."
                className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-200 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Protocol & Consensus Parameters */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Argumentation Protocol
              </label>
              <select
                value={protocol}
                onChange={(e) => setProtocol(e.target.value as DebateProtocol)}
                className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none font-mono"
              >
                <option value="dialectic">Dialectic Consensus (Thesis-Antithesis)</option>
                <option value="red_teaming">Adversarial Red-Teaming</option>
                <option value="task_decomposition">Task Decomposition & Voting</option>
                <option value="delphi">Delphi Method (Multi-Round Convergence)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Max Rounds: <span className="font-mono text-indigo-400 font-bold">{maxRounds}</span>
              </label>
              <input
                type="range"
                min={1}
                max={5}
                value={maxRounds}
                onChange={(e) => setMaxRounds(parseInt(e.target.value))}
                className="w-full accent-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Consensus Threshold: <span className="font-mono text-emerald-400 font-bold">{consensusThreshold}%</span>
              </label>
              <input
                type="range"
                min={50}
                max={95}
                step={5}
                value={consensusThreshold}
                onChange={(e) => setConsensusThreshold(parseInt(e.target.value))}
                className="w-full accent-emerald-500"
              />
            </div>
          </div>

          {/* Agent Roster Configuration */}
          <div className="space-y-3 border-t border-slate-800 pt-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider font-mono">
                Autonomous Agent Roster ({agents.length} Models)
              </span>
              <button
                type="button"
                onClick={handleAddAgent}
                className="flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300 transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Agent</span>
              </button>
            </div>

            <div className="space-y-3 max-h-56 overflow-y-auto pr-1">
              {agents.map((agent, idx) => (
                <div
                  key={agent.id}
                  className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-1">
                      <div
                        className="h-3 w-3 rounded-full shrink-0"
                        style={{ backgroundColor: agent.avatarColor }}
                      />
                      <input
                        type="text"
                        value={agent.name}
                        onChange={(e) => handleUpdateAgent(idx, 'name', e.target.value)}
                        className="bg-transparent border-b border-slate-800 px-1 py-0.5 text-xs font-semibold text-white focus:outline-none focus:border-indigo-500 w-36"
                      />
                      <input
                        type="text"
                        value={agent.role}
                        onChange={(e) => handleUpdateAgent(idx, 'role', e.target.value)}
                        placeholder="Agent Role"
                        className="bg-transparent border-b border-slate-800 px-1 py-0.5 text-xs text-slate-400 focus:outline-none focus:border-indigo-500 flex-1"
                      />
                    </div>

                    {agents.length > 2 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveAgent(idx)}
                        className="text-slate-500 hover:text-rose-400 transition-colors p-1"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                    <div>
                      <span className="text-[10px] text-slate-500 font-mono">Platform</span>
                      <select
                        value={agent.providerId}
                        onChange={(e) => handleUpdateAgent(idx, 'providerId', e.target.value)}
                        className="w-full mt-0.5 rounded border border-slate-800 bg-slate-900 px-2 py-1 text-slate-300 text-xs"
                      >
                        {providers.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} {p.tailscaleIp ? `[${p.tailscaleIp}]` : ''}
                          </option>
                        ))}
                      </select>
                      {(() => {
                        const prov = providers.find((p) => p.id === agent.providerId);
                        if (prov?.tailscaleIp) {
                          return (
                            <div className="text-[10px] font-mono text-emerald-400 mt-1 flex items-center gap-1 truncate">
                              <span>Tailscale:</span>
                              <span className="text-white">{prov.tailscaleIp}</span>
                              {prov.latencyMs && <span className="text-slate-500">({prov.latencyMs}ms P2P)</span>}
                            </div>
                          );
                        }
                        return null;
                      })()}
                    </div>

                    <div>
                      <span className="text-[10px] text-slate-500 font-mono">Model Tag</span>
                      <input
                        type="text"
                        value={agent.modelId}
                        onChange={(e) => handleUpdateAgent(idx, 'modelId', e.target.value)}
                        className="w-full mt-0.5 rounded border border-slate-800 bg-slate-900 px-2 py-1 text-slate-300 text-xs font-mono"
                      />
                    </div>

                    <div>
                      <span className="text-[10px] text-slate-500 font-mono">Dialectic Stance</span>
                      <select
                        value={agent.stance}
                        onChange={(e) => handleUpdateAgent(idx, 'stance', e.target.value)}
                        className="w-full mt-0.5 rounded border border-slate-800 bg-slate-900 px-2 py-1 text-slate-300 text-xs capitalize"
                      >
                        <option value="contributor">Contributor (Neutral Debater — default)</option>
                        <option value="proponent">Proponent (Advocate)</option>
                        <option value="skeptic">Skeptic (Critic / Red-Team)</option>
                        <option value="arbiter">Arbiter (Consensus Synthesizer)</option>
                        <option value="empiricist">Empiricist (Benchmarker)</option>
                        <option value="safety_auditor">Safety Auditor</option>
                      </select>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Webhook & AutoStart Settings */}
          <div className="border-t border-slate-800 pt-4 space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Notification Webhook URL (Optional for External Microservices)
              </label>
              <input
                type="url"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://your-service.internal/api/hooks/consensus"
                className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-300 placeholder-slate-600 focus:border-indigo-500 focus:outline-none font-mono"
              />
            </div>

            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="autoStart"
                checked={autoStart}
                onChange={(e) => setAutoStart(e.target.checked)}
                className="rounded border-slate-800 bg-slate-950 text-indigo-600 focus:ring-indigo-500"
              />
              <label htmlFor="autoStart" className="text-xs text-slate-300 select-none">
                Auto-start debate immediately after initialization
              </label>
            </div>
          </div>

          {/* Submit Actions */}
          <div className="flex items-center justify-end gap-3 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-300 hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !title || !taskDescription}
              className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-500 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
            >
              {isSubmitting ? 'Initializing...' : 'Launch Consensus Workflow'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
