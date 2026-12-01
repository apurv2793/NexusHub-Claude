import { useCallback, useEffect, useState } from 'react';
import { req } from '@/lib/api';
import { Term } from './ws/Term';

// Product extras step 9 (§5 T3): the product's own session: a terminal tab in its folder with Claude Code started (you
// type, NexusHub never does), the notes waiting for it beside, or Copy the command for your own terminal or the Claude app.
type S = { folder: string | null; command: string | null; installed: boolean; session: { id: string; startedAt: string; folder: string } | null; suggestions: string[]; notes: Array<{ id: string; what: string; note: string; given: string | null }> };
const errOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const B = ({ t, on, hot }: { t: string; on: () => void; hot?: boolean }) => <button className={hot ? 'btn' : 'btn gh'} style={{ fontSize: 11, marginTop: 0 }} onClick={on}>{t}</button>;

export function ProductSession({ id, name, full, paused, locked }: { id: string; name: string; full: boolean; paused: boolean; locked: boolean }) {
  const base = `/api/v1/products/${id}`;
  const [s, setS] = useState<S | null>(null), [err, setErr] = useState(''), [said, setSaid] = useState(''), [edit, setEdit] = useState<string | null>(null), [ending, setEnding] = useState(false), [term, setTerm] = useState<string | null>(null);
  const load = useCallback(() => req<S>(`${base}/session`).then((r) => { setS(r); setErr(''); setTerm((t) => r.session?.id ?? t); }, (e) => setErr(errOf(e))), [base]);
  useEffect(() => { void load(); }, [load]);
  const act = async (f: () => Promise<unknown>, ok = '') => { try { await f(); setErr(''); setSaid(ok); await load(); return true; } catch (e) { setErr(errOf(e)); return false; } };
  // It may take a few seconds to close (Claude Code finishes first; then it is stopped).
  const gone = async () => { for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 500)); if (!(await req<S>(`${base}/session`)).session) return; } };
  const copy = async (text: string, ok: string) => { try { await navigator.clipboard.writeText(text); setErr(''); setSaid(ok); return true; } catch { setErr("Your browser didn't allow copying: select the text and copy it."); return false; } };
  if (!s) return err ? <div className="warn" role="alert">⚠ {err}</div> : <>—</>;
  const waiting = s.notes.filter((n) => !n.given).length;
  if (!full) return <div data-guide="pr-session">Code changes happen only in {name}'s own session.<br />
    <span className={s.session ? 'ok' : 'dim'}>{s.session ? '● session open here' : s.folder ? '○ not open here' : 'no folder set yet'}</span>{waiting > 0 && <span style={{ color: 'var(--am)' }}> · {waiting} note{waiting === 1 ? '' : 's'} to paste</span>}</div>;
  const live = !!s.session, shown = term;
  return <div data-guide="pr-session" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
    {err && <div className="warn" role="alert">⚠ {err}</div>}{said && <div className="ok" role="status">✓ {said}</div>}
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}><b>Folder</b>{edit === null ? <><code style={{ fontSize: 11, overflowWrap: 'anywhere' }}>{s.folder ?? '—'}</code>{!paused && !live && <B t={s.folder ? 'Change…' : 'Set the folder…'} on={() => setEdit(s.folder ?? s.suggestions[0] ?? '')} />}</>
      : <><input className="inp" aria-label={`${name}'s folder`} list={`sf-${id}`} value={edit} placeholder="~/Projects/…" onChange={(e) => setEdit(e.target.value)} style={{ minWidth: 280, fontSize: 11 }} /><datalist id={`sf-${id}`}>{s.suggestions.map((x) => <option key={x} value={x} />)}</datalist>
        <B hot t="✓ Save" on={() => void act(() => req(`${base}/folder`, { method: 'PUT', body: JSON.stringify({ folder: edit }) })).then((ok) => { if (ok) setEdit(null); })} /><B t="Cancel" on={() => { setEdit(null); setErr(''); }} /></>}</div>
    {s.command && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 4 }}><code style={{ fontSize: 11, overflowWrap: 'anywhere' }}>{s.command}</code><B t="⧉ Copy" on={() => void copy(s.command!, 'Copied: paste it into your own terminal, or open the folder in the Claude app.')} /></div>}
    {locked && <div className="warn" style={{ fontSize: 11, marginTop: 4 }}>⚠ {name}'s session runs on Claude: what you paste or it reads there leaves this Mac. NexusHub's own {name} work stays inside.</div>}
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '6px 0', alignItems: 'center' }}>
      {!live && !paused && s.folder && (s.installed ? <B hot t={`⌨ Open ${name}'s session`} on={() => void act(async () => { const r = await req<{ session: { id: string } }>(`${base}/session`, { method: 'POST', body: '{}' }); setTerm(r.session.id); })} /> : <span className="dim">Claude Code is not installed on this Mac.</span>)}
      {live && (ending ? <><span>End it? Anything Claude is doing there stops.</span><B hot t="✓ End the session" on={() => void act(() => req(`/api/v1/cli/terminals/${s.session!.id}/close`, { method: 'POST', body: '{}' }).then(gone)).then(() => setEnding(false))} /><B t="Keep it" on={() => setEnding(false)} /></> : <B t="✕ End…" on={() => setEnding(true)} />)}
      {!live && <B t="↻" on={() => void load()} />}
      <span className="dim" style={{ fontSize: 11 }}>You type here; NexusHub never does, and keeps none of it. It ends if NexusHub restarts (an update waits while it is in use); Claude Code's own /resume brings the talk back.</span>
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: s.notes.length && shown ? 'minmax(0,4fr) minmax(150px,1fr)' : 'minmax(0,1fr)', gap: 8 }}>
      {shown && <Term key={shown} id={shown} height={380} />}
      {s.notes.length > 0 && <div><b>Notes for this session</b> <span className="dim">· from Requests</span>{s.notes.map((n) => <div key={n.id} className="cardx" style={{ fontSize: 11, padding: '4px 8px', marginTop: 4 }}>
        <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{n.what.slice(0, 300)}{n.what.length > 300 ? '…' : ''}</div><div className="dim">{n.given ? 'copied' : 'waits'}</div>
        {!paused && <B t="⧉ Copy, to paste" on={() => void copy(n.note, 'Copied: click in the terminal and paste.').then((ok) => { if (ok) void act(() => req(`${base}/requests/${n.id}/route`, { method: 'PUT', body: '{}' }), 'Copied: click in the terminal and paste.'); })} />}
      </div>)}</div>}
    </div>
  </div>;
}
