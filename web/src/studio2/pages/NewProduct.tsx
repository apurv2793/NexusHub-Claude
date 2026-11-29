import { useEffect, useState } from 'react';
import { req } from '@/lib/api';
import { productsApi } from '../api/products';
import { ToolbeltTicks } from './ws/Projects';

// Product extras step 10 (§6): making a product in five steps, or formalizing a project into one. Local models only;
// nothing is made before step 5's Create, and it can be undone for 10 minutes while nothing has used it.
const errOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
type Model = { provider: string; model: string; label: string };
type Opts = { models: Model[]; keepDays: number[]; usesMax: number; core: string[]; modules: string[]; recipes: Array<{ id: string; title: string }>;
  project: { id: string; name: string; goal: string; chats: number; inside: string | null; staysInside: boolean; folder: string; rules: string[]; toolbelt: 'all' | 'pick'; toolbeltItems: string[]; model: Model | null; recipes: string[] } | null };
type Use = { label: string; slug: string; description: string; primary: string; fallback: string; deadlineSeconds: number };
const COLORS = ['#ff8fb1', '#7fd1ae', '#8fa8ff', '#e5c07b', '#c792ea', '#56b6c2', '#f78c6c', '#a3be8c'];
const PARTS: Record<string, string> = { over: 'Overview', uses: 'Use cases served', health: 'Live calls & health', proj: 'Projects', rules: 'Rules & toolbelt', hist: 'History', exams: 'Exams & scores', req: 'Requests', code: 'Its own session', mach: 'Machines', keys: 'Service keys', pipe: 'Pipeline', gal: 'Gallery', rec: 'Recipes' };
const slugOf = (s: string, sep: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, sep).replace(/^[^a-z]+/, '').replace(/_+$/, '').slice(0, sep ? 40 : 24);
const key = (m: Model | null | undefined) => (m ? `${m.provider}|${m.model}` : '');
const pick = (ms: Model[], k: string) => { const m = ms.find((x) => key(x) === k); return m ? { provider: m.provider, model: m.model } : null; };
const where = (p: string) => (p.includes('419c') ? '419c' : p.includes('macbook') ? 'Mac' : p);
const blank = (ms: Model[], first?: Model | null): Use => { const a = first ?? ms[0], b = ms.find((m) => key(m) !== key(a)); return { label: '', slug: '', description: '', primary: key(a), fallback: key(b), deadlineSeconds: 120 }; };
const B = ({ t, on, hot, off }: { t: string; on: () => void; hot?: boolean; off?: boolean }) => <button className={hot ? 'btn pri' : 'btn gh'} style={{ fontSize: 12, marginTop: 0 }} disabled={off} onClick={on}>{t}</button>;
const body = (u: Use, ms: Model[]) => ({ slug: u.slug, label: u.label, description: u.description, primary: pick(ms, u.primary), fallback: u.fallback ? pick(ms, u.fallback) : null, deadlineSeconds: u.deadlineSeconds });

function UseForm({ u, models, prefix, on }: { u: Use; models: Model[]; prefix: string; on: (x: Use) => void }) {
  const opts = models.map((m) => <option key={key(m)} value={key(m)}>{m.label} · {where(m.provider)}</option>);
  return <div style={{ display: 'grid', gap: 5 }}>
    <label>What it does <input className="inp" aria-label="What the use case does" style={{ width: '100%' }} value={u.label} maxLength={80} placeholder="Story ideas from a theme" onChange={(e) => on({ ...u, label: e.target.value, slug: u.slug === slugOf(u.label, '_') ? slugOf(e.target.value, '_') : u.slug })} /></label>
    <label>Short name <span className="dim">{prefix}.</span><input className="inp" aria-label="Use case short name" value={u.slug} maxLength={40} onChange={(e) => on({ ...u, slug: e.target.value })} /></label>
    <label>More about it <input className="inp" aria-label="Use case description" style={{ width: '100%' }} value={u.description} maxLength={300} placeholder="optional" onChange={(e) => on({ ...u, description: e.target.value })} /></label>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><label>Model <select className="inp" aria-label="Model" value={u.primary} onChange={(e) => on({ ...u, primary: e.target.value })}>{opts}</select></label>
      <label>If it’s out <select className="inp" aria-label="Fallback model" value={u.fallback} onChange={(e) => on({ ...u, fallback: e.target.value })}><option value="">none</option>{opts}</select></label>
      <label>Time limit <input className="inp" aria-label="Time limit in seconds" type="number" min={10} max={900} style={{ width: 70 }} value={u.deadlineSeconds} onChange={(e) => on({ ...u, deadlineSeconds: Number(e.target.value) })} /> s</label></div>
  </div>;
}

/** A made product's page: one more use case. */
export function AddUseCase({ product, onAdded }: { product: string; onAdded: () => void }) {
  const [models, setModels] = useState<Model[] | null>(null), [u, setU] = useState<Use | null>(null), [err, setErr] = useState('');
  const open = async () => { try { const o = await req<Opts>('/api/v1/products/new/options'); setModels(o.models); setU(blank(o.models)); } catch (e) { setErr(errOf(e)); } };
  const add = async () => { try { await req(`/api/v1/products/${product}/usecases`, { method: 'POST', body: JSON.stringify(body(u!, models!)) }); setU(null); setErr(''); onAdded(); } catch (e) { setErr(errOf(e)); } };
  return <div onClick={(e) => e.stopPropagation()}>{err && <div className="warn" role="alert">⚠ {err}</div>}
    {u && models ? <div className="cardx" style={{ fontSize: 12 }}><UseForm u={u} models={models} prefix={product} on={setU} /><div style={{ display: 'flex', gap: 6, marginTop: 6 }}><B hot t="✓ Add it" on={() => void add()} /><B t="Cancel" on={() => setU(null)} /></div></div> : <B t="＋ Add a use case" on={() => void open()} />}</div>;
}

/** For 10 minutes after it was made, while nothing has used it. */
export function UndoMade({ product, name, onUndone }: { product: string; name: string; onUndone: () => void }) {
  const [u, setU] = useState<{ until: string | null; why: string | null } | null>(null), [sure, setSure] = useState(false), [err, setErr] = useState('');
  useEffect(() => { let live = true; const get = () => req<{ until: string | null; why: string | null }>(`/api/v1/products/${product}/undo-create`).then((r) => { if (live) setU(r); }, () => undefined); void get(); const t = setInterval(get, 15_000); return () => { live = false; clearInterval(t); }; }, [product]);
  if (!u?.until || u.why) return null;
  return sure ? <span className="chip">{err ? `⚠ ${err} ` : `Undo making ${name}? Its keys stop working. `}<span className="lnk" style={{ cursor: 'pointer' }} data-guide="pr-undo-yes" onClick={async () => { try { await req(`/api/v1/products/${product}/undo-create`, { method: 'POST', body: JSON.stringify({ confirm: true }) }); onUndone(); } catch (e) { setErr(errOf(e)); } }}>✓ Undo</span> · <span className="lnk" style={{ cursor: 'pointer' }} onClick={() => setSure(false)}>keep it</span></span>
    : <span className="chip mv" data-guide="pr-undo" style={{ cursor: 'pointer' }} title="A copy goes to the Trash" onClick={() => setSure(true)}>↶ Undo making it (until {new Date(u.until).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })})</span>;
}

const STEPS = ['Name & purpose', 'Use cases', 'Page layout', 'Toolbelt, recipes, rules', 'Keys & create'];
export function NewProduct({ project, onClose, onMade }: { project: string | null; onClose: () => void; onMade: (id: string) => void }) {
  const [o, setO] = useState<Opts | null>(null), [err, setErr] = useState(''), [step, setStep] = useState(0), [busy, setBusy] = useState(false), [made, setMade] = useState<{ id: string; keys: Array<{ key: string; label: string }> } | null>(null);
  const [f, setF] = useState({ name: '', id: '', what: '', color: COLORS[0], folder: '', locked: true, keepDays: 30, uses: [] as Use[], modules: ['exams', 'req', 'code', 'keys', 'pipe', 'gal', 'rec'], toolbelt: 'all' as 'all' | 'pick', items: [] as string[], recipes: [] as string[], rules: '' });
  const set = (x: Partial<typeof f>) => setF((v) => ({ ...v, ...x }));
  const [shown, setShown] = useState<Record<string, string>>({});
  useEffect(() => { let live = true; req<Opts>(`/api/v1/products/new/options${project ? `?project=${encodeURIComponent(project)}` : ''}`).then((r) => { if (!live) return; setO(r); const p = r.project;
    if (p) setF((v) => ({ ...v, name: p.name.slice(0, 40), id: slugOf(p.name, ''), what: p.goal.slice(0, 120), folder: p.folder, locked: p.staysInside, toolbelt: p.toolbelt, items: p.toolbeltItems, recipes: p.recipes, rules: p.rules.join('\n'), uses: p.model ? [blank(r.models, p.model)] : [] })); }, (e) => { if (live) setErr(errOf(e)); }); return () => { live = false; }; }, [project]);
  if (!o) return <div>{err ? <div className="warn" role="alert">⚠ {err}</div> : '—'}</div>;
  const p = o.project, send = { id: f.id, name: f.name, what: f.what, color: f.color, folder: f.folder.trim() || undefined, locked: f.locked, keepDays: f.keepDays, useCases: f.uses.map((u) => body(u, o.models)), modules: f.modules, toolbelt: f.toolbelt, toolbeltItems: f.items, recipes: f.recipes, rules: f.rules.split('\n').filter((x) => x.trim()), fromProject: p?.id, confirm: true };
  const create = async () => { setBusy(true); setErr(''); try { const r = await req<{ product: { id: string; useCases: Array<{ key: string; label: string }> } }>('/api/v1/products', { method: 'POST', body: JSON.stringify(send) }); await productsApi.list(); setMade({ id: r.product.id, keys: r.product.useCases }); } catch (e) { setErr(errOf(e)); } setBusy(false); };
  if (made) return <div data-guide="np-made"><h3>◆ {f.name} is made</h3>
    <div>{p ? `${p.name} is its first project, with its ${p.chats} chat${p.chats === 1 ? '' : 's'}. ` : ''}You can undo this for 10 minutes on its page, while nothing has used it.</div>
    {made.keys.length > 0 && <div style={{ marginTop: 8 }}><b>Keys</b> <span className="dim">one per use case; each is shown once, here, and stored hashed. Make them now, or later in its Service keys box.</span>
      {made.keys.map((k) => <div key={k.key} style={{ marginTop: 4 }}>{k.label} <span className="dim">{k.key}</span> {shown[k.key] ? <code style={{ overflowWrap: 'anywhere', userSelect: 'all' }}>{shown[k.key]}</code> : <B t="Make its key" on={() => void productsApi.mintKey(k.key, `${made.id}-app`).then((r) => setShown((s) => ({ ...s, [k.key]: r.apiKey })), (e) => setErr(errOf(e)))} />}</div>)}</div>}
    <div className="dim" style={{ marginTop: 8 }}>Its addresses, with any of its keys: ask for work at POST /v1/services/&lt;use case&gt; · requests at POST /v1/products/{made.id}/requests · finished work at POST /v1/products/{made.id}/work</div>
    {err && <div className="warn" role="alert">⚠ {err}</div>}
    <div style={{ marginTop: 10 }}><B hot t="Open its page ▸" on={() => onMade(made.id)} /></div></div>;
  return <div data-guide="np">
    <h3>{p ? `Formalize “${p.name}” as a product` : 'Making a new product'}</h3>
    {p?.inside && <div className="warn">This project is already inside {p.inside}.</div>}
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '6px 0' }}>{STEPS.map((s, i) => <button key={s} className="btn gh" style={{ fontSize: 11, marginTop: 0, ...(i === step ? { borderColor: 'var(--cy)', color: 'var(--cy)' } : {}) }} aria-current={i === step ? 'step' : undefined} onClick={() => setStep(i)}>{i + 1} · {s}</button>)}</div>
    {step === 0 && <div style={{ display: 'grid', gap: 8 }}>
      <label>Name <input className="inp" aria-label="Product name" value={f.name} maxLength={40} onChange={(e) => set({ name: e.target.value, id: f.id === slugOf(f.name, '') ? slugOf(e.target.value, '') : f.id })} /></label>
      <label>Short name <input className="inp" aria-label="Product short name" value={f.id} maxLength={24} onChange={(e) => set({ id: e.target.value })} /> <span className="dim">lowercase letters and digits; its use cases start with it ({f.id || 'ink'}.story_ideas). It can’t be changed later.</span></label>
      <label>What it is, in one line <input className="inp" aria-label="What the product is" style={{ width: '100%' }} value={f.what} maxLength={120} onChange={(e) => set({ what: e.target.value })} /></label>
      <div>Colour {COLORS.map((c) => <button key={c} aria-label={`Colour ${c}`} aria-pressed={f.color === c} style={{ width: 22, height: 22, background: c, border: f.color === c ? '2px solid #fff' : '1px solid #234', marginRight: 4, cursor: 'pointer' }} onClick={() => set({ color: c })} />)}</div>
      <label>Its folder on this Mac <input className="inp" aria-label="Product folder" style={{ width: 360 }} value={f.folder} placeholder="optional · ~/Projects/…" onChange={(e) => set({ folder: e.target.value })} /> <span className="dim">for its own session; code changes only there</span></label>
      <label><input type="checkbox" checked={f.locked} onChange={(e) => set({ locked: e.target.checked })} /> 🔒 Stays inside NexusHub <span className="dim">like Manifold: its projects use local models only. It can’t be turned off later.</span></label>
      <label>Answers are kept <select className="inp" aria-label="How long answers are kept" value={f.keepDays} onChange={(e) => set({ keepDays: Number(e.target.value) })}>{o.keepDays.map((d) => <option key={d} value={d}>{d ? `${d} days` : 'not at all'}</option>)}</select> <span className="dim">{f.keepDays ? 'answers the product verifies are kept longer' : 'so its Gallery shows no answers to rate'}</span></label>
    </div>}
    {step === 1 && <div style={{ display: 'grid', gap: 8 }}>
      <div className="dim">What NexusHub will answer for it: each with a local model and one for when that is out. To let a recipe answer one, switch it on the product’s page afterwards (after its exam or a try).</div>
      {f.uses.map((u, i) => <div key={i} className="cardx" style={{ fontSize: 12 }}><UseForm u={u} models={o.models} prefix={f.id || '…'} on={(x) => set({ uses: f.uses.map((y, k) => (k === i ? x : y)) })} /><div style={{ marginTop: 4 }}><B t="✕ Take out" on={() => set({ uses: f.uses.filter((_, k) => k !== i) })} /></div></div>)}
      {!o.models.length && <div className="warn">No local model serves anything right now.</div>}
      {f.uses.length < o.usesMax && o.models.length > 0 && <div><B t="＋ Add a use case" on={() => set({ uses: [...f.uses, blank(o.models)] })} /> {!f.uses.length && <span className="dim">none yet: a product can start with projects only</span>}</div>}
    </div>}
    {step === 2 && <div><div className="dim">Pick its boxes; they are laid out for you, and ✎ Edit template on its page moves and resizes them.</div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 6 }}>{o.core.map((m) => <label key={m} className="dim"><input type="checkbox" checked disabled /> {PARTS[m] ?? m}</label>)}{o.modules.map((m) => <label key={m}><input type="checkbox" checked={f.modules.includes(m)} onChange={() => set({ modules: f.modules.includes(m) ? f.modules.filter((x) => x !== m) : [...f.modules, m] })} /> {PARTS[m] ?? m}</label>)}</div></div>}
    {step === 3 && <div style={{ display: 'grid', gap: 10 }}>
      <div><b>Toolbelt</b> <span className="dim">the limit for every project in it; a project can only narrow it</span><div><label><input type="radio" name="np-tb" checked={f.toolbelt === 'all'} onChange={() => set({ toolbelt: 'all', items: [] })} /> Everything on</label> <label><input type="radio" name="np-tb" checked={f.toolbelt === 'pick'} onChange={() => set({ toolbelt: 'pick', items: [] })} /> Pick</label></div><ToolbeltTicks tm={f.toolbelt} items={f.items} onChange={(items) => set({ items })} scope="product" /></div>
      <div><b>Recipes</b> <span className="dim">offered first in its projects; only ones no other product owns</span><div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>{o.recipes.map((r) => <label key={r.id}><input type="checkbox" checked={f.recipes.includes(r.id)} onChange={() => set({ recipes: f.recipes.includes(r.id) ? f.recipes.filter((x) => x !== r.id) : [...f.recipes, r.id] })} /> ⛓ {r.title}{p?.recipes.includes(r.id) ? <span className="dim"> · used in its chats</span> : ''}</label>)}{!o.recipes.length && <span className="dim">none free</span>}</div></div>
      <label><b>Rules</b> <span className="dim">one per line; sent along with every thread of its projects</span><textarea className="inp" aria-label="Rules" style={{ width: '100%', minHeight: 70 }} value={f.rules} onChange={(e) => set({ rules: e.target.value })} /></label>
    </div>}
    {step === 4 && <div style={{ display: 'grid', gap: 4 }}>
      <div><span style={{ color: f.color }}>■</span> <b>{f.name || '—'}</b> <span className="dim">{f.id || '—'} · {f.what || '—'}</span></div>
      <div>{f.locked ? '🔒 stays inside NexusHub' : 'its projects may use cloud AIs'} · answers kept {f.keepDays ? `${f.keepDays} days` : 'not at all'} · folder {f.folder || '—'}</div>
      <div>Use cases: {f.uses.length ? f.uses.map((u) => `${f.id}.${u.slug} (${o.models.find((m) => key(m) === u.primary)?.label ?? '—'})`).join(', ') : 'none'}</div>
      <div>Boxes: {[...o.core, ...f.modules].map((m) => PARTS[m] ?? m).join(', ')}</div>
      <div>Toolbelt: {f.toolbelt === 'all' ? `everything on${f.items.length ? `, ${f.items.length} off` : ''}` : `${f.items.length} picked`} · recipes {f.recipes.length} · rules {send.rules.length}</div>
      {p && <div>First project: <b>{p.name}</b>, with its {p.chats} chat{p.chats === 1 ? '' : 's'}</div>}
      <div className="dim">After it is made you make its keys (each shown once). Its scheduled jobs are added in Machines › Planner.</div>
    </div>}
    {err && <div className="warn" role="alert" style={{ marginTop: 6 }}>⚠ {err}</div>}
    <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>{step > 0 && <B t="◂ Back" on={() => setStep(step - 1)} />}{step < 4 ? <B hot t="Next ▸" on={() => setStep(step + 1)} /> : <B hot t={busy ? 'Making it…' : `✓ Create ${f.name || 'the product'}`} off={busy || !!p?.inside} on={() => void create()} />}<B t="Cancel" on={onClose} /></div>
  </div>;
}
