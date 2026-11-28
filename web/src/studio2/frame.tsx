import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useFrame } from './frameCtx';



/** A page's top bar, in the mockups' markup: title and view chips on the left; ? Guide, ✦ Show me, ⌇ Threads and ⌘/ Ask on the right. */
export function Top({ children }: { children: ReactNode }) {
  const g = useFrame(), nav = useNavigate(), [open, setOpen] = useState(false), n = g.stopping.length;
  // Phase 10 (FG-1): "⛔ N waiting for you" from any page, only when N > 0. One item opens it; more show a short list.
  const counter = n > 0 && <span style={{ position: 'relative', marginLeft: 'auto' }}>
    <button className="chip" data-guide="needs-counter" style={{ borderColor: '#ff5a7a', color: '#ffb3c1' }}
      onClick={() => (n === 1 ? nav(g.stopping[0].link) : setOpen((o) => !o))}>⛔ {n} waiting for you</button>
    {open && n > 1 && <div className="cardx" role="menu" style={{ position: 'absolute', right: 0, top: '110%', zIndex: 50, width: 360, background: '#06141b' }}>
      {g.stopping.slice(0, 8).map((x) => <div key={x.key} role="menuitem" className="lnk" style={{ cursor: 'pointer', padding: '4px 0' }} onClick={() => { setOpen(false); nav(x.link); }}>{x.title}{x.why && <div className="dim" style={{ fontSize: 11 }}>{x.why}</div>}</div>)}
      {n > 8 && <div className="dim" style={{ fontSize: 11 }}>and {n - 8} more on Home</div>}</div>}
  </span>;
  return (
    <div className="top">
      {children}
      {counter}
      <button className="chip" data-guide="guide" disabled={!g.has} onClick={() => g.open('guide')}
        style={{ marginLeft: n > 0 ? 6 : 'auto', borderColor: 'var(--mg)', color: '#ff9cf7' }}>? Guide</button>
      <button className="chip" data-guide="show-me" disabled={!g.has} onClick={() => g.open('show')} style={{ marginLeft: 6, borderColor: 'var(--mg)', color: '#ff9cf7' }}>✦ Show me</button>
      <button className="chip" data-guide="threads" disabled={!g.has} onClick={() => g.open('threads')} title="Synapse threads: how the parts of this page connect" style={{ marginLeft: 6 }}>⌇ Threads</button>
      <button className="chip" data-guide="ask" onClick={() => g.open('ask')} title="Ask anything (⌘/)" style={{ marginLeft: 6 }}>⌘/ Ask</button>
    </div>
  );
}

/** Whatever has not been built yet says so, in place, instead of pretending (owner rule: never fake). */
export const NotBuilt = ({ what }: { what: string }) => <span className="tag" title="Not built yet">not built yet: {what}</span>;
