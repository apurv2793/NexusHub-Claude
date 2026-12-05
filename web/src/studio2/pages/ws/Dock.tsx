import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { dockCols, type ProviderCard } from '../../../../../shared/dock.ts';
import { dockApi, errText, type DockWin } from '../../api/blocks';
import { ws } from '../../api/workspace';
import { Term } from './Term';
import '../../mockup-css/chat-redesign.css';

// Chat redesign, window per chat (owner, 5 Dec): the dock shows this chat's own AI windows, one per AI, open until the
// chat is closed. NexusHub types; you press Enter. Auto layout: every window side by side when 2+ wait for you, one
// otherwise. Opens by itself when this chat needs an Enter, folds when nothing waits (📌 keeps it open). Other chats'
// windows are counted on the bar; the pop-out (⧉) shows every chat's windows. Size and pin are remembered here.
const H_KEY = 'nx-dock-h', PIN_KEY = 'nx-dock-pin';
const waits = (w: DockWin) => !!w.current?.typed;
const wkey = (w: DockWin) => `${w.chat}/${w.provider}`;

export function Dock({ chatId, chatTitles, foldedHere = false, standalone = false }: { chatId: string | null; chatTitles: Record<string, string>; foldedHere?: boolean; standalone?: boolean }) {
  const nav = useNavigate();
  const [cards, setCards] = useState<ProviderCard[]>([]);
  const [wins, setWins] = useState<DockWin[]>([]);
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

  const load = useCallback(async () => { try { const d = await dockApi.list(); setCards(d.providers); setWins(d.windows); setErr(''); } catch (e) { setErr(errText(e)); } setNow(Date.now()); }, []);
  useEffect(() => { const t = setTimeout(load, 0), i = setInterval(load, 1500); return () => { clearTimeout(t); clearInterval(i); }; }, [load]);

  const card = (id: string) => cards.find((c) => c.id === id);
  const title = (chat: string) => chatTitles[chat] ?? chat;
  const mine = useMemo(() => wins.filter((w) => standalone || w.chat === chatId), [wins, chatId, standalone]);
  const big = full && mine.some((w) => wkey(w) === full) ? full : null; // full size only for a window of this chat that is still open
  const here = mine.filter(waits);
  const others = new Set(wins.filter((w) => w.chat !== chatId).map((w) => w.chat)).size;
  // Auto open / fold: a change in what waits here resets a manual open or fold.
  const hereKey = here.map((w) => w.current!.id).join(',');
  const lastKey = useRef(hereKey);
  useEffect(() => { if (lastKey.current !== hereKey) { lastKey.current = hereKey; setManual(null); } }, [hereKey]);
  // The start screen and the builder keep it folded (spec part 5) unless you open it by hand; 📌 keeps it open elsewhere.
  const open = standalone || manual === 'open' || (manual !== 'folded' && !foldedHere && (pin || here.length > 0));

  // Which windows show: >6 = tabs (waiting first); auto = all when 2+ wait, else one.
  const cols = dockCols(mine.length), sorted = cols === 0 ? [...mine].sort((a, b) => Number(waits(b)) - Number(waits(a))) : mine;
  const mode = big ? 'full' : view === 'auto' ? (here.length >= 2 ? 'all' : 'one') : view;
  const one = big ?? (pick && mine.some((w) => wkey(w) === pick) ? pick : null) ?? (here[0] && wkey(here[0])) ?? (mine[0] && wkey(mine[0]));
  const shown = mode === 'all' && cols !== 0 ? sorted : sorted.filter((w) => wkey(w) === one);

  // Next Enter ↵ (1 of n): the cursor goes to the next window waiting for you (you still press Enter).
  const nextEnter = () => {
    if (!here.length) return;
    const w = here[nextAt % here.length];
    setNextAt((n) => n + 1);
    setPick(wkey(w));
    setFocusId(wkey(w));
    setManual('open');
  };
  const grab = (e: React.MouseEvent) => {
    const y0 = e.clientY, h0 = h;
    const move = (m: MouseEvent) => setH(Math.max(140, Math.min(window.innerHeight - 160, h0 + (y0 - m.clientY))));
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); setH((x) => { localStorage.setItem(H_KEY, String(x)); return x; }); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  const act = async (w: DockWin, what: string) => {
    const id = wkey(w);
    setMenu(null);
    try {
      if (what === 'full') setFull((f) => (f === id ? null : id));
      if (what === 'desk') { const d = await dockApi.desk(w.provider, w.chat); setNote({ id, text: `${d.folder}\nThis chat's files: ${d.files.join(', ') || '(none)'}\n\nIts in-file:\n${d.inMd || '(empty: no turn is out)'}` }); }
      // Copy last answer; where the browser blocks the clipboard, the answer is shown ready to copy by hand.
      if (what === 'copy') { const t = await dockApi.last(w.provider, w.chat); try { await navigator.clipboard.writeText(t.text); setNote({ id, text: 'Last answer copied.' }); } catch { setNote({ id, text: t.text, copy: true }); } }
      if (what === 'restart') { await dockApi.restart(w.provider, w.chat); setNote({ id, text: 'Restarted. It picks this chat up again from its own saved session (or the chat note).' }); }
      if (what === 'reopen') await dockApi.open(w.provider, w.chat);
      await load();
    } catch (e) { setNote({ id, text: errText(e) }); }
  };

  if (!cards.length && !err) return null;
  const maxH = Math.max(160, Math.round((typeof window === 'undefined' ? 900 : window.innerHeight) * 0.55)), dockH = Math.min(h, maxH); // never more than about half the window
  return (
    <div className={`cr q-dock${open ? '' : ' q-folded'}`} data-guide="dock" style={{ height: open ? (standalone ? '100%' : dockH) : 30 }}>
      <div className="q-dockbar">
        <b style={{ color: 'var(--cy)' }}>DOCK</b>
        <span className="q-dim">{standalone ? `${wins.length} window${wins.length === 1 ? '' : 's'} in ${new Set(wins.map((w) => w.chat)).size} chat${new Set(wins.map((w) => w.chat)).size === 1 ? '' : 's'}` : `${mine.length} window${mine.length === 1 ? '' : 's'} in this chat`} · {here.length ? <span className="q-am">{here.length} waiting for Enter</span> : 'nothing waits'}</span>
        {!standalone && others > 0 && <button data-guide="dock-others" title="Show every chat's windows in their own window" onClick={() => window.open('/dock', 'nexushub-dock', 'width=1280,height=760')}>{others} other chat{others === 1 ? ' has' : 's have'} open windows ⧉</button>}
        {open && <>
          <button className={view === 'auto' ? 'q-on' : ''} title="Auto: all windows when 2+ wait, one otherwise" onClick={() => setView('auto')}>Auto</button>
          <button className={view === 'all' ? 'q-on' : ''} title="All windows side by side" onClick={() => setView('all')}>▦</button>
          <button className={view === 'one' ? 'q-on' : ''} title="One window" onClick={() => setView('one')}>▭</button>
          <button className={here.length ? 'q-warn' : ''} disabled={!here.length} onClick={nextEnter}>Next Enter ↵{here.length ? ` (${(nextAt % here.length) + 1} of ${here.length})` : ''}</button>
        </>}
        {!standalone ? <div className="q-grip" onMouseDown={open ? grab : undefined} title={open ? 'Drag to resize' : ''}>{open ? '⋯' : ''}</div> : <div style={{ flex: 1 }} />}
        {!standalone && <button className={pin ? 'q-on' : ''} title="Keep the dock open" onClick={() => { const v = !pin; setPin(v); localStorage.setItem(PIN_KEY, v ? '1' : '0'); }}>📌</button>}
        {!standalone && <button title="Pop out to its own window" onClick={() => window.open('/dock', 'nexushub-dock', 'width=1280,height=760')}>⧉</button>}
        {!standalone && <button onClick={() => setManual(open ? 'folded' : 'open')}>{open ? '▾ Fold' : '▴ Open'}</button>}
      </div>
      {open && <div style={{ minHeight: 0, display: 'grid', gridTemplateRows: 'auto minmax(0,1fr)' }}>
        {(mode === 'one' || cols === 0) && !big && mine.length > 1 ? <div className="q-tabs">{sorted.map((w) => <button key={wkey(w)} className={wkey(w) === one ? 'q-on' : ''} style={{ borderTopColor: card(w.provider)?.color }} onClick={() => setPick(wkey(w))}>{waits(w) ? '● ' : ''}{card(w.provider)?.name ?? w.provider}{standalone ? ` · ${title(w.chat)}` : ''}</button>)}</div> : <div />}
        {err && <div className="q-err">{err}</div>}
        {!mine.length && <div className="q-dim" style={{ padding: 12 }}>{chatId ? 'No AI windows for this chat yet: each AI gets its own window with its first turn, and keeps it until you close the chat.' : 'No chat has open AI windows.'}</div>}
        <div className="q-panes" style={{ gridTemplateColumns: mode === 'all' ? `repeat(${cols >= 3 && shown.length > 4 ? 3 : Math.max(1, Math.min(shown.length, cols || 1))}, minmax(0,1fr))` : 'minmax(0,1fr)' }}>
          {shown.map((w) => {
            const id = wkey(w), c = card(w.provider), wt = waits(w), lf = w.lastFiled, filedFresh = !w.current && lf && now - Date.parse(lf.at) < 120_000;
            return (
              <div key={id} className={`q-pane${wt ? ' q-waits' : ''}${!w.current ? ' q-dimmed' : ''}`} style={{ ['--c' as string]: c?.color ?? '#5affc0' }} data-guide={`dock-${w.provider}`}>
                <div className="q-ph">
                  <b>{c?.name ?? w.provider}</b>
                  <span className="q-dim">{w.current ? (wt ? 'typed · press Enter' : 'waiting') : w.running ? 'running · free' : w.termId ? 'open' : 'closed: reopens with its next turn'}</span>
                  <span style={{ flex: 1 }} />
                  {!w.termId && <button onClick={() => void act(w, 'reopen')}>Reopen</button>}
                  <button aria-label={`${c?.name ?? w.provider} menu`} onClick={() => setMenu(menu === id ? null : id)}>⋯</button>
                  {menu === id && <div className="q-menu" style={{ right: 4, top: 26 }}>
                    <button onClick={() => void act(w, 'full')}>{big === id ? 'Back to the dock' : 'Open full size'}</button>
                    <button onClick={() => void act(w, 'desk')}>Show desk</button>
                    <button disabled={!lf} onClick={() => void act(w, 'copy')}>Copy last answer</button>
                    <button onClick={() => void act(w, 'restart')}>Restart keeping memory</button>
                  </div>}
                </div>
                <div className="q-mem">{standalone ? <span style={{ cursor: 'pointer' }} title="Open that chat" onClick={() => nav(`/chats/c/${w.chat}`)}>chat: <u>{title(w.chat)}</u></span> : 'this chat'}{w.queue.length ? ` · next: ${w.queue.map((q) => q.label).join(', ')}` : ''}</div>
                {w.current ? <div className="q-typed">turn: {w.current.label} · reads in.{w.chat}.md</div> : <div />}
                {w.termId ? <Term id={w.termId} height={Math.max(120, (standalone ? window.innerHeight - 140 : dockH) - (mode === 'all' && shown.length > 3 && cols === 3 ? dockH / 2 + 40 : 110))} focus={focusId === id} /> : <div className="q-dim" style={{ padding: 10 }}>Window closed. Its next turn reopens it and picks the chat up again.</div>}
                {filedFresh ? <div className="q-filed">✓ answer filed → {lf!.label}</div> : <div />}
                {note?.id === id && <div className="q-pop" style={{ right: 6, bottom: 30, width: 'min(520px, 90vw)', zIndex: 50 }}>{note.copy ? <><div className="q-dim" style={{ marginBottom: 4 }}>This browser blocks copying; the answer is selected below: press ⌘C.</div><textarea readOnly autoFocus onFocus={(e) => e.currentTarget.select()} style={{ width: '100%', height: 220 }} value={note.text} /></> : <pre style={{ whiteSpace: 'pre-wrap', margin: 0, maxHeight: 300, overflow: 'auto' }}>{note.text}</pre>}<button style={{ marginTop: 6 }} onClick={() => setNote(null)}>Close</button></div>}
              </div>
            );
          })}
        </div>
      </div>}
    </div>
  );
}

// Settings › Dock (owner-approved part 12, "modular"): the provider cards every recipe, who line and the dock read.
type Card = ProviderCard & { notes?: string };
const BLANK: Card = { id: '', name: '', color: '#9b8cff', bin: '', start: '{bin} -i "{line}"', settings: null };
export function DockSettings() {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [edit, setEdit] = useState<number | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { void dockApi.list().then((r) => setCards(r.providers), (e) => setMsg(errText(e))); }, []);
  if (!cards) return <div className="q-dim">{msg || 'Reading the dock…'}</div>;
  const put = (i: number, v: Partial<Card>) => setCards(cards.map((c, k) => (k === i ? { ...c, ...v } : c)));
  const save = async (list: Card[]) => { try { await dockApi.saveCards(list as never); setCards(list); setEdit(null); setMsg('✓ Saved. Recipes, the who line and the dock use the new list now.'); } catch (e) { setMsg(errText(e)); } };
  const f = (i: number, k: keyof Card, label: string, hint = '') => <label style={{ display: 'grid', gridTemplateColumns: '150px 1fr', gap: 6, marginBottom: 4 }}><span className="q-dim">{label}</span><input value={String(cards[i][k] ?? '')} placeholder={hint} onChange={(e) => put(i, { [k]: e.target.value || undefined } as Partial<Card>)} /></label>;
  return (
    <div className="cr" data-guide="dock-settings">
      <div className="q-dim" style={{ marginBottom: 8 }}>One card per AI. Each chat gets its own window per AI, open until the chat is closed. NexusHub types the start command (with {'{bin}'} and {'{line}'} filled in) once, then one line per turn, and never presses Enter. 1–4 windows show side by side, 5–6 in three columns, more as tabs.</div>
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
            {f(i, 'sessionStart', 'Session start', '{bin} --session-id {session} -i "{line}"')}{f(i, 'resume', 'Resume', '{bin} --resume {session} -i "{line}"')}
            {f(i, 'notes', 'Your checks', 'e.g. resume checked 6 Dec: works')}
            <button className="q-go" style={{ marginTop: 6 }} onClick={() => void save(cards)}>Save the dock</button>
          </div> : <div className="q-dim" style={{ fontSize: 12, marginTop: 4 }}>{c.start}{c.resume ? ' · resumes its own session' : ' · memory note when reopened'}{c.notes ? <div>✔ {c.notes}</div> : null}</div>}
        </div>)}
        <div className="q-card" style={{ cursor: 'pointer' }} onClick={() => { setCards([...cards, { ...BLANK }]); setEdit(cards.length); }}><b>＋ add AI</b><div className="q-dim">a new card; it joins the dock when saved</div></div>
      </div>
      {msg && <div className={msg.startsWith('✓') ? 'q-ok' : 'q-err'} style={{ marginTop: 8 }}>{msg}</div>}
    </div>
  );
}

/** ⧉ Pop out: the dock in its own window, with every chat's windows. */
export function DockWindow() {
  const [titles, setTitles] = useState<Record<string, string>>({});
  useEffect(() => { void ws.list().then((l) => setTitles(Object.fromEntries(l.chats.map((c) => [c.id, c.title]))), () => undefined); }, []);
  return <div style={{ gridRow: 'span 2', display: 'grid', minHeight: 0 }}><Dock chatId={null} chatTitles={titles} standalone /></div>;
}
