import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { req } from '@/lib/api';
import { recipesApi, type RecipeRow } from '../api/recipes';

// Product extras step 8 (§5 T1/T2): a product's Requests: sent by the product, noticed by NexusHub, or written here.
// Accept asks where the work goes; nothing starts by itself, and a note for the session is text you paste.
type R = { id: string; source: 'sent' | 'noticed' | 'written'; what: string; byWhen: string | null; from: string | null; at: string; status: 'new' | 'later' | 'accepted' | 'declined' | 'done';
  route: { kind: 'here'; projectId: string; chatId?: string } | { kind: 'session'; givenAt?: string } | { kind: 'planner'; jobId: string } | null; progress: string | null; note: string | null };
const errOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const B = ({ t, on, hot }: { t: string; on: () => void; hot?: boolean }) => <button className={hot ? 'btn' : 'btn gh'} style={{ fontSize: 11, marginTop: 0 }} onClick={on}>{t}</button>;

export function ProductRequests({ id, name, full, paused, linked }: { id: string; name: string; full: boolean; paused: boolean; linked: string[] }) {
  const nav = useNavigate(), base = `/api/v1/products/${id}/requests`;
  const [d, setD] = useState<{ requests: R[]; projects: Array<{ id: string; name: string }> } | null>(null), [err, setErr] = useState(''), [said, setSaid] = useState('');
  const [open, setOpen] = useState<string | null>(null), [proj, setProj] = useState(''), [recipe, setRecipe] = useState(''), [rows, setRows] = useState<RecipeRow[]>([]), [old, setOld] = useState(false);
  const [form, setForm] = useState<{ what: string; byWhen: string; from: string } | null>(null);
  const load = useCallback(() => req<{ requests: R[]; projects: Array<{ id: string; name: string }> }>(base).then(setD, (e) => setErr(errOf(e))), [base]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (open) void recipesApi.list().then((r) => setRows(r.recipes), () => setRows([])); }, [open]);
  const post = async (path: string, body: unknown = {}, method = 'POST') => { try { await req(`${base}${path}`, { method, body: JSON.stringify(body) }); setErr(''); setSaid(''); await load(); return true; } catch (e) { setErr(errOf(e)); return false; } };
  const src = (r: R) => (r.source === 'sent' ? `sent by ${name}${r.from ? ` (${r.from})` : ''}` : r.source === 'noticed' ? 'noticed by NexusHub' : `written here${r.from ? ` · from ${r.from}` : ''}`);
  if (!d) return err ? <div className="warn" role="alert">⚠ {err}</div> : <>—</>;
  const wait = d.requests.filter((r) => r.status === 'new'), later = d.requests.filter((r) => r.status === 'later'), going = d.requests.filter((r) => r.status === 'accepted'), closed = d.requests.filter((r) => r.status === 'done' || r.status === 'declined');
  if (!full) return <div data-guide="pr-requests">
    <div>{wait.length ? <b style={{ color: 'var(--am)' }}>{wait.length} wait{wait.length === 1 ? 's' : ''} for you</b> : 'none waiting'}<span className="dim"> · {going.length} accepted{later.length ? ` · ${later.length} later` : ''}</span></div>
    {wait.slice(0, 2).map((r) => <div key={r.id} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.what} <span className="dim">· {src(r)}</span></div>)}
  </div>;
  const here = async (r: R) => { if (await post(`/${r.id}/accept`, { route: 'here', projectId: proj })) nav(`/chats/new?project=${proj}&request=${r.id}`); };
  const planner = async (r: R) => {
    try {
      const one = r.what.replace(/\s+/g, ' ').trim();
      const j = await req<{ job: { id: string } }>('/api/v1/planner/jobs', { method: 'POST', body: JSON.stringify({ kind: 'recipe', name: `${name}: ${one}`.slice(0, 80), recipe: { recipeId: recipe, question: r.what } }) });
      if (await post(`/${r.id}/accept`, { route: 'planner', jobId: j.job.id })) { setOpen(null); setSaid('Planner job made: it waits for your OK in Machines › Planner.'); } else await req(`/api/v1/planner/jobs/${j.job.id}`, { method: 'DELETE' });
    } catch (e) { setErr(errOf(e)); }
  };
  const copy = async (r: R) => { try { await navigator.clipboard.writeText(r.note ?? ''); await post(`/${r.id}/route`, {}, 'PUT'); setSaid(`Copied: paste it into ${name}'s session.`); } catch { setErr("Your browser didn't allow copying: select the note and copy it."); } };
  const card = (r: R) => <div key={r.id} className="cardx" style={{ fontSize: 12, padding: '6px 8px', marginTop: 5 }}>
    <div className="dim" style={{ fontSize: 11 }}>{when(r.at)} · {src(r)}{r.byWhen ? ` · wanted by ${r.byWhen}` : ''}{r.status === 'later' ? ' · put off' : r.status === 'declined' ? ' · declined' : r.status === 'done' ? ' · done' : ''}</div>
    <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{r.what}</div>
    {r.route && <div><b>{r.route.kind === 'here' ? '✎ Work on it here' : r.route.kind === 'session' ? `⧉ For ${name}'s session` : '⧗ Planner job'}</b> <span className="dim">· {r.progress}</span></div>}
    {r.status === 'accepted' && r.note && <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 11, maxHeight: 120, overflow: 'auto', margin: '4px 0' }}>{r.note}</pre>}
    {!paused && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4, alignItems: 'center' }}>
      {(r.status === 'new' || r.status === 'later') && <>
        <B hot t={open === r.id ? 'Accept: where does it go?' : '✓ Accept…'} on={() => { setOpen(open === r.id ? null : r.id); setProj(d.projects[0]?.id ?? ''); setRecipe(''); }} />
        {r.status === 'new' && <B t="Later" on={() => void post(`/${r.id}/later`)} />}
        <B t={r.source === 'noticed' ? 'Dismiss' : 'Decline'} on={() => void post(`/${r.id}/decline`)} /></>}
      {r.status === 'accepted' && <>
        {r.route?.kind === 'here' && <B t={r.route.chatId ? 'Open the chat ↗' : 'Start the chat ↗'} on={() => { const x = r.route as { projectId: string; chatId?: string }; nav(x.chatId ? `/chats/c/${x.chatId}` : `/chats/new?project=${x.projectId}&request=${r.id}`); }} />}
        {r.route?.kind === 'session' && <B t="⧉ Copy the note" on={() => void copy(r)} />}
        {r.route?.kind === 'planner' && <B t="Open the planner ↗" on={() => nav('/machines/planner')} />}
        <B t="✓ Done" on={() => void post(`/${r.id}/done`)} /></>}
      {r.status !== 'new' && <B t="↺ Reopen" on={() => void post(`/${r.id}/reopen`)} />}
    </div>}
    {open === r.id && (r.status === 'new' || r.status === 'later') && <div className="cardx" style={{ padding: '6px 8px', marginTop: 5, display: 'grid', gap: 6 }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}><b>✎ Work on it here</b>{d.projects.length
        ? <><select className="inp" aria-label="Project to work in" value={proj} onChange={(e) => setProj(e.target.value)} style={{ fontSize: 11 }}>{d.projects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select><B t="New chat with it filled in ▸" on={() => void here(r)} /></>
        : <span className="dim">{name} has no project yet. <span className="lnk" style={{ cursor: 'pointer' }} onClick={() => nav('/chats/projects/new')}>Make one ↗</span></span>}</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}><b>⧉ Hand to {name}'s session</b><span className="dim">for code: a note you paste there</span><B t="Make the note ▸" on={() => void post(`/${r.id}/accept`, { route: 'session' }).then((ok) => { if (ok) setOpen(null); })} /></div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}><b>⧗ Make a planner job</b>{linked.length
        ? <><select className="inp" aria-label="Recipe for the planner job" value={recipe} onChange={(e) => setRecipe(e.target.value)} style={{ fontSize: 11 }}><option value="">Pick a recipe…</option>{rows.filter((x) => linked.includes(x.id)).map((x) => <option key={x.id} value={x.id}>{x.title} · {x.label}</option>)}</select>{recipe && <B t="Make the job ▸" on={() => void planner(r)} />}</>
        : <span className="dim">link a recipe to {name} first (its Recipes box)</span>}</div>
    </div>}
  </div>;
  return <div data-guide="pr-requests" onClick={(e) => e.stopPropagation()}>
    {err && <div className="warn" role="alert">⚠ {err}</div>}{said && <div className="ok" role="status">✓ {said}</div>}
    {!paused && (form ? <div className="cardx" style={{ padding: '6px 8px', display: 'grid', gap: 6 }}>
      <textarea className="inp" aria-label="What is wanted" placeholder="What is wanted…" value={form.what} maxLength={4000} onChange={(e) => setForm({ ...form, what: e.target.value })} style={{ minHeight: 60 }} />
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}><label className="dim">by <input className="inp" type="date" value={form.byWhen} onChange={(e) => setForm({ ...form, byWhen: e.target.value })} /></label>
        <label className="dim">from session <input className="inp" value={form.from} maxLength={80} placeholder="optional" onChange={(e) => setForm({ ...form, from: e.target.value })} /></label>
        <B hot t="✓ Add" on={() => void post('', { what: form.what, byWhen: form.byWhen || undefined, from: form.from || undefined }).then((ok) => { if (ok) setForm(null); })} /><B t="Cancel" on={() => setForm(null)} /></div>
    </div> : <B t="＋ New request" on={() => setForm({ what: '', byWhen: '', from: '' })} />)}
    <div style={{ marginTop: 6 }}><b>Waiting for your answer</b>{!wait.length && <span className="dim"> · none</span>}</div>{wait.map(card)}
    {going.length > 0 && <div style={{ marginTop: 8 }}><b>Accepted</b></div>}{going.map(card)}
    {later.length > 0 && <div style={{ marginTop: 8 }}><b>Later</b></div>}{later.map(card)}
    {closed.length > 0 && <div style={{ marginTop: 8 }}><span className="lnk" style={{ cursor: 'pointer' }} onClick={() => setOld(!old)}>{old ? '▾' : '▸'} Done and declined ({closed.length})</span></div>}{old && closed.map(card)}
    <div className="dim" style={{ fontSize: 11, marginTop: 6 }}>{name} asks with one of its caller keys: POST /v1/products/{id}/requests (once its own session adds that). Noticed: repeated errors, a big slowdown, or a use case that doesn't exist, from the call log.</div>
  </div>;
}
