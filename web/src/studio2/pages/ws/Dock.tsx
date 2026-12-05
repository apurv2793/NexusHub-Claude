import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { dockCols } from '../../../../../shared/dock.ts';
import { dockApi, errText, type DockRow } from '../../api/blocks';
import { ws } from '../../api/workspace';
import { Term } from './Term';
import '../../mockup-css/chat-redesign.css';

// Chat redesign phase 4 (owner-approved parts 12–15, 5 Dec): the dock. One live terminal per AI, shared by every chat;
// the only place terminals appear. NexusHub types; you press Enter. Auto layout: every pane side by side when 2+ AIs
// wait for you in this chat, one pane otherwise. Opens by itself when this chat needs an Enter, folds when nothing
// waits (📌 keeps it open). Size and pin are remembered on this computer.
const H_KEY = 'nx-dock-h', PIN_KEY = 'nx-dock-pin';
const waits = (p: DockRow) => !!p.current && (p.phase === 'typed' || p.phase === 'quitting') && !!p.current.typed;

export function Dock({ chatId, chatTitles, foldedHere = false, standalone = false }: { chatId: string | null; chatTitles: Record<string, string>; foldedHere?: boolean; standalone?: boolean }) {
  const nav = useNavigate();
  const [rows, setRows] = useState<DockRow[]>([]);
  const [err, setErr] = useState('');
  const [view, setView] = useState<'auto' | 'all' | 'one'>('auto');
  const [pick, setPick] = useState<string | null>(null);
  const [full, setFull] = useState<string | null>(null);
  const [nextAt, setNextAt] = useState(0);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [h, setH] = useState(() => Number(localStorage.getItem(H_KEY)) || 300);
  const [pin, setPin] = useState(() => localStorage.getItem(PIN_KEY) === '1');
  const [manual, setManual] = useState<null | 'open' | 'folded'>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [note, setNote] = useState<{ id: string; text: string; copy?: boolean } | null>(null);
  const [now, setNow] = useState(0);

  const load = useCallback(async () => { try { setRows((await dockApi.list()).providers); setErr(''); } catch (e) { setErr(errText(e)); } setNow(Date.now()); }, []);
  useEffect(() => { const t = setTimeout(load, 0), i = setInterval(load, 1500); return () => { clearTimeout(t); clearInterval(i); }; }, [load]);

  const here = useMemo(() => rows.filter((p) => waits(p) && (standalone || p.current!.owner === chatId)), [rows, chatId, standalone]);
  const waitingAll = rows.filter(waits);
  // Auto open / fold: a change in what waits here resets a manual open or fold.
  const hereKey = here.map((p) => p.current!.id).join(',');
  const lastKey = useRef(hereKey);
  useEffect(() => { if (lastKey.current !== hereKey) { lastKey.current = hereKey; setManual(null); } }, [hereKey]);
  // The start screen and the builder keep it folded (spec part 5) unless you open it by hand; 📌 keeps it open elsewhere.
  const open = standalone || manual === 'open' || (manual !== 'folded' && !foldedHere && (pin || here.length > 0));

  // Which panes show: >6 providers = tabs (waiting first); auto = all when 2+ wait here, else one.
  const cols = dockCols(rows.length), sorted = cols === 0 ? [...rows].sort((a, b) => Number(waits(b)) - Number(waits(a))) : rows;
  const mode = full ? 'full' : view === 'auto' ? (here.length >= 2 ? 'all' : 'one') : view;
  const one = full ?? pick ?? here[0]?.id ?? rows.find((p) => p.loaded === chatId)?.id ?? waitingAll[0]?.id ?? rows[0]?.id;
  const shown = mode === 'all' && cols !== 0 ? sorted : sorted.filter((p) => p.id === one);

  // Next Enter ↵ (1 of n): the cursor goes to the next terminal waiting for you in this chat (you still press Enter).
  const nextEnter = () => {
    if (!here.length) return;
    const p = here[nextAt % here.length];
    setNextAt((n) => n + 1);
    setPick(p.id);
    setFocusId(p.id);
    setManual('open');
  };
  const grab = (e: React.MouseEvent) => {
    const y0 = e.clientY, h0 = h;
    const move = (m: MouseEvent) => setH(Math.max(140, Math.min(window.innerHeight - 160, h0 + (y0 - m.clientY))));
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); setH((x) => { localStorage.setItem(H_KEY, String(x)); return x; }); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  const act = async (id: string, what: string) => {
    setMenu(null);
    try {
      if (what === 'full') setFull((f) => (f === id ? null : id));
      if (what === 'desk') { const d = await dockApi.desk(id); setNote({ id, text: `${d.folder}\nFiles: ${d.files.join(', ') || '(none)'}\n\nin.md:\n${d.inMd || '(empty: no turn is out)'}` }); }
      // Copy last answer; where the browser blocks the clipboard, the answer is shown ready to copy by hand.
      if (what === 'copy') { const t = await dockApi.last(id); try { await navigator.clipboard.writeText(t.text); setNote({ id, text: 'Last answer copied.' }); } catch { setNote({ id, text: t.text, copy: true }); } }
      if (what === 'restart') { await dockApi.restart(id); setNote({ id, text: 'Restarted. Its memory comes back from the chat note and its own saved session.' }); }
      if (what === 'remove') {
        if (!window.confirm(`Remove ${rows.find((r) => r.id === id)?.name} from the dock? Chats will not be able to use it until you add it again in Settings › Dock.`)) return;
        await dockApi.saveCards(rows.filter((r) => r.id !== id).map(({ id: i, name, color, bin, start, launchOnly, settings, memory, sessionStart, resume, quit }) => ({ id: i, name, color, bin, start, launchOnly, settings, memory, sessionStart, resume, quit })));
      }
      await load();
    } catch (e) { setNote({ id, text: errText(e) }); }
  };
  const title = (owner: string) => chatTitles[owner] ?? owner;

  if (!rows.length && !err) return null;
  const maxH = Math.max(160, Math.round((typeof window === 'undefined' ? 900 : window.innerHeight) * 0.55)), dockH = Math.min(h, maxH); // never more than about half the window
  return (
    <div className={`cr q-dock${open ? '' : ' q-folded'}`} data-guide="dock" style={{ height: open ? (standalone ? '100%' : dockH) : 30 }}>
      <div className="q-dockbar">
        <b style={{ color: 'var(--cy)' }}>DOCK</b>
        <span className="q-dim">{rows.length} AI{rows.length === 1 ? '' : 's'} · {waitingAll.length ? <span className="q-am">{waitingAll.length} waiting for Enter{here.length ? ` (${here.length} here)` : ''}</span> : 'nothing waits'}{rows.some((r) => r.queue.length) ? ` · ${rows.reduce((n, r) => n + r.queue.length, 0)} in line` : ''}</span>
        {open && <>
          <button className={view === 'auto' ? 'q-on' : ''} title="Auto: all panes when 2+ wait here, one otherwise" onClick={() => setView('auto')}>Auto</button>
          <button className={view === 'all' ? 'q-on' : ''} title="All panes side by side" onClick={() => setView('all')}>▦</button>
          <button className={view === 'one' ? 'q-on' : ''} title="One pane" onClick={() => setView('one')}>▭</button>
          <button className={here.length ? 'q-warn' : ''} disabled={!here.length} onClick={nextEnter}>Next Enter ↵{here.length ? ` (${(nextAt % here.length) + 1} of ${here.length})` : ''}</button>
        </>}
        {!standalone ? <div className="q-grip" onMouseDown={open ? grab : undefined} title={open ? 'Drag to resize' : ''}>{open ? '⋯' : ''}</div> : <div style={{ flex: 1 }} />}
        {!standalone && <button className={pin ? 'q-on' : ''} title="Keep the dock open" onClick={() => { const v = !pin; setPin(v); localStorage.setItem(PIN_KEY, v ? '1' : '0'); }}>📌</button>}
        {!standalone && <button title="Pop out to its own window" onClick={() => window.open('/dock', 'nexushub-dock', 'width=1280,height=760')}>⧉</button>}
        {!standalone && <button onClick={() => setManual(open ? 'folded' : 'open')}>{open ? '▾ Fold' : '▴ Open'}</button>}
      </div>
      {open && <div style={{ minHeight: 0, display: 'grid', gridTemplateRows: 'auto minmax(0,1fr)' }}>
        {(mode === 'one' || cols === 0) && !full ? <div className="q-tabs">{sorted.map((p) => <button key={p.id} className={p.id === one ? 'q-on' : ''} style={{ borderTopColor: p.color }} onClick={() => setPick(p.id)}>{waits(p) ? '● ' : ''}{p.name}</button>)}</div> : <div />}
        {err && <div className="q-err">{err}</div>}
        <div className="q-panes" style={{ gridTemplateColumns: mode === 'all' ? `repeat(${cols >= 3 && shown.length > 4 ? 3 : Math.max(1, Math.min(shown.length, cols || 1))}, minmax(0,1fr))` : '1fr' }}>
          {shown.map((p) => {
            const w = waits(p), lf = p.lastFiled, filedFresh = !p.current && lf && now - Date.parse(lf.at) < 120_000;
            return (
              <div key={p.id} className={`q-pane${w ? ' q-waits' : ''}${!p.current ? ' q-dimmed' : ''}`} style={{ ['--c' as string]: p.color }} data-guide={`dock-${p.id}`}>
                <div className="q-ph">
                  <b>{p.name}</b>
                  <span className="q-dim">{p.current ? (w ? (p.phase === 'quitting' ? 'quit typed · press Enter' : 'typed · press Enter') : p.says ?? 'waiting') : p.running ? 'running · free' : p.termId ? 'free' : 'not opened'}</span>
                  <span style={{ flex: 1 }} />
                  {!p.termId && <button onClick={() => void dockApi.open(p.id).then(load)}>Open</button>}
                  <button aria-label={`${p.name} menu`} onClick={() => setMenu(menu === p.id ? null : p.id)}>⋯</button>
                  {menu === p.id && <div className="q-menu" style={{ right: 4, top: 26 }}>
                    <button onClick={() => void act(p.id, 'full')}>{full === p.id ? 'Back to the dock' : 'Open full size'}</button>
                    <button onClick={() => void act(p.id, 'desk')}>Show desk</button>
                    <button disabled={!lf} onClick={() => void act(p.id, 'copy')}>Copy last answer</button>
                    <button onClick={() => void act(p.id, 'restart')}>Restart keeping memory</button>
                    <button className="q-bad" onClick={() => void act(p.id, 'remove')}>Remove from the dock…</button>
                  </div>}
                </div>
                <div className="q-mem">🧠 memory: {p.loaded ? title(p.loaded) : '—'} · {p.memory ?? 'note'}{p.queue.length ? ` · ⏳ next: ${p.queue.map((q) => title(q.owner)).join(', ')}` : ''}</div>
                {p.current ? <div className="q-typed" title="Open that chat" onClick={() => nav(`/chats/c/${p.current!.owner}`)}>typed for: <u>{title(p.current.owner)}</u> · {p.current.label} · reads in.md{p.says && !w ? ` · ${p.says}` : ''}</div> : <div />}
                {p.termId ? <Term id={p.termId} height={Math.max(120, (standalone ? window.innerHeight - 140 : dockH) - (mode === 'all' && shown.length > 3 && cols === 3 ? dockH / 2 + 40 : 110))} focus={focusId === p.id} /> : <div className="q-dim" style={{ padding: 10 }}>No terminal yet: it opens with the first turn (or press Open).</div>}
                {filedFresh ? <div className="q-filed">✓ answer filed → {title(lf!.owner)} · {lf!.label} · desk cleared</div> : <div />}
                {note?.id === p.id && <div className="q-pop" style={{ right: 6, bottom: 30, width: 'min(520px, 90vw)', zIndex: 50 }}>{note.copy ? <><div className="q-dim" style={{ marginBottom: 4 }}>This browser blocks copying; the answer is selected below: press ⌘C.</div><textarea readOnly autoFocus onFocus={(e) => e.currentTarget.select()} style={{ width: '100%', height: 220 }} value={note.text} /></> : <pre style={{ whiteSpace: 'pre-wrap', margin: 0, maxHeight: 300, overflow: 'auto' }}>{note.text}</pre>}<button style={{ marginTop: 6 }} onClick={() => setNote(null)}>Close</button></div>}
              </div>
            );
          })}
        </div>
      </div>}
    </div>
  );
}

// Settings › Dock (owner-approved part 12, "modular"): the provider cards every recipe, who line and the dock read.
type Card = DockRow extends infer R ? Omit<R & { notes?: string }, 'termId' | 'running' | 'loaded' | 'phase' | 'says' | 'current' | 'queue' | 'lastFiled'> : never;
const BLANK: Card = { id: '', name: '', color: '#9b8cff', bin: '', start: '{bin} -i "{line}"', settings: null, memory: 'note' };
export function DockSettings() {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [edit, setEdit] = useState<number | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { void dockApi.list().then((r) => setCards(r.providers.map(({ termId: _a, running: _b, loaded: _c, phase: _d, says: _e, current: _f, queue: _g, lastFiled: _h, ...c }) => c)), (e) => setMsg(errText(e))); }, []);
  if (!cards) return <div className="q-dim">{msg || 'Reading the dock…'}</div>;
  const put = (i: number, v: Partial<Card>) => setCards(cards.map((c, k) => (k === i ? { ...c, ...v } : c)));
  const save = async (list: Card[]) => { try { await dockApi.saveCards(list as never); setCards(list); setEdit(null); setMsg('✓ Saved. Recipes, the who line and the dock use the new list now.'); } catch (e) { setMsg(errText(e)); } };
  const f = (i: number, k: keyof Card, label: string, hint = '') => <label style={{ display: 'grid', gridTemplateColumns: '150px 1fr', gap: 6, marginBottom: 4 }}><span className="q-dim">{label}</span><input value={String(cards[i][k] ?? '')} placeholder={hint} onChange={(e) => put(i, { [k]: e.target.value || undefined } as Partial<Card>)} /></label>;
  return (
    <div className="cr" data-guide="dock-settings">
      <div className="q-dim" style={{ marginBottom: 8 }}>One card per AI. NexusHub types the start command (with {'{bin}'} and {'{line}'} filled in) and never presses Enter. 1–4 AIs show side by side, 5–6 in three columns, more as tabs.</div>
      <div className="q-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))' }}>
        {cards.map((c, i) => <div key={i} className="q-card q-acard" style={{ ['--c' as string]: c.color }}>
          <div className="q-row"><span className="q-who">{c.name || '(new AI)'}</span><span className="q-dim">{c.id}</span><span style={{ flex: 1 }} />
            <button onClick={() => setEdit(edit === i ? null : i)}>{edit === i ? 'Done' : 'Edit'}</button>
            <button className="q-bad" onClick={() => { if (window.confirm(`Remove ${c.name || 'this card'} from the dock?`)) void save(cards.filter((_, k) => k !== i)); }}>Remove</button></div>
          {edit === i ? <div style={{ marginTop: 6 }}>
            {f(i, 'id', 'Id', 'lowercase, e.g. gemini-cli')}{f(i, 'name', 'Name')}{f(i, 'color', 'Colour', '#rrggbb')}{f(i, 'bin', 'Program', 'e.g. gemini')}
            {f(i, 'start', 'Start command', '{bin} -i "{line}"')}
            <label style={{ display: 'grid', gridTemplateColumns: '150px 1fr', gap: 6, marginBottom: 4 }}><span className="q-dim">Takes no prompt at start</span><input type="checkbox" checked={!!c.launchOnly} onChange={(e) => put(i, { launchOnly: e.target.checked || undefined })} /></label>
            <label style={{ display: 'grid', gridTemplateColumns: '150px 1fr', gap: 6, marginBottom: 4 }}><span className="q-dim">Desk write limit</span><select value={c.settings ?? ''} onChange={(e) => put(i, { settings: (e.target.value || null) as Card['settings'] })}><option value="">instruction only</option><option value="qwen">Qwen settings file</option><option value="claude">Claude settings file</option></select></label>
            <label style={{ display: 'grid', gridTemplateColumns: '150px 1fr', gap: 6, marginBottom: 4 }}><span className="q-dim">Memory</span><select value={c.memory ?? 'note'} onChange={(e) => put(i, { memory: e.target.value as Card['memory'] })}><option value="note">memory note</option><option value="resume">its own session</option><option value="both">both</option></select></label>
            {f(i, 'sessionStart', 'Session start', '{bin} --session-id {session} -i "{line}"')}{f(i, 'resume', 'Resume', '{bin} --resume {session} -i "{line}"')}{f(i, 'quit', 'Quit command', '/exit')}
            {f(i, 'notes', 'Your checks', 'e.g. resume checked 6 Dec: works')}
            <button className="q-go" style={{ marginTop: 6 }} onClick={() => void save(cards)}>Save the dock</button>
          </div> : <div className="q-dim" style={{ fontSize: 12, marginTop: 4 }}>{c.start} · memory: {c.memory ?? 'note'}{c.quit ? ` · quits with ${c.quit}` : ' · quit by hand'}{c.notes ? <div>✔ {c.notes}</div> : null}</div>}
        </div>)}
        <div className="q-card" style={{ cursor: 'pointer' }} onClick={() => { setCards([...cards, { ...BLANK }]); setEdit(cards.length); }}><b>＋ add AI</b><div className="q-dim">a new card; it joins the dock when saved</div></div>
      </div>
      {msg && <div className={msg.startsWith('✓') ? 'q-ok' : 'q-err'} style={{ marginTop: 8 }}>{msg}</div>}
    </div>
  );
}

/** ⧉ Pop out: the dock in its own window (every chat's waiting terminals count as "here"). */
export function DockWindow() {
  const [titles, setTitles] = useState<Record<string, string>>({});
  useEffect(() => { void ws.list().then((l) => setTitles(Object.fromEntries(l.chats.map((c) => [c.id, c.title]))), () => undefined); }, []);
  return <div style={{ gridRow: 'span 2', display: 'grid', minHeight: 0 }}><Dock chatId={null} chatTitles={titles} standalone /></div>;
}
