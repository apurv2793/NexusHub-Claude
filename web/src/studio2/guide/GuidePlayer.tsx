import { Fragment, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { Guide } from './registry';

type Row = { result: 'pass' | 'fail'; note: string };
/** **bold** → <strong>; the only markup guide text uses. */
const rich = (s: string) => s.split('**').map((p, i) => (i % 2 ? <strong key={i}>{p}</strong> : <Fragment key={i}>{p}</Fragment>));

/** "? Guide (list)": every step of the page, grouped by area, and the one you are on with a pink outline on its
 *  control; POC pass / fail saved to the server. "✦ Show me from here" hands the same steps to the ghost. */
export function GuidePlayer({ guide, start = 0, onClose, onShow }: { guide: Guide; start?: number; onClose: () => void; onShow: (i: number) => void }) {
  const [i, setI] = useState(Math.max(0, Math.min(guide.steps.length - 1, start)));
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [missing, setMissing] = useState(false);
  const step = guide.steps[i];
  const go = (n: number) => setI(Math.max(0, Math.min(guide.steps.length - 1, n)));

  useEffect(() => { api.pocTests().then((s) => setRows(s.pages[guide.page] ?? {})).catch(() => setRows({})); }, [guide.page]);
  useEffect(() => { // next frame: the page has drawn by then
    let el: Element | null = null;
    const id = requestAnimationFrame(() => {
      el = document.querySelector(`[data-guide="${step.target}"]`);
      setMissing(!el);
      el?.classList.add('guide-target');
      el?.scrollIntoView({ block: 'nearest' });
    });
    return () => { cancelAnimationFrame(id); el?.classList.remove('guide-target'); };
  }, [step.target]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 'ArrowRight') go(i + 1);
      if (e.key === 'ArrowLeft') go(i - 1);
      if (e.key === 'Escape') onClose();
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  });

  const mark = async (result: 'pass' | 'fail' | null, note = rows[i + 1]?.note ?? '') => {
    await api.setPocTest(guide.page, i + 1, result, note);
    setRows((r) => { const n = { ...r }; if (result) n[i + 1] = { result, note }; else delete n[i + 1]; return n; });
  };
  const vals = Object.values(rows);
  const pass = vals.filter((r) => r.result === 'pass').length, fail = vals.filter((r) => r.result === 'fail').length;
  const cur = rows[i + 1];

  return (
    <aside className="s2-guidebox" role="dialog" aria-label={`${guide.page} guide`}>
      <div className="map" data-guide="guide-list">{guide.areas.map((a, n) => <div key={a}>
        <div className={n === step.area ? 'on' : ''}>{n === step.area ? '📍 ' : ''}{a}</div>
        {guide.steps.map((s, k) => s.area === n && <div key={k} className={`st${k === i ? ' on' : ''}`} onClick={() => go(k)}>{rows[k + 1]?.result === 'pass' ? '✓' : rows[k + 1]?.result === 'fail' ? '✗' : '·'} {k + 1}. {s.title}</div>)}
      </div>)}</div>
      <div className="cap">
        <div className="no">{i + 1}<small>of {guide.steps.length} · {step.title}</small></div>
        <div><b className="lb">YOU DO</b>{rich(step.youDo)}</div>
        <div><b className="lb">THEN YOU SEE</b>{rich(step.youSee)}</div>
      </div>
      {missing && <p className="warn">⚠ This step's button is not on the page. That is a bug: mark this step ✗ Fail.</p>}
      <div className="tst">
        <b>POC TEST · STEP {i + 1}</b><span>{step.test}</span>
        <span>
          <button className={cur?.result === 'pass' ? 'ok on' : 'ok'} onClick={() => mark(cur?.result === 'pass' ? null : 'pass')}>✓ Pass</button>{' '}
          <button className={cur?.result === 'fail' ? 'no on' : 'no'} onClick={() => mark(cur?.result === 'fail' ? null : 'fail')}>✗ Fail</button>{' '}
          <input placeholder="note" defaultValue={cur?.note ?? ''} key={i} onBlur={(e) => cur && mark(cur.result, e.target.value)} />{' '}
          <span className="dim">Pass {pass} · Fail {fail} · Not yet {guide.steps.length - pass - fail}</span>
        </span>
      </div>
      <div className="nv">
        <button onClick={() => go(i - 1)} disabled={i === 0}>◀ Back</button>
        <button onClick={() => go(i + 1)} disabled={i === guide.steps.length - 1}>Next ▶</button>
        <span className="dots">{guide.steps.map((_, n) => <span key={n} onClick={() => go(n)} aria-current={n === i ? 'step' : undefined} className={n === i ? 'on' : rows[n + 1]?.result === 'pass' ? 'pf' : rows[n + 1]?.result === 'fail' ? 'ff' : ''} />)}</span>
        <button data-guide="show-here" onClick={() => onShow(i)} style={{ marginLeft: 'auto' }}>✦ Show me from here</button>
        <button onClick={onClose}>Close (Esc)</button>
      </div>
    </aside>
  );
}
