import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { staysInside } from '../../../../../shared/runPlan.ts';
import type { TermRow } from '../../../../../shared/projectTerms.ts';
import { cli } from '../../api/workspace';
import type { Project } from './shared';
import { Term } from './Term';

// Project extras step 4 (owner-approved design 30 Nov, §8, X4): the project's open Qwen, Antigravity and Kimi terminals,
// in the chat's 📁 pane and on the project home. Nothing is started or typed from here; only your own keys go in.
const EVERY_MS = 4000;
const lnk = { cursor: 'pointer', border: 0, padding: '0 4px', background: 'none', color: 'var(--cy)', font: 'inherit' } as const;

export function ProjectTerms({ project, chatId, onShow }: { project: Project; chatId?: string; onShow?: (id: string | null) => void }) {
  const nav = useNavigate();
  const [rows, setRows] = useState<TermRow[] | null>(null);
  const [err, setErr] = useState('');
  const [shown, setShown] = useState<TermRow | null>(null);
  const id = project.id;
  useEffect(() => {
    let on = true;
    const load = () => cli.ofProject(id).then((r) => { if (on) { setRows(r.terminals); setErr(''); } }, (e) => { if (on) setErr(e instanceof Error ? e.message : String(e)); });
    void load();
    const t = setInterval(() => { if (!document.hidden) void load(); }, EVERY_MS);
    return () => { on = false; clearInterval(t); };
  }, [id]);
  const show = (t: TermRow | null) => { setShown(t); onShow?.(t?.id ?? null); };
  useEffect(() => () => onShow?.(null), [onShow]); // the pane closed
  useEffect(() => {
    if (!shown) return;
    // Esc inside the terminal belongs to the tool (it may cancel its answer); Esc anywhere else closes this.
    const k = (ev: KeyboardEvent) => { if (ev.key === 'Escape' && !(ev.target instanceof Element && ev.target.closest('.xterm'))) { setShown(null); onShow?.(null); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [shown, onShow]);
  const list = rows ?? [], live = shown ? list.find((t) => t.id === shown.id) : undefined;
  return <div data-guide="pt-terms" style={{ fontSize: 12, lineHeight: 1.6, marginTop: 10, minWidth: 0 }} onClick={(e) => e.stopPropagation()}>
    <b style={{ color: 'var(--cy)' }}>⌨ Terminals{list.length ? ` · ${list.length} open` : ''}</b>
    {err ? <div className="warn" role="alert">⚠ {err}</div> : !rows ? <div className="dim">Looking…</div>
      : !list.length && <div className="dim">{staysInside(project) ? 'This project stays inside NexusHub, so its chats use no terminals.' : 'None open. One opens when you ⤓ Type in a Qwen, Antigravity or Kimi turn; all end when NexusHub restarts.'}</div>}
    {list.map((t) => <div key={t.id} style={{ borderLeft: `2px solid ${t.waits ? 'var(--am)' : 'var(--ln)'}`, paddingLeft: 8, margin: '4px 0' }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'baseline' }}><b>{t.name}</b>{t.who && <span className="dim">{t.who}</span>}
        {t.chatId === chatId ? <span className="dim">this chat</span> : <button style={{ ...lnk, overflowWrap: 'anywhere', textAlign: 'left' }} title="Open its chat" onClick={() => nav(`/chats/c/${t.chatId}`)}>{t.chat}</button>}
        <button style={{ ...lnk, marginLeft: 'auto' }} data-guide="pt-open" onClick={() => show(t)}>Open</button></div>
      <div className={t.waits ? 'warn' : 'dim'}>{t.state}</div></div>)}
    {list.length > 0 && <div className="dim">They work in NexusHub's run folders, so they don't see this project's files.</div>}
    {shown && createPortal(<div role="dialog" aria-label={`${shown.name} terminal`} onClick={() => show(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.72)', zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: 'min(900px, 92vw)', background: '#03050a', color: '#cceeee', border: '1px solid #ffd15a', padding: 12 }}>
        <div style={{ marginBottom: 8, overflowWrap: 'anywhere' }}><b style={{ color: '#ffd15a' }}>{shown.name}{shown.who ? ` · ${shown.who}` : ''}</b> · {shown.chat} · <span style={{ opacity: 0.75 }}>{live ? live.state : rows && !err ? 'this terminal has ended' : shown.state}</span></div>
        <Term id={shown.id} height={420} />
        <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>{shown.chatId !== chatId && <button onClick={() => { show(null); nav(`/chats/c/${shown.chatId}`); }}>Go to its chat</button>}<button data-guide="pt-close" onClick={() => show(null)}>Close (Esc)</button><span style={{ opacity: 0.6, fontSize: 11 }}>Only your own keys go in. Closing this keeps the terminal open.</span></div>
      </div></div>, document.querySelector('.s2') ?? document.body)}
  </div>;
}
