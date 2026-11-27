import { useCallback, useEffect, useState } from 'react';
import { SKIP_WORDS } from '../../../../shared/archive.ts';
import { archiveApi, useOpenArchived, type ArchiveItem, type ArchiveOfferView } from '../api/archive';

// Phase 7b (PJ-4): old runs. The offer comes at most weekly and packs only after Confirm; archived runs stay listed
// (Show archived in a project's history; Settings → Trash & backups) and open back on click.
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const size = (n: number) => (n < 1024 ? `${n} B` : n < 1_048_576 ? `${Math.round(n / 1024)} KB` : `${(n / 1_048_576).toFixed(1)} MB`);
const day = (s: string) => new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** The offer. On a project page it shows only when due (weekly); in Settings `always` shows it any time. */
export function ArchiveOffer({ always, onChanged }: { always?: boolean; onChanged?: () => void }) {
  const [o, setO] = useState<ArchiveOfferView | null>(null);
  const [sure, setSure] = useState(false);
  const [note, setNote] = useState('');
  const load = useCallback(() => archiveApi.offer().then(setO, (e) => setNote(`The archive offer could not be read: ${msg(e)}`)), []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  if (!o) return note ? <div className="warn">{note}</div> : null;
  if (!o.ready.length || (!always && !o.due)) return always ? <div className="dim" style={{ marginBottom: 8 }}>{note || `No runs to archive: none untouched for ${o.days} days (Your defaults).`}{skippedText(o)}</div> : note ? <div className="dim" style={{ marginBottom: 8 }}>{note}</div> : null;
  const n = o.ready.length, runs = `${n} run${n === 1 ? '' : 's'}`;
  const pack = async () => {
    try {
      const r = await archiveApi.pack(o.ready.map((x) => x.chatId)), b = r.archived.reduce((t, x) => t + x.bytesBefore, 0), a = r.archived.reduce((t, x) => t + x.bytesAfter, 0);
      setNote(`Archived ${r.archived.length} run${r.archived.length === 1 ? '' : 's'}: ${size(b)} → ${size(a)} (measured).${r.refused.length ? ` ${r.refused.length} kept out: ${r.refused.map((x) => x.error).join('; ')}` : ''}`);
    } catch (e) { setNote(msg(e)); }
    setSure(false); await load(); onChanged?.();
  };
  return <div className="cardx" data-guide="archive-offer" style={{ marginBottom: 8, borderColor: '#7fa9b2' }}>
    <b>🗄 {runs} not used for {o.days} days</b> can be archived: each is packed into one small file, stays listed in history and opens back on click. Nothing is deleted.{skippedText(o)}
    {sure ? <div style={{ marginTop: 6 }}>Pack these {runs}? <span className="dim">{o.ready.slice(0, 8).map((x) => `${x.title} (${x.project})`).join(' · ')}{n > 8 ? ` · and ${n - 8} more` : ''}</span><br />
      <span className="tbtn p" onClick={() => void pack()}>✓ Confirm</span> <span className="tbtn" onClick={() => setSure(false)}>Cancel</span></div>
      : <div style={{ marginTop: 6 }}><span className="tbtn p" onClick={() => setSure(true)}>Archive {runs}…</span> <span className="tbtn" onClick={() => void archiveApi.later().then(load, (e) => setNote(msg(e)))}>Not now (ask in a week)</span></div>}
    {note && <div className="dim" style={{ marginTop: 6 }}>{note}</div>}
  </div>;
}
const skippedText = (o: ArchiveOfferView) => {
  const parts = (Object.keys(o.skipped) as Array<keyof typeof o.skipped>).filter((k) => o.skipped[k]).map((k) => `${o.skipped[k]} ${SKIP_WORDS[k]}`);
  return parts.length ? <span className="dim"> Kept out: {parts.join(' · ')}.</span> : null;
};

/** Settings → Trash & backups: the offer and every archived run. */
export function ArchivePanel() {
  const [d, setD] = useState<{ items: ArchiveItem[]; bytesBefore: number; bytesAfter: number } | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => archiveApi.list().then(setD, (e) => setErr(msg(e))), []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  const open = useOpenArchived(setErr);
  return <div data-guide="archive" style={{ marginTop: 14 }}>
    <h3 style={{ margin: '0 0 8px' }}>🗄 Archived runs</h3>
    <ArchiveOffer always onChanged={load} />
    {err && <div className="warn">⚠ {err}</div>}
    {d && (d.items.length ? <>
      <div className="dim" style={{ marginBottom: 6 }}>{d.items.length} run{d.items.length === 1 ? '' : 's'} in data/archive · {size(d.bytesBefore)} → {size(d.bytesAfter)} on file (measured) · archives are never deleted by themselves</div>
      {[...d.items].reverse().map((x) => <div key={x.chatId} className="fr" style={{ gridTemplateColumns: '1fr auto', padding: '5px 0', borderBottom: '1px solid var(--ln)' }}>
        <div><b>{x.title}</b> <span className="dim" style={{ fontSize: 11 }}>· {x.project} · {x.rows.length} question{x.rows.length === 1 ? '' : 's'} · last used {day(x.updatedAt)} · archived {day(x.archivedAt)} · {size(x.bytesBefore)} → {size(x.bytesAfter)}</span></div>
        <span className="tbtn" onClick={() => void open(x.chatId)}>Open</span></div>)}
    </> : <div className="dim">Nothing archived yet.</div>)}
  </div>;
}
