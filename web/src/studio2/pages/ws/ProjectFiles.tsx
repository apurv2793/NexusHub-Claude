import { useCallback, useEffect, useRef, useState } from 'react';
import { staysInside } from '../../../../../shared/runPlan.ts';
import { pf, refuse, type Listing, type Picked } from '../../api/projectFiles';
import { ATTACH_MAX, attachSize, FILES_MAX, STARTING, SUMMARY_MAX, type AttachedFile, type FileRow } from '../../../../../shared/projectFiles.ts';
import type { Passed } from '../../../../../shared/projectPlan.ts';

// Project extras step 1 (owner-approved design 30 Nov, §2, 3, 4, 8): the project's files. Read, attach, add, save: nothing
// here changes or deletes a file. It shows in the chat's 📁 pane, on the project home and under New chat's question.
const say = (e: unknown) => (e instanceof Error ? e.message : String(e));
const size = (b: number) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : b >= 1000 ? `${Math.round(b / 1000)} KB` : `${b} B`);
const num = (n: number) => n.toLocaleString('en-GB');
const lnk = { cursor: 'pointer', border: 0, padding: '0 4px', background: 'none', color: 'var(--cy)', font: 'inherit' } as const;

/** Drop files here, or pick them. */
export function FileDrop({ onFiles, label, busy }: { onFiles: (f: File[]) => void; label: string; busy?: boolean }) {
  const pick = useRef<HTMLInputElement>(null);
  return <div data-guide="pf-add" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (!busy) onFiles([...e.dataTransfer.files]); }} style={{ border: '1px dashed rgba(0,255,240,.4)', padding: '6px 10px', margin: '6px 0' }}>
    <button style={lnk} disabled={busy} onClick={() => pick.current?.click()}>{label}</button> <span className="dim">or drop files here · copies only · {FILES_MAX} files, 10 MB each</span>
    <input ref={pick} type="file" multiple hidden aria-label="Files to add" onChange={(e) => { onFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
  </div>;
}

export function ProjectFiles({ project, onAttach, picked = [], stamp = 0 }: { project: { id: string; name: string; product: string | null; staysInside?: boolean }; onAttach?: (x: Picked) => void; picked?: Picked[]; /** Changes when something was saved to the folder: the list is read again. */ stamp?: number }) {
  const [top, setTop] = useState<Listing | null>(null);
  const [dirs, setDirs] = useState<Record<string, FileRow[]>>({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState<{ path: string; text: string } | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [folder, setFolder] = useState<string | null>(null);
  const [make, setMake] = useState<string | null>(null);
  const id = project.id;
  const load = useCallback(async () => {
    try {
      const t = await pf.list(id), has = t.rows.filter((r) => r.name === STARTING && r.dir);
      const first = await Promise.all(has.map(async (r) => [r.path, (await pf.list(id, r.path)).rows] as const));
      setTop(t); setDirs((o) => ({ ...o, ...Object.fromEntries(first) })); setErr('');
    } catch (e) { setErr(say(e)); }
  }, [id]);
  useEffect(() => { const t = setTimeout(load, 0); return () => clearTimeout(t); }, [load, stamp]);
  const doing = async (what: string, fn: () => Promise<unknown>) => { setBusy(what); setErr(''); try { await fn(); await load(); } catch (e) { setErr(say(e)); } finally { setBusy(''); } };
  const add = (files: File[]) => void (async () => {
    setBusy('add'); const bad: string[] = [];
    for (const f of files) { const no = refuse(f); if (no) { bad.push(no); continue; } try { await pf.add(id, f); } catch (e) { bad.push(say(e)); } }
    await load(); setErr(bad.join(' ')); setBusy('');
  })();
  const toggle = async (r: FileRow) => { setErr(''); if (dirs[r.path]) return setDirs((o) => { const x = { ...o }; delete x[r.path]; return x; }); try { const { rows } = await pf.list(id, r.path); setDirs((o) => ({ ...o, [r.path]: rows })); } catch (e) { setErr(say(e)); } };
  const readIt = async (r: FileRow) => { setErr(''); if (open?.path === r.path) return setOpen(null); try { setOpen({ path: r.path, text: (await pf.text(id, r.path)).text }); } catch (e) { setErr(say(e)); } };
  const attach = async (r: FileRow) => { setErr(''); try { const { text } = await pf.text(id, r.path); onAttach?.({ path: r.path, whole: text, text }); } catch (e) { setErr(say(e)); } };
  const setIt = (mk: boolean) => void (async () => {
    setErr('');
    try {
      const c = await pf.check(folder ?? top?.folder ?? '', mk);
      if (!c.folder) { setMake(c.make); return setErr(c.make ? '' : c.problem ?? ''); }
      await pf.setFolder(id, c.folder); setFolder(null); setMake(null); await load();
    } catch (e) { setErr(say(e)); }
  })();
  const summary = (r: FileRow) => {
    const s = r.summary;
    if (!s) return null;
    const val = draft[r.path] ?? s.text, done = () => setDraft((o) => { const x = { ...o }; delete x[r.path]; return x; });
    if (s.state === 'none' || s.state === 'binned') return <div className="dim" style={{ marginLeft: 22 }}>{s.state === 'binned' ? 'Summary binned · AIs get only its name.' : 'No summary: AIs get only its name.'} <button style={lnk} disabled={!!busy} onClick={() => void doing(`s:${r.path}`, () => pf.draft(id, r.name))}>{busy === `s:${r.path}` ? '⧗ a local model is reading it…' : '✦ Draft a summary (local)'}</button></div>;
    if (s.state === 'kept' && draft[r.path] === undefined) return <div style={{ marginLeft: 22 }}><span className="ok">✓</span> {s.text} <span className="dim">· every thread gets this</span> <button style={lnk} onClick={() => setDraft((o) => ({ ...o, [r.path]: s.text }))}>✎ Edit</button><button style={lnk} onClick={() => void doing('bin', () => pf.decide(id, { name: r.name, act: 'bin' }))}>Bin</button></div>;
    return <div style={{ marginLeft: 22, border: '1px solid var(--am)', padding: '4px 8px', margin: '3px 0 5px 22px' }}>
      <div className="warn">{s.state === 'changed' ? 'The file changed: this summary is not sent until you check it.' : s.state === 'draft' ? `Draft by ${s.by}${s.read ? ` (read the ${s.read})` : ''}: no AI gets it until you keep it.` : 'Editing the kept summary.'}</div>
      <textarea className="in" rows={2} maxLength={SUMMARY_MAX} value={val} aria-label={`Summary of ${r.name}`} onChange={(e) => setDraft((o) => ({ ...o, [r.path]: e.target.value }))} style={{ width: '100%', boxSizing: 'border-box', background: 'transparent', color: 'var(--tx)', font: 'inherit', margin: '4px 0' }} />
      <button style={lnk} data-guide="pf-keep" disabled={!!busy || !val.trim()} onClick={() => void doing('keep', async () => { await pf.decide(id, { name: r.name, act: 'keep', text: val, sha: s.sha }); done(); })}>✓ Keep</button>
      {s.state === 'changed' && <button style={lnk} disabled={!!busy} onClick={() => void doing(`s:${r.path}`, async () => { await pf.draft(id, r.name); done(); })}>{busy === `s:${r.path}` ? '⧗ reading it…' : '✦ Draft again'}</button>}
      {s.state === 'kept' ? <button style={lnk} onClick={done}>Cancel</button> : <button style={lnk} disabled={!!busy} onClick={() => void doing('bin', async () => { await pf.decide(id, { name: r.name, act: 'bin' }); done(); })}>Bin</button>}
    </div>;
  };
  const line = (r: FileRow, deep: number) => (
    <div key={r.path} style={{ paddingLeft: deep * 14 }}>
      {r.dir ? <><button style={lnk} disabled={!!r.locked} aria-expanded={!!dirs[r.path]} onClick={() => void toggle(r)}>{dirs[r.path] ? '▾' : '▸'} {r.name}</button>
        {dirs[r.path] && (dirs[r.path].length ? dirs[r.path].map((x) => line(x, deep + 1)) : <div className="dim" style={{ paddingLeft: 14 }}>empty</div>)}</>
        : <><div style={{ display: 'flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap' }}><span title={r.locked ?? undefined} className={r.locked ? 'dim' : undefined} style={{ overflowWrap: 'anywhere' }}>{r.locked ? '🔒' : '·'} {r.name}</span><span className="dim">{r.locked ?? `${size(r.bytes)}${r.readable ? '' : ' · name and size only'}`}</span>
          {r.readable && <><button style={lnk} data-guide="pf-read" onClick={() => void readIt(r)}>{open?.path === r.path ? 'Close' : 'Read'}</button>
            {onAttach && (picked.some((p) => p.path === r.path) ? <span className="ok">📎 attached</span> : <button style={lnk} data-guide="pf-attach" onClick={() => void attach(r)}>📎 Attach</button>)}</>}</div>
          {open?.path === r.path && <pre className="pv" style={{ maxHeight: 260, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', margin: '4px 0' }}>{open.text.length > 100_000 ? `${open.text.slice(0, 100_000)}\n\n… only the first 100,000 of ${num(open.text.length)} characters are shown here.` : open.text || '(empty)'}</pre>}
          {summary(r)}</>}
    </div>
  );
  return <div data-guide="pf-files" style={{ fontSize: 12, lineHeight: 1.6, minWidth: 0 }} onClick={(e) => e.stopPropagation()}>
    {err && <div className="warn" role="alert">⚠ {err}</div>}
    {!top ? !err && <span className="dim">Reading the folder…</span> : <>
      <div><b style={{ color: 'var(--cy)' }}>Folder:</b> <span style={{ overflowWrap: 'anywhere' }}>{top.folder || '—'}</span> {!top.problem && folder === null && <button style={lnk} onClick={() => setFolder(top.folder)}>✎ Change</button>}</div>
      {top.problem && <div className="warn">Its files are off: {top.problem} Chats work as before.</div>}
      {(top.problem || folder !== null) && <div style={{ display: 'flex', gap: 6, margin: '4px 0', flexWrap: 'wrap' }}><input className="inp" aria-label="Project folder" value={folder ?? top.folder} onFocus={() => setFolder((f) => f ?? top.folder)} onChange={(e) => { setFolder(e.target.value); setMake(null); }} style={{ flex: 1, minWidth: 180, color: 'var(--tx)', font: 'inherit' }} />
        <button disabled={!(folder ?? top.folder).trim()} onClick={() => setIt(false)}>Set the folder</button>{!top.problem && <button onClick={() => { setFolder(null); setMake(null); }}>Cancel</button>}
        {(make ?? (folder === null && top.make)) && <span>There is no such folder yet. <button onClick={() => setIt(true)}>Make {make ?? top.make}</button></span>}</div>}
      {!top.problem && <>
        <FileDrop onFiles={add} busy={!!busy} label={busy === 'add' ? '⧗ copying…' : '＋ Add files'} />
        <div className="dim">File names and kept summaries go to every thread's AIs{staysInside(project) ? ' (local only: this project stays inside NexusHub)' : ', cloud ones too'}. A file's text goes only when you attach it.</div>
        <ShortNote l={top.list} />
        {top.rows.map((r) => line(r, 0))}
        {!top.rows.length && <div className="dim">The folder is empty. Files you add are copied to “{STARTING}”.</div>}
      </>}
    </>}
  </div>;
}

/** The attached files of the next question: the exact text that goes, to whom, and how much room is left. */
export function AttachTray({ files, onChange, ais, cloud }: { files: Picked[]; onChange: (x: Picked[]) => void; ais: string[]; cloud: string[] }) {
  const areas = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const [note, setNote] = useState('');
  if (!files.length) return null;
  const used = attachSize(files), over = used - ATTACH_MAX;
  const set = (path: string, text: string) => { setNote(''); onChange(files.map((f) => (f.path === path ? { ...f, text } : f))); };
  return <div data-guide="pf-tray" style={{ border: `1px solid ${over > 0 ? '#ff9cf7' : 'var(--cy)'}`, padding: '6px 10px', fontSize: 12, maxHeight: 300, overflow: 'auto', minWidth: 0 }}>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><b style={{ color: 'var(--cy)' }}>📎 Goes with your question</b><span className={over > 0 ? 'warn' : 'dim'}>{num(used)} of {num(ATTACH_MAX)} characters</span></div>
    <div>To: {ais.join(', ') || '—'}{cloud.length > 0 && <span className="warn"> · ☁ the text leaves this Mac, to {cloud.join(', ')}</span>}</div>
    {over > 0 && <div className="warn" role="alert">Too long by {num(over)} characters. Take a file out, or select the part you want and click “Only the selected part”. Nothing is cut by itself.</div>}
    {note && <div className="warn" role="alert">{note}</div>}
    {files.map((f) => <div key={f.path} style={{ marginTop: 4 }}>
      <span style={{ overflowWrap: 'anywhere' }}>{f.path}</span> <span className="dim">{num(f.text.length)} characters{f.text.length < f.whole.length ? ` of ${num(f.whole.length)} (part)` : ''}</span>
      <button style={lnk} onClick={() => { const t = areas.current[f.path], s = t ? t.value.slice(t.selectionStart, t.selectionEnd) : ''; if (s.trim()) set(f.path, s); else setNote(`Select the part of ${f.path} you want first.`); }}>Only the selected part</button>
      {f.text.length < f.whole.length && <button style={lnk} onClick={() => set(f.path, f.whole)}>All of it</button>}
      <button style={{ ...lnk, color: '#ff9cf7' }} aria-label={`Take ${f.path} out`} onClick={() => { setNote(''); onChange(files.filter((x) => x.path !== f.path)); }}>✕ Take out</button>
      <textarea ref={(t) => { areas.current[f.path] = t; }} readOnly value={f.text} rows={4} aria-label={`Text of ${f.path} that goes`} className="pv" style={{ width: '100%', boxSizing: 'border-box', font: 'inherit', color: 'var(--tx)', background: 'rgba(0,0,0,.25)' }} />
    </div>)}
  </div>;
}
/** On a question that went with files or passed-on answers: which ones, and how much of each. */
export const AttachedNote = ({ files, passed }: { files?: AttachedFile[]; passed?: Passed[] }) => <>
  {passed?.length ? <div className="dim" style={{ fontSize: 11 }}>★ passed on: {passed.map((x) => `${x.label} from “${x.thread}” (${num(x.text.length)} characters)`).join(' · ')}</div> : null}
  {files?.length ? <div className="dim" style={{ fontSize: 11 }}>📎 {files.map((f) => `${f.path} (${f.part ? 'part, ' : ''}${num(f.text.length)} characters)`).join(' · ')}</div> : null}
</>;
/** A thread says when the list of files it gets did not fit. */
export function ListNote({ id }: { id: string }) {
  const [l, setL] = useState<Listing['list']>(null);
  useEffect(() => { let on = true; void pf.list(id).then((x) => on && setL(x.list), () => {}); return () => { on = false; }; }, [id]);
  return <ShortNote l={l} />;
}
function ShortNote({ l }: { l: Listing['list'] | undefined }) {
  if (!l || (!l.nameOnly && !l.left)) return null;
  return <div className="warn" style={{ fontSize: 12 }}>The list of files every thread gets is full (1,500 characters): {[l.nameOnly ? `${l.nameOnly} kept summar${l.nameOnly === 1 ? 'y is' : 'ies are'} left out, by name only` : '', l.left ? `${l.left} file${l.left === 1 ? ' is' : 's are'} left out` : ''].filter(Boolean).join(' · ')}.</div>;
}
