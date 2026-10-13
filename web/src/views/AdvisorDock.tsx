import { useState } from 'react';
import { api, type AdvisorSession, type PublishedApi, type Workflow } from '../lib/api';
import { Empty, StatusBadge } from '../components/ui-bits';
import { fmtTime } from '../lib/format';

const kindLabel: Record<string, string> = {
  design: 'Design',
  refine: 'Refine',
  testgen: 'Tests',
  publish_review: 'Review',
};

export function AdvisorDock({ sessions, workflows, apis, onRefresh }: {
  sessions: AdvisorSession[];
  workflows: Workflow[];
  apis: PublishedApi[];
  onRefresh: () => void;
}) {
  const [goal, setGoal] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'advisor call failed');
    } finally {
      setBusy(null);
    }
  };

  const act = async (sessionId: string, suggestionId: string, action: 'accept' | 'reject') => {
    await run(`sug-${suggestionId}`, () =>
      action === 'accept' ? api.acceptSuggestion(sessionId, suggestionId) : api.rejectSuggestion(sessionId, suggestionId),
    );
  };

  return (
    <div className="h-full flex flex-col">
      <div className="p-3 border-b border-border">
        <div className="nx-label mb-2">Ask the Advisor</div>
        <textarea
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          placeholder="Describe a goal — Kimi will design a workflow draft using your live fleet…"
          rows={3}
          className="w-full bg-secondary border border-border rounded px-2.5 py-2 text-[13px] outline-none focus:border-violet-500/50 resize-none"
        />
        <button
          disabled={!goal.trim() || busy === 'design'}
          onClick={() => run('design', () => api.advisorDesign(goal.trim()))}
          className="mt-2 w-full py-1.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/40 text-[13px] font-medium hover:bg-violet-500/25 disabled:opacity-40"
        >
          {busy === 'design' ? 'Kimi is designing… (up to ~90s)' : 'Design workflow'}
        </button>
        {error && <div className="mt-2 text-[11px] text-red-400">{error}</div>}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {sessions.length === 0 ? (
          <Empty>No advisory sessions yet.</Empty>
        ) : (
          sessions.map((s) => (
            <div key={s.id} className="border border-border rounded-lg overflow-hidden">
              <button
                onClick={() => setExpanded(expanded === s.id ? null : s.id)}
                className="w-full text-left p-2.5 hover:bg-accent/40 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] nx-mono px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300">{kindLabel[s.kind] || s.kind}</span>
                  <StatusBadge status={s.status === 'completed' ? 'completed' : s.status === 'failed' ? 'failed' : 'running'} />
                </div>
                <div className="text-[12px] mt-1.5 leading-snug line-clamp-2">{s.prompt}</div>
                <div className="text-[10px] text-muted-foreground nx-mono mt-1">{fmtTime(s.createdAt)} · {s.suggestions.length} suggestion(s){s.modelUsed ? ` · ${s.modelUsed}` : ''}</div>
              </button>
              {expanded === s.id && (
                <div className="border-t border-border p-2.5 space-y-2 bg-background/50">
                  {s.error && <div className="text-[11px] text-red-400">{s.error}</div>}
                  {s.suggestions.map((sug) => (
                    <div key={sug.id} className="border border-border/70 rounded p-2.5">
                      <div className="text-[12px] font-medium leading-snug">{sug.title}</div>
                      <div className="text-[10px] nx-mono text-muted-foreground mt-0.5">{sug.action.type}</div>
                      {sug.rationale && <p className="text-[11px] text-foreground/75 mt-1.5 leading-relaxed">{sug.rationale}</p>}
                      {sug.status === 'pending' ? (
                        <div className="flex gap-2 mt-2">
                          <button
                            disabled={busy === `sug-${sug.id}`}
                            onClick={() => act(s.id, sug.id, 'accept')}
                            className="flex-1 text-[11px] py-1 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/20 disabled:opacity-40"
                          >
                            Accept & apply
                          </button>
                          <button
                            disabled={busy === `sug-${sug.id}`}
                            onClick={() => act(s.id, sug.id, 'reject')}
                            className="flex-1 text-[11px] py-1 rounded bg-secondary text-muted-foreground border border-border hover:text-red-400"
                          >
                            Reject
                          </button>
                        </div>
                      ) : (
                        <div className={`text-[10px] nx-mono mt-2 ${sug.status === 'accepted' ? 'text-emerald-400' : 'text-zinc-500'}`}>
                          {sug.status.toUpperCase()}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      <div className="p-3 border-t border-border space-y-2">
        <div className="nx-label">Quick actions</div>
        <QuickAction
          label="Refine a workflow"
          busy={busy === 'refine'}
          options={workflows.filter((w) => w.status === 'completed').map((w) => ({ id: w.id, label: w.title }))}
          onRun={(id) => run('refine', () => api.advisorRefine(id))}
        />
        <QuickAction
          label="Generate tests"
          busy={busy === 'testgen'}
          options={workflows.map((w) => ({ id: w.id, label: w.title }))}
          onRun={(id) => run('testgen', () => api.advisorTestgen(id))}
        />
        <QuickAction
          label="Publish review"
          busy={busy === 'pubrev'}
          options={apis.map((a) => ({ id: a.id, label: a.name }))}
          onRun={(id) => run('pubrev', () => api.advisorPublishReview(id))}
        />
      </div>
    </div>
  );
}

function QuickAction({ label, options, onRun, busy }: {
  label: string;
  options: { id: string; label: string }[];
  onRun: (id: string) => void;
  busy: boolean;
}) {
  const [sel, setSel] = useState('');
  return (
    <div className="flex gap-2">
      <select value={sel} onChange={(e) => setSel(e.target.value)} className="flex-1 min-w-0 bg-secondary border border-border rounded px-2 py-1 text-[11px] outline-none">
        <option value="">{label}…</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
      <button
        disabled={!sel || busy}
        onClick={() => onRun(sel)}
        className="text-[11px] px-2.5 rounded bg-violet-500/10 text-violet-300 border border-violet-500/30 disabled:opacity-40"
      >
        {busy ? '…' : 'Go'}
      </button>
    </div>
  );
}
