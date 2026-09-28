import React from 'react';
import { Layers, Plus, Cpu, Terminal, RefreshCw, Server, Activity, Compass, ShieldCheck } from 'lucide-react';

interface NavbarProps {
  activeTab: 'workflows' | 'detail' | 'providers' | 'api' | 'publisher' | 'orchestrator' | 'templates';
  setActiveTab: (tab: 'workflows' | 'detail' | 'providers' | 'api' | 'publisher' | 'orchestrator' | 'templates') => void;
  onNewWorkflow: () => void;
  onOpenProviders: () => void;
  onOpenApiExplorer: () => void;
  onOpenSystemMonitor: () => void;
  isStreaming?: boolean;
  activeExecutionsCount?: number;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  onNewWorkflow,
  onOpenProviders,
  onOpenApiExplorer,
  onOpenSystemMonitor,
  isStreaming,
  activeExecutionsCount = 0,
}) => {
  return (
    <header className="sticky top-0 z-40 w-full border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-md">
      <div className="flex h-14 max-w-7xl mx-auto items-center justify-between px-4 sm:px-6">
        {/* Zone 1: Wordmark */}
        <div className="flex items-center gap-3">
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('workflows');
            }}
            className="flex items-center gap-2.5 text-base font-bold tracking-tight text-white hover:text-indigo-400 transition-colors"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-indigo-700 text-white shadow-sm shadow-indigo-500/20">
              <Layers className="h-4 w-4" />
            </div>
            <span>NexusDialectic</span>
          </a>
          <span className="text-slate-600 text-sm font-light hidden sm:inline">|</span>
          <span className="text-xs text-slate-400 font-mono hidden sm:inline">Local LLM Consensus Engine</span>
        </div>

        {/* Zone 2: Navigation Links */}
        <nav className="flex items-center gap-1 sm:gap-3 md:gap-4 text-sm font-medium">
          <button
            onClick={() => setActiveTab('workflows')}
            className={`transition-colors py-1 px-2 border-b-2 ${
              activeTab === 'workflows' || activeTab === 'detail'
                ? 'border-indigo-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Workflows
          </button>

          <button
            onClick={() => setActiveTab('templates')}
            className={`transition-colors py-1 px-2 border-b-2 flex items-center gap-1.5 ${
              activeTab === 'templates'
                ? 'border-indigo-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Compass className="h-3.5 w-3.5 text-indigo-400" />
            <span>Templates</span>
          </button>

          <button
            onClick={() => setActiveTab('publisher')}
            className={`transition-colors py-1 px-2 border-b-2 flex items-center gap-1.5 ${
              activeTab === 'publisher'
                ? 'border-indigo-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Server className="h-3.5 w-3.5 text-slate-400" />
            <span className="hidden md:inline">API</span> Publisher
          </button>

          <button
            onClick={() => setActiveTab('orchestrator')}
            className={`transition-colors py-1 px-2 border-b-2 flex items-center gap-1.5 ${
              activeTab === 'orchestrator'
                ? 'border-indigo-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Activity className="h-3.5 w-3.5 text-slate-400" />
            <span>Orchestrator</span>
            {activeExecutionsCount > 0 && (
              <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse ml-0.5" />
            )}
          </button>

          <button
            onClick={onOpenProviders}
            className={`transition-colors py-1 px-2 border-b-2 hidden lg:flex items-center gap-1.5 ${
              activeTab === 'providers'
                ? 'border-indigo-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Cpu className="h-3.5 w-3.5 text-slate-400" />
            <span>Providers</span>
          </button>

          <button
            onClick={onOpenApiExplorer}
            className={`transition-colors py-1 px-2 border-b-2 hidden xl:flex items-center gap-1.5 ${
              activeTab === 'api'
                ? 'border-indigo-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Terminal className="h-3.5 w-3.5 text-slate-400" />
            <span>API Docs</span>
          </button>
        </nav>

        {/* Zone 3: Primary Actions */}
        <div className="flex items-center gap-2">
          {/* Real-Time System Monitor HUD Toggle */}
          <button
            onClick={onOpenSystemMonitor}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 text-xs font-mono transition-colors"
            title="Inspect real-time GPU/VRAM hardware health across Ollama & LM Studio"
          >
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            <span className="hidden sm:inline">VRAM/RAM HUD</span>
          </button>

          {isStreaming && (
            <div className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-amber-400 font-mono bg-amber-950/40 border border-amber-800/50 rounded-md animate-pulse">
              <RefreshCw className="h-3 w-3 animate-spin" />
              <span className="hidden sm:inline">Debating</span>
            </div>
          )}

          <button
            onClick={onNewWorkflow}
            className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-500 transition-colors whitespace-nowrap active:scale-[0.98]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Debate</span>
          </button>
        </div>
      </div>
    </header>
  );
};
