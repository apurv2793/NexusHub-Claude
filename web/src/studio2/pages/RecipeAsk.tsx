import { useState } from 'react';
import { recipesApi, type Asked } from '../api/recipes';

// Area 4 (owner, 30 Nov: "keep local"): a local model changes the recipe on the canvas (kept or undone by the owner), and
// says whether a decision's rule is clear. No cloud AI is asked here.
type Props = { change: Asked | null; busy: boolean; err: string; onAsk: (say: string, done: () => void) => void; onStop: () => void; onKeep: () => void; onUndo: () => void; onErr: (e: string) => void };
export function AskBar({ change, busy, err, onAsk, onStop, onKeep, onUndo, onErr }: Props) {
  const [open, setOpen] = useState(false), [say, setSay] = useState('');
  const go = () => { if (!say.trim()) return onErr('Say the change first, in plain words.'); onAsk(say, () => setSay('')); };
  const shown = open || busy || !!change;
  return <div style={{ position: 'absolute', left: 12, bottom: 10, zIndex: 4, maxWidth: 'min(460px, calc(100% - 160px))', fontSize: 12 }}>
    {!shown ? <span className="tbtn" data-guide="tb-ask" style={{ background: '#06141c' }} onClick={() => { onErr(''); setOpen(true); }}>✦ Ask for a change (local)</span>
      : <div role="group" aria-label="Ask for a change" style={{ background: '#06141c', border: '1px solid #ff9a5a', boxShadow: '0 8px 30px #000', padding: '8px 10px' }}>
        {change ? <>
          <b style={{ color: '#ff9a5a' }}>✦ {change.by} (local) changed:</b>
          <div style={{ maxHeight: 150, overflow: 'auto', overflowWrap: 'anywhere', margin: '4px 0' }}>{change.lines.map((l) => <div key={l}>{l}</div>)}</div>
          <span className="tbtn p" data-guide="ask-keep" onClick={() => { onErr(''); setOpen(false); onKeep(); }}>✓ Keep</span>{' '}<span className="tbtn" data-guide="ask-undo" onClick={() => { onErr(''); setOpen(true); onUndo(); }}>↶ Undo</span> <span className="dim">Not saved until Save draft.</span>
        </> : <>
          <b style={{ color: '#ff9a5a' }}>✦ Ask for a change (local)</b>
          <textarea className="inp" rows={2} aria-label="The change you want" disabled={busy} style={{ width: '100%', boxSizing: 'border-box', color: 'var(--tx)', font: 'inherit', margin: '4px 0', resize: 'vertical' }} placeholder="e.g. add a fact-check after Draft" value={say} onChange={(e) => setSay(e.target.value)} />
          {busy ? <><span className="dim">⧗ a local model is working on it (a minute or more)…</span> <span className="tbtn" onClick={onStop}>■ Stop</span></>
            : <><span className="tbtn p" data-guide="ask-go" onClick={go}>Ask</span>{' '}<span className="tbtn" onClick={() => { onErr(''); setOpen(false); }}>Close</span> <span className="dim">It sees the stages and arrows, not the stage prompts.</span></>}
        </>}
        {err && <div className="warn" role="alert">⚠ {err}</div>}
      </div>}
  </div>;
}

/** "Is this rule clear?": one local answer, for the owner to know. It changes nothing and blocks nothing. */
export function RuleCheck({ rule, gets }: { rule: string; gets: string }) {
  const [st, setSt] = useState<{ busy?: boolean; text?: string; ok?: boolean }>({});
  const go = async () => {
    setSt({ busy: true });
    try { const r = await recipesApi.checkRule(rule, gets); setSt({ ok: r.clear, text: r.clear ? `${r.by} (local) says it is clear` : `${r.by} (local): not clear. ${r.why}` }); } catch (e) { setSt({ text: e instanceof Error ? e.message : String(e) }); }
  };
  return <div style={{ fontSize: 11, marginTop: 3 }}><span className="tbtn" data-guide="rule-check" style={{ fontSize: 11 }} onClick={st.busy ? undefined : () => void go()}>{st.busy ? '⧗ a local model is reading it…' : '✦ Is it clear? (local)'}</span>{st.text && <span className={st.ok ? 'y' : 'w'}> {st.ok ? '✓' : '⚠'} {st.text}</span>}</div>;
}
