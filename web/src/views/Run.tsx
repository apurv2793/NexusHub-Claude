import { useEffect, useRef, useState } from 'react';
import { api, type Workflow } from '../lib/api';
import { Empty, fmtMs, fmtTime, Panel, Stat, StatusBadge } from '../components/ui-bits';
import { Gauge } from '../components/Gauge';

export function Run({ workflowId, workflows, onSelect }: {
  workflowId: string | null;
  workflows: Workflow[];
  onSelect: (id: string | null) => void;
}) {
  const [wf, setWf] = useState<Workflow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const streamRef = useRef<EventSource | null>(null);

  // Load + poll or stream the selected workflow
  useEffect(() => {
    if (!workflowId) {
      setWf(null);
      return;
    }
    let stopped = false;
    const load = async () => {
      try {
        const { workflow } = await api.workflow(workflowId);
        if (!stopped) setWf(workflow);
        return workflow;
      } catch (e) {
        if (!stopped) setError(e instanceof Error ? e.message : 'load failed');
        return null;
      }
    };
    load();

    // SSE for live runs; fallback polling every 4s
    let poll: ReturnType<typeof setInterval> | undefined;
    load().then((workflow) => {
      if (stopped || !workflow) return;
      if (workflow.status === 'running') {
        const es = new EventSource(`/api/v1/workflows/${workflowId}/stream`);
        es.onmessage = () => load();
        es.onerror = () => { es.close(); };
        streamRef.current = es;
        poll = setInterval(load, 4000); // belt and braces alongside SSE
      } else {
        poll = setInterval(load, 8000);
      }
    });
    return () => {
      stopped = true;
      streamRef.current?.close();
      streamRef.current = null;
      if (poll) clearInterval(poll);
    };
  }, [workflowId]);

  if (!workflowId) {
    const running = workflows.filter((w) => w.status === 'running');
    return (
      <Panel title="Run Monitor">
        {running.length > 0 ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">Live runs in progress:</p>
            {running.map((w) => (
              <button key={w.id} onClick={() => onSelect(w.id)} className="w-full text-left nx-panel p-3 hover:border-cyan-500/40 transition-colors">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-sm">{w.title}</span>
                  <StatusBadge status={w.status} />
                </div>
                <div className="text-[11px] text-muted-foreground nx-mono mt-1">round {w.currentRound}/{w.maxRounds}</div>
              </button>
            ))}
          </div>
        ) : (
          <Empty>No workflow selected. Pick one from Build, or start a run.</Empty>
        )}
      </Panel>
    );
  }

  if (error) return <Panel title="Run Monitor"><Empty>{error}</Empty></Panel>;
  if (!wf) return <Panel title="Run Monitor"><Empty>Loading…</Empty></Panel>;

  const latestScore = wf.rounds.length > 0 ? wf.rounds[wf.rounds.length - 1].roundConsensusScore : null;
  const report = wf.consensusReport;
  const totalTokens = wf.rounds.reduce((n, r) => n + r.turns.reduce((m, t) => m + (t.tokenCount || 0), 0), 0);
  const totalTurns = wf.rounds.reduce((n, r) => n + r.turns.length, 0);
  const flagged = wf.rounds.flatMap((r) => r.turns).filter((t) => t.argumentNode?.quality && t.argumentNode.quality.flag !== 'clean');

  return (
    <div className="space-y-4">
      <Panel
        title={wf.title}
        right={
          <div className="flex items-center gap-3">
            <StatusBadge status={wf.status} />
            {wf.status === 'running' && (
              <button
                onClick={() => api.cancelWorkflow(wf.id)}
                className="text-[11px] px-2 py-0.5 rounded bg-red-500/10 text-red-400 border border-red-500/30 hover:bg-red-500/20"
              >
                Cancel
              </button>
            )}
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-6">
          <Gauge value={report?.finalScore ?? latestScore} label={report ? `final · ${report.status}` : `round ${wf.currentRound}/${wf.maxRounds}`} />
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-x-6 gap-y-3 flex-1 min-w-0">
            <Stat label="Threshold" value={`${wf.consensusThreshold}%`} />
            <Stat label="Turns" value={totalTurns} />
            <Stat label="Tokens" value={totalTokens.toLocaleString()} />
            <Stat label="Protocol" value={wf.protocol} />
            <Stat label="Scoring" value={report?.scoringSource || wf.rounds.at(-1)?.scoringSource || '—'} tone={report?.scoringSource === 'laya' ? 'accent' : 'default'} />
            <Stat label="Quality flags" value={flagged.length} tone={flagged.length > 0 ? 'warn' : 'ok'} />
            <Stat label="Agents" value={wf.agents.length} />
            <Stat label="Mode" value={wf.dryRun ? 'DRY-RUN' : 'LIVE'} tone={wf.dryRun ? 'warn' : 'ok'} />
          </div>
        </div>
        <p className="text-[12px] text-muted-foreground mt-3 border-t border-border/60 pt-3">{wf.taskDescription}</p>
      </Panel>

      {report && (
        <Panel title={`Consensus Report · ${report.status.toUpperCase()}`}>
          <p className="text-sm leading-relaxed">{report.verdictSummary}</p>
          {report.synthesisedSolution && (
            <div className="mt-3 p-3 rounded bg-secondary/60 text-sm leading-relaxed whitespace-pre-wrap">{report.synthesisedSolution}</div>
          )}
          <div className="grid md:grid-cols-3 gap-3 mt-3">
            {report.keyAgreements.length > 0 && (
              <List title="Agreements" items={report.keyAgreements} tone="text-emerald-400" />
            )}
            {report.unresolvedDissents.length > 0 && (
              <List title="Dissents" items={report.unresolvedDissents} tone="text-red-400" />
            )}
            {report.actionPlan.length > 0 && (
              <List title="Action plan" items={report.actionPlan} tone="text-cyan-400" />
            )}
          </div>
        </Panel>
      )}

      <Panel title={`Debate Transcript · ${wf.rounds.length} round(s)`}>
        {wf.rounds.length === 0 ? (
          <Empty>{wf.status === 'running' ? 'First turn is being generated…' : 'No rounds yet.'}</Empty>
        ) : (
          <div className="space-y-4">
            {wf.rounds.map((r) => (
              <div key={r.roundNumber}>
                <div className="flex items-center justify-between mb-2">
                  <span className="nx-label">Round {r.roundNumber} · {r.title}</span>
                  <span className="nx-mono text-[12px] text-muted-foreground">
                    score {r.roundConsensusScore}%{r.scoringSource ? ` · ${r.scoringSource}` : ''}
                  </span>
                </div>
                <div className="space-y-2">
                  {r.turns.map((t) => {
                    const q = t.argumentNode?.quality;
                    return (
                      <div key={t.id} className="border border-border/70 rounded-lg p-3 bg-background/40">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-sm" style={{ background: wf.agents.find((a) => a.id === t.agentId)?.avatarColor || '#6366f1' }} />
                            <span className="text-sm font-medium">{t.agentName}</span>
                            <span className="text-[10px] nx-mono text-muted-foreground">{t.modelId}</span>
                          </div>
                          <div className="flex items-center gap-3 text-[10px] nx-mono text-muted-foreground">
                            {q && q.flag !== 'clean' && <span className="text-amber-400">⚑ {q.flag}</span>}
                            <span>{t.tokenCount ?? '?'} tok</span>
                            <span>{fmtMs(t.executionTimeMs)}</span>
                            <span>{fmtTime(t.timestamp)}</span>
                          </div>
                        </div>
                        {t.argumentNode?.title && <div className="text-[12px] text-cyan-300/90 mt-1.5">{t.argumentNode.type}: {t.argumentNode.title}</div>}
                        <p className="text-[13px] text-foreground/85 mt-1 leading-relaxed whitespace-pre-wrap">{t.content}</p>
                      </div>
                    );
                  })}
                </div>
                {r.synthesisSummary && <div className="text-[11px] text-muted-foreground italic mt-1.5 pl-1">{r.synthesisSummary}</div>}
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

function List({ title, items, tone }: { title: string; items: string[]; tone: string }) {
  return (
    <div className="border border-border/60 rounded-lg p-3">
      <div className={`nx-label ${tone}`}>{title}</div>
      <ul className="mt-1.5 space-y-1 text-[12px] text-foreground/85 list-disc list-inside">
        {items.map((it, i) => <li key={i}>{it}</li>)}
      </ul>
    </div>
  );
}
