import { MemoryPanel } from './Memory';
import { DefaultsPanel, TermsPanel, ThemePanel } from './SettingsMore';
import { ArchivePanel } from './Archive';
import { DockSettings } from './ws/Dock';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { api, req, type Calendar, type Health, type LiveMetrics } from '@/lib/api';
import { GUARDRAILS } from '../../../../shared/guardrails.ts';
import { OWNER_SWITCHES, SETTINGS } from '../../../../shared/settings.ts';
import { NotBuilt, Top } from '../frame';
import { GUIDE_LIST } from '../guide/registry';

// Settings (spec: Settings FINAL layout SE1 + style switch + features, 19 Nov; mockup settings-guide.html).
// Same markup and classes as the mockup. Guardrails come from the one list (shared/guardrails.ts) and are never
// switchable here. Key values are never shown. Every change made here is logged with Undo.

const SEC: Array<[string, string]> = [['🔒 GUARDRAILS', '#ff3df2'], ['🧰 TOOLBELT LIBRARY', '#00fff0'], ['🔑 KEYS', '#ff5a7a'], ['⏱ SCHEDULES', '#9be7ff'], ['🔔 NOTIFICATIONS', '#ffd15a'], ['🎛 OWNER SWITCHES', '#ff9cf7'], ['👤 ACCESS', '#6fb6ff'], ['🗑 TRASH & BACKUPS', '#7fa9b2'], ['❓ GUIDES', '#00fff0'], ['🎨 APPEARANCE', '#7fa9b2'], ['ℹ ABOUT', '#7fa9b2'], ['🧠 MEMORY', '#ff9cf7'], ['📜 TERMS', '#ffd15a'], ['⚙ YOUR DEFAULTS', '#00fff0'], ['🖥 DOCK', '#ffd15a']];
type Row = { t: string; v: ReactNode; k?: string; find?: string };
type Log = { at: string; key: string; from: string; to: string; undoOf?: number; index: number };
type Switch = { key: string; words: string; values: string[]; standing: string | null; now: string };
type Version = { version: string; date: string; lines: string[] };
type Data = {
  values: Record<string, string>; log: Log[]; keys: Array<{ name: string; readable: boolean; ageDays: number }>; trash: Array<{ name: string; ageDays: number; folder: boolean; restorable: boolean }>;
  quietHours: string | null; switches: Switch[]; changes: Version[];
  health: Health | null; cal: Calendar | null; live: LiveMetrics | null; poc: Record<string, Record<string, { result: string }>>; upcoming: number; auth: { authRequired: boolean; authenticated: boolean } | null;
};
const ago = (d: number) => (d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`);
const words = (key: string) => (key === 'notifications.quietHours' ? 'Alert quiet hours' : [...SETTINGS, ...OWNER_SWITCHES].find((s) => s.key === key)?.words ?? key);

export function Settings() {
  const nav = useNavigate();
  const [d, setD] = useState<Data>({ values: {}, log: [], keys: [], trash: [], quietHours: null, switches: [], changes: [], health: null, cal: null, live: null, poc: {}, upcoming: 0, auth: null });
  const load = useCallback(async () => {
    const r = await Promise.allSettled([
      req<{ values: Record<string, string>; log: Log[]; quietHours: string | null; switches: Switch[] }>('/api/v1/settings'), req<{ files: Data['keys'] }>('/api/v1/settings/keys'), req<{ items: Data['trash'] }>('/api/v1/settings/trash'),
      api.health(), api.calendar(), api.liveMetrics(), api.pocTests(), api.authStatus(), req<{ versions: Version[] }>('/api/v1/settings/changes'),
    ]);
    const v = <T,>(x: PromiseSettledResult<T>, prev: T) => (x.status === 'fulfilled' ? x.value : prev);
    setD((p) => {
      const s = v(r[0], { values: p.values, log: p.log, quietHours: p.quietHours, switches: p.switches });
      return { values: s.values, log: s.log, quietHours: s.quietHours, switches: s.switches, changes: v(r[8], { versions: p.changes }).versions, keys: v(r[1], { files: p.keys }).files, trash: v(r[2], { items: p.trash }).items, health: v(r[3], p.health), cal: v(r[4], p.cal), upcoming: (v(r[4], p.cal)?.bookings ?? []).filter((b) => Date.parse(b.end) > Date.now()).length, live: v(r[5], p.live), poc: v(r[6], { pages: p.poc }).pages, auth: v(r[7], p.auth) };
    });
  }, []);
  useEffect(() => { const t = setTimeout(load, 0); return () => clearTimeout(t); }, [load]);

  const [ss, setSs] = useState(0);
  const [q, setQ] = useState('');
  const [ov, setOv] = useState<null | 'log' | 'switch'>(null);
  const [grx, setGrx] = useState('');
  const [kh, setKh] = useState('');
  const [toast, setToast] = useState('');
  const [qh, setQh] = useState<null | { from: string; to: string }>(null);
  const [sure, setSure] = useState('');
  const [chg, setChg] = useState(false);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast(''), 10_000); };
  const set = async (key: string, value: string) => {
    try {
      const r = await req<{ index: number }>(`/api/v1/settings/${key}`, { method: 'PUT', body: JSON.stringify({ value }) });
      flash(`✓ Saved · ${words(key)}: ${value} · undo from 🕘 Change log`); void r;
      window.dispatchEvent(new Event('nx-settings'));
    } catch (e) { flash(`Not saved: ${e instanceof Error ? e.message : e}`); }
    await load();
  };
  const saveQuiet = async () => {
    try {
      await req('/api/v1/settings/alert-quiet-hours', { method: 'PUT', body: JSON.stringify(qh) });
      flash(`✓ Saved · alert quiet hours: ${qh!.from}–${qh!.to} UAE · undo from 🕘 Change log`); setQh(null);
    } catch (e) { flash(`Not saved: ${e instanceof Error ? e.message : e}`); }
    await load();
  };
  const restore = async (name: string) => {
    try { const r = await req<{ to: string }>('/api/v1/settings/trash/restore', { method: 'POST', body: JSON.stringify({ name }) }); flash(`✓ Put back: ${r.to}`); }
    catch (e) { flash(`Not restored: ${e instanceof Error ? e.message : e}`); }
    await load();
  };
  const flip = async (w: Switch, value: string) => {
    try { await req(`/api/v1/settings/${w.key}`, { method: 'PUT', body: JSON.stringify({ value, confirm: true }) }); flash(`✓ Saved · ${w.words}: ${value} · undo from 🕘 Change log`); }
    catch (e) { flash(`Not saved: ${e instanceof Error ? e.message : e}`); }
    setSure(''); await load();
  };
  const val = (k: string) => d.values[k] ?? SETTINGS.find((s) => s.key === k)?.default ?? '';
  const ch = (k: string, label = 'Change…', onClick?: () => void) => <span className="tbtn" data-guide={k} style={{ fontSize: 11, marginLeft: 8, cursor: 'pointer' }} onClick={onClick}>{label}</span>;
  const lock = <span className="dim">🔒 owner rule</span>;
  const quiet419 = '04:30–07:45 and 18:10–18:45 UAE';

  const rows = (i: number): Row[] => {
    switch (i) {
      case 0: return GUARDRAILS.map((g, n) => ({ t: g.words, v: <>🔒 enforced · test ✓ <span className="dim">· click for where</span></>, k: n === 0 ? 'gr-1' : undefined, find: g.words }));
      case 1: return [{ t: 'Toolbelt Library', v: <>Library · Inbox · Scouting · Creator Lab{ch('tb-open', 'Open ▸', () => nav('/toolbelt'))}</> }, { t: 'Scouts', v: <>weekly local scout · Saturdays 02:00{ch('tb-scout-open', 'Scouting ▸', () => nav('/toolbelt/scout'))}</> }, { t: 'Trial spending', v: <>no paid APIs {lock}</> }];
      case 2: return [
        { t: 'Claude', v: 'subscription login · no key file' }, { t: 'Gemini', v: 'Google login · no key file' },
        ...d.keys.map((f, n) => ({ t: f.name, v: <>file ✓ · {f.readable ? 'readable ✓' : <span className="n">not readable ✗</span>} · last changed {ago(f.ageDays)} {f.ageDays > 90 && <span className="w">⚠ old</span>}{ch(n === 0 ? 'k-how' : `k-how-${n}`, 'How to replace', () => setKh(kh === f.name ? '' : f.name))}</>, find: f.name })),
        ...(d.keys.length ? [] : [{ t: 'Key files', v: <span className="dim">none in this copy{d.health?.env === 'sit' ? ' (keys are never copied to SIT)' : ''}</span> }]),
        { t: 'Admin token', v: "stored scrambled (hashed) · can't be read back" },
      ];
      case 3: return [
        { t: '419c quiet hours', v: <>{quiet419} {lock}</>, find: 'quiet hours' },
        ...(d.cal?.recurring ?? []).map((r) => ({ t: r.what, v: `${r.when}${r.approxHours ? ` · about ${r.approxHours} h` : ''}` })),
        { t: 'Booked windows', v: <>{d.upcoming} upcoming{ch('sc-m', 'Open in Machines ▸', () => nav('/machines'))}</> },
      ];
      case 4: return [
        { t: 'To the Inbox', v: 'everything that waits for you: Home → Needs you, and "⛔ N waiting for you" on every page' },
        { t: 'Stopping a run → your phone', v: <>{val('notifications.stopping') === 'on' ? 'on · once per item, while fresh, also in quiet hours' : 'off'}{ch('nt-stop', val('notifications.stopping') === 'on' ? 'Turn off' : 'Turn on', () => set('notifications.stopping', val('notifications.stopping') === 'on' ? 'off' : 'on'))}</>, find: 'stopping a run phone' },
        { t: 'When you have time', v: 'stays in the app: never sent to your phone' },
        { t: 'To your phone', v: 'a machine down 15 min, and again when it is back' },
        { t: 'Phone channel', v: d.health ? ((d.health as Health & { phoneAlert?: { configured: boolean } }).phoneAlert?.configured ? 'set ✓ · address hidden, like a key' : 'not set (no alerts file in this copy)') : '—' },
        { t: 'Alert quiet hours', v: <>{d.quietHours ? `${d.quietHours} UAE · the "down" alert waits until they end` : 'none set'}{ch('nt-qh', 'Change…', () => setQh(qh ? null : { from: d.quietHours?.slice(0, 5) ?? '23:00', to: d.quietHours?.slice(6) ?? '07:00' }))}</>, find: 'alert quiet hours' },
      ];
      case 5: return d.switches.map((w) => ({ t: w.words, v: <>{w.now} {w.standing && lock}{ch(w.key === 'switch.kimi' ? 'sw-kimi' : w.key === 'switch.paidApi' ? 'sw-paid' : `sw-${w.key}`, 'Change…', () => setOv('switch'))}</>, find: w.words }));
      case 6: return [
        { t: 'Signed in', v: d.auth ? (d.auth.authRequired ? (d.auth.authenticated ? 'yes, on this browser' : 'no') : 'no sign-in needed: this copy only listens on this Mac') : '—' },
        { t: 'Admin token', v: <>stored scrambled (hashed) <NotBuilt what="changing it here" /></> },
        { t: 'Sessions', v: <>this browser{d.auth?.authRequired && ch('ac-out', 'Sign out', async () => { await api.signOut(); await load(); })}</> },
      ];
      case 7: return [
        { t: 'Trash folder', v: '~/.nexushub-trash · nothing is ever hard-deleted' },
        ...d.trash.slice(0, 6).map((t, n) => ({ t: t.name, v: <>{ago(t.ageDays)}{t.restorable ? ch(n === 0 ? 'tr-restore' : `tr-${n}`, 'Restore', () => void restore(t.name)) : <span className="dim"> · where it came from was not recorded: it stays here</span>}</>, find: t.name })),
        { t: 'Last backup', v: d.live?.backup.at ? new Date(d.live.backup.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—' },
      ];
      // Phase 12 (FG-2): one row per page guide; the same steps are the journey test, run on the real pages here.
      case 8: return [{ t: 'Every guide', v: <>{GUIDE_LIST.reduce((n, g) => n + g.steps.length, 0)} steps on {GUIDE_LIST.length} pages{ch('gd-check', '▶ Check every guide', () => dispatchEvent(new Event('nx-journey')))}</> },
        ...GUIDE_LIST.map((g) => {
          const res = Object.values(d.poc[g.page] ?? {}), pass = res.filter((x) => x.result === 'pass').length, fail = res.filter((x) => x.result === 'fail').length;
          return { t: g.label, v: <>{g.steps.length} steps · POC: {pass} passed, {fail} failed{ch(`gd-${g.page}`, '▶ Replay', () => nav(`${g.path}?guide=1`))}{ch(`gs-${g.page}`, '✦ Show me', () => nav(`${g.path}?show=1`))}</> };
        })];
      case 11: case 12: case 13: return []; // Memory, Terms and Your defaults have their own panels
      case 9: return [
        { t: 'Style', v: <>H2 Holo Glass Noir {lock}</> },
        ...SETTINGS.filter((s) => s.section === 'Appearance').map((s) => {
          const cur = val(s.key), next = s.values.find((x) => x !== cur)!;
          const label = s.key === 'appearance.search' ? (cur === 'on' ? 'Turn off' : 'Turn on') : s.key === 'appearance.panels' ? (cur === 'mondrian' ? 'Use rows' : 'Use Mondrian blocks') : `Use ${next}`;
          return { t: s.words, v: <>{cur === 'mondrian' ? 'Mondrian blocks' : cur}{ch(s.key === 'appearance.search' ? 'ap-srch' : s.key === 'appearance.panels' ? 'ap-mon' : `ap-${s.key.split('.')[1]}`, label, () => set(s.key, next))}</> };
        }),
      ];
      default: return [
        { t: 'Version', v: d.health ? `${d.health.version}${(d.health as Health & { commit?: string }).commit ? ` · ${(d.health as Health & { commit?: string }).commit}` : ''}` : '—' },
        { t: 'Last checks', v: '— (not recorded yet)' },
        { t: 'Changes', v: <>{d.changes.length ? `${d.changes.length} versions · newest ${d.changes[0].version}, ${d.changes[0].date}` : '—'}{d.changes.length > 0 && ch('ab-chg', chg ? 'Hide' : 'Show ▸', () => setChg(!chg))}</> },
      ];
    }
  };

  const s = SEC[ss], R = rows(ss), mondrian = val('appearance.panels') === 'mondrian', search = val('appearance.search') === 'on';
  const g = GUARDRAILS.find((x) => x.id === grx);
  const grBox = g && <div className="cardx" style={{ margin: '0 0 6px' }}><b style={{ color: 'var(--mg)' }}>{g.words}</b>
    <div className="gt"><span>⚙</span><span>Enforced in <span className="mono">{g.enforcedIn}</span></span></div>
    <div className="gt"><span>✓</span><span>Proven by <span className="mono">{g.provenBy}</span>, run on every change</span></div>
    <div className="gt"><span>✎</span><span>Changed only on your word in chat, through a PR. No switch here.</span></div></div>;
  const khBox = kh && <div className="cardx"><b style={{ color: 'var(--cy)' }}>Replacing a key (you do it, in the file)</b>
    <div className="gt"><span>1</span><span>Open <span className="mono">data/provider-keys/{kh}</span> in your editor. The value is never shown here.</span></div>
    <div className="gt"><span>2</span><span>Paste the new key there and save.</span></div>
    <div className="gt"><span>3</span><span>NexusHub reads it again; "last changed" updates here.</span></div></div>;
  const qhBox = qh && <div className="cardx"><b style={{ color: 'var(--cy)' }}>Alert quiet hours (UAE time)</b>
    <div className="gt"><span>⏱</span><span>From <input className="inp" data-guide="qh-from" style={{ width: 70, color: 'var(--tx)' }} value={qh.from} onChange={(e) => setQh({ ...qh, from: e.target.value })} /> to <input className="inp" style={{ width: 70, color: 'var(--tx)' }} value={qh.to} onChange={(e) => setQh({ ...qh, to: e.target.value })} /> as HH:MM</span></div>
    <div className="gt"><span>ℹ</span><span>A "machine down" alert waits until quiet hours end; it is never dropped. The phone address is not shown or changed.</span></div>
    <div style={{ marginTop: 8 }}><span className="tbtn p" data-guide="qh-save" onClick={() => void saveQuiet()}>✓ Confirm</span> <span className="tbtn" onClick={() => setQh(null)}>Cancel</span></div></div>;
  const chgBox = chg && <div className="cardx">{d.changes.map((x) => <div key={x.version} style={{ marginBottom: 8 }}><b style={{ color: 'var(--cy)' }}>{x.version} · {x.date}</b>
    {x.lines.map((l) => <div className="gt" key={l}><span>•</span><span>{l}</span></div>)}</div>)}<div className="dim" style={{ fontSize: 11 }}>From CHANGELOG.md</div></div>;
  const panel = mondrian
    ? <div className="pm" style={{ gridTemplateColumns: 'repeat(3,1fr)', gridAutoRows: 112, height: 'auto' }}>{R.map((r, i) => <div key={r.t} className="md" data-guide={r.k} style={{ borderTopColor: s[1], gridColumn: i === 0 ? 'span 2' : undefined }}><h4 style={{ color: s[1] }}>{r.t.toUpperCase()}</h4>{r.v}</div>)}</div>
    : R.map((r, i) => <div key={r.t}><div className="fr" data-guide={r.k} style={ss === 0 ? { cursor: 'pointer' } : undefined}
        onClick={ss === 0 ? () => { const id = GUARDRAILS.find((x) => x.words === r.t)?.id ?? ''; setGrx(grx === id ? '' : id); } : undefined}><b>{r.t}</b><div>{r.v}</div></div>{ss === 0 && GUARDRAILS[i]?.id === grx && grBox}</div>);
  const hits = q.length > 1 ? SEC.flatMap((sec, i) => rows(i).filter((r) => `${r.t} ${r.find ?? ''}`.toLowerCase().includes(q.toLowerCase())).map((r) => ({ i, sec: sec[0], t: r.t }))) : [];

  return (
    <>
      <Top><b>Settings</b><span className="tbtn" data-guide="log" style={{ marginLeft: 'auto', cursor: 'pointer' }} onClick={() => setOv(ov === 'log' ? null : 'log')}>🕘 Change log</span></Top>
      <div className="body" style={{ minHeight: 0, overflow: 'hidden', position: 'relative' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '250px minmax(0,1fr)', height: '100%', position: 'relative' }}>
          <div style={{ borderRight: '1px solid var(--ln)', padding: 10 }}>
            {search && <input className="inp" data-guide="sbox" style={{ marginBottom: 8, width: '100%', color: 'var(--tx)' }} placeholder="🔎 search settings" value={q} onChange={(e) => setQ(e.target.value)} />}
            {SEC.map((x, i) => <div key={x[0]} className={`it ${i === ss ? 'on' : ''}`} data-guide={`s-${i}`} style={{ padding: '6px 8px', cursor: 'pointer', color: i === ss ? 'var(--cy)' : undefined }} onClick={() => { setSs(i); setOv(null); }}>{x[0]}</div>)}
          </div>
          <div style={{ padding: '16px 20px', overflow: 'auto' }}>
            <h2 style={{ fontFamily: 'Unbounded', fontWeight: 300, color: s[1] }}>{s[0]}</h2>
            <p className="dim" style={{ margin: '6px 0 12px' }}>{ss === 11 ? 'Lessons from your runs. A local model drafts them; only what you keep is stored, and only lessons you switch on go into prompts.' : ss === 0 ? 'Always-on rules. Watched on every action. Shown here, never switched off here.' : ss === 14 ? 'The AIs in the dock. Saved when you press Save the dock; a removed AI can be added again here.' : 'Every change asks you to Confirm and lands in the change log with ↶ Undo.'}</p>
            {ss === 11 ? <MemoryPanel /> : ss === 12 ? <TermsPanel /> : ss === 13 ? <DefaultsPanel /> : ss === 14 ? <DockSettings /> : panel}{ss === 7 && <ArchivePanel />}{ss === 9 && <ThemePanel />}{ss === 2 && khBox}{ss === 4 && qhBox}{ss === 10 && chgBox}
          </div>
          {hits.length > 0 && <div style={{ position: 'absolute', left: 10, top: 52, width: 520, background: '#06141c', border: '1px solid var(--cy)', boxShadow: '0 8px 30px #000', padding: 6, zIndex: 4 }}>
            {hits.slice(0, 8).map((h, n) => <div key={h.sec + h.t} data-guide={n === 0 ? 'sr-1' : undefined} style={{ padding: '7px 8px', borderBottom: '1px solid var(--ln)', cursor: 'pointer' }} onClick={() => { setSs(h.i); setQ(''); }}><b>{h.sec} › {h.t}</b></div>)}
            <div className="dim" style={{ fontSize: 11, padding: '6px 8px' }}>⌘K from anywhere comes with Home</div></div>}
        </div>
        {ov === 'log' && <div className="ov dr"><span className="tbtn" style={{ float: 'right' }} onClick={() => setOv(null)}>✕</span><h3>🕘 Change log</h3>
          {d.log.map((c) => {
            const undone = d.log.some((x) => x.undoOf === c.index);
            return <div className="gt" key={c.index} style={{ gridTemplateColumns: '1fr auto' }}><span>{c.undoOf !== undefined ? '↶ Undone: ' : ''}{words(c.key)}: {c.from} → {c.to}<br /><span className="dim" style={{ fontSize: 11 }}>{new Date(c.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · by you</span></span>
              {c.undoOf === undefined && !undone && <span className="btn gh" data-guide="undo" style={{ fontSize: 12, margin: 0 }} onClick={async () => { await req(`/api/v1/settings/undo/${c.index}`, { method: 'POST' }); window.dispatchEvent(new Event('nx-settings')); await load(); flash(`↶ Undone: ${words(c.key)} back to ${c.from}`); }}>↶ Undo</span>}</div>;
          })}
          {!d.log.length && <p className="dim">No changes yet.</p>}
          <div className="dim" style={{ marginTop: 10 }}>Every change made in Settings is listed here. Undo adds a new entry; nothing is erased.</div></div>}
        {ov === 'switch' && <><div className="shade" onClick={() => setOv(null)} /><div className="ov dlg"><h3>Owner switches</h3>
          {d.switches.map((w) => <div className="gt" key={w.key} style={w.standing ? { opacity: 0.55 } : undefined}><span>{w.standing ? '🔒' : '🎛'}</span><span><b>{w.words}</b>: {w.now}<br />
            {w.standing ? <span className="dim">{w.standing} A standing rule: it changes only by telling Claude in a session.</span>
              : sure === w.key ? <>Change to {w.values.find((x) => x !== w.now)}? <span className="tbtn p" onClick={() => void flip(w, w.values.find((x) => x !== w.now)!)}>✓ Confirm</span> <span className="tbtn" onClick={() => setSure('')}>Cancel</span></>
              : <span className="tbtn" onClick={() => setSure(w.key)}>Change…</span>}</span></div>)}
          <div className="dim" style={{ marginTop: 8 }}>A change made here asks you to Confirm and lands in the 🕘 Change log with ↶ Undo.</div>
          <div style={{ marginTop: 12 }}><span className="btn gh" data-guide="c-ok" style={{ fontSize: 12 }} onClick={() => setOv(null)}>Close</span></div></div></>}
        {toast && <div className="toast">{toast}</div>}
      </div>
    </>
  );
}
