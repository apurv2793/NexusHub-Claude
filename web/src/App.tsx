import { useCallback, useEffect, useState } from 'react';
import { api, type AdvisorSession, type Provider, type PublishedApi, type SystemMonitor, type Template, type Workflow } from './lib/api';
import { Build } from './views/Build';
import { Run } from './views/Run';
import { Publish } from './views/Publish';
import { TemplateDesign } from './views/TemplateDesign';
import { Designer } from './views/Designer';
import { Repository } from './views/Repository';
import { AdvisorDock } from './views/AdvisorDock';
import { StatusBadge } from './components/ui-bits';

type View = 'build' | 'templates' | 'designer' | 'models' | 'run' | 'publish';

const NAV: Array<{ id: View; label: string; icon: string }> = [
  { id: 'build', label: 'Build', icon: '⌘' },
  { id: 'templates', label: 'Design', icon: '✎' },
  { id: 'designer', label: 'Canvas', icon: '◉' },
  { id: 'models', label: 'Models', icon: '▦' },
  { id: 'run', label: 'Run', icon: '▶' },
  { id: 'publish', label: 'Publish', icon: '⇪' },
];

export default function App() {
  const [view, setView] = useState<View>('build');
  const [runId, setRunId] = useState<string | null>(null);
  const [dockOpen, setDockOpen] = useState(true);
  const [monitor, setMonitor] = useState<SystemMonitor | null>(null);
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [apis, setApis] = useState<PublishedApi[]>([]);
  const [sessions, setSessions] = useState<AdvisorSession[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [backendDown, setBackendDown] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [m, w, t, a, s, p] = await Promise.all([
        api.monitor(),
        api.workflows(),
        api.templates(),
        api.publishedApis(),
        api.advisorSessions(),
        api.providers(),
      ]);
      setMonitor(m);
      setWorkflows(w.workflows);
      setTemplates(t.templates);
      setApis(a.apis);
      setSessions(s.sessions);
      setProviders(p.providers);
      setBackendDown(false);
    } catch {
      setBackendDown(true);
    }
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 6000);
    return () => clearInterval(t);
  }, [refresh]);

  const openRun = (id: string) => {
    setRunId(id);
    setView('run');
  };

  const askAdvisor = async (goal: string) => {
    setDockOpen(true);
    try {
      await api.advisorDesign(goal);
      refresh();
    } catch {
      /* dock surfaces the error via session state */
    }
  };

  const refineTemplate = async (templateId: string) => {
    setDockOpen(true);
    try {
      await api.advisorRefineTemplate(templateId);
      refresh();
    } catch {
      /* dock surfaces the error via session state */
    }
  };

  return (
    <div className="h-screen flex overflow-hidden">
      {/* Nav rail */}
      <nav className="w-16 shrink-0 border-r border-border bg-[hsl(220,30%,5%)] flex flex-col items-center py-4 gap-1.5">
        <div className="w-9 h-9 rounded-lg bg-cyan-500/15 border border-cyan-500/40 flex items-center justify-center text-cyan-400 font-bold text-sm mb-3" title="NexusHub v2">
          NX
        </div>
        {NAV.map((n) => (
          <button
            key={n.id}
            onClick={() => setView(n.id)}
            className={`w-12 py-2 rounded-lg flex flex-col items-center gap-0.5 transition-colors ${
              view === n.id ? 'bg-cyan-500/15 text-cyan-400' : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
            }`}
          >
            <span className="text-base leading-none">{n.icon}</span>
            <span className="text-[9px] uppercase tracking-wider">{n.label}</span>
          </button>
        ))}
        <div className="flex-1" />
        <button
          onClick={() => setDockOpen(!dockOpen)}
          title="Advisor dock"
          className={`w-12 py-2 rounded-lg flex flex-col items-center gap-0.5 transition-colors ${
            dockOpen ? 'bg-violet-500/15 text-violet-300' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <span className="text-base leading-none">◈</span>
          <span className="text-[9px] uppercase tracking-wider">Advisor</span>
        </button>
      </nav>

      {/* Main column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top telemetry bar */}
        <header className="h-11 shrink-0 border-b border-border flex items-center gap-4 px-4 bg-[hsl(220,30%,5%)]">
          <span className="text-sm font-semibold tracking-wide">NexusHub <span className="text-cyan-400">Control Room</span></span>
          <div className="flex-1" />
          {backendDown ? (
            <span className="text-[11px] nx-mono text-red-400">● backend unreachable — start server on :3000</span>
          ) : monitor ? (
            <>
              <StatusBadge status={monitor.overallStatus === 'healthy' ? 'online' : monitor.overallStatus === 'warning' ? 'degraded' : 'offline'} />
              <span className="text-[11px] nx-mono text-muted-foreground hidden lg:block truncate max-w-md">{monitor.statusMessage}</span>
              <span className="text-[11px] nx-mono text-muted-foreground hidden md:block whitespace-nowrap">
                VRAM {(monitor.summary.totalVramUsedMb / 1024).toFixed(1)} GB · {monitor.summary.totalLoadedModels} model(s) hot
              </span>
            </>
          ) : (
            <span className="text-[11px] text-muted-foreground">connecting…</span>
          )}
        </header>

        {/* Workspace */}
        <main className="flex-1 overflow-y-auto p-4">
          {view === 'build' && <Build workflows={workflows} templates={templates} onRefresh={refresh} onOpenRun={openRun} />}
          {view === 'templates' && <TemplateDesign templates={templates} onRefresh={refresh} onOpenRun={openRun} onAskAdvisor={askAdvisor} onRefineTemplate={refineTemplate} />}
          {view === 'designer' && <Designer providers={providers} onOpenRun={openRun} onSaved={refresh} />}
          {view === 'models' && <Repository />}
          {view === 'run' && <Run workflowId={runId} workflows={workflows} onSelect={setRunId} />}
          {view === 'publish' && <Publish apis={apis} workflows={workflows} onRefresh={refresh} />}
        </main>
      </div>

      {/* Advisor dock */}
      {dockOpen && (
        <aside className="w-80 shrink-0 border-l border-border bg-[hsl(220,28%,6%)] overflow-hidden">
          <AdvisorDock sessions={sessions} workflows={workflows} apis={apis} onRefresh={refresh} />
        </aside>
      )}
    </div>
  );
}
