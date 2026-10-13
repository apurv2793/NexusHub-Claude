import { useState } from 'react';
import { api, type AgentConfig, type Template } from '../lib/api';
import { Empty, Panel, Stat } from '../components/ui-bits';
import { fmtTime } from '../lib/format';

const PROTOCOLS = ['dialectic', 'red_teaming', 'task_decomposition', 'delphi'];
const CATEGORIES = ['dialectic_debate', 'consensus_seeking', 'brainstorming', 'red_teaming', 'custom'];

/**
 * Template Design — create, edit, instantiate and evolve workflow templates.
 * Every card shows real stats recorded from actual runs; the advisor can
 * generate new templates via accepted create_template suggestions.
 */
export function TemplateDesign({
  templates,
  onRefresh,
  onOpenRun,
  onAskAdvisor,
  onRefineTemplate,
}: {
  templates: Template[];
  onRefresh: () => void;
  onOpenRun: (id: string) => void;
  onAskAdvisor: (goal: string) => void;
  onRefineTemplate: (id: string) => void;
}) {
  const [editing, setEditing] = useState<Template | null>(null);
  const [creating, setCreating] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [instTarget, setInstTarget] = useState<Template | null>(null);
  const [instTask, setInstTask] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const openInstantiate = (t: Template) => {
    setInstTarget(t);
    setInstTask('');
  };

  const instantiate = (autoStart: boolean) =>
    run(`inst-${instTarget!.id}`, async () => {
      const { workflow } = await api.instantiateTemplate(instTarget!.id, {
        taskDescription: instTask.trim(),
        autoStart,
      });
      setInstTarget(null);
      setInstTask('');
      onOpenRun(workflow.id);
    });

  const generate = () =>
    run('gen', async () => {
      if (!prompt.trim()) return;
      // Rule-based backend synthesizer (fast, offline). For LLM-designed
      // templates, use the Advisor — its create_template suggestions land here.
      await api.generateTemplateFromPrompt(prompt.trim());
      setPrompt('');
    });

  return (
    <div className="space-y-4">
      <Panel title="Design a new template">
        <div className="flex flex-col gap-2.5">
          <div className="flex gap-2 flex-wrap">
            <input
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe the workflow pattern… e.g. 'security red team for a payments API'"
              className="flex-1 min-w-[220px] bg-secondary/60 border border-border rounded-md px-3 py-2 text-sm outline-none focus:border-cyan-500/50"
              onKeyDown={(e) => e.key === 'Enter' && generate()}
            />
            <button
              disabled={busy === 'gen' || !prompt.trim()}
              onClick={generate}
              className="px-3 py-2 text-[12px] rounded-md bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 hover:bg-cyan-500/20 disabled:opacity-40 whitespace-nowrap"
            >
              {busy === 'gen' ? 'Generating…' : '⚡ Quick generate'}
            </button>
            <button
              disabled={!prompt.trim()}
              onClick={() => onAskAdvisor(`Design a reusable workflow template: ${prompt.trim()}`)}
              className="px-3 py-2 text-[12px] rounded-md bg-violet-500/10 text-violet-300 border border-violet-500/30 hover:bg-violet-500/20 disabled:opacity-40 whitespace-nowrap"
              title="Kimi designs the template against the real fleet; accept its suggestion to save"
            >
              ◈ Design with Advisor
            </button>
            <button
              onClick={() => setCreating(true)}
              className="px-3 py-2 text-[12px] rounded-md bg-secondary text-foreground border border-border hover:bg-accent whitespace-nowrap"
            >
              + Manual
            </button>
          </div>
          <div className="text-[10px] text-muted-foreground">
            Quick generate uses the offline rule-based synthesizer. Advisor-designed templates appear in the dock — accepting one adds it here.
          </div>
          {error && <div className="text-[12px] text-red-400 nx-mono">{error}</div>}
        </div>
      </Panel>

      {(creating || editing) && (
        <TemplateForm
          template={editing}
          onClose={() => { setCreating(false); setEditing(null); }}
          onSaved={() => { setCreating(false); setEditing(null); onRefresh(); }}
        />
      )}

      {instTarget && (
        <Panel title={`New ${instTarget.title} run`}>
          <div className="space-y-2.5">
            <div className="text-[11px] text-muted-foreground">
              {instTarget.agents.map((a) => a.name).join(' · ')} — paste the requirement below. The agents will evaluate, plan and converge; they may pause to ask you clarifying questions.
            </div>
            <textarea
              value={instTask}
              onChange={(e) => setInstTask(e.target.value)}
              rows={5}
              autoFocus
              placeholder="Describe the requirement to evaluate and plan for — goal, scope, constraints, deadline, definition of done…"
              className="w-full bg-secondary/60 border border-border rounded-md px-3 py-2 text-sm outline-none focus:border-cyan-500/50"
            />
            <div className="flex gap-2">
              <button
                disabled={busy === `inst-${instTarget.id}` || !instTask.trim()}
                onClick={() => instantiate(true)}
                className="px-4 py-2 text-[12px] rounded-md bg-cyan-500/15 text-cyan-400 border border-cyan-500/40 hover:bg-cyan-500/25 disabled:opacity-40"
              >
                {busy === `inst-${instTarget.id}` ? 'Starting…' : '▶ Create & run'}
              </button>
              <button
                disabled={busy === `inst-${instTarget.id}` || !instTask.trim()}
                onClick={() => instantiate(false)}
                className="px-3 py-2 text-[12px] rounded-md bg-secondary border border-border hover:bg-accent disabled:opacity-40"
              >
                Save as draft
              </button>
              <button onClick={() => setInstTarget(null)} className="px-3 py-2 text-[12px] rounded-md text-muted-foreground hover:text-foreground">
                Cancel
              </button>
            </div>
          </div>
        </Panel>
      )}

      <Panel title={`Template Library · ${templates.length}`}>
        {templates.length === 0 ? (
          <Empty>No templates yet — generate one above or ask the Advisor.</Empty>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {templates.map((t) => (
              <div key={t.id} className="border border-border rounded-lg p-3 hover:border-cyan-500/40 transition-colors flex flex-col">
                <div className="flex items-start justify-between gap-2">
                  <div className="font-medium text-sm leading-tight">{t.title}</div>
                  <div className="flex gap-1 shrink-0">
                    <span className="text-[10px] nx-mono px-1.5 py-0.5 rounded bg-secondary text-muted-foreground">{t.protocol}</span>
                    {t.isBuiltIn && <span className="text-[10px] nx-mono px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400">built-in</span>}
                    {t.humanInLoop && <span className="text-[10px] nx-mono px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300" title="Agents can ask the operator clarifying questions between rounds">HITL</span>}
                    {(t.version ?? 1) > 1 && <span className="text-[10px] nx-mono px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-400">v{t.version}</span>}
                  </div>
                </div>
                <p className="text-[12px] text-muted-foreground mt-1.5 line-clamp-2 flex-1">{t.description}</p>
                <div className="flex gap-4 mt-3 pt-2.5 border-t border-border/60">
                  <Stat label="Uses" value={t.stats?.usageCount ?? 0} />
                  <Stat
                    label="Avg consensus"
                    value={t.stats?.avgConsensusScore != null && (t.stats?.usageCount ?? 0) > 0 ? `${Math.round(t.stats.avgConsensusScore)}%` : '—'}
                    tone={(t.stats?.avgConsensusScore ?? 0) >= 70 && (t.stats?.usageCount ?? 0) > 0 ? 'ok' : 'default'}
                  />
                  <Stat label="Agents" value={t.agents?.length ?? 0} />
                  <Stat label="Rounds" value={t.defaultRounds ?? '—'} />
                </div>
                <div className="flex items-center gap-1.5 mt-3">
                  <button
                    disabled={busy === `inst-${t.id}`}
                    onClick={() => openInstantiate(t)}
                    className="text-[11px] px-2.5 py-1 rounded bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 hover:bg-cyan-500/20 disabled:opacity-40"
                  >
                    ▶ Instantiate
                  </button>
                  <button
                    onClick={() => setEditing(t)}
                    className="text-[11px] px-2.5 py-1 rounded bg-secondary text-foreground border border-border hover:bg-accent"
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => onRefineTemplate(t.id)}
                    className="text-[11px] px-2.5 py-1 rounded bg-violet-500/10 text-violet-300 border border-violet-500/30 hover:bg-violet-500/20"
                    title="Kimi analyzes this template's real run stats and proposes an improved next version (fewer rounds / higher consensus) — accept in the Advisor dock"
                  >
                    ◈ Evolve
                  </button>
                  {!t.isBuiltIn && (
                    <button
                      aria-label={`Delete template ${t.title}`}
                      onClick={() => { if (window.confirm(`Delete template "${t.title}"? This cannot be undone.`)) run(`del-${t.id}`, async () => { await api.deleteTemplate(t.id); }); }}
                      className="text-[11px] px-2 py-1 rounded text-red-400/70 hover:text-red-400 hover:bg-red-500/10 ml-auto"
                    >
                      ✕
                    </button>
                  )}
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

function TemplateForm({ template, onClose, onSaved }: {
  template: Template | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isEdit = !!template;
  const [title, setTitle] = useState(template?.title || '');
  const [description, setDescription] = useState(template?.description || '');
  const [category, setCategory] = useState(template?.category || 'custom');
  const [protocol, setProtocol] = useState(template?.protocol || 'dialectic');
  const [rounds, setRounds] = useState(template?.defaultRounds ?? 3);
  const [threshold, setThreshold] = useState(template?.consensusThreshold ?? 80);
  const [hitl, setHitl] = useState(template?.humanInLoop === true);
  const [maxClar, setMaxClar] = useState(template?.maxClarifications ?? 2);
  const [agents, setAgents] = useState<AgentConfig[]>(template?.agents || []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const payload = {
        title, description, category: category as Template['category'],
        protocol, defaultRounds: rounds, consensusThreshold: threshold,
        agents: agents.map((a) => ({ ...a, stance: 'contributor' })), // owner-locked
        humanInLoop: hitl,
        maxClarifications: maxClar,
      };
      if (isEdit) await api.updateTemplate(template!.id, payload);
      else await api.createTemplate(payload);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const setAgent = (i: number, patch: Partial<AgentConfig>) =>
    setAgents((prev) => prev.map((a, j) => (j === i ? { ...a, ...patch } : a)));

  return (
    <Panel title={isEdit ? `Edit — ${template!.title}` : 'New template'}>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="block">
          <span className="nx-label">Title</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full bg-secondary/60 border border-border rounded-md px-3 py-2 text-sm outline-none focus:border-cyan-500/50" />
        </label>
        <label className="block">
          <span className="nx-label">Category</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="mt-1 w-full bg-secondary/60 border border-border rounded-md px-3 py-2 text-sm outline-none">
            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="block md:col-span-2">
          <span className="nx-label">Description</span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="mt-1 w-full bg-secondary/60 border border-border rounded-md px-3 py-2 text-sm outline-none focus:border-cyan-500/50" />
        </label>
        <label className="block">
          <span className="nx-label">Protocol</span>
          <select value={protocol} onChange={(e) => setProtocol(e.target.value)} className="mt-1 w-full bg-secondary/60 border border-border rounded-md px-3 py-2 text-sm outline-none">
            {PROTOCOLS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <div className="flex gap-3">
          <label className="block flex-1">
            <span className="nx-label">Rounds</span>
            <input type="number" min={1} max={10} value={rounds} onChange={(e) => setRounds(+e.target.value)} className="mt-1 w-full bg-secondary/60 border border-border rounded-md px-3 py-2 text-sm outline-none" />
          </label>
          <label className="block flex-1">
            <span className="nx-label">Consensus %</span>
            <input type="number" min={5} max={100} value={threshold} onChange={(e) => setThreshold(+e.target.value)} className="mt-1 w-full bg-secondary/60 border border-border rounded-md px-3 py-2 text-sm outline-none" />
          </label>
        </div>
        <div className="flex items-center gap-3 md:col-span-2">
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={hitl} onChange={(e) => setHitl(e.target.checked)} className="accent-amber-400" />
            <span className="text-[12px]">Human-in-the-loop — agents may ask the operator clarifying questions between rounds</span>
          </label>
          {hitl && (
            <label className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
              max exchanges
              <input type="number" min={1} max={5} value={maxClar} onChange={(e) => setMaxClar(+e.target.value)} className="w-14 bg-secondary/60 border border-border rounded-md px-2 py-1 text-[12px] outline-none" />
            </label>
          )}
        </div>
      </div>

      <div className="mt-4">
        <div className="flex items-center justify-between mb-2">
          <span className="nx-label">Agents · all contributor-debaters (owner policy)</span>
          <button
            onClick={() => setAgents((p) => [...p, { id: `ag-${Date.now()}`, name: `Agent ${p.length + 1}`, role: 'Contributor-Debater', stance: 'contributor', providerId: 'simulation-dryrun', modelId: '', temperature: 0.5 }])}
            className="text-[11px] px-2 py-1 rounded bg-secondary border border-border hover:bg-accent"
          >
            + Add agent
          </button>
        </div>
        <div className="space-y-2">
          {agents.map((a, i) => (
            <div key={a.id} className="flex gap-2 items-center">
              <input value={a.name} onChange={(e) => setAgent(i, { name: e.target.value })} placeholder="name" aria-label={`Agent ${i + 1} name`} className="w-36 bg-secondary/60 border border-border rounded-md px-2.5 py-1.5 text-[12px] outline-none" />
              <input value={a.role} onChange={(e) => setAgent(i, { role: e.target.value })} placeholder="role label" aria-label={`Agent ${i + 1} role`} className="flex-1 bg-secondary/60 border border-border rounded-md px-2.5 py-1.5 text-[12px] outline-none" />
              <input value={a.modelId} onChange={(e) => setAgent(i, { modelId: e.target.value })} placeholder="model id" aria-label={`Agent ${i + 1} model id`} className="w-44 bg-secondary/60 border border-border rounded-md px-2.5 py-1.5 text-[12px] outline-none nx-mono" />
              <input type="number" step={0.1} min={0} max={1} value={a.temperature} onChange={(e) => setAgent(i, { temperature: +e.target.value })} className="w-16 bg-secondary/60 border border-border rounded-md px-2 py-1.5 text-[12px] outline-none" title="temperature" aria-label={`Agent ${i + 1} temperature`} />
              <button onClick={() => setAgents((p) => p.filter((_, j) => j !== i))} aria-label={`Remove agent ${i + 1}`} className="text-red-400/70 hover:text-red-400 px-1">✕</button>
            </div>
          ))}
          {agents.length === 0 && <div className="text-[11px] text-muted-foreground">No agents — the template inherits a roster at instantiate time.</div>}
        </div>
      </div>

      {error && <div className="text-[12px] text-red-400 nx-mono mt-3">{error}</div>}
      <div className="flex gap-2 mt-4">
        <button disabled={busy || !title || !description} onClick={save} className="px-4 py-2 text-[12px] rounded-md bg-cyan-500/15 text-cyan-400 border border-cyan-500/40 hover:bg-cyan-500/25 disabled:opacity-40">
          {busy ? 'Saving…' : isEdit ? 'Save changes' : 'Create template'}
        </button>
        <button onClick={onClose} className="px-4 py-2 text-[12px] rounded-md bg-secondary border border-border hover:bg-accent">Cancel</button>
      </div>
    </Panel>
  );
}
