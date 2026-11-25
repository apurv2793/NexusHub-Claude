import { useCallback, useEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { api, type FleetLoad, type Health, type RegisterModel, type ServiceOverview } from '@/lib/api';
import { cli, cliOf, isTerm, seatSlot, turnLabel, ws, type Chat, type CliTool, type CliToolName, type Listing, type MoveBody } from '../api/workspace';
import { NotBuilt, Top } from '../frame';
import { aiList, ago, chained, HOUSE_RULES, MODES, productsOf, promptFor, ready, threadsOf, type Project } from './ws/shared';
import { Launcher } from './ws/Launcher';
import { ChatView } from './ws/ChatView';
import { NewProject, ProjectHome } from './ws/Projects';
import '../mockup-css/new-chat-final.css';
import '../mockup-css/existing-chat-final.css';
import '../mockup-css/new-project-final.css';
import '../mockup-css/existing-project-walkthrough.css';

// Workspace (spec: Workspace structure, Side rail, New chat, Moving, Existing chat, New project, Existing project; 19 Nov).
// One side-rail tree on every chat and project screen; chats and projects are saved by server/routes/workspace.ts.
// Local models answer for real (POST /api/v1/models/try); cloud tools wait for the owner's paste until the live
// terminals are built. YUGA is never offered; Kimi is off.

const PCOL: Record<string, string> = { Manifold: '#5affc0', CineForge: '#ff9cf7', Greyspace: '#9be7ff', SIDESHOW: '#ffd15a' };
export type Dlg = { src: { k: 'chat' | 'project'; id: string }; mv: 'new' | 'existing' | 'product'; pname: string; proj: string; prod: string; inProd: string; ack: boolean; drop: string | null };
type Data = { list: Listing; reg: RegisterModel[]; fleet: FleetLoad | null; services: ServiceOverview[]; health: Health | null; now: number; err: string ; tools: CliTool[] | null; lanes: Record<'qwen' | 'agy', string[]> | null};

export function Workspace() {
  const nav = useNavigate();
  const { pathname, search } = useLocation();
  const [, , kind, id] = pathname.split('/'); // /chats/c/<id> · /chats/p/<id> · /chats/new · /chats/projects/new
  const [d, setD] = useState<Data>({ list: { chats: [], projects: [], undo: null }, reg: [], fleet: null, services: [], health: null, now: 0, err: '', tools: null, lanes: null });
  const load = useCallback(async () => {
    const r = await Promise.allSettled([ws.list(), api.modelRegister(), api.fleetLoad(), api.servicesOverview(), api.health(), cli.tools(), cli.laneModels()]);
    const v = <T,>(x: PromiseSettledResult<T>, prev: T) => (x.status === 'fulfilled' ? x.value : prev);
    setD((p) => ({ list: v(r[0], p.list), reg: v(r[1], { models: p.reg }).models, fleet: v(r[2], p.fleet), services: v(r[3], { services: p.services }).services, health: v(r[4], p.health), now: Date.now(), tools: v(r[5], { tools: p.tools ?? [] }).tools, lanes: v(r[6], p.lanes),
      err: r[0].status === 'rejected' ? 'Your chats and projects could not be read; what is shown may be out of date.' : '' }));
  }, []);
  useEffect(() => { const t = setTimeout(load, 0), i = setInterval(load, 60_000); return () => { clearTimeout(t); clearInterval(i); }; }, [load]);
  const { list, reg, fleet, services, now } = d;
  const ais = aiList(reg, fleet, d.tools, d.lanes);
  const products = productsOf(services);

  // the open chat (its answers), kept fresh by the runner while local models answer
  const [chat, setChat] = useState<Chat | null>(null);
  useEffect(() => { if (kind !== 'c' || !id) return; const t = setTimeout(() => { ws.chat(id).then((r) => setChat(r.chat)).catch(() => setChat(null)); }, 0); return () => clearTimeout(t); }, [kind, id]);
  const [busy, setBusy] = useState<Record<string, string>>({});
  const running = useRef(new Set<string>());
  const listRef = useRef(list);
  useEffect(() => { listRef.current = list; }, [list]);
  // Piece 3: a CLI turn's live output per spot ("chat:n:i"), the runs that can be stopped, and the one-shot "▶ Send".
  const [live, setLive] = useState<Record<string, { out: string; id: string }>>({});
  const [started, setStarted] = useState<Set<string>>(new Set()); // chats past the "Ready" check (send automatically)
  const startedRef = useRef(started);
  useEffect(() => { startedRef.current = started; }, [started]);
  const go = useRef(new Set<string>()), again = useRef(new Map<string, number>());
  const TOOL_NAME: Record<CliToolName, string> = { claude: 'Claude Code', kimi: 'Kimi Code' };
  const askCli = async (c: Chat, n: number, i: number): Promise<Chat> => {
    const a = c.entries[n].answers[i], tool = cliOf(a.key) as CliToolName, k = `${c.id}:${n}:${i}`;
    const model = seatSlot(c, a)?.model ?? d.tools?.find((t) => t.tool === tool)?.models[0] ?? '';
    try {
      let r = (await cli.start({ chatId: c.id, tool, model, prompt: a.prompt ?? '', label: turnLabel(a, n), seat: a.seat })).run;
      while (r.state === 'running') {
        setLive((l) => ({ ...l, [k]: { out: r.output.slice(-6000), id: r.id } }));
        await new Promise((ok) => setTimeout(ok, 1000));
        r = (await cli.run(r.id)).run;
      }
      return r.state === 'done' && r.answer
        ? (await ws.answer(c.id, n, i, { state: 'done', text: r.answer, by: 'model', ms: r.ms, machine: `${TOOL_NAME[tool]} · ${model}`, error: null, tokens: r.usage?.output ?? null, tokensIn: r.usage?.input ?? null, tokenSource: r.usage ? 'measured' : null })).chat
        : (await ws.answer(c.id, n, i, { state: 'error', error: r.error ?? `${TOOL_NAME[tool]} gave no answer` })).chat;
    } catch (e) {
      return (await ws.answer(c.id, n, i, { state: 'error', error: e instanceof Error ? e.message : String(e) })).chat;
    } finally {
      setLive((l) => { const x = { ...l }; delete x[k]; return x; });
    }
  };
  const run = useCallback(async (chatId: string, n: number) => {
    if (running.current.has(chatId)) { again.current.set(chatId, n); return; }
    running.current.add(chatId);
    const put = (c: Chat) => setChat((o) => (o?.id === c.id ? c : o));
    try {
      let c = (await ws.chat(chatId)).chat;
      const project = listRef.current.projects.find((p) => p.id === c.projectId);
      for (let i = 0; i < c.entries[n].answers.length; i++) {
        const a = c.entries[n].answers[i];
        if (a.state === 'done' || a.state === 'error' || !ready(c, n, i)) { if (!ready(c, n, i)) break; continue; }
        if (a.kind === 'cloud') {
          if (!a.prompt) { c = (await ws.answer(chatId, n, i, { prompt: promptFor(c, n, i, project) })).chat; put(c); }
          const tool = cliOf(a.key), k = `${chatId}:${n}:${i}`;
          // Owner, 23 Nov: prompts wait for review (✎ Edit, ▶ Send) unless the chat sends automatically after Ready.
          if (tool && !isTerm(tool) && ((c.autoSend && startedRef.current.has(chatId)) || go.current.delete(k))) {
            setBusy((b) => ({ ...b, [chatId]: `${n}:${i}` }));
            c = await askCli(c, n, i);
            put(c);
            if (c.entries[n].answers[i].state === 'error' && chained(c.mode)) break;
            continue;
          }
          if (chained(c.mode)) break;
          continue;
        }
        const [provider, ...rest] = a.key.slice('local:'.length).split('/');
        setBusy((b) => ({ ...b, [chatId]: `${n}:${i}` }));
        try {
          const r = await ws.tryLocal(provider, rest.join('/'), promptFor(c, n, i, project));
          c = (await ws.answer(chatId, n, i, { state: 'done', text: r.answer || '(empty answer)', by: 'model', ms: r.ms ?? null, machine: r.machine ?? null, error: null, tokens: r.tokens ?? null, tokenSource: typeof r.tokens === 'number' ? 'measured' : null })).chat;
        } catch (e) {
          c = (await ws.answer(chatId, n, i, { state: 'error', error: e instanceof Error ? e.message : String(e) })).chat;
        }
        put(c);
        if (c.entries[n].answers[i].state === 'error' && chained(c.mode)) break;
      }
    } finally {
      running.current.delete(chatId);
      setBusy((b) => { const x = { ...b }; delete x[chatId]; return x; });
      load();
      const next = again.current.get(chatId);
      if (next !== undefined) { again.current.delete(chatId); setTimeout(() => run(chatId, next), 0); }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, d.tools]);
  const sendCli = useCallback((chatId: string, n: number, i: number) => { go.current.add(`${chatId}:${n}:${i}`); run(chatId, n); }, [run]);
  const startAuto = useCallback((chatId: string, n: number) => { setStarted((s) => new Set(s).add(chatId)); startedRef.current = new Set(startedRef.current).add(chatId); run(chatId, n); }, [run]);

  // moving (M1 header button, M2 drag in the side rail): one dialog, a pink "will land here" line in the rail
  const [dlg, setDlg] = useState<Dlg | null>(null);
  const [moved, setMoved] = useState<{ dest: string; fresh: string } | null>(null);
  const [err, setErr] = useState('');
  const projById = (pid?: string | null) => list.projects.find((p) => p.id === pid);
  const chatById = (cid: string) => list.chats.find((c) => c.id === cid);
  const openMove = (src: Dlg['src'], preset: Partial<Dlg> = {}) => {
    const c = src.k === 'chat' ? chatById(src.id) : undefined;
    setErr('');
    setDlg({ src, mv: src.k === 'project' ? 'product' : 'new', pname: c?.title ?? '', proj: list.projects.find((p) => p.id !== c?.projectId)?.id ?? '', prod: products[0]?.name ?? '', inProd: 'new', ack: false, drop: null, ...preset });
  };
  const doMove = async () => {
    if (!dlg) return;
    const { src, mv } = dlg;
    const body: MoveBody = src.k === 'project' ? { kind: 'project', id: src.id, product: dlg.prod, ack: dlg.ack }
      : mv === 'new' ? { kind: 'chat', id: src.id, to: 'new', name: dlg.pname }
        : mv === 'existing' ? { kind: 'chat', id: src.id, to: 'project', projectId: dlg.proj, ack: dlg.ack }
          : dlg.inProd === 'new' ? { kind: 'chat', id: src.id, to: 'product', product: dlg.prod, ack: dlg.ack } : { kind: 'chat', id: src.id, to: 'project', projectId: dlg.inProd, ack: dlg.ack };
    try {
      const r = await ws.move(body);
      setD((p) => ({ ...p, list: { chats: r.chats, projects: r.projects, undo: r.undo } }));
      setMoved({ dest: r.dest, fresh: r.fresh });
      setOpen((o) => { const p = r.projects.find((x) => x.id === r.fresh); return { ...o, [r.fresh]: true, ...(p?.product ? { [p.product]: true } : {}) }; });
      setDlg(null);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  const undo = async () => {
    try { const r = await ws.undo(); setD((p) => ({ ...p, list: { chats: r.chats, projects: r.projects, undo: r.undo } })); setMoved(null); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  const banner = moved && list.undo ? (
    <div className="m-newchat" style={{ display: 'contents' }}>
      <div className="sugcard" role="status" style={{ borderColor: '#5affc0', background: 'rgba(90,255,192,.06)', maxWidth: 'none', margin: '0 0 12px' }}>
        <b style={{ color: '#5affc0' }}>✓ Moved to {moved.dest}</b> · it now sits there in the side rail (green "moved" tag). Nothing was deleted.
        <span className="row"><button className="mix" data-guide="mv-undo" onClick={undo}>↶ Undo (10 min)</button></span>
      </div>
    </div>
  ) : null;

  // ---------- side rail tree
  const [open, setOpen] = useState<Record<string, boolean>>({ chats: true, projects: true, products: true });
  const [more, setMore] = useState(false);
  const [q, setQ] = useState('');
  const [drag, setDrag] = useState<Dlg['src'] | null>(null);
  const [hot, setHot] = useState('');
  const match = (s: string) => !q || s.toLowerCase().includes(q.toLowerCase());
  const tw = (k: string) => <span className="tw">{open[k] || q ? '▾' : '▸'}</span>;
  const toggle = (k: string) => setOpen((o) => ({ ...o, [k]: !o[k] }));
  const pv = (() => {
    if (!dlg) return null;
    const c = chatById(dlg.src.id), label = dlg.src.k === 'project' ? projById(dlg.src.id)?.name ?? '' : c?.title ?? '';
    if (dlg.src.k === 'project') return { kind: 'prod', key: dlg.prod, label };
    if (dlg.mv === 'new') return { kind: 'projects', key: '', label: dlg.pname };
    if (dlg.mv === 'existing') return { kind: 'proj', key: dlg.proj, label };
    return dlg.inProd === 'new' ? { kind: 'prod', key: dlg.prod, label } : { kind: 'proj', key: dlg.inProd, label };
  })();
  const ghost = (dd: number, t: string) => <div className="tn ghost" style={{ '--d': dd } as CSSProperties}>↳ {t} · will land here</div>;
  const dropOn = (k: 'new' | 'proj' | 'prod', key = '') => (e: DragEvent) => {
    e.preventDefault();
    const src = drag;
    setDrag(null); setHot('');
    if (!src) return;
    const where = k === 'proj' ? projById(key)?.name ?? '' : k === 'prod' ? key : 'new project';
    if (src.k === 'project') return openMove(src, { mv: 'product', prod: key, drop: where });
    openMove(src, k === 'new' ? { mv: 'new', drop: where } : k === 'proj' ? { mv: 'existing', proj: key, drop: where } : { mv: 'product', prod: key, drop: where });
  };
  const over = (k: 'proj' | 'prod', key: string) => (e: DragEvent) => { if (!drag || (drag.k === 'project' && k !== 'prod')) return; e.preventDefault(); setHot(key); };
  const dragProps = (src: Dlg['src'], can = true) => (can ? { draggable: true, onDragStart: (e: DragEvent) => { e.dataTransfer.setData('text/plain', src.id); setDrag(src); }, onDragEnd: () => { setDrag(null); setHot(''); } } : {});
  const projNode = (p: Project, dd: number) => {
    const isT = pv?.kind === 'proj' && pv.key === p.id, fresh = moved?.fresh === p.id && !!list.undo, cur = kind === 'p' && id === p.id;
    const ts = threadsOf(list, p).filter((c) => match(c.title) || match(p.name)), show = open[p.id] || isT || fresh || !!q || cur || ts.some((c) => kind === 'c' && id === c.id);
    if (q && !match(p.name) && !ts.length) return null;
    return (
      <div key={p.id}>
        <div className={`tn drop${isT || (dlg?.src.id === p.id) ? ' target' : ''}${fresh ? ' fresh' : ''}${hot === p.id ? ' hot' : ''}${cur ? ' on' : ''}`} style={{ '--d': dd } as CSSProperties}
          data-guide={fresh ? 'tr-fresh' : undefined} aria-current={cur || undefined} {...dragProps({ k: 'project', id: p.id }, !p.product)}
          onDragOver={over('proj', p.id)} onDragLeave={() => setHot('')} onDrop={dropOn('proj', p.id)} onClick={() => { setOpen((o) => ({ ...o, [p.id]: true })); nav(`/chats/p/${p.id}`); }}>
          <span className="tw" onClick={(e) => { e.stopPropagation(); toggle(p.id); }}>{show ? '▾' : '▸'}</span><span className="ic">▦</span><span className="tl">{p.name}</span>
          <small>{ts.some((c) => busy[c.id]) && <span className="run">▶ </span>}{threadsOf(list, p).length} tasks</small>
        </div>
        {show && ts.map((c) => (
          <div key={c.id} className={`tn${kind === 'c' && id === c.id ? ' on' : ''}`} aria-current={(kind === 'c' && id === c.id) || undefined} style={{ '--d': dd + 1, fontSize: 12, color: '#9fc4cc' } as CSSProperties} onClick={() => nav(`/chats/c/${c.id}`)}>
            <span className="ic" style={{ color: c.waiting ? 'var(--am)' : 'var(--dim)' }}>{busy[c.id] ? '▶' : c.waiting ? '⧗' : MODES[c.mode].ic}</span><span className="tl">{c.title}</span>
          </div>
        ))}
        {isT && ghost(dd + 1, `✎ ${pv.label} (new task)`)}
      </div>
    );
  };
  const standalone = list.chats.filter((c) => !c.projectId && match(c.title));
  const tree = (
    <div className={`tree${drag ? ' dragging' : ''}`} aria-label="Chats, projects and products">
      <div className="tops">
        <button className={kind === 'new' || !kind ? 'on' : ''} aria-current={kind === 'new' || !kind || undefined} data-guide="ws-new" onClick={() => nav('/chats/new')}>+ New chat</button>
        <button className={kind === 'projects' ? 'on' : ''} aria-current={kind === 'projects' || undefined} data-guide="ws-newproj" onClick={() => nav('/chats/projects/new')}>+ New project</button>
      </div>
      <input className="search" style={{ margin: '0 10px 4px', background: 'transparent', color: 'var(--tx)', font: 'inherit', fontSize: 12, outline: 'none' }} placeholder="⌕ Search chats, projects, products" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search chats, projects, products" />
      {drag && <div className="rhint">Drop on a project or product (or "new project"). Valid drop spots outline in pink.</div>}
      {d.err && <div className="rhint">{d.err}</div>}
      <div className="tscroll">
        <div className="tsec" onClick={() => toggle('chats')}>{tw('chats')} ✎ CHATS <span>{list.chats.filter((c) => !c.projectId).length} standalone</span></div>
        {(open.chats || q) && (more || q ? standalone : standalone.slice(0, 5)).map((c) => (
          <div key={c.id} className={`tn${kind === 'c' && id === c.id ? ' on' : ''}${dlg?.src.id === c.id ? ' target' : ''}`} aria-current={(kind === 'c' && id === c.id) || undefined} style={{ '--d': 1 } as CSSProperties}
            {...dragProps({ k: 'chat', id: c.id })} onClick={() => nav(`/chats/c/${c.id}`)}>
            <span className="ic">{MODES[c.mode].ic}</span><span className="tl">{c.title}</span><small>{busy[c.id] && <span className="run">▶ </span>}{c.waiting ? <span style={{ color: 'var(--am)' }}>⧗ </span> : null}{now ? ago(c.updatedAt, now) : ''}</small>
          </div>
        ))}
        {open.chats && !q && !standalone.length && <div className="tn" style={{ '--d': 1, color: 'var(--dim)', cursor: 'default' } as CSSProperties}>no standalone chats yet</div>}
        {open.chats && !q && standalone.length > 5 && <button className="more" style={{ display: 'block', width: 'calc(100% - 28px)' }} onClick={() => setMore((m) => !m)}>{more ? '▴ Last 5 only' : `▾ See more (${standalone.length - 5})`}</button>}

        <div className="tsec" onClick={() => toggle('projects')}>{tw('projects')} ▦ PROJECTS <span>{list.projects.filter((p) => !p.product).length} standalone</span>
          <button title="New project" aria-label="New project" style={{ marginLeft: 6, color: 'var(--cy)', fontSize: 13 }} onClick={(e) => { e.stopPropagation(); nav('/chats/projects/new'); }}>＋</button></div>
        {(open.projects || q) && <>
          <div className="dz2" onDragOver={(e) => { if (drag?.k === 'chat') e.preventDefault(); }} onDrop={dropOn('new')}>+ drop here: new project</div>
          {pv?.kind === 'projects' && ghost(1, `▦ ${pv.label} (new project)`)}
          {list.projects.filter((p) => !p.product).map((p) => projNode(p, 1))}
        </>}

        <div className="tsec" onClick={() => toggle('products')}>{tw('products')} ◆ PRODUCTS <span>{products.length || '—'}</span></div>
        {(open.products || q) && products.filter((p) => match(p.name) || list.projects.some((x) => x.product === p.name)).map(({ name, services: n }) => {
          const ps = list.projects.filter((x) => x.product === name), isT = pv?.kind === 'prod' && pv.key === name;
          return (
            <div key={name}>
              <div className={`tn drop${isT ? ' target' : ''}${hot === name ? ' hot' : ''}`} style={{ '--d': 1, color: PCOL[name] ?? 'var(--cy)' } as CSSProperties}
                onDragOver={over('prod', name)} onDragLeave={() => setHot('')} onDrop={dropOn('prod', name)} onClick={() => toggle(name)}>
                <span className="tw">{open[name] || q ? '▾' : '▸'}</span><span className="ic" style={{ color: PCOL[name] }}>◆</span><span className="tl">{name}</span><small>{ps.length} project{ps.length === 1 ? '' : 's'} · {n} served</small>
              </div>
              {(open[name] || isT || q) && <>{isT && ghost(2, `${dlg?.src.k === 'project' ? '▦ ' : '▦ new project: '}${pv.label}`)}{ps.map((p) => projNode(p, 2))}</>}
            </div>
          );
        })}
      </div>
    </div>
  );

  // ---------- move dialog (shared by M1 and M2)
  const dialog = (() => {
    if (!dlg) return null;
    const { src } = dlg, c = src.k === 'chat' ? chatById(src.id) : undefined, pj = src.k === 'project' ? projById(src.id) : undefined;
    const set = (x: Partial<Dlg>) => setDlg((o) => (o ? { ...o, ...x } : o));
    const tabs: Array<[Dlg['mv'], string, string]> = c ? [['new', '▦ New project', 'the chat becomes task 1 of a new project'], ['existing', '▦+ Existing project', 'add it to a project you have'], ['product', '◆ Product', 'put it inside a product']] : [['product', '◆ Product', 'the project moves inside a product']];
    const target = projById(dlg.proj), ps = list.projects.filter((p) => p.product === dlg.prod);
    const rules = (prod: string) => (
      <div className="rulebox"><b style={{ color: '#cbb8ff' }}>{prod}'s rules apply from now on:</b><br />· {HOUSE_RULES.join(' · ')}<br />· code changes only through {prod}'s own session<br />
        <span className="dim">{prod}'s own rules </span><NotBuilt what="product rules list" /><br />
        <label style={{ display: 'block', marginTop: 6 }}><input type="checkbox" data-guide="mv-ack" checked={dlg.ack} onChange={(e) => set({ ack: e.target.checked })} /> I understand these rules apply</label></div>
    );
    let L = null, R = null;
    if (dlg.mv === 'new') {
      L = <><div className="fld"><label htmlFor="mv-name">PROJECT NAME</label><input id="mv-name" value={dlg.pname} onChange={(e) => set({ pname: e.target.value })} /></div>
        <div className="fld"><label>BRINGS ALONG</label><div style={{ fontSize: 12.5, lineHeight: 1.8 }}>✓ conversation · ✓ every answer · ✓ run setup<br /><span className="dim">files </span><NotBuilt what="chat files" /></div></div></>;
      R = <><h6>WHAT YOU'LL GET</h6>new project <b>{dlg.pname || '—'}</b> under ▦ Projects, with the chat as task 1<h6>WHAT CHANGES</h6>the project's brief and rules are sent along with every thread</>;
    }
    if (dlg.mv === 'existing') {
      const choices = list.projects.filter((p) => p.id !== c?.projectId);
      L = <><div className="fld"><label>PICK A PROJECT</label></div><div className="lst">{choices.map((p) => <div key={p.id} className={dlg.proj === p.id ? 'on' : ''} aria-current={dlg.proj === p.id || undefined} onClick={() => set({ proj: p.id, ack: false })}>▦ {p.name}<small>{threadsOf(list, p).length} tasks{p.product ? ` · ◆ ${p.product}` : ''}</small></div>)}{!choices.length && <div style={{ cursor: 'default' }} className="dim">no other projects yet</div>}</div></>;
      R = target ? <><h6>WHAT YOU'LL GET</h6><b>{target.name}</b> gets a new task "{c?.title}"{target.product && rules(target.product)}</> : <><h6>WHAT YOU'LL GET</h6>—</>;
    }
    if (dlg.mv === 'product') {
      L = <><div className="fld"><label>PICK A PRODUCT</label></div>
        <div className="prods">{products.map((p) => <button key={p.name} className={dlg.prod === p.name ? 'on' : ''} aria-current={dlg.prod === p.name || undefined} style={{ color: PCOL[p.name] }} onClick={() => set({ prod: p.name, inProd: 'new', ack: false })}>◆ {p.name}</button>)}</div>
        {!products.length && <div className="dim">No products could be read from what NexusHub serves.</div>}
        {c && <div className="fld"><label htmlFor="mv-in">PUT IT IN</label><select id="mv-in" value={dlg.inProd} onChange={(e) => set({ inProd: e.target.value })}><option value="new">a new project inside {dlg.prod}</option>{ps.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>}
        {dlg.prod && rules(dlg.prod)}</>;
      R = <><h6>WHAT YOU'LL GET</h6>{pj ? <>project <b>{pj.name}</b> moves under ◆ {dlg.prod}</> : dlg.inProd === 'new' ? <>a new project <b>{c?.title}</b> under ◆ {dlg.prod}</> : <>a new task in <b>{projById(dlg.inProd)?.name}</b> (◆ {dlg.prod})</>}
        <h6>WHY</h6>products hold projects, so a chat always lands in a project there</>;
    }
    const needAck = dlg.mv === 'product' || (dlg.mv === 'existing' && !!target?.product);
    const can = (!needAck || dlg.ack) && (dlg.mv !== 'new' || !!dlg.pname.trim()) && (dlg.mv !== 'existing' || !!target) && (dlg.mv !== 'product' || !!dlg.prod);
    const close = () => setDlg(null);
    return (
      <div className="m-newchat" style={{ display: 'contents' }}>
        <div className="ov" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
          <div className="dlg" role="dialog" aria-label="Move">
            <div className="dh"><h4>{pj ? `Add "${pj.name}" to a product` : `Move "${c?.title ?? ''}" to…`}</h4>
              {dlg.drop ? <span className="tag" style={{ color: '#ff9cf7' }}>dropped on {dlg.drop}</span> : <span className="tag" style={{ color: 'var(--cy)' }}>from the header button</span>}
              <button className="hbtn" style={{ marginLeft: 'auto' }} onClick={close} aria-label="Close">✕</button></div>
            <div className="opt3" style={{ gridTemplateColumns: `repeat(${tabs.length},1fr)` }}>
              {tabs.map(([k, l, s]) => <button key={k} className={`o3${dlg.mv === k ? ' on' : ''}`} aria-current={dlg.mv === k || undefined} data-guide={`mv-${k}`} onClick={() => set({ mv: k, ack: false })}><b>{l}</b>{s}</button>)}
            </div>
            <div className="db"><div>{L}</div><div className="prevbox">{R}<h6>IN THE SIDE RAIL</h6>the pink "will land here" line shows the exact spot<h6>THE OLD SPOT</h6>{pj ? 'project moves; nothing is copied' : 'the chat leaves where it was'} · undo for 10 min</div></div>
            {err && <div className="disj" role="alert" style={{ margin: '0 16px', color: '#ff9cf7' }}>{err}</div>}
            <div className="df"><span style={{ fontSize: 12, color: 'var(--dim)' }}>Nothing is deleted. Every answer comes along.</span>
              <button className="hbtn" style={{ marginLeft: 'auto' }} onClick={close}>Cancel</button>
              <button className="send pri" data-guide="mv-go" disabled={!can} style={can ? undefined : { opacity: 0.4, cursor: 'not-allowed' }} onClick={doMove}>
                {dlg.mv === 'new' ? 'Create project and move' : dlg.mv === 'existing' ? `Add to ${target?.name ?? '…'}` : `Add to ${dlg.prod || '…'}`}</button></div>
          </div>
        </div>
      </div>
    );
  })();

  // ---------- screens
  const project = kind === 'p' ? projById(id) : undefined;
  const sp = new URLSearchParams(search), preProject = projById(sp.get('project')), spin = sp.get('q');
  const screen = kind === 'c' && id ? (chat && chat.id === id
    ? <ChatView chat={chat} project={projById(chat.projectId)} ais={ais} busy={busy[chat.id]} live={live} started={started.has(chat.id)} sendCli={sendCli} startAuto={startAuto} banner={banner} onChat={setChat} run={run} onMove={() => openMove({ k: 'chat', id: chat.id })} reload={load} />
    : <Msg text={list.chats.some((c) => c.id === id) || !now ? 'Opening the chat…' : 'This chat is not here (it may have been moved or the address is wrong).'} />)
    : kind === 'p' ? (project ? <ProjectHome project={project} list={list} now={now} banner={banner} onMove={() => openMove({ k: 'project', id: project.id })} /> : <Msg text={now ? 'This project is not here.' : 'Opening the project…'} />)
      : kind === 'projects' ? <NewProject ais={ais} fleet={fleet} onCreated={async (p) => { await load(); nav(`/chats/new?project=${p.id}`); }} />
        : <Launcher key={(preProject?.id ?? 'new') + String(ais.some((a) => a.k === 'local')) + (spin ?? '')} ais={ais} fleet={fleet} project={preProject} initialQ={spin ?? undefined} onStart={(c) => { load(); nav(`/chats/c/${c.id}`); run(c.id, 0); }} />;

  return (
    <div style={{ gridRow: 'span 2', display: 'grid', gridTemplateColumns: '250px minmax(0,1fr)', minHeight: 0, minWidth: 0 }}>
      <div className="m-newchat" style={{ display: 'contents' }}>{tree}</div>
      <div style={{ position: 'relative', display: 'grid', minHeight: 0, minWidth: 0 }}>{screen}{dialog}</div>
    </div>
  );
}

function Msg({ text }: { text: string }) {
  return (
    <div className="m-chat" style={{ display: 'contents' }}>
      <div className="main" style={{ gridTemplateRows: '44px minmax(0,1fr)' }}><Top><b>Workspace</b></Top><div style={{ display: 'grid', placeItems: 'center', color: 'var(--dim)', fontSize: 14 }}>{text}</div></div>
    </div>
  );
}
