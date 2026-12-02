import { useLocation, useNavigate } from 'react-router';
import { NotBuilt, Top } from '../frame';
import '../mockup-css/toolbelt-library.css';
import './products.css';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { req } from '@/lib/api';
import { showLaunch, type AddOn, type Perm, type Seat, type Source, type Trust } from '../../../../shared/toolbelt.ts';

type Row = AddOn & { trust: Trust; sourceLabel: string | null; keyPath: string | null; keyPresent: boolean | null };
type Data = { sources: Source[]; addons: Row[]; declined: number; counts: { connectors: number; skills: number; fix: number; inbox: number } };
type Installed = Record<Seat, string[] | null> & { notes?: Partial<Record<Seat, string>> };
const G = '#5affc0', R = '#ff5a7a';
const PERM: Record<Perm, string> = { ask: 'Ask me', auto: 'Auto', off: 'Off' };
const SEAT: Record<Seat, [string, string]> = { claude: ['Claude', 'claude'], qwen: ['Qwen', 'alibaba'], antigravity: ['Antigravity', 'gemini'], kimi: ['Kimi', 'kimi'] };
const trustTag = (t: Trust) => <span style={{ color: t === 'trusted' ? G : t === 'known' ? 'var(--am)' : R, fontSize: 12 }}>{t === 'trusted' ? '✓ trusted' : t === 'known' ? '◐ known' : '⚠ unknown'}</span>;
const lightOf = (a: Row) => a.keyPresent === false ? <span><span style={{ color: R }}>●</span> Red<div className="dim" style={{ fontSize: 11 }}>key file missing</div></span>
  : <span><span style={{ color: a.health.light === 'green' ? G : a.health.light === 'red' ? R : '#7fa9b2' }}>●</span> {a.health.light === 'grey' ? 'Grey' : a.health.light === 'green' ? 'Green' : 'Red'}<div className="dim" style={{ fontSize: 11 }}>{a.health.why ?? '—'}</div></span>;
const dash = (v: ReactNode) => (v === null || v === undefined || v === '' ? '—' : v);

// Toolbelt Library (spec: Toolbelt Library FINAL; mockup docs/superpowers/specs/mockups/toolbelt-library.html).
// Four screens: Library · Inbox · Scouting · Creator Lab. Nothing here has a backend yet, so every screen shows the
// agreed plan (schedules, trusted sources, roles, guards) and says "not built yet" where results would appear.
// No scout find or Lab creation is ever made up. Guards: sandbox only; nothing new joins without the owner's OK.

const C: Record<string, string> = { claude: '#ff9a5a', alibaba: '#ffd15a', gemini: '#6fb6ff', kimi: '#3fe0d0', local: '#5affc0' };
const PG: Array<[string, string]> = [['lib', 'Library'], ['inbox', 'Inbox'], ['scout', 'Scouting'], ['lab', 'Creator Lab']];
// The agreed plan (spec), not results: who scouts, how often, where.
const SC = [
  ['claude', '☁ Claude', 'Claude Code, run on a schedule', 'Weekly', 'The official MCP registry, Anthropic skills and plugins, GitHub (signed releases)'],
  ['gemini', '☁ Gemini', 'Gemini CLI, run on a schedule', 'Weekly', "Gemini CLI extensions, Google's official MCP servers"],
  ['alibaba', '☁ Alibaba', 'Qwen Code · paste-only (you press Enter)', 'Monthly', 'Qwen Code releases, ModelScope MCP hub, Alibaba Cloud MCP market'],
  ['kimi', '☁ Kimi', 'Kimi CLI', 'Off', 'Kimi CLI releases'],
  ['local', '⌂ Local · Qwen 3.8 on 419c', 'after every scout run', 'after each', "Doesn't search. Removes duplicates, summarises each find, drops anything that doesn't match your projects"],
];

/** The start command and key, editable. Changing them turns the light grey until the next check. */
function StartEdit({ a, onSave }: { a: AddOn; onSave: (b: { launch: string; keyEnv: string; keyFile: string | null }) => Promise<void> }) {
  const [l, setL] = useState(showLaunch(a.launch) ?? ''), [k, setK] = useState(a.keyEnv ?? ''), [f, setF] = useState(a.keyFile ?? '');
  const changed = l !== (showLaunch(a.launch) ?? '') || k !== (a.keyEnv ?? '') || f !== (a.keyFile ?? '');
  if (a.kind && a.kind !== 'connector') return null;
  return <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 6, fontSize: 12 }}>
    <span className="dim">Starts with</span><input className="inp" data-guide="tb-start" style={{ flex: '1 1 220px' }} aria-label="Start command" placeholder="npx -y @owner/package, or https://…" value={l} onChange={(e) => setL(e.target.value)} />
    <span className="dim">key in</span><input className="inp" style={{ width: 130 }} aria-label="Key variable" placeholder="BRAVE_API_KEY" value={k} onChange={(e) => setK(e.target.value)} />
    <span className="dim">file</span><input className="inp" style={{ width: 120 }} aria-label="Key file name" placeholder="none" value={f} onChange={(e) => setF(e.target.value)} />
    {changed && <button className="mix" onClick={() => void onSave({ launch: l, keyEnv: k, keyFile: f || null })}>✓ Save</button>}
  </div>;
}
function RetireBtn({ name, onYes }: { name: string; onYes: () => void }) {
  const [ask, setAsk] = useState(false);
  return ask ? <span className="warn" style={{ fontSize: 12 }}>Move {name} to the Trash? It is not erased. <button className="mix" onClick={() => { setAsk(false); onYes(); }}>✓ Move it</button> <button className="mix" onClick={() => setAsk(false)}>Cancel</button></span>
    : <span className="btn gh" data-guide="tb-retire" role="button" onClick={() => setAsk(true)}>🗑 Retire (to Trash)</span>;
}
function RemoveSrc({ label, onYes }: { label: string; onYes: () => void }) {
  const [ask, setAsk] = useState(false);
  return ask ? <span className="warn" style={{ fontSize: 12 }}>Remove {label}? A copy goes to the Trash. <button className="mix" onClick={() => { setAsk(false); onYes(); }}>✓ Remove</button> <button className="mix" onClick={() => setAsk(false)}>Cancel</button></span>
    : <span className="btn gh" role="button" style={{ marginTop: 0 }} onClick={() => setAsk(true)}>Remove</span>;
}
function AddSource({ onAdd }: { onAdd: (b: { match: string; label: string; level: 'trusted' | 'known'; provider: string }) => Promise<void> }) {
  const [open, setOpen] = useState(false), [f, setF] = useState({ match: '', label: '', provider: 'Shared', level: 'known' as 'trusted' | 'known' });
  if (!open) return <span className="btn gh" data-guide="add-source" role="button" onClick={() => setOpen(true)}>＋ Add source</span>;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return <div className="cardx" style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
    <input className="inp" placeholder="github.com/owner" aria-label="Source address" value={f.match} onChange={set('match')} />
    <input className="inp" placeholder="Name" aria-label="Source name" value={f.label} onChange={set('label')} />
    <input className="inp" placeholder="Provider" aria-label="Provider" value={f.provider} onChange={set('provider')} />
    <select className="inp" aria-label="Level" value={f.level} onChange={set('level')}><option value="known">Known</option><option value="trusted">Trusted</option></select>
    <button className="mix" onClick={() => void onAdd(f).then(() => setOpen(false))}>✓ Add it</button><button className="mix" onClick={() => setOpen(false)}>Cancel</button>
  </div>;
}

export function Toolbelt() {
  const { pathname } = useLocation();
  const nav = useNavigate();
  const pg = PG.find(([k]) => pathname.startsWith(`/toolbelt/${k}`))?.[0] ?? 'lib';

  const [d, setD] = useState<Data | null>(null), [inst, setInst] = useState<Installed | null>(null), [err, setErr] = useState(''), [sel, setSel] = useState('');
  const [from, setFrom] = useState(''), [busy, setBusy] = useState(false), [sure, setSure] = useState('');
  const [checking, setChecking] = useState('');
  const checkNow = async (aid: string) => { setChecking(aid); await act(`/api/v1/toolbelt/${aid}/check`, 'POST'); setChecking(''); };
  const load = useCallback(async () => {
    try { setD(await req<Data>('/api/v1/toolbelt')); setInst(await req<Installed>('/api/v1/toolbelt/installed')); setErr(''); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  }, []);
  useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);
  const act = async (path: string, method: string, body?: unknown) => {
    try { await req(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) }); setErr(''); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    await load();
  };
  const lib = d?.addons.filter((a) => a.state === 'library') ?? [], waiting = d?.addons.filter((a) => a.state === 'inbox') ?? [];
  const errLine = err && <div className="warn" role="alert" style={{ marginBottom: 8 }}>⚠ {err}</div>;
  const s1 = lib.find((a) => a.id === sel) ?? lib[0];
  const library = (
    <>
      {errLine}
      <div className="grp" style={{ gridTemplateColumns: 'repeat(4,1fr)' }}>
        <div><b>{d ? d.counts.connectors : '—'}</b>connectors</div><div><b>{d ? d.counts.skills : '—'}</b>skills</div>
        <div><b style={{ color: d?.counts.fix ? R : undefined }}>{d ? d.counts.fix : '—'}</b>needs a fix</div><div><b style={{ color: 'var(--mg)' }}>{d ? d.counts.inbox : '—'}</b>waiting in the Inbox</div>
      </div>
      <div style={{ color: 'var(--cy)', fontSize: 12, letterSpacing: '.1em', margin: '12px 0 4px' }}>NEXUSHUB'S TOOLBELT <span className="dim" style={{ letterSpacing: 0 }}>· approved by you · handed to a chat or project per its permission (comes in step 3)</span></div>
      <table className="tb2" data-guide="tb-list"><thead><tr><th>ADD-ON</th><th>SOURCE</th><th>HEALTH</th><th>PERMISSION</th><th>WORKS WITH</th><th>KEY FILE</th><th>USED IN</th></tr></thead><tbody>
        {lib.length === 0 && <tr><td colSpan={7} className="dim">Nothing approved yet. Add one in the <span style={{ color: 'var(--cy)', cursor: 'pointer' }} onClick={() => nav('/toolbelt/inbox')}>Inbox</span>.</td></tr>}
        {lib.map((a) => (
          <tr key={a.id} onClick={() => setSel(a.id)} style={{ cursor: 'pointer', ...(s1?.id === a.id ? { background: 'rgba(0,255,240,.06)', boxShadow: 'inset 2px 0 0 var(--cy)' } : {}) }}>
            <td><b>{a.name}</b> <span className="dim" style={{ fontSize: 11 }}>{dash(a.kind)}</span></td>
            <td>{trustTag(a.trust)}<div className="dim" style={{ fontSize: 11 }}>{a.sourceLabel ?? a.from}</div></td>
            <td>{lightOf(a)}</td>
            <td><span className="cad" data-guide="tb-perm">{(Object.keys(PERM) as Perm[]).map((p) => <span key={p} className={a.permission === p ? 'on' : ''} role="button" aria-pressed={a.permission === p} onClick={(e) => { e.stopPropagation(); if (a.permission !== p) void act(`/api/v1/toolbelt/${a.id}/permission`, 'PUT', { permission: p }); }}>{PERM[p]}</span>)}</span></td>
            <td>{(Object.keys(SEAT) as Seat[]).map((k) => <span key={k} style={{ marginRight: 8, whiteSpace: 'nowrap' }}><span style={{ color: C[SEAT[k][1]] }}>{SEAT[k][0]}</span> <span className={a.worksWith[k] === 'yes' ? 'ok' : 'dim'}>{a.worksWith[k] === 'yes' ? '✓' : '?'}</span></span>)}</td>
            <td style={{ color: a.keyPresent === false ? R : undefined }} className={a.keyPresent === false ? '' : 'dim'}>{a.keyPath ? `${a.keyPath.split('/').slice(-2).join('/')} · ${a.keyPresent ? 'present' : 'missing'}` : 'no key needed'}</td>
            <td className="dim">— <span style={{ fontSize: 11 }}>(step 4)</span></td></tr>
        ))}
      </tbody></table>
      {s1 && <div className="cardx" data-guide="tb-detail" style={{ marginTop: 8, display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 14 }}>
        <div><b style={{ color: 'var(--cy)' }}>{s1.name} · selected</b><div className="dim" style={{ fontSize: 12, marginTop: 4 }}>Says it reaches: {dash(s1.reaches)}. Last check: {s1.health.at ? `${s1.health.at.slice(0, 16).replace('T', ' ')} · ${s1.health.why}` : 'not checked yet'}.{s1.drafted ? ` Checklist drafted by ${s1.drafted}.` : ''}</div>
          <StartEdit key={s1.id} a={s1} onSave={(b) => act(`/api/v1/toolbelt/${s1.id}/launch`, 'PUT', b)} /></div>
        <div className="dim" style={{ fontSize: 12 }}><b style={{ color: 'var(--tx)' }}>Ask me</b> = New chat asks before giving it · <b style={{ color: 'var(--tx)' }}>Auto</b> = handed over in projects set to "everything on" · <b style={{ color: 'var(--tx)' }}>Off</b> = kept, never handed over. Moving up to Auto needs your click.</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}><span className="btn gh" data-guide="tb-check" role="button" style={checking === s1.id ? { opacity: 0.6, cursor: 'wait' } : undefined} onClick={() => { if (!checking) void checkNow(s1.id); }}>{checking === s1.id ? '↻ Checking… (up to 45 s)' : '↻ Check now'}</span>
          <RetireBtn name={s1.name} onYes={() => void act(`/api/v1/toolbelt/${s1.id}/retire`, 'POST')} /></div>
      </div>}
      <div style={{ color: 'var(--cy)', fontSize: 12, letterSpacing: '.1em', margin: '14px 0 4px' }}>ALREADY INSTALLED IN EACH AI <span className="dim" style={{ letterSpacing: 0 }}>· read-only · NexusHub never changes these; change them in that tool</span></div>
      <div className="tr" data-guide="tb-installed">
        {(Object.keys(SEAT) as Seat[]).map((k) => <div key={k} style={{ borderTopColor: C[SEAT[k][1]] }}><h5 style={{ color: C[SEAT[k][1]] }}>☁ {SEAT[k][0]}</h5>
          {inst?.[k] ? (inst[k]!.length ? inst[k]!.map((n) => <div key={n} className="t1">● {n}</div>) : <span className="dim">none</span>) : <span className="dim">{inst ? '— not installed on this Mac' : '—'}</span>}
          {inst?.notes?.[k] && <div className="dim" style={{ fontSize: 11, marginTop: 4 }}>{inst.notes[k]}</div>}</div>)}
      </div>
      <div className="cardx" data-guide="tb-guards" style={{ marginTop: 14 }}><b style={{ color: 'var(--cy)' }}>Guards that never switch off:</b> scouts and the Lab work only in the sandbox (no keys, no project files, no access to your accounts, no 419c for unvetted items) · nothing new joins without your OK · new items start as "Ask me" · always-on rules apply · every change is logged and can be undone · the Lab keeps the 419c 24 GB floor and quiet hours.</div>
    </>
  );
  const add = async () => { if (!from.trim() || busy) return; setBusy(true); await act('/api/v1/toolbelt/inbox', 'POST', { from: from.trim() }); setBusy(false); setFrom(''); };
  const decide = (a: Row, action: 'approve' | 'decline' | 'later', confirmUnknown = false) => void act(`/api/v1/toolbelt/${a.id}/decide`, 'POST', { action, confirmUnknown });
  const ck = (rows: Array<[string, ReactNode]>) => <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: '3px 10px', fontSize: 12, margin: '8px 0' }}>{rows.flatMap(([k, v]) => [<span className="dim" key={`${k}k`}>{k}</span>, <span key={`${k}v`}>{v}</span>])}</div>;
  const inbox = (
    <>
      {errLine}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, height: 32 }}>
        <span className="dim">{waiting.length} waiting · newest first ·</span><span className="opt on">All</span><span className="opt" style={{ opacity: 0.45 }}>Scout finds</span><span className="opt" style={{ opacity: 0.45 }}>Lab creations</span>
        <span className="dim" style={{ marginLeft: 'auto' }}>Approved items join the Library as "Ask me" · nothing runs before you approve</span>
      </div>
      <div className="cardx" style={{ marginBottom: 10 }}><b style={{ color: 'var(--cy)' }}>＋ Add one yourself</b>
        <div style={{ display: 'flex', gap: 8, marginTop: 6 }}><input className="inp" data-guide="tb-add" style={{ flex: 1 }} maxLength={300} value={from} placeholder="github.com/brave/brave-search-mcp, or a name" aria-label="Add-on link or name" onChange={(e) => setFrom(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void add()} />
          <button className="btn gh" style={{ marginTop: 0 }} disabled={busy || !from.trim()} onClick={() => void add()}>{busy ? 'Reading…' : 'Read it'}</button></div>
        <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>NexusHub reads its description only; nothing is installed or run. A local model fills the checklist ("what it says"). It lands below, never straight in the Library.</div></div>
      <div className="ib" style={{ gridTemplateColumns: 'repeat(3,1fr)' }}>
        {waiting.length === 0 && <div style={{ borderTopColor: 'var(--cy)' }}><b>Nothing waiting</b><div className="meta">add one above; scouts come later</div></div>}
        {[...waiting].reverse().map((a, i) => (
          <div key={a.id} style={{ borderTopColor: a.trust === 'unknown' ? R : a.trust === 'known' ? 'var(--am)' : G }}>
            <b style={{ fontSize: 13 }}>{a.name}</b> <span className="dim">{dash(a.kind)}</span><div className="meta">added by you · {a.addedAt.slice(11, 16)} · {trustTag(a.trust)}</div>
            {ck([['Signed', a.signed === null ? '—' : a.signed ? 'yes' : 'no'], ['Says it reaches', dash(a.reaches)], ['Cost', a.cost === 'paid' ? <span style={{ color: R }}>paid per use</span> : a.cost === 'key' ? 'needs a key' : dash(a.cost)],
              ...(a.keyPath ? [['Key goes in', <code key="k">{a.keyPath}</code>] as [string, ReactNode]] : []),
              ...(!a.kind || a.kind === 'connector' ? [['Starts with', a.launch ? <code key="l">{showLaunch(a.launch)}</code> : '— (add it after approving)'] as [string, ReactNode]] : []),
              ...(a.keyEnv ? [['Key passed as', <code key="e">{a.keyEnv}</code>] as [string, ReactNode]] : []), ['Works with', 'Claude ✓ · others not checked']])}
            {a.drafted && <div className="dim" style={{ fontSize: 11 }}>Checklist drafted by {a.drafted} from its description</div>}
            <div className="acts">
              <span className="btn gh" data-guide={i === 0 ? 'ib-approve' : undefined} role="button" style={a.cost === 'paid' ? { opacity: 0.35, cursor: 'not-allowed' } : { borderColor: G, color: G }}
                onClick={() => { if (a.cost === 'paid') return; if (a.trust === 'unknown') setSure(a.id); else decide(a, 'approve'); }}>✓ Approve → Ask me</span>{' '}
              <span className="btn gh" role="button" onClick={() => decide(a, 'decline')}>✕ Decline</span>{' '}
              <span className="btn gh" role="button" onClick={() => decide(a, 'later')}>⏸ Later</span>{' '}
              <span className="btn gh" style={{ opacity: 0.35, cursor: 'default' }} title="Comes with the sandbox">⚗ To Lab</span></div>
            {a.cost === 'paid' && <div className="dim" style={{ fontSize: 12, marginTop: 6 }}>Can't be approved: your rule is no paid pay-per-use tools. Decline, or keep it under Later.</div>}
            {sure === a.id && <div className="cardx" style={{ borderColor: R, fontSize: 12, marginTop: 8 }}>⚠ Unknown maker, not signed, can run commands on this Mac. Approve anyway?{' '}
              <button className="mix" onClick={() => { setSure(''); decide(a, 'approve', true); }}>✓ Approve anyway</button> <button className="mix" onClick={() => setSure('')}>Cancel</button></div>}
          </div>
        ))}
      </div>
      {d && d.declined > 0 && <div className="dim" style={{ fontSize: 12, marginTop: 6 }}>{d.declined} declined, remembered so they don't come back.</div>}
    </>
  );
  const scout = (
    <>
      <table className="tb2" data-guide="tb-scouts"><thead><tr><th>SCOUT</th><th>HOW IT RUNS</th><th>HOW OFTEN</th><th>NEXT</th><th>WHERE IT LOOKS</th><th>STATUS</th></tr></thead><tbody>
        {SC.map(([k, n, h, c, w]) => (
          <tr key={k} style={c === 'Off' ? { opacity: 0.5 } : undefined}><td style={{ color: C[k] }}>{n}</td><td className="dim">{h}</td>
            <td className="cad">{['Weekly', 'Monthly', 'Off'].map((x) => <span key={x} className={x === c ? 'on' : ''}>{x}</span>)}{c === 'after each' && <span className="on">after each</span>}</td>
            <td>—</td><td className="dim">{w}</td><td>{c === 'Off' ? <span className="dim">○ off (local-only setting)</span> : <span className="dim">○ not running yet</span>}</td></tr>
        ))}
      </tbody></table>
      <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>The agreed schedule; scouts use their own subscriptions, never pay-as-you-go keys. <NotBuilt what="running scouts" /></div>
      <div className="fr" style={{ marginTop: 6 }}><b>Deep sweep</b><div><span className="opt on">Monthly · all scouts at once · 1st Saturday</span><span className="dim">compares what's new against everything already in the Library</span></div></div>
      <div className="fr"><b>What scouts may do</b><div className="dim">Read public pages · download only into the sandbox · use their own subscriptions (no pay-as-you-go keys) · never install anything outside the sandbox</div></div>
      <div style={{ marginTop: 10, color: 'var(--cy)', fontSize: 12, letterSpacing: '.1em' }}>YOUR SOURCES <span className="dim" style={{ letterSpacing: 0 }}>· set the tag on every Inbox card · <span style={{ color: G }}>trusted</span> = normal checks · <span style={{ color: 'var(--am)' }}>known</span> = extra checks · not listed = ⚠ unknown, strictest</span></div>
      {errLine}
      <table className="tb2" data-guide="tb-sources"><thead><tr><th>PROVIDER</th><th>SOURCE</th><th>ADDRESS</th><th>LEVEL</th><th></th></tr></thead><tbody>
        {(d?.sources ?? []).map((s) => <tr key={s.id}><td className="dim">{s.provider}</td><td>{s.label}</td><td className="dim">{s.match}</td>
          <td><span className="cad">{(['trusted', 'known'] as const).map((l) => <span key={l} className={s.level === l ? 'on' : ''} role="button" onClick={() => s.level !== l && void act(`/api/v1/toolbelt/sources/${s.id}`, 'PUT', { level: l })}>{l === 'trusted' ? 'Trusted' : 'Known'}</span>)}</span></td>
          <td><RemoveSrc label={s.label} onYes={() => void act(`/api/v1/toolbelt/sources/${s.id}`, 'DELETE')} /></td></tr>)}
      </tbody></table>
      <AddSource onAdd={(b) => act('/api/v1/toolbelt/sources', 'POST', b)} />
    </>
  );
  const lab = (
    <>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
        <span className="go" data-guide="new-exp" style={{ padding: '6px 12px', opacity: 0.45 }}>＋ New experiment</span>
        {['Combine', 'Synthesize', 'Adapt', 'Improve'].map((x) => <span key={x} className="opt" style={{ opacity: 0.45 }}>{x}</span>)}<NotBuilt what="Creator Lab" />
        <span className="dim" style={{ marginLeft: 'auto' }}>Lab runs on 419c and the Mac · keeps the 24 GB floor · pauses in quiet hours · sandbox only</span>
      </div>
      <div className="lab">{['Idea', 'Build', 'Test', 'Review', 'Ready for you'].map((st) => <div key={st}><h6>{st.toUpperCase()} · —</h6><span className="dim" style={{ fontSize: 11.5 }}>nothing yet</span></div>)}</div>
      <div className="det" data-guide="lab-roles">
        <div><b style={{ color: 'var(--cy)' }}>Who does what in an experiment</b> <span className="dim">· the agreed roles</span>
          <div className="who" style={{ marginTop: 8 }}>
            <span style={{ color: C.claude }}>☁ Claude</span><span>Architect and builder: writes the skill, connector or tool and its tests</span>
            <span style={{ color: C.gemini }}>☁ Gemini</span><span>Reviewer: reads the code and looks for unsafe calls</span>
            <span style={{ color: C.alibaba }}>☁ Alibaba</span><span>Second opinion at Review (a paste turn for you)</span>
            <span style={{ color: C.local }}>⌂ Local models</span><span>Write many test cases and run them over and over</span>
          </div>
          <div className="cardx" style={{ fontSize: 12 }}><b>Four kinds:</b> Combine (join existing tools into a new skill) · Synthesize (build a new connector or tool) · Adapt (make a found tool work safely for us) · Improve (a new version of something we have). <b>Ideas come from</b> gaps in the tool log, steps you repeat, your requests and scout finds. Self-written skills are versioned and can be rolled back.</div>
        </div>
        <div className="term" style={{ height: '100%' }}><div className="th">⌨ Claude Code · lab sandbox · no keys · no project files<span>Terminal</span></div>
          <div className="tb"><span className="dim">› no lab sandbox yet — nothing runs here</span><br /><NotBuilt what="lab sandbox" /></div></div>
      </div>
    </>
  );
  const SETTINGS: Array<[string, string]> = [['Models', '/models'], ['Machines', '/machines'], ['Toolbelt Library', '/toolbelt'], ['Rules', '/settings'], ['Keys (files only)', '/settings']];

  return (
    <div className="m-toolbelt" style={{ display: 'contents' }}>
      <Top>
        <b>Toolbelt Library</b><span className="chip">Scout level: E2 · sandbox, then you decide</span>
        <span style={{ flex: 1 }} /><span className="chip" style={{ color: '#ff9cf7', borderColor: 'var(--mg)' }}>— to review</span>
      </Top>
      <div className="body" style={{ minHeight: 0, gridTemplateColumns: '220px minmax(0,1fr)' }}>
        <div className="tree"><h4>SETTINGS</h4>
          {SETTINGS.map(([t, to]) => {
            const cur = to === '/toolbelt';
            return <div key={t} className={`it ${cur ? 'on' : ''}`} aria-current={cur ? 'page' : undefined} data-guide={cur ? undefined : `tl-${t.split(' ')[0].toLowerCase()}`} style={{ cursor: cur ? 'default' : 'pointer' }} onClick={cur ? undefined : () => nav(to)}>{t}</div>;
          })}
        </div>
        <div style={{ display: 'grid', gridTemplateRows: '42px minmax(0,1fr)', minHeight: 0, minWidth: 0 }}>
          <div className="sub2">{PG.map(([k, l]) => <span key={k} className={pg === k ? 'on' : ''} data-guide={`tb-${k}`} aria-current={pg === k ? 'page' : undefined} style={pg === k ? { cursor: 'default' } : undefined} onClick={pg === k ? undefined : () => nav(`/toolbelt/${k}`)}>{l}</span>)}</div>
          <div className="pg">{{ lib: library, inbox, scout, lab }[pg]}</div>
        </div>
      </div>
    </div>
  );
}
