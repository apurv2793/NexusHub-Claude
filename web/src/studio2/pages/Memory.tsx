import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import type { Draft } from '../../../../shared/memory.ts';
import { memoryApi, type LessonView } from '../api/memory';

// Phase 7a (ST-2 A, PJ-5 C): Settings → Memory. Drafts wait for Keep / Edit / Bin; the Library holds kept lessons with
// their "add to prompts" switch and ⚑ flags; Check again lists lessons whose model changed (out of prompts until
// re-approved). Lessons live in plain files: data/memory/models/<model>.md and data/memory/templates/<recipe>.md.
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const day = (s: string) => new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function MemoryPanel() {
  const nav = useNavigate();
  const [d, setD] = useState<{ drafts: Draft[]; lessons: LessonView[] } | null>(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<'drafts' | 'library' | 'check'>('drafts');
  const [who, setWho] = useState('');
  const [edit, setEdit] = useState<Record<string, string>>({});
  const load = useCallback(() => memoryApi.list().then((r) => { setD(r); setErr(''); }, (e) => setErr(`Memory could not be read: ${msg(e)}`)), []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  const act = (p: Promise<unknown>) => p.then(load, (e) => setErr(msg(e)));
  if (!d) return <div className="dim">{err || 'Reading lessons…'}</div>;
  const kept = d.lessons.filter((l) => !l.state.check), check = d.lessons.filter((l) => l.state.check);
  const whos = [...new Set(kept.map((l) => l.about.label))], shown = kept.filter((l) => !who || l.about.label === who);
  const src = (s: string) => <a style={{ cursor: 'pointer' }} title="Open the chat it came from" onClick={() => nav(`/chats/c/${s.split('/')[0]}`)}>{s.split('/')[1] ?? s}</a>;
  const t = (k: typeof tab, label: string) => <span className={`tbtn mch ${tab === k ? 'on' : ''}`} data-guide={`mem-${k}`} onClick={() => setTab(k)}>{label}</span>;
  return <div data-guide="memory">
    <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>{t('drafts', `Drafts (${d.drafts.length})`)}{t('library', `Library (${kept.length})`)}{t('check', `Check again (${check.length})`)}</div>
    {err && <div className="n" style={{ marginBottom: 8 }}>{err}</div>}
    {tab === 'drafts' && (d.drafts.length ? d.drafts.map((x) => <div className="cardx" key={x.id} style={{ marginBottom: 8 }}>
      <div className="dim" style={{ fontSize: 11 }}>{x.about.kind === 'model' ? 'model' : 'recipe'} {x.about.label} · from {src(x.src)} · drafted by {x.by} (local) {day(x.at)}</div>
      <input className="inp" aria-label="Lesson text" style={{ width: '100%', color: 'var(--tx)', margin: '4px 0' }} value={edit[x.id] ?? x.text} onChange={(e) => setEdit({ ...edit, [x.id]: e.target.value })} />
      <span className="tbtn p" onClick={() => act(memoryApi.keep(x.id, edit[x.id]))}>✓ Keep{edit[x.id] && edit[x.id] !== x.text ? ' (edited)' : ''}</span>{' '}
      <span className="tbtn" onClick={() => act(memoryApi.bin(x.id))}>Bin</span></div>)
      : <div className="dim">No drafts waiting. After you rate a question in a chat, "✦ Draft lessons" asks a local model for 0–3 lines; they wait here for you.</div>)}
    {tab === 'library' && <>
      {whos.length > 1 && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}><span className={`tbtn mch ${who ? '' : 'on'}`} onClick={() => setWho('')}>All</span>{whos.map((w) => <span key={w} className={`tbtn mch ${who === w ? 'on' : ''}`} onClick={() => setWho(w)}>{w}</span>)}</div>}
      {shown.length ? shown.map((l) => <div className="fr" key={l.id} style={{ gridTemplateColumns: '1fr auto', padding: '6px 0', borderBottom: '1px solid var(--ln)' }}>
        <div><b>{l.text}</b>{l.flag && <span className="w" title={l.flag}> ⚑ not helping? {l.flag}</span>}<br /><span className="dim" style={{ fontSize: 11 }}>{l.about.kind === 'model' ? 'model' : 'recipe'} {l.about.label} · kept {day(l.at)} · from {src(l.src)}{l.state.use ? ' · in prompts now' : l.on ? " · switched on, but the model's version can't be read now, so not in prompts" : ''}</span></div>
        <div style={{ whiteSpace: 'nowrap' }}><label style={{ cursor: 'pointer', marginRight: 8 }}><input type="checkbox" checked={l.on} onChange={() => act(memoryApi.set(l.id, { on: !l.on }))} /> add to prompts</label>
          <span className="tbtn" title="A copy goes to the Trash" onClick={() => act(memoryApi.remove(l.id))}>Remove</span></div></div>)
        : <div className="dim">No lessons kept yet.</div>}
      <div className="dim" style={{ fontSize: 11, marginTop: 8 }}>A lesson goes into a prompt only when "add to prompts" is on. New lessons start {'off'} or on as set in Your defaults. Files: data/memory/models and data/memory/templates.</div></>}
    {tab === 'check' && (check.length ? check.map((l) => <div className="cardx" key={l.id} style={{ marginBottom: 8 }}><b>{l.text}</b><br />
      <span className="w" style={{ fontSize: 12 }}>{l.about.label}: {l.state.check} · out of prompts</span><br />
      <span className="tbtn p" onClick={() => act(memoryApi.reapprove(l.id))}>Re-approve</span>{' '}<span className="tbtn" onClick={() => act(memoryApi.remove(l.id))}>Remove</span></div>)
      : <div className="dim">Nothing to check: every lesson is on the model version it was kept on.</div>)}
  </div>;
}
