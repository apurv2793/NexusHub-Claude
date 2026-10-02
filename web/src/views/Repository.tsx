import { useEffect, useState } from 'react';
import { api, type CatalogResponse } from '../lib/api';
import { Empty, Panel, Stat, StatusBadge } from '../components/ui-bits';

const KIND_TONE: Record<string, string> = {
  chat: 'bg-cyan-500/10 text-cyan-400',
  reasoning: 'bg-violet-500/10 text-violet-300',
  code: 'bg-emerald-500/10 text-emerald-400',
  embedding: 'bg-amber-500/10 text-amber-400',
};

/**
 * Model & Hardware Repository — what the fleet runs today (measured) and what
 * could be added (curated catalog with per-node fit verdicts). Sizes are
 * labeled approximate; capacity shows "unknown" where not remotely measurable.
 */
export function Repository() {
  const [data, setData] = useState<CatalogResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<string>('all');

  useEffect(() => {
    let live = true;
    const load = () => api.catalogModels()
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e.message));
    load();
    const t = setInterval(load, 15000);
    return () => { live = false; clearInterval(t); };
  }, []);

  const copy = (cmd: string) => {
    navigator.clipboard?.writeText(cmd).catch(() => {});
    setCopied(cmd);
    setTimeout(() => setCopied(null), 1500);
  };

  if (error) return <Empty>Catalog unavailable — {error}</Empty>;
  if (!data) return <Empty>Loading repository…</Empty>;

  const kinds = ['all', ...Array.from(new Set(data.catalog.map((c) => c.kind)))];
  const shown = data.catalog.filter((c) => kindFilter === 'all' || c.kind === kindFilter);

  return (
    <div className="space-y-4">
      {/* Hardware nodes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {data.nodes.map((n) => (
          <Panel key={n.id} title={n.name} right={<StatusBadge status={n.status === 'connected' ? 'online' : n.status === 'idle' ? 'degraded' : 'offline'} />}>
            <div className="space-y-3">
              <div className="text-[12px] text-muted-foreground">{n.gpuName}</div>
              {n.measurable ? (
                <div>
                  <div className="flex justify-between text-[11px] nx-mono text-muted-foreground mb-1">
                    <span>VRAM / unified memory</span>
                    <span>{((n.freeMb ?? 0) / 1024).toFixed(0)} GB free of {(n.vramTotalMb / 1024).toFixed(0)} GB</span>
                  </div>
                  <div className="h-2 rounded-full bg-secondary overflow-hidden">
                    <div className="h-full bg-cyan-500/70 transition-all" style={{ width: `${n.vramTotalMb ? Math.min(100, (n.vramUsedMb / n.vramTotalMb) * 100) : 0}%` }} />
                  </div>
                </div>
              ) : (
                <div className="text-[11px] text-amber-400/90 border border-amber-500/30 bg-amber-500/5 rounded-md px-2.5 py-1.5">
                  ⚠ {n.capacityNote || 'Capacity unknown'}
                </div>
              )}
              <div className="flex gap-5">
                <Stat label="Ping" value={n.pingMs > 0 ? `${n.pingMs}ms` : '—'} />
                <Stat label="Mesh" value={n.meshType === 'direct_p2p' ? 'P2P' : 'DERP'} />
                <Stat label="Models" value={n.hostedModels.length} />
              </div>
              <div>
                <div className="nx-label mb-1.5">Hosted models</div>
                <div className="flex flex-wrap gap-1.5">
                  {n.hostedModels.map((m) => (
                    <span key={m} className="text-[10px] nx-mono px-1.5 py-0.5 rounded bg-secondary text-muted-foreground">{m}</span>
                  ))}
                  {n.hostedModels.length === 0 && <span className="text-[11px] text-muted-foreground">none</span>}
                </div>
              </div>
              {Object.keys(n.endpoints).length > 0 && (
                <div className="text-[10px] nx-mono text-muted-foreground/70 truncate">
                  {Object.entries(n.endpoints).map(([k, v]) => `${k}: ${v}`).join(' · ')}
                </div>
              )}
            </div>
          </Panel>
        ))}
      </div>

      {/* Candidate catalog */}
      <Panel
        title={`Model catalog · ${shown.length} candidates`}
        right={
          <div className="flex gap-1">
            {kinds.map((k) => (
              <button key={k} onClick={() => setKindFilter(k)}
                className={`text-[10px] px-2 py-0.5 rounded capitalize transition-colors ${kindFilter === k ? 'bg-cyan-500/15 text-cyan-400' : 'text-muted-foreground hover:text-foreground'}`}>
                {k}
              </button>
            ))}
          </div>
        }>
        <div className="text-[10px] text-muted-foreground mb-3">
          Sizes are approximate reference figures for default quantizations — verify on the node before pulling. Fit verdicts use measured free memory where available.
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          {shown.map((c) => (
            <div key={c.tag} className={`border rounded-lg p-3 transition-colors ${c.alreadyDeployed ? 'border-emerald-500/25 bg-emerald-500/[0.03]' : 'border-border hover:border-cyan-500/30'}`}>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="nx-mono text-[13px] text-foreground">{c.tag}</span>
                <span className={`text-[10px] px-1.5 py-0.5 rounded capitalize ${KIND_TONE[c.kind]}`}>{c.kind}</span>
                {c.alreadyDeployed && <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400">deployed</span>}
                <span className="text-[10px] nx-mono text-muted-foreground ml-auto">{c.family} · {c.paramsB}B · {c.quant}</span>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {c.strengths.map((s) => (
                  <span key={s} className="text-[10px] px-1.5 py-0.5 rounded bg-secondary/70 text-muted-foreground">{s}</span>
                ))}
              </div>
              <div className="flex items-center gap-2 mt-2.5 pt-2 border-t border-border/60 flex-wrap">
                <span className="text-[10px] nx-mono text-muted-foreground">~{(c.approxSizeMb / 1024).toFixed(1)} GB*</span>
                {c.fit.map((f) => (
                  <span key={f.nodeId}
                    title={f.reason || (f.fits ? `Fits on ${f.nodeName}` : `Tight on ${f.nodeName}`)}
                    className={`text-[10px] nx-mono px-1.5 py-0.5 rounded ${
                      f.fits === null ? 'bg-secondary text-muted-foreground' :
                      f.fits ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'
                    }`}>
                    {f.nodeName.split(' ')[0]}: {f.fits === null ? 'unknown' : f.fits ? '✓ fits' : '✗ tight'}
                  </span>
                ))}
                {!c.alreadyDeployed && (
                  <button onClick={() => copy(c.pullCommand)}
                    className="ml-auto text-[10px] nx-mono px-2 py-0.5 rounded bg-secondary border border-border hover:bg-accent hover:text-cyan-400 transition-colors">
                    {copied === c.pullCommand ? '✓ copied' : c.pullCommand}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}
