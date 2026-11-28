import { Fragment, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { req } from '@/lib/api';
import { stepPath, type Guide } from './registry';
import { nudgeFor, type Source } from '../../../../shared/helper.ts';

// Phase 12 (helper B + D + F, owner 26 Nov; no character): ✦ Show me (a ghost that points, never clicks), Synapse
// threads, the ambient nudge for stopping items, and ⌘/ ask (a local model, with its sources).
const rich = (s: string) => s.split('**').map((p, i) => (i % 2 ? <strong key={i}>{p}</strong> : <Fragment key={i}>{p}</Fragment>));
import { find } from './journey';
/** Where each named control is on screen now (null = not on the page), re-read as the page moves. */
function useRects(targets: string[]) {
  const [rects, setRects] = useState<Record<string, DOMRect | null>>({});
  const key = targets.join('|');
  useEffect(() => {
    const read = () => setRects(Object.fromEntries(key.split('|').map((t) => [t, find(t)?.getBoundingClientRect() ?? null])));
    const first = requestAnimationFrame(read), t = setInterval(read, 400);
    addEventListener('resize', read);
    return () => { cancelAnimationFrame(first); clearInterval(t); removeEventListener('resize', read); };
  }, [key]);
  return rects;
}
const usePageOf = (guide: Guide, path: string | null) => {
  const { pathname } = useLocation(), nav = useNavigate();
  useEffect(() => { if (path && pathname !== path && !pathname.startsWith(`${path}/`)) nav(path); }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  return guide;
};

/** ✦ Show me: the ghost moves to each step's control and says what you would do. It never clicks: "Let me do it"
 *  hands the step to you in the guide. A control that only appears after the step before says so. */
export function Ghost({ guide, start, onClose, onHandOver }: { guide: Guide; start: number; onClose: () => void; onHandOver: (i: number) => void }) {
  const [i, setI] = useState(start), [play, setPlay] = useState(false);
  const s = guide.steps[i], last = guide.steps.length - 1;
  usePageOf(guide, stepPath(guide, s));
  const r = useRects([s.target])[s.target] ?? null, gone = r === null;
  const go = (n: number) => setI(Math.max(0, Math.min(last, n)));
  useEffect(() => { const el = find(s.target); el?.classList.add('guide-target'); el?.scrollIntoView({ block: 'nearest' }); return () => el?.classList.remove('guide-target'); }, [s.target, gone]);
  useEffect(() => { if (!play) return; const t = setTimeout(() => (i < last ? setI(i + 1) : setPlay(false)), 5000); return () => clearTimeout(t); }, [play, i, last]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); if (e.key === 'ArrowRight') go(i + 1); if (e.key === 'ArrowLeft') go(i - 1); };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  });
  const x = r ? r.left + r.width / 2 : innerWidth / 2, y = r ? r.top + r.height / 2 : innerHeight / 2;
  const below = y < innerHeight - 220;
  return (
    <div className="s2-ghost" role="dialog" aria-label={`Show me: ${guide.label}`}>
      {r && <span className="dot" data-guide="ghost-dot" style={{ left: x - 11, top: y - 11 }} aria-hidden="true" />}
      <div className="bub" style={{ left: Math.max(72, Math.min(innerWidth - 380, x - 180)), top: below ? Math.min(y + 26, innerHeight - 200) : Math.max(50, y - 210) }}>
        <div className="no">✦ {i + 1} of {guide.steps.length} · {s.title}</div>
        <div>{rich(s.youDo)}</div>
        <div className="dim">{rich(s.youSee)}</div>
        {!r && <div className="warn">{s.needs ? `This shows when there is ${s.needs}.` : 'This part shows after the step before.'} Press **Let me do it** to try it yourself.</div>}
        <div className="nv">
          <button onClick={() => { setPlay(false); go(i - 1); }} disabled={i === 0} title="Rewind one step">◀ Rewind</button>
          <button onClick={() => setPlay(!play)}>{play ? '⏸ Pause' : '⏵ Play'}</button>
          <button onClick={() => { setPlay(false); go(i + 1); }} disabled={i === last}>Next ▶</button>
          <button className="me" onClick={() => onHandOver(i)}>✋ Let me do it</button>
          <button onClick={onClose} style={{ marginLeft: 'auto' }}>✕</button>
        </div>
      </div>
    </div>
  );
}

/** Synapse threads: a line between two related parts of the page, with one line saying how they relate. */
export function Threads({ guide, onClose }: { guide: Guide; onClose: () => void }) {
  const rects = useRects(guide.threads.flatMap((t) => [t.from, t.to]));
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  const c = (r: DOMRect) => [r.left + r.width / 2, r.top + r.height / 2];
  return (
    <div className="s2-threads" role="dialog" aria-label={`Threads: ${guide.label}`}>
      <svg width="100%" height="100%" aria-hidden="true">
        {guide.threads.map((t, n) => {
          const a = rects[t.from], b = rects[t.to];
          if (!a || !b) return null;
          const [x1, y1] = c(a), [x2, y2] = c(b), mx = (x1 + x2) / 2, my = (y1 + y2) / 2 - Math.min(80, Math.abs(x2 - x1) / 4 + 30);
          return <g key={n}><path d={`M${x1} ${y1} Q${mx} ${my} ${x2} ${y2}`} /><circle cx={x1} cy={y1} r={5} /><circle cx={x2} cy={y2} r={5} />
            <text x={mx} y={(y1 + y2) / 2 - 8}>{n + 1}</text></g>;
        })}
      </svg>
      <div className="leg">
        <b>⌇ THREADS ON THIS PAGE</b>
        {guide.threads.map((t, n) => <div key={n} className={rects[t.from] && rects[t.to] ? '' : 'dim'}>{n + 1}. {t.say}{rects[t.from] && rects[t.to] ? '' : ' (not on screen now)'}</div>)}
        <button onClick={onClose}>Close (Esc)</button>
      </div>
    </div>
  );
}

/** The ambient nudge: a soft glow on the window edge and one line, only for a run stopped for you. */
export function Nudge({ items }: { items: Array<{ key: string; stops: boolean; at: string | null; title: string; why?: string; link: string }> }) {
  const [later, setLater] = useState<string[]>([]), nav = useNavigate(), { pathname } = useLocation();
  const n = nudgeFor(items, later);
  if (!n || pathname === n.link.split('?')[0]) return null;
  return (<>
    <div className="s2-nudge-glow" aria-hidden="true" />
    <div className="s2-nudge" role="status" data-guide="nudge">⛔ {n.title}
      <button onClick={() => nav(n.link)}>Open</button><button onClick={() => setLater([...later, n.key])}>Later</button></div>
  </>);
}

type Answer = { answer: string | null; note: string | null; model: string | null; local: boolean; sources: Source[] };
/** ⌘/ ask anything: answered by a local model from the guide steps, which are listed as its sources. */
export function Ask({ page, onClose }: { page?: string; onClose: () => void }) {
  const [q, setQ] = useState(''), [busy, setBusy] = useState(false), [a, setA] = useState<Answer | null>(null), [err, setErr] = useState('');
  const nav = useNavigate(), box = useRef<HTMLInputElement>(null);
  useEffect(() => { box.current?.focus(); const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  const ask = async () => {
    if (!q.trim() || busy) return;
    setBusy(true); setErr(''); setA(null);
    try { setA(await req<Answer>('/api/v1/helper/ask', { method: 'POST', body: JSON.stringify({ q, page }) })); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  return (
    <div className="s2-ask" role="dialog" aria-label="Ask NexusHub">
      <div className="row"><b>⌘/</b><input ref={box} data-guide="ask-input" value={q} maxLength={500} placeholder="Ask how to do something in NexusHub…" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void ask()} />
        <button onClick={() => void ask()} disabled={busy || !q.trim()}>{busy ? 'Asking…' : 'Ask'}</button><button onClick={onClose}>✕</button></div>
      {busy && <p className="dim">The local model is reading the guide steps…</p>}
      {err && <p className="warn">{err}</p>}
      {a && <>
        {a.answer ? <p>{rich(a.answer)}</p> : <p className="warn">{a.note}</p>}
        {a.sources.length > 0 && <div className="src"><b>SOURCES</b>{a.sources.map((s) => <div key={s.link} className="lnk" onClick={() => { onClose(); nav(s.link); }}>{s.label} · step {s.step}: {s.title} ↗</div>)}</div>}
        <p className="dim" style={{ fontSize: 11 }}>{a.model ? `Answered by ${a.model} · local, never cloud · ` : ''}only from the guide steps listed</p>
      </>}
    </div>
  );
}
