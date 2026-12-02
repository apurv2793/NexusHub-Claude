import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { req } from '@/lib/api';
import type { Aside, RunLog, Wish } from '../../../../shared/scout.ts';
import { WISH_LEN, WISH_MAX } from '../../../../shared/scout.ts';

// Toolbelt scouts step 1 (owner-approved design 2 Dec 2026, §2, §3, §6): the top of the Scouting tab. The weekly local
// scout, your wishlist, and the finds kept aside. Nothing here downloads, installs or runs an add-on.
type Scout = { seats: string[]; chat: { id: string; at: string; skipped?: boolean } | null; wishlist: Wish[]; needs: Array<{ kind: string; label: string }>; lastRunAt: string | null; nextRunAt: string; running: boolean; runs: RunLog[]; aside: Aside[] };
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const lnk = { cursor: 'pointer', border: 0, padding: '0 4px', background: 'none', color: 'var(--cy)', font: 'inherit' } as const;
const H = ({ t, d }: { t: string; d?: string }) => <div style={{ color: 'var(--cy)', fontSize: 12, letterSpacing: '.1em', margin: '14px 0 4px' }}>{t}{d && <span className="dim" style={{ letterSpacing: 0 }}> · {d}</span>}</div>;
const SEATS: Array<[string, string]> = [['cloud:claude', 'Claude'], ['cloud:alibaba', 'Qwen (you press Enter)'], ['cloud:gemini', 'Antigravity (you press Enter)']];
const readOf = (v: number | string) => (typeof v === 'number' ? `${v}` : <span className="warn">{v}</span>);

export function ScoutTop({ onInbox }: { onInbox: () => void }) {
  const nav = useNavigate();
  const [deep, setDeep] = useState('');
  const [s, setS] = useState<Scout | null>(null), [err, setErr] = useState(''), [wish, setWish] = useState(''), [open, setOpen] = useState(false), [busy, setBusy] = useState('');
  const load = useCallback(async () => { try { setS(await req<Scout>('/api/v1/toolbelt/scout')); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } }, []);
  useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);
  // While a run is on, look again every 5 s; the run can take minutes (the local model ranks in batches).
  useEffect(() => { if (!s?.running) return; const t = setInterval(() => void load().then(onInbox), 5000); return () => clearInterval(t); }, [s?.running, load, onInbox]);
  const act = async (key: string, path: string, method: string, body?: unknown) => {
    setBusy(key); setErr('');
    try { await req(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) }); return true; } catch (e) { setErr(e instanceof Error ? e.message : String(e)); return false; } finally { setBusy(''); await load(); }
  };
  const last = s?.runs[0];
  return <div data-guide="sc-top">
    {err && <div className="warn" role="alert" style={{ marginBottom: 8 }}>⚠ {err}</div>}
    <H t="THIS WEEK" d="the local scout reads public lists, keeps what fits your wishes, and puts the best 5 in your Inbox" />
    <div className="cardx" data-guide="sc-week" style={{ fontSize: 12, lineHeight: 1.7 }}>
      {!s ? <span className="dim">Reading…</span> : <>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <span>Last run: <b>{s.lastRunAt ? when(s.lastRunAt) : '— never'}</b></span><span>Next: <b>{when(s.nextRunAt)}</b> <span className="dim">(every Saturday 02:00)</span></span>
          <span className="btn gh" role="button" data-guide="sc-run" style={{ marginTop: 0, ...(s.running ? { opacity: 0.6, cursor: 'wait' } : {}) }} onClick={() => { if (!s.running && !busy) void act('run', '/api/v1/toolbelt/scout/run', 'POST'); }}>{s.running ? '⧗ Running… (the local model ranks in batches)' : '▶ Run now'}</span></div>
        {last && <div data-guide="sc-log">Read: MCP registry {readOf(last.read.registry)} · Claude plugins {readOf(last.read.plugins)} · your GitHub sources {readOf(last.read.github)}. Fit your wishes or needs: {last.passed}. Ranked{last.by ? ` by ${last.by} (local)` : ''}: {last.ranked}. <b>To your Inbox: {last.cards}</b> · kept aside: {last.aside} · {(last.ms / 1000).toFixed(0)} s.
          {last.skipped.map((x) => <div key={x} className="warn">· {x}</div>)}</div>}
        {!s.wishlist.length && <div className="warn">Add a wish below first: without one the scout only has your projects and recipes to go by.</div>}
      </>}
    </div>
    <H t="YOUR WISHLIST" d="what you want the scouts to look for · a wish always gets a card when something fits" />
    <div data-guide="sc-wishes" style={{ fontSize: 12 }}>
      {s?.wishlist.map((w) => <div key={w.id} style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>● {w.text}{last?.wishes && w.id in last.wishes && <span className="dim">· {last.wishes[w.id] ? `${last.wishes[w.id]} found last run` : 'nothing fit last run'}</span>}<button style={{ ...lnk, color: '#ff9cf7' }} aria-label={`Remove the wish ${w.text}`} onClick={() => void act(w.id, `/api/v1/toolbelt/scout/wish/${w.id}`, 'DELETE')}>✕</button></div>)}
      <div style={{ display: 'flex', gap: 6, marginTop: 4 }}><input className="inp" data-guide="sc-wish" style={{ flex: 1 }} maxLength={WISH_LEN} aria-label="A new wish" placeholder={s && s.wishlist.length >= WISH_MAX ? `At most ${WISH_MAX} wishes` : 'e.g. read PDF files · gold price data · post to GitHub'} value={wish} onChange={(e) => setWish(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && wish.trim()) void act('wish', '/api/v1/toolbelt/scout/wish', 'POST', { text: wish }).then((ok) => ok && setWish('')); }} />
        <button className="btn gh" style={{ marginTop: 0 }} disabled={!wish.trim() || busy === 'wish'} onClick={() => void act('wish', '/api/v1/toolbelt/scout/wish', 'POST', { text: wish }).then((ok) => ok && setWish(''))}>＋ Add wish</button></div>
      {!!s?.needs.length && <div className="dim" style={{ marginTop: 4 }}>Also looked for, read from your own work (a wish counts more): {s.needs.slice(0, 8).map((n) => n.label).join(' · ')}{s.needs.length > 8 ? ` · and ${s.needs.length - 8} more` : ''}.</div>}
    </div>
    <H t={`ALSO FOUND (${s?.aside.length ?? '—'})`} d="fit, but not in the best 5 · kept 4 weeks, then to the Trash" />
    {s && s.aside.length > 0 && <button style={lnk} data-guide="sc-aside" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '▾ Hide' : `▸ Show ${s.aside.length}`}</button>}
    {open && s?.aside.map((a) => <div key={a.key} style={{ fontSize: 12, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'baseline' }}><b>{a.name}</b><span className="dim" style={{ overflowWrap: 'anywhere' }}>{a.from}</span><span>· {a.score}/10 · {a.why}</span><span className="dim">· found {a.week}</span>
      <button style={lnk} onClick={() => void act(a.key, '/api/v1/toolbelt/scout/aside/inbox', 'POST', { key: a.key }).then((ok) => ok && onInbox())}>{busy === a.key ? '⧗ reading it…' : '＋ To Inbox'}</button></div>)}
    <H t="WHO SCOUTS" />
    <table className="tb2" data-guide="tb-scouts"><thead><tr><th>SCOUT</th><th>WHEN</th><th>WHAT IT DOES</th><th>STATUS</th></tr></thead><tbody>
      <tr><td style={{ color: '#5affc0' }}>⌂ Local scout</td><td>Saturdays 02:00, or ▶ Run now</td><td className="dim">Reads the MCP registry, Claude's plugin list and your GitHub sources; your local model ranks what fits</td><td>{s?.running ? '⧗ running' : s?.lastRunAt ? '● on' : '● on · not run yet'}</td></tr>
      <tr data-guide="sc-chat"><td style={{ color: '#ff9a5a' }}>☁ Scouting chat</td><td>After each run, waits on Home for your press</td><td className="dim">Asks: {SEATS.map(([k, n]) => <label key={k} style={{ marginRight: 8, whiteSpace: 'nowrap' }}><input type="checkbox" checked={!!s?.seats.includes(k)} disabled={!s || (s.seats.length === 1 && s.seats.includes(k))} onChange={(e) => s && void act('seats', '/api/v1/toolbelt/scout/seats', 'PUT', { seats: e.target.checked ? [...s.seats, k] : s.seats.filter((x) => x !== k) })} /> {n}</label>)}<br />It gets your wishes and this week's finds (never a project that stays inside NexusHub); nothing goes before your ▶ Send or Enter.</td>
        <td>{s?.chat && !s.chat.skipped ? <><button style={lnk} onClick={() => nav(`/chats/c/${s.chat!.id}`)}>Open ▸</button><button style={{ ...lnk, color: '#ff9cf7' }} onClick={() => void act('skip', '/api/v1/toolbelt/scout/chat/skip', 'POST')}>Skip this week</button></> : <span className="dim">{s?.chat?.skipped ? 'skipped this week' : 'after the next run'}</span>}</td></tr>
      <tr data-guide="sc-deep"><td style={{ color: '#ff9a5a' }}>☁ Deep look</td><td>Any time</td><td><div style={{ display: 'flex', gap: 6 }}><input className="inp" style={{ flex: 1 }} maxLength={600} aria-label="What to look for" placeholder="e.g. a connector that reads my Google Calendar" value={deep} onChange={(e) => setDeep(e.target.value)} />
        <button className="btn gh" style={{ marginTop: 0 }} disabled={!deep.trim() || busy === 'deep'} onClick={async () => { setBusy('deep'); setErr(''); try { const r = await req<{ chatId: string }>('/api/v1/toolbelt/scout/deep', { method: 'POST', body: JSON.stringify({ say: deep }) }); nav(`/chats/c/${r.chatId}`); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setBusy(''); } }}>☁ Deep look ▸</button></div>
        <span className="dim">Opens a chat with the same AIs; nothing goes before your press.</span></td><td>● on</td></tr>
    </tbody></table>
    <div className="fr" style={{ marginTop: 6 }}><b>What scouts may do</b><div className="dim">Read public lists and pages · ask your local model · put cards in your Inbox. Never download, install or run anything, never use a key. A cloud AI is asked only in a chat, after your ▶ Send or Enter.</div></div>
  </div>;
}
