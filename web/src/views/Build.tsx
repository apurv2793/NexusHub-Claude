import { useState } from 'react';
import { api, type Template, type Workflow } from '../lib/api';
import { Empty, Panel, Stat, StatusBadge } from '../components/ui-bits';
import { fmtTime } from '../lib/format';

export function Build({
  workflows,
  templates,
  onRefresh,
  onOpenRun,
}: {
  workflows: Workflow[];
  templates: Template[];
  onRefresh: () => void;
  onOpenRun: (id: string) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = async (id: string) => {
    setBusy(id);
    setError(null);
    try {
      await api.startWorkflow(id);
      onRefresh();
      onOpenRun(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'could not start the workflow');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      {error && <div role="alert" className="text-[12px] text-red-400">Could not start: {error}</div>}
      <Panel title={`Workflows · ${workflows.length}`}>
        {workflows.length === 0 ? (
          <Empty>No workflows yet. Ask the Advisor to design one from a goal →</Empty>
        ) : (
          <div className="divide-y divide-border/60">
            {workflows.map((w) => (
              <div key={w.id} className="flex items-center gap-3 py-2.5 hover:bg-accent/30 transition-colors px-1 rounded">
                <button className="flex-1 min-w-0 text-left" onClick={() => onOpenRun(w.id)}>
                  <div className="font-medium text-sm leading-tight truncate hover:text-cyan-400 transition-colors">{w.title}</div>
                  <div className="text-[11px] text-muted-foreground nx-mono truncate mt-0.5">
                    {w.protocol} · {w.agents.length} agents · thr {w.consensusThreshold}%{w.dryRun ? ' · DRY-RUN' : ''}
                  </div>
                </button>
                <StatusBadge status={w.status} />
                <span className="nx-mono text-[12px] w-12 text-right">
                  {w.consensusReport ? `${w.consensusReport.finalScore}%` : '—'}
                </span>
                {(w.status === 'pending' || w.status === 'paused') && (
                  <button
                    disabled={busy === w.id}
                    onClick={() => start(w.id)}
                    className="text-[12px] px-3 py-1 rounded bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 hover:bg-cyan-500/20 disabled:opacity-40 transition-colors shrink-0"
                  >
                    {busy === w.id ? 'Starting…' : 'Run'}
                  </button>
                )}
                {w.status === 'running' && (
                  <button onClick={() => onOpenRun(w.id)} className="text-[12px] px-3 py-1 rounded bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 shrink-0">
                    Watch live
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </Panel>

      <Panel title={`Template Library · ${templates.length}`}>
        {templates.length === 0 ? (
          <Empty>No templates. Completed workflows can be promoted to templates.</Empty>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {templates.map((t) => (
              <div key={t.id} className="border border-border rounded-lg p-3 hover:border-cyan-500/40 transition-colors">
                <div className="flex items-start justify-between gap-2">
                  <div className="font-medium text-sm leading-tight">{t.title}</div>
                  <span className="text-[10px] nx-mono px-1.5 py-0.5 rounded bg-secondary text-muted-foreground shrink-0">{t.protocol}</span>
                </div>
                <p className="text-[12px] text-muted-foreground mt-1.5 line-clamp-2">{t.description}</p>
                <div className="flex gap-4 mt-3 pt-2.5 border-t border-border/60">
                  <Stat label="Uses" value={t.stats?.usageCount ?? 0} />
                  <Stat
                    label="Avg consensus"
                    value={t.stats?.avgConsensusScore != null && (t.stats?.usageCount ?? 0) > 0 ? `${Math.round(t.stats.avgConsensusScore)}%` : '—'}
                    tone={(t.stats?.usageCount ?? 0) > 0 && (t.stats?.avgConsensusScore ?? 0) >= 70 ? 'ok' : 'default'}
                  />
                  <Stat label="Agents" value={t.agents?.length ?? 0} />
                </div>
                {t.stats?.lastUsedAt && (
                  <div className="text-[10px] text-muted-foreground mt-1.5 nx-mono">last used {fmtTime(t.stats.lastUsedAt)}</div>
                )}
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
