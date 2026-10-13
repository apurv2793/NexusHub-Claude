import { useState } from 'react';
import { api, type PublishedApi, type Workflow } from '../lib/api';
import { Empty, Panel, Stat, StatusBadge } from '../components/ui-bits';
import { fmtMs } from '../lib/format';

export function Publish({ apis, workflows, onRefresh }: {
  apis: PublishedApi[];
  workflows: Workflow[];
  onRefresh: () => void;
}) {
  const [testing, setTesting] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [newName, setNewName] = useState('');
  const [newWf, setNewWf] = useState('');
  // The plaintext key exists only in the create/rotate response — held here
  // until dismissed, then gone for good.
  const [freshKey, setFreshKey] = useState<{ apiId: string; key: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runTests = async (id: string) => {
    setTesting(id);
    setError(null);
    try {
      await api.runContractTests(id); // server runs dry-runs + judge; can take minutes
      onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'contract test run failed');
    } finally {
      setTesting(null);
    }
  };

  const publish = async () => {
    if (!newName || !newWf) return;
    setError(null);
    try {
      const created = await api.publishApi({ name: newName, workflowTemplateId: newWf });
      setFreshKey({ apiId: created.api.id, key: created.apiKey });
      setShowNew(false);
      setNewName('');
      setNewWf('');
      onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'publish failed');
    }
  };

  const rotateKey = async (a: PublishedApi) => {
    if (a.hasKey && !window.confirm(`Rotate the key for "${a.name}"? The current key stops working immediately.`)) return;
    setError(null);
    try {
      const rotated = await api.rotateApiKey(a.id);
      setFreshKey({ apiId: a.id, key: rotated.apiKey });
      onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'key rotation failed');
    }
  };

  const setStatus = async (a: PublishedApi, status: 'active' | 'paused') => {
    setError(null);
    try {
      await api.updateApi(a.id, { status });
      onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'status change failed');
    }
  };

  return (
    <div className="space-y-4">
      <Panel
        title={`Published APIs · ${apis.length}`}
        right={
          <button
            onClick={() => setShowNew(!showNew)}
            className="text-[12px] px-3 py-1 rounded bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 hover:bg-cyan-500/20"
          >
            {showNew ? 'Close' : '+ Publish API'}
          </button>
        }
      >
        {showNew && (
          <div className="mb-4 p-3 border border-cyan-500/30 rounded-lg bg-cyan-500/5 flex flex-wrap items-end gap-3">
            <label className="flex-1 min-w-48">
              <span className="nx-label">Name</span>
              <input value={newName} onChange={(e) => setNewName(e.target.value)} className="mt-1 w-full bg-secondary border border-border rounded px-2.5 py-1.5 text-sm outline-none focus:border-cyan-500/50" placeholder="Consensus Evaluator" />
            </label>
            <label className="flex-1 min-w-48">
              <span className="nx-label">Backing workflow</span>
              <select value={newWf} onChange={(e) => setNewWf(e.target.value)} className="mt-1 w-full bg-secondary border border-border rounded px-2.5 py-1.5 text-sm outline-none focus:border-cyan-500/50">
                <option value="">Select workflow…</option>
                {workflows.filter((w) => w.status === 'completed').map((w) => (
                  <option key={w.id} value={w.id}>{w.title}</option>
                ))}
              </select>
            </label>
            <button onClick={publish} disabled={!newName || !newWf} className="px-4 py-1.5 rounded bg-cyan-500 text-cyan-950 text-sm font-medium disabled:opacity-40">
              Publish
            </button>
          </div>
        )}
        {error && <div className="mb-3 text-[12px] text-red-400">{error}</div>}
        {apis.length === 0 ? (
          <Empty>No published APIs yet. Publish a completed workflow to expose it at /v1/run/&lt;slug&gt; and /v1/messages.</Empty>
        ) : (
          <div className="space-y-3">
            {apis.map((a) => {
              const successRate = a.totalRequests > 0 ? Math.round((a.successfulRequests / a.totalRequests) * 100) : null;
              const latestTests = (a.contractTests || []).slice(0, 3);
              return (
                <div key={a.id} className="border border-border rounded-lg p-4">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <div className="flex items-center gap-2.5">
                        <span className="font-medium">{a.name}</span>
                        <StatusBadge status={a.status} />
                      </div>
                      <div className="text-[11px] nx-mono text-muted-foreground mt-1">
                        /v1/run/{a.slug} · model="{a.slug}" · {a.authType}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => rotateKey(a)}
                        className="text-[11px] px-2.5 py-1 rounded bg-secondary border border-border hover:border-cyan-500/40"
                      >
                        {a.hasKey ? 'Rotate key' : 'Create key'}
                      </button>
                      <button
                        onClick={() => setStatus(a, a.status === 'active' ? 'paused' : 'active')}
                        className="text-[11px] px-2.5 py-1 rounded bg-secondary border border-border hover:border-cyan-500/40"
                      >
                        {a.status === 'active' ? 'Pause' : 'Resume'}
                      </button>
                      <button
                        disabled={testing === a.id}
                        onClick={() => runTests(a.id)}
                        className="text-[11px] px-2.5 py-1 rounded bg-violet-500/10 text-violet-300 border border-violet-500/30 hover:bg-violet-500/20 disabled:opacity-40"
                      >
                        {testing === a.id ? 'Running contract tests…' : 'Run contract tests'}
                      </button>
                      <a
                        href={`/api/v1/published-apis/${a.id}/openapi.json`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11px] px-2.5 py-1 rounded bg-secondary border border-border hover:border-cyan-500/40"
                      >
                        OpenAPI ↗
                      </a>
                    </div>
                  </div>

                  {freshKey?.apiId === a.id ? (
                    <div role="status" className="mt-2.5 p-2 rounded bg-secondary border border-amber-500/40">
                      <div className="flex items-center justify-between gap-3 text-[11px] text-amber-200">
                        <span>Copy this key now — it will not be shown again.</span>
                        <button onClick={() => setFreshKey(null)} className="underline hover:text-amber-100">I've saved it</button>
                      </div>
                      <div className="mt-1.5 nx-mono text-[12px] text-amber-300 select-all break-all">{freshKey.key}</div>
                    </div>
                  ) : (
                    <div className="mt-2 text-[11px] nx-mono text-muted-foreground">
                      {a.authType === 'none'
                        ? 'no key required (authType: none)'
                        : a.hasKey
                          ? `key ${a.apiKeyPrefix ?? 'set'}`
                          : 'no key yet — callers are rejected until you create one'}
                    </div>
                  )}

                  <div className="grid grid-cols-2 md:grid-cols-5 gap-x-6 gap-y-2 mt-3 pt-3 border-t border-border/60">
                    <Stat label="Requests" value={a.totalRequests} />
                    <Stat label="Success" value={successRate != null ? `${successRate}%` : '—'} tone={successRate != null && successRate >= 90 ? 'ok' : successRate != null ? 'warn' : 'default'} />
                    <Stat label="Avg latency" value={fmtMs(a.avgLatencyMs)} />
                    <Stat label="In-flight" value={`${a.activeExecutions}/${a.concurrencyLimit}`} tone={a.activeExecutions >= a.concurrencyLimit ? 'bad' : 'default'} />
                    <Stat label="Rate cap" value={`${a.rateLimitPerMinute}/min`} />
                  </div>

                  {a.reviewNotes && a.reviewNotes.length > 0 && (
                    <details className="mt-3">
                      <summary className="nx-label cursor-pointer hover:text-cyan-400">Advisor publish review · {a.reviewNotes[0]}</summary>
                      <ul className="mt-2 space-y-1 text-[12px] text-foreground/80 list-disc list-inside">
                        {a.reviewNotes.slice(1).map((n, i) => <li key={i}>{n}</li>)}
                      </ul>
                    </details>
                  )}

                  {latestTests.length > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-border/60">
                      <div className="nx-label mb-1.5">Latest contract tests</div>
                      <div className="space-y-1">
                        {latestTests.map((t) => (
                          <div key={t.id} className="flex items-center gap-2.5 text-[12px]">
                            <StatusBadge status={t.status} />
                            <span className="flex-1 truncate">{t.title}</span>
                            {t.consensusScore != null && <span className="nx-mono text-muted-foreground">{t.consensusScore}%</span>}
                            {t.judgeRationale && <span className="text-muted-foreground truncate max-w-64" title={t.judgeRationale}>{t.judgeRationale}</span>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Panel>
    </div>
  );
}
