import React, { useState, useRef, useEffect } from 'react';
import {
  WorkflowTemplate,
  WorkflowTemplateNode,
  WorkflowTemplateEdge,
  TemplateCategory,
  DebateProtocol,
  AgentConfig,
} from '../types/index.ts';
import {
  fetchTemplates,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  generateTemplateFromPrompt,
} from '../services/apiClient.ts';
import {
  Layers,
  Sparkles,
  Plus,
  Play,
  RotateCcw,
  ArrowRight,
  GitBranch,
  Shield,
  Lightbulb,
  CheckCircle2,
  Trash2,
  Copy,
  Sliders,
  Move,
  ZoomIn,
  ZoomOut,
  Maximize2,
  HelpCircle,
  Cpu,
  Search,
  Check,
  Send,
  RefreshCw,
  X,
  FileCode,
  Compass,
  Zap,
} from 'lucide-react';

interface WorkflowTemplatesProps {
  onSpinUpWorkflow: (template: WorkflowTemplate) => void;
  onOpenSystemMonitor: () => void;
}

export const WorkflowTemplates: React.FC<WorkflowTemplatesProps> = ({
  onSpinUpWorkflow,
  onOpenSystemMonitor,
}) => {
  const [templates, setTemplates] = useState<WorkflowTemplate[]>([]);
  const [selectedTemplate, setSelectedTemplate] = useState<WorkflowTemplate | null>(null);
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'library' | 'builder'>('library');

  // AI Prompt-to-Template Generator State
  const [promptInput, setPromptInput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);

  // Visual Canvas State (Archify style)
  const [zoomLevel, setZoomLevel] = useState(1);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [isDraggingNodeId, setIsDraggingNodeId] = useState<string | null>(null);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const canvasRef = useRef<HTMLDivElement>(null);

  // Applied Example Flow Simulation Scrubber
  const [currentExampleStepIndex, setCurrentExampleStepIndex] = useState<number>(0);
  const [isPlayingSimulation, setIsPlayingSimulation] = useState<boolean>(false);
  const [customScenarioInput, setCustomScenarioInput] = useState<string>('');
  const [copiedTemplateId, setCopiedTemplateId] = useState<string | null>(null);

  // Inspector State
  const [isInspectorOpen, setIsInspectorOpen] = useState(false);
  const [isCreatingCustom, setIsCreatingCustom] = useState(false);

  useEffect(() => {
    loadTemplates();
  }, []);

  const loadTemplates = async () => {
    try {
      const data = await fetchTemplates();
      setTemplates(data);
      if (data.length > 0 && !selectedTemplate) {
        setSelectedTemplate(data[0]);
      }
    } catch (err) {
      console.error('Failed to load templates:', err);
    }
  };

  // Simulation player timer
  useEffect(() => {
    if (!isPlayingSimulation || !selectedTemplate?.exampleFlow?.sampleSteps?.length) return;

    const timer = setInterval(() => {
      setCurrentExampleStepIndex((prev) => {
        const next = prev + 1;
        if (next >= selectedTemplate.exampleFlow.sampleSteps.length) {
          setIsPlayingSimulation(false);
          return 0;
        }
        return next;
      });
    }, 2800);

    return () => clearInterval(timer);
  }, [isPlayingSimulation, selectedTemplate]);

  // Prompt Generator
  const handleGenerateTemplate = async () => {
    if (!promptInput.trim()) return;
    setIsGenerating(true);
    setGenerationError(null);
    try {
      const synthesized = await generateTemplateFromPrompt(promptInput);
      setTemplates((prev) => [synthesized, ...prev]);
      setSelectedTemplate(synthesized);
      setViewMode('builder');
      setPromptInput('');
      setCurrentExampleStepIndex(0);
    } catch (err: any) {
      setGenerationError(err.message || 'Failed to synthesize template');
    } finally {
      setIsGenerating(false);
    }
  };

  // Node Dragging on Canvas
  const handleMouseDownNode = (e: React.MouseEvent, nodeId: string) => {
    e.stopPropagation();
    setSelectedNodeId(nodeId);
    setIsDraggingNodeId(nodeId);
    const node = selectedTemplate?.nodes.find((n) => n.id === nodeId);
    if (node) {
      setDragOffset({
        x: e.clientX - node.coordinates.x * zoomLevel,
        y: e.clientY - node.coordinates.y * zoomLevel,
      });
    }
  };

  const handleMouseMoveCanvas = (e: React.MouseEvent) => {
    if (!isDraggingNodeId || !selectedTemplate) return;

    const newX = Math.max(20, Math.round((e.clientX - dragOffset.x) / zoomLevel));
    const newY = Math.max(20, Math.round((e.clientY - dragOffset.y) / zoomLevel));

    setSelectedTemplate((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        nodes: prev.nodes.map((n) =>
          n.id === isDraggingNodeId ? { ...n, coordinates: { x: newX, y: newY } } : n
        ),
      };
    });
  };

  const handleMouseUpCanvas = () => {
    setIsDraggingNodeId(null);
  };

  // Auto-Layout Nodes (Hierarchical Archify Pipeline)
  const handleAutoLayout = () => {
    if (!selectedTemplate) return;
    const nodes = selectedTemplate.nodes;
    const spacingX = 320;
    const baseY = 160;

    const updatedNodes = nodes.map((node, i) => ({
      ...node,
      coordinates: {
        x: 80 + i * spacingX,
        y: baseY + (i % 2 === 1 ? (i % 4 === 1 ? -40 : 40) : 0),
      },
    }));

    setSelectedTemplate({
      ...selectedTemplate,
      nodes: updatedNodes,
    });
  };

  // Save changes to template
  const handleSaveTemplateChanges = async () => {
    if (!selectedTemplate) return;
    try {
      const updated = await updateTemplate(selectedTemplate.id, selectedTemplate);
      setTemplates((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    } catch (err) {
      console.error('Failed to save template:', err);
    }
  };

  // Apply custom topic to example flow
  const handleApplyCustomScenario = () => {
    if (!customScenarioInput.trim() || !selectedTemplate) return;
    const scenario = customScenarioInput.trim();
    const agents = selectedTemplate.agents || [];

    const dynamicSteps = agents.map((agent, i) => {
      const isLead = i === 0;
      const isSkeptic = agent.stance === 'skeptic' || i === 1;
      const isArbiter = agent.stance === 'arbiter' || i === agents.length - 1;

      return {
        stepNumber: i + 1,
        speaker: `${agent.name} (${agent.role})`,
        role: agent.stance,
        action: isLead
          ? 'Formulates Initial Core Proposal'
          : isSkeptic
          ? 'Counters with Structural Edge Cases'
          : isArbiter
          ? 'Ratifies Actionable Consensus'
          : 'Submits Empirical Constraints',
        previewContent: isLead
          ? `Asserts thesis for "${scenario}": Recommends modular implementation with clear bounded contexts and verifiable SLAs.`
          : isSkeptic
          ? `Challenges assumptions on "${scenario}": Identifies latency penalties, cold-start latency, and race conditions under peak burst.`
          : isArbiter
          ? `Consensus ratified (88% threshold met): Implement phased deployment with automated canary gates and fallback failover.`
          : `Validates telemetry benchmarks: Confirms latency stays within < 5ms p99 budget under sustained 120k RPS.`,
        argumentType: (isLead ? 'claim' : isSkeptic ? 'rebuttal' : isArbiter ? 'synthesis' : 'concession') as any,
      };
    });

    setSelectedTemplate({
      ...selectedTemplate,
      exampleFlow: {
        title: `Applied Demonstration: ${scenario}`,
        sampleScenario: scenario,
        sampleSteps: dynamicSteps,
      },
    });

    setCurrentExampleStepIndex(0);
    setCustomScenarioInput('');
  };

  // Filtering templates
  const filteredTemplates = templates.filter((t) => {
    const matchesCategory =
      activeCategory === 'all' ||
      (activeCategory === 'custom' && !t.isBuiltIn) ||
      t.category === activeCategory;

    const matchesSearch =
      t.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (t.tags || []).some((tag) => tag.toLowerCase().includes(searchQuery.toLowerCase()));

    return matchesCategory && matchesSearch;
  });

  const selectedNode = selectedTemplate?.nodes.find((n) => n.id === selectedNodeId);

  const getEdgeStrokeColor = (type: string) => {
    switch (type) {
      case 'thesis':
        return '#3b82f6'; // blue
      case 'critique':
        return '#f97316'; // orange
      case 'concession':
        return '#f59e0b'; // amber
      case 'synthesis':
        return '#10b981'; // emerald
      case 'handoff':
      default:
        return '#8b5cf6'; // purple
    }
  };

  const sampleSuggestions = [
    'Debate Rust vs Go for high-throughput network telemetry pipeline',
    'Delphi consensus for microservices zero-trust mTLS deployment',
    'Red-team penetration audit on LLM agent tool execution guardrails',
    'Brainstorming 10x viral product features with ruthless unit economics filtration',
  ];

  return (
    <div className="space-y-6">
      {/* Top Header & Overview */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800/80 pb-5">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
              <Compass className="h-4 w-4" />
            </div>
            <h1 className="text-xl font-bold text-white tracking-tight">Workflow Templates & Visual Archify Builder</h1>
            <span className="px-2 py-0.5 text-[11px] font-mono rounded bg-indigo-950/60 text-indigo-300 border border-indigo-800/60">
              Reusable Dialectic Structures
            </span>
          </div>
          <p className="text-xs text-slate-400 max-w-3xl">
            Save and reuse standard dialectic structures (Debate, Delphi Consensus, Brainstorming, Red-Teaming) or synthesize custom multi-agent topologies from free-text prompts with an Archify-style diagrammatic canvas and interactive applied flow simulation.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="flex rounded-lg border border-slate-800 bg-slate-900 p-0.5 text-xs font-medium">
            <button
              onClick={() => setViewMode('library')}
              className={`px-3 py-1.5 rounded-md transition-colors ${
                viewMode === 'library' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
            >
              Templates Library
            </button>
            <button
              onClick={() => {
                if (!selectedTemplate && templates.length > 0) setSelectedTemplate(templates[0]);
                setViewMode('builder');
              }}
              className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 transition-colors ${
                viewMode === 'builder' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
            >
              <FileCode className="h-3.5 w-3.5" />
              <span>Visual Builder</span>
            </button>
          </div>

          <button
            onClick={onOpenSystemMonitor}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-800 text-xs font-medium transition-colors"
          >
            <Cpu className="h-3.5 w-3.5 text-emerald-400" />
            <span>System Health</span>
          </button>
        </div>
      </div>

      {/* AI Free-Text Understanding Prompt Bar */}
      <div className="bg-gradient-to-r from-indigo-950/40 via-slate-900 to-slate-950 border border-indigo-900/50 rounded-xl p-4 shadow-lg shadow-indigo-950/10">
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-semibold text-indigo-300">
              <Sparkles className="h-3.5 w-3.5 text-amber-400" />
              <span>Free-Text Understanding: Synthesize Custom Dialectic Template</span>
            </span>
            <span className="text-[11px] text-slate-500 font-mono hidden sm:inline">
              NLP Engine: Extracts roles, dialectic topology & concrete preview
            </span>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <input
                type="text"
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleGenerateTemplate()}
                placeholder="Describe any multi-agent debate, consensus, or red-team structure in plain English..."
                className="w-full bg-slate-950/80 border border-slate-700/80 rounded-lg pl-3 pr-24 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
              <span className="absolute right-2.5 top-2 text-[10px] font-mono text-slate-500">
                Press Enter ↵
              </span>
            </div>

            <button
              onClick={handleGenerateTemplate}
              disabled={isGenerating || !promptInput.trim()}
              className="flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors disabled:opacity-50 whitespace-nowrap shadow-sm shadow-indigo-600/30"
            >
              <Sparkles className={`h-3.5 w-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
              <span>{isGenerating ? 'Synthesizing Architecture...' : 'Generate Template'}</span>
            </button>
          </div>

          {/* Quick Prompt Suggestions */}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-[11px] text-slate-500 mr-1">Suggestions:</span>
            {sampleSuggestions.map((s, idx) => (
              <button
                key={idx}
                onClick={() => setPromptInput(s)}
                className="text-[11px] px-2 py-0.5 rounded bg-slate-800/80 hover:bg-indigo-950/60 hover:text-indigo-300 text-slate-400 border border-slate-700/60 transition-colors truncate max-w-xs"
              >
                {s}
              </button>
            ))}
          </div>

          {generationError && (
            <div className="text-xs text-red-400 bg-red-950/50 border border-red-800/60 px-3 py-1.5 rounded-lg flex items-center justify-between">
              <span>{generationError}</span>
              <button onClick={() => setGenerationError(null)}>
                <X className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* VIEW MODE 1: TEMPLATES LIBRARY */}
      {viewMode === 'library' && (
        <div className="space-y-5 animate-fadeIn">
          {/* Filters Bar */}
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <div className="flex flex-wrap items-center gap-1.5 bg-slate-900 border border-slate-800 p-1 rounded-lg text-xs font-medium">
              {[
                { id: 'all', label: 'All Templates' },
                { id: 'dialectic_debate', label: 'Debate' },
                { id: 'consensus_seeking', label: 'Consensus Seeking' },
                { id: 'brainstorming', label: 'Brainstorming' },
                { id: 'red_teaming', label: 'Red Teaming' },
                { id: 'custom', label: 'Custom' },
              ].map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setActiveCategory(cat.id)}
                  className={`px-3 py-1 rounded-md transition-colors ${
                    activeCategory === cat.id
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className="relative max-w-xs w-full">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search templates or tags..."
                className="w-full bg-slate-900 border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {/* Templates Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredTemplates.map((template) => {
              const isSelected = selectedTemplate?.id === template.id;

              return (
                <div
                  key={template.id}
                  className={`bg-slate-900/90 border rounded-xl p-5 flex flex-col justify-between transition-all duration-200 hover:shadow-lg ${
                    isSelected
                      ? 'border-indigo-500 ring-1 ring-indigo-500/30 bg-slate-900'
                      : 'border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div>
                    {/* Header Badges */}
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-1.5">
                        <span className="px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider rounded bg-indigo-950/80 text-indigo-300 border border-indigo-800/60 font-semibold">
                          {template.category.replace('_', ' ')}
                        </span>
                        <span className="px-2 py-0.5 text-[10px] font-mono rounded bg-slate-800 text-slate-400 border border-slate-700">
                          {template.protocol}
                        </span>
                        {template.isBuiltIn && (
                          <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-emerald-950/60 text-emerald-400 border border-emerald-800/60">
                            Built-In
                          </span>
                        )}
                      </div>

                      <div className="text-[11px] font-mono text-slate-400">
                        {template.defaultRounds} Rounds · {template.consensusThreshold}% Threshold
                      </div>
                    </div>

                    <h3 className="text-base font-bold text-white tracking-tight mb-1.5">
                      {template.title}
                    </h3>

                    <p className="text-xs text-slate-400 leading-relaxed mb-4">
                      {template.description}
                    </p>

                    {/* Agent Pills */}
                    <div className="space-y-1.5 mb-4">
                      <div className="text-[10px] uppercase font-mono tracking-wider text-slate-500 font-semibold">
                        Participating Agents ({template.agents.length}):
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {template.agents.map((ag) => (
                          <div
                            key={ag.id}
                            className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-slate-950/70 border border-slate-800 text-xs"
                          >
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: ag.avatarColor || '#3b82f6' }}
                            />
                            <span className="font-medium text-slate-200">{ag.name}</span>
                            <span className="text-[10px] text-slate-500 font-mono">({ag.stance})</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Tags */}
                    {template.tags && template.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 mb-4">
                        {template.tags.map((t, idx) => (
                          <span
                            key={idx}
                            className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-950 text-slate-400 border border-slate-800"
                          >
                            #{t}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center justify-between pt-4 border-t border-slate-800/80">
                    <button
                      onClick={() => {
                        setSelectedTemplate(template);
                        setViewMode('builder');
                      }}
                      className="flex items-center gap-1.5 text-xs text-indigo-400 hover:text-indigo-300 font-medium transition-colors"
                    >
                      <GitBranch className="h-3.5 w-3.5" />
                      <span>Open in Visual Builder</span>
                    </button>

                    <button
                      onClick={() => onSpinUpWorkflow(template)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors shadow-sm shadow-indigo-600/20"
                    >
                      <Play className="h-3 w-3" />
                      <span>Spin Up Workflow</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* VIEW MODE 2: VISUAL ARCHIFY BUILDER & APPLIED SIMULATION */}
      {viewMode === 'builder' && selectedTemplate && (
        <div className="space-y-6 animate-fadeIn">
          {/* Builder Top Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-900 border border-slate-800 p-4 rounded-xl">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setViewMode('library')}
                className="flex items-center gap-1 text-xs text-slate-400 hover:text-white transition-colors"
              >
                <span>← Back to Library</span>
              </button>
              <span className="text-slate-600">|</span>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-white tracking-tight">{selectedTemplate.title}</h2>
                  <span className="px-2 py-0.5 text-[10px] font-mono rounded bg-indigo-950 text-indigo-300 border border-indigo-800/60 font-semibold">
                    {selectedTemplate.protocol.toUpperCase()}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">
                  Interactive Archify visual canvas · {selectedTemplate.nodes.length} Architecture Nodes · {selectedTemplate.edges.length} Data Flow Edges
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleAutoLayout}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium transition-colors border border-slate-700"
                title="Automatically organize nodes in hierarchical pipeline order"
              >
                <Sliders className="h-3.5 w-3.5 text-indigo-400" />
                <span>Auto-Layout</span>
              </button>

              <button
                onClick={handleSaveTemplateChanges}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors border border-slate-700"
              >
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                <span>Save Template</span>
              </button>

              <button
                onClick={() => onSpinUpWorkflow(selectedTemplate)}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors shadow-sm shadow-indigo-600/30"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Spin Up Workflow</span>
              </button>
            </div>
          </div>

          {/* Archify Visual Canvas & Node Inspector Container */}
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
            {/* Visual Canvas (3 Columns) */}
            <div className="lg:col-span-3 bg-slate-950 border border-slate-800 rounded-xl overflow-hidden flex flex-col relative h-[520px]">
              {/* Canvas Controls Header */}
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 bg-slate-900/60 backdrop-blur-sm z-10">
                <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
                  <span className="flex items-center gap-1">
                    <Move className="h-3 w-3 text-indigo-400" />
                    <span>Drag nodes to reposition</span>
                  </span>
                  <span>·</span>
                  <span className="text-slate-500">Click node to inspect</span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setZoomLevel((z) => Math.max(0.6, z - 0.1))}
                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white text-xs transition-colors"
                    title="Zoom Out"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <span className="text-[11px] font-mono text-slate-400 px-1">
                    {Math.round(zoomLevel * 100)}%
                  </span>
                  <button
                    onClick={() => setZoomLevel((z) => Math.min(1.4, z + 0.1))}
                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white text-xs transition-colors"
                    title="Zoom In"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => setZoomLevel(1)}
                    className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white text-[10px] font-mono transition-colors ml-1"
                  >
                    Reset
                  </button>
                </div>
              </div>

              {/* Blueprint Grid Canvas Area */}
              <div
                ref={canvasRef}
                onMouseMove={handleMouseMoveCanvas}
                onMouseUp={handleMouseUpCanvas}
                className="flex-1 w-full h-full relative overflow-auto select-none"
                style={{
                  backgroundImage: `radial-gradient(circle, #334155 1px, transparent 1px)`,
                  backgroundSize: '24px 24px',
                }}
              >
                {/* SVG Connections Layer */}
                <svg
                  className="absolute inset-0 w-[1400px] h-[700px] pointer-events-none"
                  style={{ transform: `scale(${zoomLevel})`, transformOrigin: '0 0' }}
                >
                  <defs>
                    <marker
                      id="arrowhead-blue"
                      markerWidth="8"
                      markerHeight="6"
                      refX="7"
                      refY="3"
                      orient="auto"
                    >
                      <polygon points="0 0, 8 3, 0 6" fill="#3b82f6" />
                    </marker>
                    <marker
                      id="arrowhead-orange"
                      markerWidth="8"
                      markerHeight="6"
                      refX="7"
                      refY="3"
                      orient="auto"
                    >
                      <polygon points="0 0, 8 3, 0 6" fill="#f97316" />
                    </marker>
                    <marker
                      id="arrowhead-emerald"
                      markerWidth="8"
                      markerHeight="6"
                      refX="7"
                      refY="3"
                      orient="auto"
                    >
                      <polygon points="0 0, 8 3, 0 6" fill="#10b981" />
                    </marker>
                    <marker
                      id="arrowhead-amber"
                      markerWidth="8"
                      markerHeight="6"
                      refX="7"
                      refY="3"
                      orient="auto"
                    >
                      <polygon points="0 0, 8 3, 0 6" fill="#f59e0b" />
                    </marker>
                    <marker
                      id="arrowhead-purple"
                      markerWidth="8"
                      markerHeight="6"
                      refX="7"
                      refY="3"
                      orient="auto"
                    >
                      <polygon points="0 0, 8 3, 0 6" fill="#8b5cf6" />
                    </marker>
                  </defs>

                  {selectedTemplate.edges.map((edge) => {
                    const fromNode = selectedTemplate.nodes.find((n) => n.id === edge.fromNodeId);
                    const toNode = selectedTemplate.nodes.find((n) => n.id === edge.toNodeId);
                    if (!fromNode || !toNode) return null;

                    // Compute node center anchors (assume node width ~240, height ~110)
                    const x1 = fromNode.coordinates.x + 240;
                    const y1 = fromNode.coordinates.y + 55;
                    const x2 = toNode.coordinates.x;
                    const y2 = toNode.coordinates.y + 55;

                    const dx = Math.abs(x2 - x1) * 0.5;
                    const pathData = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;

                    const strokeColor = getEdgeStrokeColor(edge.type);
                    const markerColor =
                      edge.type === 'thesis'
                        ? 'arrowhead-blue'
                        : edge.type === 'critique'
                        ? 'arrowhead-orange'
                        : edge.type === 'synthesis'
                        ? 'arrowhead-emerald'
                        : edge.type === 'concession'
                        ? 'arrowhead-amber'
                        : 'arrowhead-purple';

                    const midX = (x1 + x2) / 2;
                    const midY = (y1 + y2) / 2 - 10;

                    return (
                      <g key={edge.id}>
                        <path
                          d={pathData}
                          fill="none"
                          stroke={strokeColor}
                          strokeWidth="2"
                          strokeDasharray={edge.type === 'critique' ? '4 3' : 'none'}
                          markerEnd={`url(#${markerColor})`}
                          className="opacity-80 transition-all duration-300"
                        />
                        <text
                          x={midX}
                          y={midY}
                          fill="#94a3b8"
                          fontSize="9"
                          fontFamily="monospace"
                          textAnchor="middle"
                          className="bg-slate-900"
                        >
                          {edge.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>

                {/* Node Cards Layer */}
                <div
                  className="absolute inset-0 w-[1400px] h-[700px]"
                  style={{ transform: `scale(${zoomLevel})`, transformOrigin: '0 0' }}
                >
                  {selectedTemplate.nodes.map((node) => {
                    const isSelected = selectedNodeId === node.id;

                    return (
                      <div
                        key={node.id}
                        onMouseDown={(e) => handleMouseDownNode(e, node.id)}
                        onClick={() => setSelectedNodeId(node.id)}
                        className={`absolute w-60 rounded-xl p-3 bg-slate-900 border cursor-grab active:cursor-grabbing transition-shadow shadow-lg select-none ${
                          isSelected
                            ? 'border-indigo-400 ring-2 ring-indigo-500/40 shadow-indigo-500/20'
                            : 'border-slate-800 hover:border-slate-700'
                        }`}
                        style={{
                          left: `${node.coordinates.x}px`,
                          top: `${node.coordinates.y}px`,
                          borderLeftWidth: '4px',
                          borderLeftColor: node.color || '#3b82f6',
                        }}
                      >
                        {/* Phase & Role Header */}
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono uppercase bg-slate-800 text-slate-300 font-semibold truncate max-w-[140px]">
                            {node.phase}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400 capitalize">
                            {node.stance}
                          </span>
                        </div>

                        {/* Agent Name & Role */}
                        <div className="text-xs font-bold text-white tracking-tight truncate mb-0.5">
                          {node.name}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate mb-2">
                          {node.role}
                        </div>

                        {/* Preferred Model Pill */}
                        <div className="flex items-center gap-1 mb-2">
                          <Cpu className="h-3 w-3 text-indigo-400 flex-shrink-0" />
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-indigo-950/60 text-indigo-300 border border-indigo-800/40 truncate">
                            {node.preferredModel}
                          </span>
                        </div>

                        {/* Input/Output Ports Summary */}
                        <div className="space-y-1 text-[10px] font-mono border-t border-slate-800/80 pt-1.5">
                          <div className="text-slate-400 truncate">
                            <span className="text-slate-500 font-bold">IN:</span> {node.inputDescription}
                          </div>
                          <div className="text-slate-400 truncate">
                            <span className="text-emerald-500 font-bold">OUT:</span> {node.outputDescription}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Node Inspector Drawer (1 Column) */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-3">
                  <h3 className="text-xs font-bold text-white uppercase tracking-wider font-mono flex items-center gap-1.5">
                    <Sliders className="h-3.5 w-3.5 text-indigo-400" />
                    <span>Node Inspector</span>
                  </h3>
                  {selectedNode && (
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: selectedNode.color || '#3b82f6' }}
                    />
                  )}
                </div>

                {selectedNode ? (
                  <div className="space-y-3 text-xs">
                    <div>
                      <label className="text-[11px] text-slate-400 font-medium block mb-1">
                        Agent / Node Name:
                      </label>
                      <input
                        type="text"
                        value={selectedNode.name}
                        onChange={(e) => {
                          const updatedNodes = selectedTemplate.nodes.map((n) =>
                            n.id === selectedNode.id ? { ...n, name: e.target.value } : n
                          );
                          setSelectedTemplate({ ...selectedTemplate, nodes: updatedNodes });
                        }}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] text-slate-400 font-medium block mb-1">
                        Domain Role:
                      </label>
                      <input
                        type="text"
                        value={selectedNode.role}
                        onChange={(e) => {
                          const updatedNodes = selectedTemplate.nodes.map((n) =>
                            n.id === selectedNode.id ? { ...n, role: e.target.value } : n
                          );
                          setSelectedTemplate({ ...selectedTemplate, nodes: updatedNodes });
                        }}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] text-slate-400 font-medium block mb-1">
                        Dialectic Phase:
                      </label>
                      <input
                        type="text"
                        value={selectedNode.phase}
                        onChange={(e) => {
                          const updatedNodes = selectedTemplate.nodes.map((n) =>
                            n.id === selectedNode.id ? { ...n, phase: e.target.value } : n
                          );
                          setSelectedTemplate({ ...selectedTemplate, nodes: updatedNodes });
                        }}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] text-slate-400 font-medium block mb-1">
                        Preferred Local LLM Model:
                      </label>
                      <input
                        type="text"
                        value={selectedNode.preferredModel}
                        onChange={(e) => {
                          const updatedNodes = selectedTemplate.nodes.map((n) =>
                            n.id === selectedNode.id ? { ...n, preferredModel: e.target.value } : n
                          );
                          setSelectedTemplate({ ...selectedTemplate, nodes: updatedNodes });
                        }}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] text-slate-400 font-medium block mb-1">
                        Input Dependencies:
                      </label>
                      <textarea
                        rows={2}
                        value={selectedNode.inputDescription}
                        onChange={(e) => {
                          const updatedNodes = selectedTemplate.nodes.map((n) =>
                            n.id === selectedNode.id ? { ...n, inputDescription: e.target.value } : n
                          );
                          setSelectedTemplate({ ...selectedTemplate, nodes: updatedNodes });
                        }}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2 text-xs text-white resize-none"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] text-slate-400 font-medium block mb-1">
                        Output Deliverables:
                      </label>
                      <textarea
                        rows={2}
                        value={selectedNode.outputDescription}
                        onChange={(e) => {
                          const updatedNodes = selectedTemplate.nodes.map((n) =>
                            n.id === selectedNode.id ? { ...n, outputDescription: e.target.value } : n
                          );
                          setSelectedTemplate({ ...selectedTemplate, nodes: updatedNodes });
                        }}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2 text-xs text-white resize-none"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="py-12 text-center text-xs text-slate-500">
                    <HelpCircle className="h-6 w-6 text-slate-600 mx-auto mb-2" />
                    <span>Select any node on the Archify canvas to inspect parameters and input/output dependencies.</span>
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-slate-800 text-[11px] text-slate-500 font-mono">
                {selectedTemplate.nodes.length} Active Nodes · Auto-saved
              </div>
            </div>
          </div>

          {/* APPLIED EXAMPLE FLOW ALWAYS GETTING MADE FOR EACH CHANGE */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4 shadow-xl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  <Play className="h-3.5 w-3.5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white tracking-tight">
                    Applied Example Flow (Always Regenerated for Each Change)
                  </h3>
                  <p className="text-xs text-slate-400">
                    Concrete step-by-step dialectic reasoning simulation demonstrating how the workflow operates in practice.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsPlayingSimulation(!isPlayingSimulation)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    isPlayingSimulation
                      ? 'bg-amber-600 text-white'
                      : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  }`}
                >
                  <Play className={`h-3 w-3 ${isPlayingSimulation ? 'animate-pulse' : ''}`} />
                  <span>{isPlayingSimulation ? 'Pause Simulation' : 'Play Live Scrubber'}</span>
                </button>

                <button
                  onClick={() => setCurrentExampleStepIndex(0)}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors"
                  title="Reset to step 1"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Test With Custom Scenario Bar */}
            <div className="flex flex-col sm:flex-row gap-2 bg-slate-950/70 border border-slate-800/80 p-3 rounded-lg">
              <input
                type="text"
                value={customScenarioInput}
                onChange={(e) => setCustomScenarioInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleApplyCustomScenario()}
                placeholder="Test with custom domain topic (e.g. 'Should we adopt Rust for core APIs?')..."
                className="flex-1 bg-slate-900 border border-slate-700/80 rounded-lg px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
              <button
                onClick={handleApplyCustomScenario}
                disabled={!customScenarioInput.trim()}
                className="flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <Zap className="h-3.5 w-3.5 text-amber-400" />
                <span>Simulate Topic Flow</span>
              </button>
            </div>

            {/* Simulation Steps Transcript Scrubber */}
            {selectedTemplate.exampleFlow?.sampleSteps && selectedTemplate.exampleFlow.sampleSteps.length > 0 ? (
              <div className="space-y-3">
                {/* Step Navigation Tabs */}
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {selectedTemplate.exampleFlow.sampleSteps.map((step, idx) => {
                    const isActive = currentExampleStepIndex === idx;
                    return (
                      <button
                        key={idx}
                        onClick={() => setCurrentExampleStepIndex(idx)}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                          isActive
                            ? 'bg-indigo-600 border-indigo-500 text-white shadow-sm'
                            : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                        }`}
                      >
                        <span className="font-mono text-[11px] font-bold">Step {step.stepNumber}:</span>
                        <span>{step.role}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Active Step Card */}
                {(() => {
                  const activeStep = selectedTemplate.exampleFlow.sampleSteps[currentExampleStepIndex];
                  if (!activeStep) return null;

                  return (
                    <div className="bg-slate-950/80 border border-indigo-900/40 rounded-xl p-4 transition-all">
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-indigo-950 text-indigo-300 border border-indigo-800">
                            STEP {activeStep.stepNumber} OF {selectedTemplate.exampleFlow.sampleSteps.length}
                          </span>
                          <span className="text-xs font-bold text-white">{activeStep.speaker}</span>
                          <span className="px-2 py-0.5 text-[10px] font-mono rounded bg-slate-800 text-slate-400">
                            {activeStep.argumentType?.toUpperCase()}
                          </span>
                        </div>

                        <span className="text-[11px] font-mono text-emerald-400">
                          {activeStep.action}
                        </span>
                      </div>

                      <p className="text-xs text-slate-200 leading-relaxed font-sans bg-slate-900/60 p-3 rounded-lg border border-slate-800/80">
                        "{activeStep.previewContent}"
                      </p>
                    </div>
                  );
                })()}
              </div>
            ) : (
              <div className="text-xs text-slate-500 text-center py-6">
                No applied example steps generated yet.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
