import { useCallback, useEffect, useRef, useState } from 'react';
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
  const [advisorError, setAdvisorError] = useState<string | null>(null);

  const refreshing = useRef(false);
  const refreshQueued = useRef(false);
  const refresh = useCallback(async () => {
    // Never overlap two refreshes. A request that arrives mid-flight (e.g.
    // right after an action) is queued and run once the current one ends, so
    // the screen never misses the change it just made.
    if (refreshing.current) {
      refreshQueued.current = true;
      return;
    }
    refreshing.current = true;
    try {
      do {
        refreshQueued.current = false;
        // allSettled: each slice updates independently, so one failing endpoint
        // no longer freezes the whole screen as "backend unreachable".
        const [m, w, t, a, s, p] = await Promise.allSettled([
          api.monitor(),
          api.workflows(),
          api.templates(),
          api.publishedApis(),
          api.advisorSessions(),
          api.providers(),
        ]);
        if (m.status === 'fulfilled') setMonitor(m.value);
        if (w.status === 'fulfilled') setWorkflows(w.value.workflows);
        if (t.status === 'fulfilled') setTemplates(t.value.templates);
        if (a.status === 'fulfilled') setApis(a.value.apis);
        if (s.status === 'fulfilled') setSessions(s.value.sessions);
        if (p.status === 'fulfilled') setProviders(p.value.providers);
        // "Down" only when nothing answered at all.
        setBackendDown([m, w, t, a, s, p].every((r) => r.status === 'rejected'));
      } while (refreshQueued.current);
    } finally {
      refreshing.current = false;
    }
  }, []);

  useEffect(() => {
    refresh();
    // Background polling pauses while the tab is hidden and catches up the
    // moment it is visible again.
    const tick = () => { if (!document.hidden) void refresh(); };
    const t = setInterval(tick, 6000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [refresh]);

  const openRun = (id: string) => {
    setRunId(id);
    setView('run');
  };

  const askAdvisor = async (goal: string) => {
    setDockOpen(true);
    setAdvisorError(null);
    try {
      await api.advisorDesign(goal);
      refresh();
    } catch (e) {
      // A failed request creates no session, so the dock has nothing to show.
      setAdvisorError(e instanceof Error ? e.message : 'Advisor request failed');
    }
  };

  const refineTemplate = async (templateId: string) => {
    setDockOpen(true);
    setAdvisorError(null);
    try {
      await api.advisorRefineTemplate(templateId);
      refresh();
    } catch (e) {
      setAdvisorError(e instanceof Error ? e.message : 'Advisor request failed');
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
            aria-current={view === n.id ? 'page' : undefined}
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
          aria-pressed={dockOpen}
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
            <span className="text-[11px] nx-mono text-red-400">● backend unreachable — is the server running?</span>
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
          {advisorError && (
            <div role="alert" className="mb-3 flex items-center justify-between gap-3 rounded border border-red-500/30 bg-red-500/10 px-3 py-2 text-[12px] text-red-300">
              <span>Advisor request failed: {advisorError}</span>
              <button onClick={() => setAdvisorError(null)} aria-label="Dismiss advisor error" className="text-red-300 hover:text-red-100">✕</button>
            </div>
          )}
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
