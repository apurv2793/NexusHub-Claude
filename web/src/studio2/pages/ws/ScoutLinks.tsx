import { useState } from 'react';
import { req } from '@/lib/api';
import { linksIn } from '../../../../../shared/scout.ts';

// Toolbelt scouts step 2 (design §4): in a scouting chat, each link an answer gives can go to the Toolbelt Inbox, through
// the same "Read it" checklist as one you add yourself. Nothing joins by itself.
export function ScoutLinks({ text }: { text: string | null }) {
  const links = linksIn(text);
  const [st, setSt] = useState<Record<string, string>>({});
  if (!links.length) return null;
  const add = async (l: string) => {
    setSt((o) => ({ ...o, [l]: '⧗ reading it…' }));
    try { await req('/api/v1/toolbelt/inbox', { method: 'POST', body: JSON.stringify({ from: l }) }); setSt((o) => ({ ...o, [l]: '✓ in the Toolbelt Inbox' })); }
    catch (e) { setSt((o) => ({ ...o, [l]: `⚠ ${e instanceof Error ? e.message : String(e)}` })); }
  };
  return <div data-guide="ch-scout-links" style={{ fontSize: 12, marginTop: 6, borderTop: '1px dashed var(--ln)', paddingTop: 4 }}>
    <b style={{ color: 'var(--cy)' }}>Links in this answer</b> <span className="dim">· ＋ To Inbox reads its page and fills the checklist; you still approve</span>
    {links.map((l) => <div key={l} style={{ display: 'flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap' }}><span style={{ overflowWrap: 'anywhere' }}>{l}</span>
      {st[l] && !st[l].startsWith('⚠') ? <span className={st[l].startsWith('✓') ? 'ok' : 'dim'}>{st[l]}</span>
        : <><button style={{ cursor: 'pointer', border: 0, padding: '0 4px', background: 'none', color: 'var(--cy)', font: 'inherit' }} onClick={() => void add(l)}>＋ To Inbox</button>{st[l] && <span className="warn">{st[l]}</span>}</>}</div>)}
  </div>;
}
