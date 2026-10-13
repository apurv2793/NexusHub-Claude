import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type AgentConfig, type Provider } from '../lib/api';
import { Panel } from '../components/ui-bits';

const PROTOCOLS = ['dialectic', 'red_teaming', 'task_decomposition', 'delphi'];
const NODE_W = 168;
const NODE_H = 74;

interface CanvasAgent extends AgentConfig {
  x: number;
  y: number;
}

/**
 * Visual Workflow Designer — compose an agent roster on a canvas.
 *
 * Honest scope note: the execution engine runs agents round-sequentially, so
 * the canvas composes roster + speaking order (edges are the auto sequence),
 * not arbitrary branching. Drag to arrange; the order column sets rounds.
 */
export function Designer({ providers, onOpenRun, onSaved }: {
  providers: Provider[];
  onOpenRun: (id: string) => void;
  onSaved: () => void;
}) {
  const [agents, setAgents] = useState<CanvasAgent[]>([]);
  const [title, setTitle] = useState('');
  const [task, setTask] = useState('');
  const [protocol, setProtocol] = useState('dialectic');
  const [rounds, setRounds] = useState(3);
  const [threshold, setThreshold] = useState(80);
  const [sel, setSel] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<{ i: number; dx: number; dy: number } | null>(null);

  const onlineProviders = providers.filter((p) => p.status === 'online' && (p.models?.length ?? 0) > 0);
  const palette = ['#22d3ee', '#a78bfa', '#34d399', '#fbbf24', '#f472b6', '#60a5fa', '#f87171', '#a3e635'];

  const addAgent = () => {
    const p = onlineProviders[0];
    const m = p?.models?.[0];
    setAgents((prev) => [
      ...prev,
      {
        id: `ag-${Date.now()}-${prev.length}`,
        name: `Agent ${prev.length + 1}`,
        role: 'Contributor-Debater',
        stance: 'contributor',
        providerId: p?.id || 'simulation-dryrun',
        modelId: m?.id || '',
        temperature: 0.5,
        avatarColor: palette[prev.length % palette.length],
        x: 60 + (prev.length % 3) * 230,
        y: 50 + Math.floor(prev.length / 3) * 130,
      },
    ]);
    setSel(agents.length);
  };

  const updateSel = (patch: Partial<CanvasAgent>) => {
    if (sel == null) return;
    setAgents((prev) => prev.map((a, i) => (i === sel ? { ...a, ...patch } : a)));
  };

  // --- drag handling (pointer events on the SVG) ---
  const toSvg = useCallback((e: React.PointerEvent) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const ctm = svg.getScreenCTM();
    return ctm ? pt.matrixTransform(ctm.inverse()) : { x: 0, y: 0 };
  }, []);

  const onNodeDown = (i: number) => (e: React.PointerEvent) => {
    e.stopPropagation();
    setSel(i);
    const p = toSvg(e);
    dragRef.current = { i, dx: p.x - agents[i].x, dy: p.y - agents[i].y };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const p = toSvg(e);
    setAgents((prev) => prev.map((a, i) => (i === d.i ? { ...a, x: Math.max(0, p.x - d.dx), y: Math.max(0, p.y - d.dy) } : a)));
  };
  const onUp = () => { dragRef.current = null; };

  useEffect(() => () => { dragRef.current = null; }, []);

  const save = async (autoStart: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const { workflow } = await api.createWorkflow({
        title: title || `Canvas workflow ${new Date().toLocaleTimeString()}`,
        taskDescription: task,
        protocol,
        agents: agents.map(({ x, y, ...a }) => a),
        maxRounds: rounds,
        consensusThreshold: threshold,
        autoStart,
      });
      onSaved();
      if (autoStart) onOpenRun(workflow.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const selected = sel != null ? agents[sel] : null;
  const selProvider = onlineProviders.find((p) => p.id === selected?.providerId);

  return (
    <div className="flex flex-col xl:flex-row gap-4 h-full min-h-[560px]">
      {/* Canvas */}
      <Panel className="flex-1 min-w-0 flex flex-col" title="Workflow canvas · edges follow speaking order"
        right={
          <button onClick={addAgent} className="text-[11px] px-2.5 py-1 rounded bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 hover:bg-cyan-500/20">
            + Add agent
          </button>
        }>
        <div className="flex-1 border border-border/60 rounded-lg bg-[hsl(222,35%,4%)] overflow-hidden">
          <svg
            ref={svgRef}
            className="w-full h-full min-h-[420px] select-none"
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerDown={() => setSel(null)}
          >
            <defs>
              <pattern id="grid" width="28" height="28" patternUnits="userSpaceOnUse">
                <path d="M 28 0 L 0 0 0 28" fill="none" stroke="hsl(220,20%,14%)" strokeWidth="0.5" />
              </pattern>
              <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="hsl(190,80%,50%)" opacity="0.7" />
              </marker>
            </defs>
            <rect width="100%" height="100%" fill="url(#grid)" />
            {/* auto-sequence edges */}
            {agents.slice(1).map((a, i) => {
              const prev = agents[i];
              const x1 = prev.x + NODE_W / 2, y1 = prev.y + NODE_H / 2;
              const x2 = a.x + NODE_W / 2, y2 = a.y + NODE_H / 2;
              return (
                <line key={`e-${a.id}`} x1={x1} y1={y1} x2={x2} y2={y2}
                  stroke="hsl(190,80%,50%)" strokeWidth="1.4" opacity="0.45" strokeDasharray="5 4" markerEnd="url(#arrow)" />
              );
            })}
            {agents.length === 0 && (
              <text x="50%" y="46%" textAnchor="middle" fill="hsl(220,10%,45%)" fontSize="13">
                Canvas is empty — add agents to compose a debate roster
              </text>
            )}
            {agents.map((a, i) => (
              <g key={a.id} transform={`translate(${a.x},${a.y})`} onPointerDown={onNodeDown(i)} className="cursor-grab">
                <rect width={NODE_W} height={NODE_H} rx="9"
                  fill={sel === i ? 'hsl(220,30%,10%)' : 'hsl(220,28%,8%)'}
                  stroke={sel === i ? a.avatarColor : 'hsl(220,15%,22%)'}
                  strokeWidth={sel === i ? 1.6 : 1} />
                <rect width="4" height={NODE_H} rx="2" fill={a.avatarColor || '#22d3ee'} />
                <text x="14" y="20" fill="hsl(210,20%,92%)" fontSize="12" fontWeight="600">{a.name}</text>
                <text x="14" y="37" fill="hsl(220,10%,55%)" fontSize="10">{a.role}</text>
                <text x="14" y="53" fill={a.avatarColor || '#22d3ee'} fontSize="9.5" fontFamily="ui-monospace, monospace">
                  {(a.modelId || 'no model').slice(0, 26)}
                </text>
                <text x="14" y="66" fill="hsl(220,10%,40%)" fontSize="9">#{i + 1} in order · T {a.temperature}</text>
              </g>
            ))}
          </svg>
        </div>
      </Panel>

      {/* Inspector + settings */}
      <div className="w-full xl:w-72 shrink-0 space-y-4">
        <Panel title="Agent inspector">
          {selected ? (
            <div className="space-y-2.5">
              <input value={selected.name} onChange={(e) => updateSel({ name: e.target.value })}
                className="w-full bg-secondary/60 border border-border rounded-md px-2.5 py-1.5 text-[12px] outline-none focus:border-cyan-500/50" placeholder="name" />
              <input value={selected.role} onChange={(e) => updateSel({ role: e.target.value })}
                className="w-full bg-secondary/60 border border-border rounded-md px-2.5 py-1.5 text-[12px] outline-none" placeholder="role label" />
              <label className="block">
                <span className="nx-label">Provider</span>
                <select value={selected.providerId}
                  onChange={(e) => {
                    const p = onlineProviders.find((x) => x.id === e.target.value);
                    updateSel({ providerId: e.target.value, modelId: p?.models?.[0]?.id || '' });
                  }}
                  className="mt-1 w-full bg-secondary/60 border border-border rounded-md px-2.5 py-1.5 text-[12px] outline-none">
                  {onlineProviders.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  {!onlineProviders.length && <option value={selected.providerId}>{selected.providerId} (offline)</option>}
                </select>
              </label>
              <label className="block">
                <span className="nx-label">Model</span>
                <select value={selected.modelId} onChange={(e) => updateSel({ modelId: e.target.value })}
                  className="mt-1 w-full bg-secondary/60 border border-border rounded-md px-2.5 py-1.5 text-[12px] outline-none nx-mono">
                  {(selProvider?.models || []).map((m) => <option key={m.id} value={m.id}>{m.id}</option>)}
                  {!selProvider && <option value={selected.modelId}>{selected.modelId || '—'}</option>}
                </select>
              </label>
              <label className="block">
                <span className="nx-label">Temperature · {selected.temperature}</span>
                <input type="range" min={0.1} max={0.9} step={0.1} value={selected.temperature}
                  onChange={(e) => updateSel({ temperature: +e.target.value })} className="w-full accent-cyan-400" />
              </label>
              <div className="text-[10px] text-muted-foreground">Stance locked to contributor until you assign roles.</div>
              <button onClick={() => { setAgents((p) => p.filter((_, j) => j !== sel)); setSel(null); }}
                className="text-[11px] px-2.5 py-1 rounded text-red-400/80 border border-red-500/30 hover:bg-red-500/10">
                Remove agent
              </button>
            </div>
          ) : (
            <div className="text-[12px] text-muted-foreground">Click a node to configure its model, role label and temperature.</div>
          )}
        </Panel>

        <Panel title="Workflow settings">
          <div className="space-y-2.5">
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Workflow title"
              className="w-full bg-secondary/60 border border-border rounded-md px-2.5 py-1.5 text-[12px] outline-none focus:border-cyan-500/50" />
            <textarea value={task} onChange={(e) => setTask(e.target.value)} rows={3} placeholder="Task the agents will debate…"
              className="w-full bg-secondary/60 border border-border rounded-md px-2.5 py-1.5 text-[12px] outline-none focus:border-cyan-500/50" />
            <label className="block">
              <span className="nx-label">Protocol</span>
              <select value={protocol} onChange={(e) => setProtocol(e.target.value)}
                className="mt-1 w-full bg-secondary/60 border border-border rounded-md px-2.5 py-1.5 text-[12px] outline-none">
                {PROTOCOLS.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
            <div className="flex gap-2">
              <label className="flex-1">
                <span className="nx-label">Rounds</span>
                <input type="number" min={1} max={10} value={rounds} onChange={(e) => setRounds(+e.target.value)}
                  className="mt-1 w-full bg-secondary/60 border border-border rounded-md px-2.5 py-1.5 text-[12px] outline-none" />
              </label>
              <label className="flex-1">
                <span className="nx-label">Consensus %</span>
                <input type="number" min={5} max={100} value={threshold} onChange={(e) => setThreshold(+e.target.value)}
                  className="mt-1 w-full bg-secondary/60 border border-border rounded-md px-2.5 py-1.5 text-[12px] outline-none" />
              </label>
            </div>
            {error && <div className="text-[11px] text-red-400 nx-mono">{error}</div>}
            <div className="flex gap-2 pt-1">
              <button disabled={busy || !task.trim() || agents.length < 2} onClick={() => save(true)}
                className="flex-1 px-3 py-2 text-[12px] rounded-md bg-cyan-500/15 text-cyan-400 border border-cyan-500/40 hover:bg-cyan-500/25 disabled:opacity-40">
                {busy ? 'Creating…' : '▶ Create & run'}
              </button>
              <button disabled={busy || !task.trim() || agents.length < 2} onClick={() => save(false)}
                className="px-3 py-2 text-[12px] rounded-md bg-secondary border border-border hover:bg-accent disabled:opacity-40" title="Save as pending workflow">
                Save draft
              </button>
            </div>
            {agents.length < 2 && <div className="text-[10px] text-muted-foreground">A debate needs at least 2 agents.</div>}
          </div>
        </Panel>
      </div>
    </div>
  );
}
