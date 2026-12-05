import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { req, type FleetLoad } from '@/lib/api';
import { ws, type Chat, type Mode } from '../../api/workspace';
import { Top } from '../../frame';
import { pf, refuse } from '../../api/projectFiles';
import { FileDrop, ProjectFiles } from './ProjectFiles';
import { ProjectTerms } from './ProjectTerms';
import { PlanBlock } from './Plan';
import { SessionStart } from './Session';
import { plan as planApi } from '../../api/projectPlan';
import { cardState, planCount } from '../../../../../shared/projectPlan.ts';
import { archiveApi, useOpenArchived, type ArchiveItem } from '../../api/archive';
import { ArchiveOffer } from '../Archive';
import { ago, compareRows, HOUSE_RULES, icn, MODES, modeOf, runRows, sessionTeam, slotOf, starsText, staysInside, threadsOf, tokensText, type AI, type Listing, type Project, type RunRow } from './shared';
import { LOCAL_ONLY_PRODUCTS } from '../../../../../shared/runPlan.ts';
import { FILES_MAX } from '../../../../../shared/projectFiles.ts';

// New project (spec: New project FINAL; mockup new-project-final.html): the linked Mondrian board P2, five blocks in order.
// Existing project (spec: Existing project; mockup existing-project-walkthrough.html, X1): the board comes alive as the
// project's home: Progress · Threads · History · Workspace · Toolbelt & rules. Click a block and it grows.
const P = ['Brief', 'Team', 'Toolbelt', 'Space & rules', 'Start'];
// Toolbelt step 4 (design §7.2): the Library's connectors as tick boxes. "Everything on": untick the exceptions.
// "Pick": tick what is allowed. Permissions (Ask me / Auto / Off) stay in the Library.
type TbItem = { id: string; name: string; kind: string | null; state: string; permission: string; health: { light: string; why: string | null }; keyPresent: boolean | null };
/** `product` (Product extras step 1): the project's product, whose limit it can only narrow; `disabled` = read-only. */
export function ToolbeltTicks({ tm, items, onChange, inside, product, disabled, scope = 'project' }: { tm: 'all' | 'pick'; items: string[]; onChange: (x: string[]) => void; inside?: boolean; product?: string | null; disabled?: boolean; scope?: string }) {
  const [tb, setTb] = useState<TbItem[] | null>(null), [limit, setLimit] = useState<{ name: string; toolbelt: 'all' | 'pick'; toolbeltItems: string[] } | null>(null);
  useEffect(() => { if (!product) return; let live = true; req<{ products: Array<{ id: string; name: string; settings: { toolbelt: 'all' | 'pick'; toolbeltItems: string[] } }> }>('/api/v1/products').then((r) => {
    const p = r.products.find((x) => x.id === product.toLowerCase() || x.name.toLowerCase() === product.toLowerCase());
    if (live && p) setLimit({ name: p.name, ...p.settings });
  }, () => undefined); return () => { live = false; }; }, [product]);
  useEffect(() => { let live = true; req<{ addons: TbItem[] }>('/api/v1/toolbelt').then((r) => { if (live) setTb(r.addons.filter((a) => a.state === 'library' && (!a.kind || a.kind === 'connector'))); }, () => { if (live) setTb([]); }); return () => { live = false; }; }, []);
  if (inside) return <span className="dim">This project stays inside NexusHub: local models only, so no add-ons.</span>;
  if (!tb) return <span className="dim">—</span>;
  if (!tb.length) return <span className="dim">Nothing approved in the Toolbelt Library yet.</span>;
  const on = (id: string) => (tm === 'all' ? !items.includes(id) : items.includes(id));
  const flip = (id: string) => onChange(items.includes(id) ? items.filter((x) => x !== id) : [...items, id]);
  return (
    <div style={{ lineHeight: 1.8 }} data-guide="np-tools">
      {tb.map((a) => {
        const red = a.keyPresent === false || a.health.light === 'red', c = red ? '#ff5a7a' : a.health.light === 'green' ? '#5affc0' : '#7fa9b2';
        const blocked = !!limit && (limit.toolbelt === 'pick' ? !limit.toolbeltItems.includes(a.id) : limit.toolbeltItems.includes(a.id));
        return <div key={a.id} style={blocked ? { opacity: 0.55 } : undefined}><label><input type="checkbox" checked={!blocked && on(a.id)} disabled={blocked || disabled} onChange={() => flip(a.id)} /> <span style={{ color: c }}>●</span> {a.name}</label>
          <span className="dim"> · {a.permission === 'ask' ? 'Ask me' : a.permission === 'auto' ? 'Auto' : 'Off'}{blocked ? ` · blocked by ${limit!.name}` : ''}{red ? ` · ${a.keyPresent === false ? 'key file missing' : a.health.why ?? 'red'}: fix it in the Library` : ''}</span></div>;
      })}
      <span className="dim">{tm === 'all' ? `Untick to keep an item out of this ${scope}.` : `Only ticked items are handed to this ${scope}'s chats.`} Permission (Ask me / Auto / Off) is set in the Library.{limit ? ` ${limit.name}'s own limit applies first.` : ''}</span>
    </div>
  );
}
const FIT = [{ rh: [3.2, 1], g: [3.2, 1, 1] }, { rh: [3.2, 1], g: [1, 3.2, 1] }, { rh: [4.6, 1], g: [1, 1, 4.2] }, { rh: [1, 3.4], g: [3.4, 1] }, { rh: [1, 3], g: [1, 2.6] }];
const inp = { width: '100%', color: 'var(--tx)', font: 'inherit', outline: 'none' } as const;
const pick = { cursor: 'pointer' } as const;

/** the → / ↙ link badges between blocks, placed from where the blocks really are (as the mockup does) */
function useLinks() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bd = ref.current;
    if (!bd) return;
    const draw = () => {
      const bs = [...bd.querySelectorAll<HTMLElement>(':scope > .row > .bk')], o = bd.getBoundingClientRect();
      const R = (b: HTMLElement) => { const r = b.getBoundingClientRect(); return { l: r.left - o.left, t: r.top - o.top, w: r.width }; };
      const links = bd.querySelector<HTMLElement>('.links');
      if (!links || bs.length < 5) return;
      links.innerHTML = [0, 1, 2, 3].map((i) => { const a = R(bs[i]), b = R(bs[i + 1]); return i === 2 ? `<div class="lk" style="left:${b.l + 14}px;top:${b.t - 15}px">↙</div>` : `<div class="lk" style="left:${a.l + a.w - 8}px;top:${a.t + 12}px">→</div>`; }).join('');
    };
    draw();
    bd.addEventListener('transitionend', draw);
    addEventListener('resize', draw);
    return () => { bd.removeEventListener('transitionend', draw); removeEventListener('resize', draw); };
  });
  return ref;
}

export function NewProject({ ais, fleet, onCreated }: { ais: AI[]; fleet: FleetLoad | null; /** `session` = the planning session that was started with it. */ onCreated: (p: Project, session?: Chat) => void }) {
  const nav = useNavigate();
  const [cur, setCur] = useState(0);
  const [f, setF] = useState({ name: '', goal: '', done: '', deadline: '', folder: '', rule: '' });
  const [team, setTeam] = useState<string[]>([]);
  const [runType, setRunType] = useState<Mode>('single');
  const [machines, setMachines] = useState<string[]>(['Mac', '419c']);
  const [tm, setTmRaw] = useState<'all' | 'pick'>('all'), [tbItems, setTbItems] = useState<string[]>([]);
  const setTm = (x: 'all' | 'pick') => { setTmRaw(x); setTbItems([]); }; // exceptions and picks mean opposite things
  const [rules, setRules] = useState<string[]>([]);
  const [stays, setStays] = useState(false); // PJ-1 A: stays inside NexusHub (no cloud AIs in its threads)
  const [err, setErr] = useState('');
  const [session, setSession] = useState(true);
  const [drops, setDrops] = useState<File[]>([]), [mk, setMk] = useState<string | null>(null), [made, setMade] = useState<Project | null>(null), [busy, setBusy] = useState(false);
  const ref = useLinks();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((o) => ({ ...o, [k]: e.target.value }));
  const flip = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  const by = (k: string) => ais.find((a) => a.key === k);
  const full = [!!(f.name && f.goal), team.length > 0, true, !!f.folder, false], part = [!!(f.name || f.goal), false, false, rules.length > 0 && !f.folder, false];
  const state = (i: number) => (i === cur ? 'cur' : full[i] ? 'done' : part[i] ? 'part' : '');
  const machineNote = (m: string) => { const x = fleet?.machines.find((y) => (m === 'Mac' ? y.providerId.includes('macbook') : y.providerId.includes('419c'))); return x ? (x.online ? '' : ' · not answering') : ''; };

  const SUM: ReactNode[] = [
    f.name ? <><b>{f.name}</b><br /><span className="dim">{f.goal || 'goal —'}</span></> : <span className="dim">name and goal</span>,
    team.length ? <>{team.map((k, i) => <span key={k} style={{ color: by(k)?.c }}>{i ? ' · ' : ''}{icn(by(k)?.k ?? '')} {by(k)?.n}</span>)}<br /><span className="dim">{MODES[runType].l} · {machines.join(', ') || 'no machines'}</span></> : <span className="dim">default AIs and run type</span>,
    <><b>{tm === 'all' ? 'Everything on' : 'Pick for this project'}</b><br /><span className="dim">{tm === 'all' ? 'called when needed' : 'only ticked items'}</span></>,
    <>{f.folder || <span className="dim">folder —</span>}<br /><span className="dim">{rules.length} project rule{rules.length === 1 ? '' : 's'}{drops.length ? ` · ${drops.length} file${drops.length === 1 ? '' : 's'}` : ''}</span></>,
    <span className="dim">Review and create</span>,
  ];
  // The planning session (§7): asked for by the tick. If it can't start, the project is still made.
  const open = async (p: Project) => {
    if (!session || asks.team.length === 0) return onCreated(p);
    try { onCreated(p, (await planApi.session(p.id, asks)).chat); } catch (e) { setMade(p); setSession(false); setBusy(false); setErr(`The project is made. The planning session did not start: ${e instanceof Error ? e.message : String(e)}`); }
  };
  const asks = sessionTeam({ team: team.map((k) => by(k)).filter((a): a is AI => !!a).map((a) => slotOf(a, 'AI')), staysInside: stays, product: null } as unknown as Project, ais);
  const create = async (make = false) => {
    setErr(''); setMk(null);
    if (busy) return;
    if (made) return open(made);
    if (!f.name.trim() || !f.goal.trim()) { setCur(0); return setErr('Give the project a name and a goal (block 1).'); }
    if (!f.folder.trim()) { setCur(3); return setErr('Choose the project folder (block 4).'); }
    setBusy(true);
    try {
      // The folder must exist; NexusHub makes it only on this Mac, and only when its last part is all that is missing.
      const chk = await pf.check(f.folder, make).catch(() => null);
      if (chk && !chk.folder) { setBusy(false); if (chk.make) return setMk(chk.make); setCur(3); return setErr(chk.problem ?? ''); }
      const fits = team.length >= MODES[runType].min && team.length <= MODES[runType].max;
      const p = (await ws.createProject({ name: f.name, goal: f.goal, done: f.done, deadline: f.deadline, folder: f.folder, rules, machines, toolbelt: tm, toolbeltItems: tbItems, runType: fits ? runType : 'single', ...(stays ? { staysInside: true } : {}),
        team: team.map((k) => by(k)).filter((a): a is AI => !!a).map((a) => slotOf(a, 'AI')) })).project;
      const bad: string[] = [];
      for (const d of drops) try { await pf.add(p.id, d); } catch (e) { bad.push(`${d.name}: ${e instanceof Error ? e.message : String(e)}`); }
      if (!bad.length) return await open(p);
      setMade(p); setErr(`The project is made. Not added: ${bad.join(' ')}`);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  const ED: Array<() => ReactNode> = [
    () => <>
      <div className="fr"><b>Name <em>*</em></b><input className="inp" style={inp} data-guide="np-name" value={f.name} onChange={set('name')} aria-label="Project name" /></div>
      <div className="fr"><b>Goal <em>*</em></b><input className="inp" style={inp} value={f.goal} onChange={set('goal')} aria-label="Goal" /></div>
      <div className="fr"><b>Done looks like</b><input className="inp" style={inp} value={f.done} onChange={set('done')} aria-label="Done looks like" /></div>
      <div className="fr"><b>Deadline</b><input className="inp" style={inp} value={f.deadline} onChange={set('deadline')} placeholder="— (optional)" aria-label="Deadline" /></div>
      <div className="dim" style={{ marginTop: 8, fontSize: 12 }}>Every chat in the project gets this brief as background.</div></>,
    () => <>
      <div className="tm">{ais.map((a) => <div key={a.key} className={team.includes(a.key) ? 'on' : a.dis ? 'off' : ''} style={{ borderTopColor: a.c, cursor: a.dis ? 'not-allowed' : 'pointer' }} role="button" aria-pressed={team.includes(a.key)} aria-disabled={!!a.dis} onClick={() => { if (!a.dis) setTeam((t) => flip(t, a.key)); }}>
        <b style={{ color: a.c }}>{icn(a.k)} {a.n}</b><br /><span className="dim">{team.includes(a.key) ? '✓ in team' : a.dis ?? '＋ add'}</span></div>)}</div>
      <div className="fr"><b>Default run type <em>*</em></b><div>{(Object.keys(MODES) as Mode[]).map((m) => <span key={m} className={`opt${runType === m ? ' on' : ''}`} aria-current={runType === m || undefined} style={pick} onClick={() => setRunType(m)}>{MODES[m].l}</span>)}</div></div>
      <div className="fr"><b>Machines</b><div>{['Mac', '419c'].map((m) => <span key={m} className={`opt${machines.includes(m) ? ' on' : ''}`} aria-pressed={machines.includes(m)} style={pick} onClick={() => setMachines((x) => flip(x, m))}>⌂ {m}{machineNote(m)}</span>)}<br /><span className="dim">Memory floor and quiet hours follow the Machines page. Each chat can override.</span></div></div></>,
    () => <>
      <div className="mode">
        <div className={tm === 'all' ? 'on' : ''} aria-pressed={tm === 'all'} onClick={() => setTm('all')}><b>{tm === 'all' ? '●' : '○'} Everything on, called when needed</b><br /><span className="dim">Every approved item in the Library is available. AIs see a short menu and load an item only when the task needs it. Ask me items still pause for you; Off items stay off.</span></div>
        <div className={tm === 'pick' ? 'on' : ''} aria-pressed={tm === 'pick'} onClick={() => setTm('pick')}><b>{tm === 'pick' ? '●' : '○'} Pick for this project</b><br /><span className="dim">Only the ticked items are plugged in. Tighter and more predictable, and the right choice for risky projects.</span></div>
      </div>
      <div className="fr"><b>{tm === 'all' ? 'Exceptions here' : 'Items'}</b><ToolbeltTicks tm={tm} items={tbItems} onChange={setTbItems} inside={stays} /></div>
      <div className="lrn" style={{ marginTop: 8 }}>✦ <b>Library is learning:</b> the weekly scout also looks for what this project's goal needs; its finds wait in the Toolbelt Inbox for your OK.</div></>,
    () => <>
      <div className="fr"><b>Folder <em>*</em></b><input className="inp" style={inp} data-guide="np-folder" value={f.folder} onChange={set('folder')} placeholder="~/projects/…" aria-label="Project folder" /></div>
      <div className="fr"><b>Files to start with</b><div><FileDrop label="＋ Choose files" onFiles={(xs) => { const bad = xs.map(refuse).filter((x): x is string => !!x); setDrops((o) => [...o, ...xs.filter((x) => !refuse(x))].slice(0, FILES_MAX)); setErr(bad.join(' ')); }} />
        {drops.map((d, k) => <div key={k} style={{ display: 'flex' }}><span style={{ overflowWrap: 'anywhere' }}>{d.name}</span><button style={{ marginLeft: 'auto', border: 0, padding: '0 4px', color: 'var(--dim)' }} aria-label={`Take ${d.name} out`} onClick={() => setDrops((o) => o.filter((_, j) => j !== k))}>✕</button></div>)}
        <div className="dim" style={{ fontSize: 12 }}>Copied to “starting files” in the folder when the project is made. Key and password files are refused.</div></div></div>
      {err && <div className="ban" role="alert">{err}</div>}
      <div className="fr"><b>Always-on rules 🔒</b><div className="dim">{HOUSE_RULES.join(' · ')}</div></div>
      <div className="fr" data-guide="np-stays"><b>Privacy</b><label><input type="checkbox" checked={stays} onChange={(e) => setStays(e.target.checked)} /> 🔒 Stays inside NexusHub <span className="dim">(only local models in its threads; Manifold projects are always on)</span></label></div>
      <div className="fr"><b>Project rules</b><div>{rules.map((r, i) => <div key={i} className="inp" style={{ marginBottom: 5, display: 'flex' }}>{r}<button style={{ marginLeft: 'auto', border: 0, padding: '0 4px', color: 'var(--dim)' }} aria-label="Remove rule" onClick={() => setRules((x) => x.filter((_, j) => j !== i))}>✕</button></div>)}
        <div style={{ display: 'flex', gap: 6 }}><input className="inp" style={inp} value={f.rule} onChange={set('rule')} placeholder="e.g. Blind ratings: raters never see which seed made which clip" aria-label="New project rule" />
          <button disabled={!f.rule.trim()} onClick={() => { setRules((x) => [...x, f.rule.trim()]); setF((o) => ({ ...o, rule: '' })); }}>＋ add rule</button></div></div></div></>,
    () => <>
      {P.slice(0, 4).map((p, i) => <div className="fr" key={p}><b>{i + 1} · {p}</b><div>{SUM[i]} <span className="dim" style={pick} role="button" aria-label={`Edit ${p}`} onClick={() => setCur(i)}>✎</span></div></div>)}
      <label className="chk2" data-guide="np-session" style={{ cursor: 'pointer', display: 'flex', gap: 8, alignItems: 'flex-start' }}><input type="checkbox" checked={session} onChange={(e) => setSession(e.target.checked)} aria-label="Start with a planning session" /><div><b style={{ color: 'var(--cy)' }}>Start with a planning session</b><br /><span className="dim">Thread 0: {asks.team.length ? `${asks.team.map((t) => t.label).join(', ')} read${asks.team.length === 1 ? 's' : ''} the brief and the file names, and propose${asks.team.length === 1 ? 's' : ''} the threads this project needs. You approve each one.` : 'no AI of this project can run right now, so it starts empty.'}{asks.left.length ? ` Can't run now, so left out: ${asks.left.join(', ')}.` : ''} Untick to start empty.</span></div></label>
      {err && <div className="ban" role="alert" style={{ marginTop: 10 }}>{err}</div>}
      <div style={{ marginTop: 14 }}><span className="go" data-guide="np-create" style={pick} role="button" onClick={() => void create()}>{busy ? '⧗ Making it…' : made ? 'Open the project ▸' : 'Create project ▸'}</span>{mk && <div className="ban" role="alert" style={{ marginTop: 8 }}>There is no folder {mk} yet. <button onClick={() => void create(true)}>Make it and create the project</button></div>}<span className="dim" style={{ marginLeft: 10 }}>{session && asks.team.length ? 'opens the planning session' : `opens thread 1 with the ${MODES[runType].l} launcher prefilled`}</span></div></>,
  ];
  const blk = (i: number) => {
    const st = state(i), c = st === 'cur';
    return (
      <div key={i} className={`bk ${st}`} aria-current={c ? 'step' : undefined} style={{ flex: i < 3 ? FIT[cur].g[i] : FIT[cur].g[i - 3] }} onClick={c ? undefined : () => setCur(i)}>
        <div className="bh"><span className="n">{i + 1}</span>{P[i].toUpperCase()}{c ? <span style={{ marginLeft: 'auto', color: '#e8fffd' }}>editing</span> : st === 'done' ? <span style={{ marginLeft: 'auto', color: 'var(--cy)' }}>✓</span> : st === 'part' ? <span style={{ marginLeft: 'auto', color: 'var(--am)' }}>½</span> : null}</div>
        {c ? <><div className="ed" style={{ overflow: 'auto' }}>{ED[i]()}</div>
          <div className="nav">{i > 0 && <span className="dim" style={pick} role="button" onClick={() => setCur(i - 1)}>◂ {i} {P[i - 1]}</span>}{i < 4 && <span className="nx" data-guide="np-next" style={pick} role="button" onClick={() => setCur(i + 1)}>Next ▸ {i + 2} {P[i + 1]}</span>}</div></>
          : <div className="sm">{SUM[i]}</div>}
      </div>
    );
  };
  return (
    <div className="m-newproject" style={{ display: 'contents' }}>
      <div className="main" style={{ gridTemplateRows: '44px minmax(0,1fr)' }}>
        <Top><b>New project · {f.name || 'untitled'}</b><span className="chip">{cur + 1} of 5 · {P[cur]}</span><span style={{ flex: 1 }} /><button className="chip" onClick={() => nav(-1)}>✕ Cancel</button></Top>
        <div className="body" style={{ minHeight: 0 }}>
          <div className="bd" ref={ref} style={{ position: 'relative' }}>
            <div className="row" style={{ flex: FIT[cur].rh[0] }}>{[0, 1, 2].map(blk)}</div>
            <div className="row" style={{ flex: FIT[cur].rh[1] }}>{[3, 4].map(blk)}</div>
            <div className="links" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function ProjectHome({ project, list, ais, now, banner, onMove, onChanged }: { project: Project; list: Listing; ais: AI[]; now: number; banner: ReactNode; onMove: () => void; onChanged?: () => void }) {
  const nav = useNavigate();
  const [big, setBig] = useState(1);
  // PJ-2 A: the project's runs (one per question), filters, two ticked → Compare (PJ-3 A), Open files.
  const [hf, setHf] = useState({ type: 'all', rate: 'all', th: 'all' });
  const [tick, setTick] = useState<string[]>([]);
  const [only, setOnly] = useState(false);
  const [files, setFiles] = useState<{ chat: string; list: Array<{ path: string; name: string; bytes: number }>; open?: { path: string; text: string } } | null>(null);
  const [perr, setPerr] = useState('');
  // Phase 7b (PJ-4): archived runs of this project, from their summary lines (no unpacking until Open).
  const [showArch, setShowArch] = useState(false);
  const [arch, setArch] = useState<ArchiveItem[]>([]);
  useEffect(() => { if (showArch) void archiveApi.list().then((r) => setArch(r.items.filter((x) => x.projectId === project.id)), (e) => setPerr(e instanceof Error ? e.message : String(e))); }, [showArch, project.id]);
  const openArch = useOpenArchived(setPerr);
  const threads = threadsOf(list, project);
  const [full, setFull] = useState<Chat[]>([]);
  const ids = threads.map((t) => `${t.id}:${t.updatedAt}`).join(',');
  const loadFull = useCallback(async () => { const r = await Promise.allSettled(ids.split(',').filter(Boolean).map((x) => ws.chat(x.split(':')[0]))); setFull(r.flatMap((x) => (x.status === 'fulfilled' ? [x.value.chat] : []))); }, [ids]);
  useEffect(() => { const t = setTimeout(loadFull, 0); return () => clearTimeout(t); }, [loadFull]);
  const waiting = threads.reduce((s, t) => s + t.waiting, 0), kept = threads.reduce((s, t) => s + t.kept, 0);
  const runs = runRows(full), rk = (r: RunRow) => `${r.chatId}:${r.n}`;
  const match = (r: RunRow) => (hf.type === 'all' || r.mode === hf.type) && (hf.th === 'all' || r.thread === hf.th)
    && (hf.rate === 'all' || (hf.rate === '4' ? (r.rating ?? 0) >= 4 : hf.rate === '2' ? r.rating !== null && r.rating <= 2 : r.rating === null));
  const shownRuns = runs.filter(match), shownArch = showArch ? arch.flatMap((x) => x.rows).filter(match).sort((a, b) => b.at.localeCompare(a.at)) : [];
  const picked2 = tick.map((k) => runs.find((r) => rk(r) === k)).filter((r): r is RunRow => !!r);
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  const openFiles = async (chat: string) => { setPerr(''); if (files?.chat === chat) return setFiles(null); try { setFiles({ chat, list: (await ws.files(chat)).files }); } catch (x) { setPerr(x instanceof Error ? x.message : String(x)); } };
  const openFile = async (path: string) => { if (!files) return; try { setFiles({ ...files, open: { path, text: (await ws.readFile(files.chat, path)).text } }); } catch (x) { setPerr(x instanceof Error ? x.message : String(x)); } };
  const locked = !!project.product && LOCAL_ONLY_PRODUCTS.includes(project.product);
  const setTb = async (t: 'all' | 'pick', items: string[]) => { setPerr(''); try { await ws.setProjectToolbelt(project.id, t, items); onChanged?.(); } catch (x) { setPerr(x instanceof Error ? x.message : String(x)); } };
  const setStays = async (on: boolean) => { setPerr(''); try { await ws.setProjectStays(project.id, on); onChanged?.(); } catch (x) { setPerr(x instanceof Error ? x.message : String(x)); } };
  const sel = (label: string, k: 'type' | 'rate' | 'th', opts: Array<[string, string]>) => <label style={{ marginRight: 8 }}>{label} <select className="sel" aria-label={`Filter by ${label.toLowerCase()}`} value={hf[k]} onClick={stop} onChange={(e) => setHf((f) => ({ ...f, [k]: e.target.value }))}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>;
  const compare = picked2.length === 2 ? (() => {
    const rows = compareRows(picked2[0], picked2[1]).filter((r) => !only || r.a !== r.b);
    const shade = (r: { better?: 'a' | 'b' }, s: 'a' | 'b') => (r.better === s ? { background: 'rgba(90,255,192,.14)' } : undefined);
    return <div data-guide="pj-compare" style={{ border: '1px solid var(--cy)', padding: 8, margin: '6px 0' }} onClick={stop}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 4 }}><b style={{ color: 'var(--cy)' }}>⇄ Compare</b>
        <label><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Only rows that differ</label><span style={{ flex: 1 }} /><span className="lnk" style={pick} onClick={() => setTick([])}>✕ Close</span></div>
      <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 12 }}><tbody>
        <tr><td /><td><b>Run 1</b> <span className="dim">· {picked2[0].at.slice(0, 10)}</span></td><td><b>Run 2</b> <span className="dim">· {picked2[1].at.slice(0, 10)}</span></td></tr>
        {rows.map((r) => <tr key={r.label} style={{ borderTop: '1px solid rgba(0,255,240,.15)' }}><td className="dim" style={{ padding: '3px 8px', whiteSpace: 'nowrap', verticalAlign: 'top' }}>{r.label}</td><td style={{ padding: '3px 8px', verticalAlign: 'top', ...shade(r, 'a') }}>{r.a}</td><td style={{ padding: '3px 8px', verticalAlign: 'top', ...shade(r, 'b') }}>{r.b}</td></tr>)}
        <tr><td className="dim" style={{ padding: '3px 8px' }}>Files</td>{picked2.map((r) => <td key={rk(r)} style={{ padding: '3px 8px' }}><span className="lnk" style={pick} onClick={() => openFiles(r.chatId)}>📁 Open run folder</span></td>)}</tr>
      </tbody></table>
      <div className="dim" style={{ fontSize: 11 }}>Green = the better of the two (higher score or rating, fewer tokens, less time), only where both were measured.</div>
    </div>;
  })() : null;
  const filePanel = files && <div data-guide="pj-files" style={{ border: '1px solid rgba(0,255,240,.3)', padding: 8, margin: '6px 0', fontSize: 12 }} onClick={stop}>
    <div style={{ display: 'flex' }}><b style={{ color: 'var(--cy)' }}>📁 Run folder · {full.find((c) => c.id === files.chat)?.title}</b><span style={{ flex: 1 }} /><span className="lnk" style={pick} onClick={() => setFiles(null)}>✕ Close</span></div>
    {files.list.map((f) => <div key={f.path} className="lnk" style={{ ...pick, color: files.open?.path === f.path ? 'var(--cy)' : undefined }} onClick={() => openFile(f.path)}>{f.name} <span className="dim">· {f.bytes} B</span></div>)}
    {files.open && <pre className="pv" style={{ maxHeight: 260, overflow: 'auto', whiteSpace: 'pre-wrap', marginTop: 6 }}>{files.open.text}</pre>}
  </div>;
  const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const cards = project.plan ?? [], pc = planCount(cards), outside = threads.filter((t) => !cards.some((c) => c.chatId === t.id));
  const thRow = (compact: boolean) => (compact ? threads : outside).map((t) => (
    <div key={t.id} className="th3" role="button" onClick={(e) => { e.stopPropagation(); nav(`/chats/c/${t.id}`); }}>
      <span style={{ color: t.waiting ? 'var(--am)' : t.asked ? 'var(--cy)' : 'var(--dim)' }}>{t.waiting ? '⧗' : t.asked ? '▶' : '○'}</span>
      <span>{t.title}{!compact && <small>{modeOf(t.mode).l} · {t.waiting ? 'waiting for your paste' : t.asked ? `${t.asked} question${t.asked === 1 ? '' : 's'}${t.kept ? ` · ★ ${t.kept}` : ''}` : 'not started'}</small>}</span>
      <span className="dim" style={{ fontSize: 11 }}>{now ? ago(t.updatedAt, now) : ''}</span>
    </div>
  ));
  const BL: Array<[string, () => ReactNode, string]> = [
    ['PROGRESS', () => <div className="prog"><div><b style={{ color: 'var(--cy)' }}>Goal:</b> {project.goal || '—'}</div><div>{project.done ? <>Done looks like: {project.done}</> : <span className="dim">Done looks like —</span>}</div><div className={kept ? 'ok' : 'dim'}>{kept ? `✓ ${kept} answer${kept === 1 ? '' : 's'} kept (★) across threads` : '★ kept answers tick off progress here'}</div>{pc.all > 0 && <div className={pc.done === pc.all ? 'ok' : undefined}>{pc.done === pc.all ? '✓' : '⧗'} {pc.done} of {pc.all} planned threads finished{cards.some((c) => cardState(c, cards) === 'ready') ? ` · ready to start: ${cards.filter((c) => cardState(c, cards) === 'ready').map((c) => c.name).join(', ')}` : ''}</div>}<div className="dim">Deadline {project.deadline || '—'}</div></div>, kept ? `★ ${kept} kept` : 'nothing kept yet'],
    ['THREADS', () => <><PlanBlock key={project.id} project={project} list={list} ais={ais} onChanged={onChanged} rest={<>{thRow(false)}{!outside.length && <div className="dim" style={{ padding: 8 }}>{threads.length ? 'None.' : 'No threads yet.'}</div>}</>} />
      <div style={{ padding: '7px 8px', fontSize: 12 }}><button style={{ borderColor: 'var(--cy)', color: 'var(--cy)' }} data-guide="pj-newthread" onClick={(e) => { e.stopPropagation(); nav(`/chats/new?project=${project.id}`); }}>＋ New thread ({MODES[project.runType].l} prefilled)</button>
        <SessionStart project={project} ais={ais} onChanged={onChanged} /></div></>, `${threads.length}${pc.all ? ` · plan ${pc.done} of ${pc.all} finished` : ''}${waiting ? ` · ${waiting} waiting for you` : ''}`],
    ['HISTORY', () => <>
      <div className="flt" style={{ flexWrap: 'wrap' }} data-guide="pj-history">
        {sel('Type', 'type', [['all', 'All types'], ...[...new Set(runs.map((r) => r.mode))].map((m): [string, string] => [m, `${MODES[m as Mode].ic} ${MODES[m as Mode].l}`])])}
        {sel('Rating', 'rate', [['all', 'Any ★'], ['4', '★4 and up'], ['2', '★2 and below'], ['none', 'Not rated']])}
        {sel('Thread', 'th', [['all', 'All'], ...[...new Set(runs.map((r) => r.thread))].map((t): [string, string] => [t, t])])}
        <label style={{ marginRight: 8 }} data-guide="pj-archived" onClick={stop}><input type="checkbox" checked={showArch} onChange={(e) => setShowArch(e.target.checked)} /> Show archived</label>
        <span className="dim" style={{ border: 0 }}>Newest first · tick two runs → Compare</span></div>
      <ArchiveOffer onChanged={onChanged} />
      {perr && <div className="warn" role="alert">⚠ {perr}</div>}
      {compare}{filePanel}
      <div className="hs">{shownRuns.map((r) => { const k = rk(r), on = tick.includes(k); return <div key={k} className="he" style={{ alignItems: 'center' }}>
        <input type="checkbox" aria-label={`Compare: ${r.q.slice(0, 40)}`} checked={on} disabled={!on && tick.length >= 2} onClick={stop} onChange={() => setTick((t) => (on ? t.filter((x) => x !== k) : [...t, k]))} />
        <span className="k">{MODES[r.mode as Mode].ic}</span>
        <span><span style={pick} onClick={(x) => { x.stopPropagation(); nav(`/chats/c/${r.chatId}`); }}>{MODES[r.mode as Mode].l} · {r.q.length > 70 ? `${r.q.slice(0, 70)}…` : r.q}</span>
          {r.flags.map((f) => <span key={f} className="warn" style={{ fontSize: 11 }}> ⚑ {f}</span>)}<small className="dim"> · {r.thread} · {when(r.at)}</small></span>
        <span style={{ color: '#ffd15a', whiteSpace: 'nowrap' }} title={r.rating ? `${r.rating} of 5` : 'not rated'}>{r.rating ? starsText(r.rating) : '☆ —'}</span>
        <span className="dim" style={{ whiteSpace: 'nowrap', fontSize: 11 }}>{tokensText(r)} tok</span>
        <span className="lnk" style={pick} onClick={(x) => { x.stopPropagation(); void openFiles(r.chatId); }}>Open files</span></div>; })}
        {shownArch.map((r) => <div key={`arch:${r.chatId}:${r.n}`} className="he" style={{ alignItems: 'center', opacity: 0.75 }}>
          <span title="Archived: packed small; Open puts it back">🗄</span><span className="k">{MODES[r.mode as Mode].ic}</span>
          <span>{MODES[r.mode as Mode].l} · {r.q.length > 70 ? `${r.q.slice(0, 70)}…` : r.q}<small className="dim"> · {r.thread} · {when(r.at)} · archived</small></span>
          <span style={{ color: '#ffd15a', whiteSpace: 'nowrap' }}>{r.rating ? starsText(r.rating) : '☆ —'}</span>
          <span className="dim" style={{ whiteSpace: 'nowrap', fontSize: 11 }}>{tokensText(r)} tok</span>
          <span className="lnk" style={pick} onClick={(x) => { x.stopPropagation(); void openArch(r.chatId); }}>Open</span></div>)}
        {!shownRuns.length && !shownArch.length && <div className="dim" style={{ padding: 8 }}>{runs.length || shownArch.length ? 'No runs match these filters.' : showArch ? 'No runs yet, archived or not.' : 'No runs yet.'}</div>}</div></>, `${runs.length} run${runs.length === 1 ? '' : 's'}${kept ? ` · ${kept} ★` : ''}`],
    ['WORKSPACE', () => <><ProjectFiles key={project.id} project={project} /><div className="dim" style={{ fontSize: 12, marginTop: 8 }}>Attach a file from inside a chat (📎).</div><ProjectTerms key={`t:${project.id}`} project={project} /></>, project.folder || '—'],
    ['TOOLBELT & RULES', () => <div style={{ fontSize: 12, lineHeight: 1.6 }}><b style={{ color: 'var(--cy)' }}>Toolbelt:</b> <span onClick={stop}>{(['all', 'pick'] as const).map((x) => <span key={x} className={`opt${project.toolbelt === x ? ' on' : ''}`} style={{ cursor: 'pointer' }} onClick={() => project.toolbelt !== x && void setTb(x, [])}>{x === 'all' ? 'Everything on' : 'Pick for this project'}</span>)}</span>
      <div onClick={stop} data-guide="pj-tools"><ToolbeltTicks product={project.product} tm={project.toolbelt} items={project.toolbeltItems ?? []} onChange={(x) => void setTb(project.toolbelt, x)} inside={staysInside(project)} /></div>
      <b style={{ color: 'var(--cy)' }}>Team:</b> {project.team.length ? project.team.map((t) => `${icn(t.kind)} ${t.label}`).join(' · ') : '—'} · {MODES[project.runType].l}{project.machines.length ? ` · ${project.machines.join(', ')}` : ''}<br />
      <b style={{ color: 'var(--cy)' }}>Rules:</b> 🔒 always-on ({HOUSE_RULES.join(' · ')}){project.rules.length ? ` · ${project.rules.join(' · ')}` : ''}{project.product ? ` · ◆ ${project.product}'s rules` : ''}<br />
      <span data-guide="pj-stays" onClick={stop}>{locked ? <span className="ok">🔒 Stays inside NexusHub · locked: this project is in {project.product}</span>
        : <label><input type="checkbox" checked={!!project.staysInside} onChange={(e) => void setStays(e.target.checked)} /> 🔒 Stays inside NexusHub <span className="dim">(only local models in its threads)</span></label>}</span>
      {perr && <div className="warn" role="alert">⚠ {perr}</div>}</div>, `${project.toolbelt === 'all' ? 'Everything on' : 'Picked'} · ${project.rules.length} rule${project.rules.length === 1 ? '' : 's'}`],
  ];
  const rowTop = big < 3, g = (i: number) => (i === big ? 4 : 1);
  const b = (i: number) => (
    <div key={i} className={`bk ${i === big ? 'cur' : 'done'}`} aria-current={i === big || undefined} data-guide={`pj-b${i}`} style={{ flex: g(i) }} onClick={i === big ? undefined : () => setBig(i)}>
      <div className="bh"><span className="n">{i + 1}</span>{BL[i][0]}{i === big ? null : <span style={{ marginLeft: 'auto', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }} className="dim">{BL[i][2]}</span>}</div>
      {i === big ? <div className="ed" style={{ padding: '4px 12px 10px', overflow: 'auto' }}>{BL[i][1]()}</div> : <div className="sm dim">{i === 1 ? thRow(true).slice(0, 2) : BL[i][2]}</div>}
    </div>
  );
  return (
    <div className="m-project" style={{ display: 'contents' }}>
      <div className="main" style={{ gridTemplateRows: '44px minmax(0,1fr)' }}>
        <Top><b>{project.name}</b><span className="chip">project · {threads.length} thread{threads.length === 1 ? '' : 's'}</span>{waiting > 0 && <span className="chip" style={{ color: 'var(--am)', borderColor: 'var(--am)' }}>⧗ {waiting} paste waiting</span>}{staysInside(project) && <span className="chip" style={{ color: '#5affc0', borderColor: '#5affc0' }}>🔒 stays inside NexusHub</span>}
          <span style={{ flex: 1 }} />{project.product ? <span className="chip">◆ in {project.product}</span> : <><button className="chip mv" data-guide="pj-move" onClick={onMove}>↗ Move to product…</button><button className="chip mv" data-guide="pj-formalize" title="Make a new product; this project, with its chats, becomes its first project" onClick={() => nav(`/products?new=1&project=${project.id}`)}>◆ Formalize as product…</button></>}</Top>
        <div className="body" style={{ minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gridTemplateRows: banner ? 'auto minmax(0,1fr)' : 'minmax(0,1fr)' }}>
          {banner && <div style={{ padding: '10px 10px 0' }}>{banner}</div>}
          <div className="bd"><div className="row" style={{ flex: rowTop ? 4 : 1 }}>{[0, 1, 2].map(b)}</div><div className="row" style={{ flex: rowTop ? 1 : 4 }}>{[3, 4].map(b)}</div></div>
        </div>
      </div>
    </div>
  );
}
