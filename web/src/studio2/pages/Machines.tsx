import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { api, req, type BookingResult, type Calendar, type FleetLoad, type LiveMetrics, type ModelPlatform } from '@/lib/api';
import { Top } from '../frame';
import { ws, type LineupLane } from '../api/workspace';
import { useFrame } from '../frameCtx';
import { useLocation, useNavigate } from 'react-router';
import { Planner } from './Planner';

// Machines (spec: Machines FINAL layout MX3 + features, 19 Nov; mockup docs/superpowers/specs/mockups/machines-guide.html).
// Same markup and classes as the mockup: cards on top, both machines' 24-hour schedules, live console on the right.
// Live numbers come from the call log, the fleet and the calendar; anything not measured reads "—".

const LC = '#5affc0';
const FLOOR = 24;
type Key = 'e' | 'm';
const M: Record<Key, { name: string; note: string; providers: string[]; node: string; quiet: Array<[number, number]> }> = {
  e: { name: 'EdgeXpert-419c (GB10)', note: 'up to 3 models loaded · shared with YUGA standby · CI runner', providers: ['ollama-419c'], node: 'ts-419c', quiet: [[4.5, 7.75], [18 + 10 / 60, 18.75]] },
  m: { name: 'MacBook M5 Max', note: 'shared with LM Studio, Laya and the desktop', providers: ['lmstudio-macbook', 'ollama-macbook'], node: 'ts-macbook', quiet: [] },
};
const uaeHours = (ms: number) => ((ms / 3600_000 + 4) % 24 + 24) % 24;
const uaeDay = (ms: number) => Math.floor((ms + 4 * 3600_000) / 86_400_000);
const hm = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
const isYuga = (model: string) => /koinon/i.test(model);
const short = (label: string) => label.split(' ')[0].toLowerCase();
const lbl = (t: string) => <div style={{ color: 'var(--cy)', fontSize: 10, letterSpacing: '.12em', margin: '12px 0 3px' }}>{t}</div>;
const hrs = <div className="dim" style={{ fontSize: 10, display: 'flex', justifyContent: 'space-between' }}><span>00</span><span>06</span><span>12</span><span>18</span><span>24 UAE</span></div>;
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// server/services/machineReadings.ts: null = not read ("—"), with the reason.
type Readings = {
  gpu: { tempC: number | null; watts: number | null; at: string | null; why: string | null };
  ci: { runner: { name: string; online: boolean; busy: boolean } | null; runnerWhy: string | null; lastRun: { name: string; status: string; conclusion: string | null; at: string; branch: string | null } | null; runWhy: string | null; at: string };
};
type Data = { at: number; fleet: FleetLoad | null; cal: Calendar | null; live: LiveMetrics | null; plat: ModelPlatform | null; avail: Record<string, string[]>; lanes: LineupLane[]; rd: Readings | null; err: string };
const clock = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
type Ov = null | 'ld' | 'ulc' | 'why' | 'book' | 'more' | 'purge' | 'temp' | 'down';

export function Machines() {
  const { sit } = useFrame();
  const [d, setD] = useState<Data>(() => ({ at: Date.now(), fleet: null, cal: null, live: null, plat: null, avail: {}, lanes: [], rd: null, err: '' }));
  const load = useCallback(async () => {
    const r = await Promise.allSettled([api.fleetLoad(), api.calendar(), api.liveMetrics(), api.modelPlatform(), api.providers(), ws.lineup(), req<Readings>('/api/v1/system/machines/readings')]);
    const v = <T,>(x: PromiseSettledResult<T>, prev: T) => (x.status === 'fulfilled' ? x.value : prev);
    setD((p) => ({
      at: Date.now(),
      fleet: v(r[0], p.fleet), cal: v(r[1], p.cal), live: v(r[2], p.live), plat: v(r[3], p.plat),
      lanes: r[5].status === 'fulfilled' ? r[5].value.lanes : p.lanes, rd: v(r[6], p.rd),
      avail: r[4].status === 'fulfilled' ? Object.fromEntries(r[4].value.providers.map((x) => [x.id, (x as { availableModels?: string[] }).availableModels ?? []])) : p.avail,
      err: r.some((x) => x.status === 'rejected') ? 'Some data could not be read; what is shown may be out of date.' : '',
    }));
  }, []);
  useEffect(() => { const first = setTimeout(load, 0), t = setInterval(load, 15_000); return () => { clearTimeout(first); clearInterval(t); }; }, [load]);
  const { fleet, cal, live, plat, avail } = d;
  const g = d.rd?.gpu, ci = d.rd?.ci;
  // CI runner tile: online/offline and busy, then the newest CI run; "—" with the reason on hover when gh can't say.
  const RUN_WORDS: Record<string, string> = { success: 'passed', failure: 'failed', cancelled: 'cancelled', skipped: 'skipped', timed_out: 'timed out' };
  const ciTile = (<>
    <span title={ci?.runnerWhy ?? (ci ? `${ci.runner?.name} · checked ${clock(ci.at)}` : 'not read yet')}>{ci?.runner ? `${ci.runner.online ? 'online' : 'offline'}${ci.runner.online ? (ci.runner.busy ? ' · busy' : ' · idle') : ''}` : '—'}</span>
    <div className="dim" style={{ fontSize: 10, fontWeight: 'normal' }} title={ci?.runWhy ?? ci?.lastRun?.name ?? ''}>last run: {ci?.lastRun ? `${ci.lastRun.status === 'completed' ? RUN_WORDS[ci.lastRun.conclusion ?? ''] ?? ci.lastRun.conclusion ?? '—' : 'running'} · ${clock(ci.lastRun.at)}` : '—'}</div>
  </>);

  // Product extras step 3: Machines › Planner (the execution planner).
  const { pathname } = useLocation(), navTo = useNavigate(), planner = pathname.startsWith('/machines/planner');
  const tabs = <span style={{ display: 'inline-flex', gap: 4, marginLeft: 8 }}>{([['/machines', 'Machines', 'mx-tab'], ['/machines/planner', 'Planner', 'pl-tab']] as const).map(([to, l, g]) => <span key={to} data-guide={g} className={`opt${(to === '/machines/planner') === planner ? ' on' : ''}`} style={{ cursor: 'pointer' }} onClick={() => navTo(to)}>{l}</span>)}</span>;
  const [ov, setOv] = useState<Ov>(null);
  const [mk, setMk] = useState<Key>('e');
  const [lc, setLc] = useState<Key>('e');
  const [ul, setUl] = useState<{ provider: string; model: string; label: string } | null>(null);
  const [toast, setToast] = useState('');
  const [pretend, setPretend] = useState(false); // SIT only: pretend 419c stopped answering
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast(''), 10_000); };
  const open = (o: Ov, k: Key = mk) => { setMk(k); setOv(o); };

  const hosts = (k: Key) => (fleet?.machines ?? []).filter((x) => M[k].providers.includes(x.providerId));
  const memGb = (k: Key) => hosts(k)[0]?.memoryGb ?? null;
  const loaded = (k: Key) => hosts(k).flatMap((h) => (h.loaded ?? []).map((l) => ({ ...l, provider: h.providerId })));
  const online = (k: Key) => !(k === 'e' && pretend) && hosts(k).some((h) => h.online);
  /** null when any loaded model's size is unknown (LM Studio doesn't report it): never guess. */
  const usedGb = (k: Key) => (loaded(k).some((l) => l.gb == null) ? null : loaded(k).reduce((n, l) => n + (l.gb ?? 0), 0));
  const act = (k: Key) => (fleet?.activity ?? []).filter((a) => M[k].providers.includes(a.provider));
  const calls = (k: Key) => act(k).reduce((n, a) => n + a.calls, 0);
  const swaps = (k: Key) => act(k).reduce((n, a) => n + a.modelLoads, 0);
  const median = (k: Key) => { const busiest = [...act(k)].sort((a, b) => b.calls - a.calls)[0]; return busiest?.medianMs ?? null; };
  const running = live ? live.busy.serviceCalls + live.busy.debates + live.busy.exams : null;
  const errorsHour = live ? Object.values(live.hour.total.failures).reduce((n, x) => n + x, 0) : null;
  const jobsOn = (k: Key) => (plat?.deployments ?? []).filter((x) => x.primary && M[k].providers.includes(x.primary.provider) && !x.key.startsWith('seat.')).length;

  // ---------- card (MA1 part of MX3)
  const mem = (k: Key) => {
    const gb = memGb(k);
    if (!gb) return <div className="dim" style={{ fontSize: 12 }}>memory —</div>;
    const used = usedGb(k), free = used === null ? null : Math.max(0, gb - FLOOR - used);
    return (<>
      <div data-guide={`mem-${k}`} style={{ display: 'flex', height: 26, border: '1px solid var(--ln)', fontSize: 10, margin: '4px 0 2px' }}>
        {loaded(k).map((l) => <div key={l.provider + l.model} style={{ flex: l.gb ?? 1, background: '#0d2a2a', borderRight: '1px solid #000', color: LC, padding: '6px 4px', overflow: 'hidden', whiteSpace: 'nowrap' }}>{l.label ?? l.model}</div>)}
        <div style={{ flex: free ?? gb - FLOOR, padding: '6px 4px', color: 'var(--dim)' }}>{free === null ? 'free —' : 'free'}</div>
        <div style={{ flex: FLOOR, background: 'repeating-linear-gradient(45deg,#3a1030 0 5px,#12060f 5px 10px)', color: '#ff9cf7', padding: '6px 4px', whiteSpace: 'nowrap', overflow: 'hidden' }}>{FLOOR} GB floor</div>
      </div>
      <div className="dim" style={{ fontSize: 10 }}>{gb} GB · {used === null ? '—' : used.toFixed(0)} GB loaded · {free === null ? '—' : free.toFixed(0)} GB free above the floor {free === null ? '(a loaded model doesn\'t report its size)' : '(measured)'}</div>
    </>);
  };
  const card = (k: Key) => (
    <div className={`cardx ${online(k) ? '' : 'off'}`} style={{ margin: 0, position: 'relative' }}>
      <span className="tbtn" data-guide={`more-${k}`} style={{ position: 'absolute', right: 10, top: 10 }} onClick={() => open(ov === 'more' && mk === k ? null : 'more', k)}>⋯</span>
      <b style={{ color: 'var(--cy)', fontSize: 15 }}>⌂ {M[k].name}</b><br /><span className="dim" style={{ fontSize: 12 }}>{M[k].note}</span>
      {!online(k) && <div className="bad" style={{ fontSize: 12, marginTop: 4 }}>● not answering{pretend && k === 'e' && <span className="tag">SIT pretend</span>}</div>}
      {lbl('MEMORY NOW')}{mem(k)}
      <div style={{ fontSize: 11, marginTop: 5 }}>
        {k === 'e' ? <span className="dim" title={g?.why ?? ''}>GPU {g?.tempC == null ? '—' : `${g.tempC} °C`}, power {g?.watts == null ? '—' : `${g.watts} W`}{g?.at ? ` · read ${clock(g.at)}` : ''}</span>
          : <span className="dim">temperature —, power — (macOS needs admin rights)</span>}{' '}
        {k === 'e' && <span className="src" data-guide="temp" onClick={() => open('temp', 'e')}>(source)</span>}
      </div>
      <div className="acts" style={{ marginTop: 8 }}>
        <span className="btn gh" style={{ fontSize: 11 }} data-guide={`ld-${k}`} onClick={() => open('ld', k)}>Load / unload…</span>
        <span className="btn gh" style={{ fontSize: 11 }} data-guide={`why-${k}`} onClick={() => open('why', k)}>Why slow?</span>
      </div>
      {lineOf(k)}
    </div>
  );
  // Phase 3b (MC-1, MC-2): this machine's chat-turn line: one at a time, the rest in order; why the next one waits.
  const lineOf = (k: Key) => {
    const l = d.lanes.find((x) => [x.running, ...x.waiting].some((t) => t && M[k].providers.includes(t.provider)));
    if (!l) return <div className="dim" data-guide={`line-${k}`} style={{ fontSize: 11, marginTop: 6 }}>Chat turns: none running or waiting.</div>;
    const goTo = (c: string) => <a href={`/chats/c/${c}`} style={{ color: 'var(--cy)' }}>Which chat?</a>;
    return <div data-guide={`line-${k}`} style={{ fontSize: 11, marginTop: 6 }}>
      {l.running && <div>▶ Running: {l.running.label} · {goTo(l.running.chatId)}</div>}
      {l.parked && <div className="warn">⏸ Next turn parked: {l.parked.reason}</div>}
      {l.waiting.length > 0 && <div className="dim">In line: {l.waiting.length}</div>}
      {l.waiting.map((t, i) => <div key={t.id}>{i + 1}. {t.label} · {goTo(t.chatId)}{i > 0 && <> · <span className="src" onClick={() => ws.front(t.id).then((r) => setD((p) => ({ ...p, lanes: r.lanes }))).catch(() => {})}>Move to front</span></>}</div>)}
    </div>;
  };

  // ---------- schedule (MA3 part)
  const now = d.at;
  const today = uaeDay(now);
  const blocks = (k: Key) => {
    const out: Array<[number, number, string, CSSProperties]> = M[k].quiet.map(([a, b]) => [a, b, 'quiet hours', { background: 'repeating-linear-gradient(45deg,#2a1b3a 0 5px,#0c0814 5px 10px)', color: '#c9a7ff' }]);
    for (const b of cal?.bookings ?? []) {
      if (!M[k].providers.includes(b.provider)) continue;
      const s = Date.parse(b.start), e = Date.parse(b.end);
      if (uaeDay(e - 1) < today || uaeDay(s) > today) continue;
      out.push([uaeDay(s) < today ? 0 : uaeHours(s), uaeDay(e - 1) > today ? 24 : uaeHours(e) || 24, `booked: ${b.what}`, { background: '#3a3214', color: '#ffd15a' }]);
    }
    const dow = WEEKDAY[new Date((today * 86_400_000)).getUTCDay()];
    for (const r of cal?.recurring ?? []) {
      const m = r.when.match(/^(\w+day) (\d\d):(\d\d)/);
      if (!m || m[1] !== dow || !M[k].providers.includes(r.provider)) continue;
      const a = Number(m[2]) + Number(m[3]) / 60;
      out.push([a, Math.min(24, a + Math.max(0.25, r.approxHours ?? 1)), r.what, { background: '#143a2a', color: LC }]);
    }
    return out;
  };
  const day = (k: Key, h: number) => (
    <div style={{ position: 'relative', height: h, background: '#06121a', border: '1px solid var(--ln)', margin: '3px 0' }}>
      {blocks(k).map(([a, b, t, st], i) => <span key={i} title={`${hm(a)}–${hm(b)} ${t}`} style={{ position: 'absolute', top: 0, bottom: 0, left: `${(a / 24) * 100}%`, width: `${((b - a) / 24) * 100}%`, fontSize: 10, padding: 3, overflow: 'hidden', whiteSpace: 'nowrap', ...st }}>{t}</span>)}
      <span style={{ position: 'absolute', top: 0, bottom: 0, left: `${(uaeHours(now) / 24) * 100}%`, width: 2, background: 'var(--mg)' }} />
    </div>
  );

  // ---------- console (MA4 part)
  const tile = (t: string, v: ReactNode, guide?: string) => <div style={{ border: '1px solid var(--ln)', padding: '5px 8px' }} data-guide={guide}><span className="dim" style={{ fontSize: 10 }}>{t}</span><br /><b style={{ fontSize: 17, color: 'var(--cy)' }}>{v}</b></div>;
  const ms = (x: number | null) => (x === null ? '—' : `${(x / 1000).toFixed(1)} s`);
  const down = (['e', 'm'] as Key[]).filter((k) => !online(k));
  const consoleBox = (
    <div className="sp"><h3>Live console</h3>
      <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
        <span className={`tbtn ${lc === 'e' ? 'p' : ''}`} aria-current={lc === 'e' || undefined} style={{ cursor: 'pointer' }} data-guide="lc-e" onClick={() => setLc('e')}>419c</span>
        <span className={`tbtn ${lc === 'm' ? 'p' : ''}`} aria-current={lc === 'm' || undefined} style={{ cursor: 'pointer' }} data-guide="lc-m" onClick={() => setLc('m')}>Mac</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        {tile('Calls, recent', fleet ? calls(lc) : '—')}
        {tile('Median response', ms(median(lc)))}
        {tile('Model swaps, recent', fleet ? swaps(lc) : '—')}
        {tile('Running now, all machines', running ?? '—')}
        {tile('Errors last hour, all', errorsHour ?? '—')}
        {tile('CI runner (419c)', ciTile, 'ci')}
        {tile('Last backup', live?.backup.at ? new Date(live.backup.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—')}
      </div>
      <div className="dim" style={{ fontSize: 10, marginTop: 3 }}>live from the NexusHub call log · "—" until measured</div>
      {lbl('ALERTS')}
      {down.length ? down.map((k) => (
        <div key={k} className="cardx" data-guide="al-open" style={{ borderColor: '#ff5a7a', margin: 0, cursor: 'pointer' }} onClick={() => open('down', k)}>
          <b className="bad">⚠ {k === 'e' ? '419c' : 'Mac'} not answering</b>{pretend && k === 'e' && <span className="tag">SIT pretend</span>}<br />
          <span className="dim" style={{ fontSize: 12 }}>Its jobs moved to backups. Phone alert at 15 min.</span>
        </div>
      )) : <div className="dim" style={{ fontSize: 12 }}>none · health alerts go to the Inbox and your phone</div>}
    </div>
  );

  if (planner) return <Planner tabs={tabs} />;
  return (
    <>
      <Top>
        <b>Machines</b>{tabs}
        {sit && <span className="tbtn" onClick={() => setPretend((x) => !x)} title="SIT only: test the machine-down alert">{pretend ? 'SIT: end the pretend outage' : 'SIT: pretend 419c is down'}</span>}
      </Top>
      <div className="body" style={{ minHeight: 0, overflow: 'hidden', position: 'relative' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 330px', height: '100%' }}>
          <div style={{ padding: 14, display: 'grid', gridTemplateRows: 'auto minmax(0,1fr)', gap: 12, minHeight: 0 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>{card('e')}{card('m')}</div>
            <div className="cardx" style={{ margin: 0 }}>
              {lbl('SCHEDULE · BOTH MACHINES · TODAY · pink line = now')}{hrs}
              <b style={{ fontSize: 12 }}>⌂ 419c</b>{day('e', 140)}<b style={{ fontSize: 12 }}>⌂ Mac</b>{day('m', 140)}
              <div style={{ marginTop: 8 }}><span className="btn pri" data-guide="book" style={{ fontSize: 12 }} onClick={() => open('book')}>📅 Book a window</span>{' '}
                <span className="dim" style={{ fontSize: 12 }}>checks quiet hours and other bookings, then asks you to confirm.</span></div>
              {d.err && <div className="w" style={{ fontSize: 12, marginTop: 6 }}>{d.err}</div>}
            </div>
          </div>
          {consoleBox}
        </div>
        {ov && overlay()}
        {toast && <div className="toast">{toast}</div>}
      </div>
    </>
  );

  function overlay() {
    const close = () => setOv(null);
    const X = <span className="tbtn" style={{ float: 'right' }} onClick={close}>✕</span>;
    const k = mk, name = k === 'e' ? '419c' : 'the Mac';
    const sh = <div className="shade" onClick={close} />;
    if (ov === 'ld') {
      const inMem = loaded(k);
      const can = M[k].providers.filter((p) => p.startsWith('ollama')).flatMap((p) => (avail[p] ?? []).filter((m) => !isYuga(m) && !inMem.some((l) => l.model === m)).map((m) => ({ p, m })));
      return (<div className="ov dr">{X}<h3>Load / unload · {name}</h3>{lbl('LOADED NOW')}
        {inMem.map((l) => (
          <div className="gt" key={l.provider + l.model} style={{ gridTemplateColumns: '1fr auto' }}><span>{l.label ?? l.model} <span className="dim">· {l.gb ?? '—'} GB</span></span>
            {l.provider.startsWith('ollama') ? <span className="btn gh" data-guide={`ul-${short(l.label ?? l.model)}`} style={{ fontSize: 12, margin: 0 }} onClick={() => { setUl({ provider: l.provider, model: l.model, label: l.label ?? l.model }); setOv('ulc'); }}>Unload</span> : <span className="dim" style={{ fontSize: 11 }}>unload in LM Studio</span>}
          </div>))}
        {!inMem.length && <div className="dim">nothing loaded</div>}
        {lbl('CAN LOAD')}
        {can.slice(0, 8).map(({ p, m }) => (
          <div className="gt" key={p + m} style={{ gridTemplateColumns: '1fr auto' }}><span>{m}</span>
            <span className="btn gh" style={{ fontSize: 12, margin: 0 }} onClick={async () => { try { const r = await api.loadModel(p, m); flash(r.message ?? `✓ ${m} loaded`); } catch (e) { flash(`Not loaded: ${e instanceof Error ? e.message : e}`); } await load(); }}>Load</span></div>))}
        {!can.length && <div className="dim">nothing else on this machine</div>}
        <div className="dim" style={{ marginTop: 10 }}>Loading is refused if free memory would drop under {FLOOR} GB, with the reason. YUGA standby memory is never touched.</div></div>);
    }
    if (ov === 'ulc' && ul) return (<>{sh}<div className="ov dlg"><h3>Unload {ul.label} from {name}?</h3>
      <div className="gt"><span>⚠</span><span>Jobs that use it as main or backup move to their next model until it is loaded again.</span></div>
      <div className="gt"><span>⏱</span><span>Calls already running finish first.</span></div>
      <div style={{ marginTop: 12 }}><span className="btn pri" data-guide="c-ok" style={{ fontSize: 12, marginRight: 6 }} onClick={async () => { try { const r = await api.unloadModel(ul.provider, ul.model); flash(r.message ?? `✓ ${ul.label} unloaded`); } catch (e) { flash(`Not unloaded: ${e instanceof Error ? e.message : e}`); } close(); await load(); }}>Unload</span>
        <span className="btn gh" style={{ fontSize: 12 }} onClick={close}>Cancel</span></div></div></>);
    if (ov === 'why') {
      const gb = memGb(k), used = usedGb(k), free = gb === null || used === null ? null : gb - FLOOR - used;
      const likely = swaps(k) >= 3 ? 'models are being swapped in and out' : free !== null && free < 10 ? 'memory is nearly full' : (running ?? 0) > 3 ? 'many jobs are running at once' : null;
      return (<div className="ov dr">{X}<h3>Why slow? · {name}</h3><div className="dim">Plain-words reasons from live numbers. "—" until measured.</div>
        {[['Running now (all machines)', running ?? '—'], ['Model swaps, recent', fleet ? swaps(k) : '—'], ['Median response, busiest model', ms(median(k))], ['Free memory above the floor', free === null ? '—' : `${free.toFixed(0)} GB`]].map(([a, b]) => <div key={a} className="gt" style={{ gridTemplateColumns: '1fr auto' }}><span>{a}</span><b>{b}</b></div>)}
        <div className="cardx" style={{ marginTop: 10 }}><b style={{ color: 'var(--cy)' }}>Most likely:</b> {likely ?? '—'} {!likely && <span className="dim">(nothing stands out in the numbers)</span>}</div></div>);
    }
    if (ov === 'book') return <BookDrawer close={close} done={async (t) => { flash(t); close(); await load(); }} />;
    if (ov === 'more') {
      const run = async (what: string, f: () => Promise<{ message?: string; latencyMs?: number; dryRun?: boolean }>) => {
        try { const r = await f(); flash(r.message ?? (r.latencyMs != null ? `${name} answered in ${r.latencyMs} ms` : `${what}: done`)); } catch (e) { flash(`${what}: ${e instanceof Error ? e.message : e}`); }
        close(); await load();
      };
      return (<div className="menu" style={{ left: k === 'e' ? 380 : 900, top: 50 }}>
        <div data-guide="ping" onClick={() => run('Ping', () => api.pingNode(M[k].node))}>Ping</div>
        <div onClick={() => run('Refresh', () => api.refreshNode(M[k].node).then(() => ({ message: `${name}: status refreshed` })))}>Refresh</div>
        <div onClick={() => run('Speed test', () => api.benchmarkNode(M[k].node))}>Speed test</div>
        <div data-guide="purge" onClick={() => setOv('purge')}>Free GPU memory…</div>
      </div>);
    }
    if (ov === 'purge') return (<>{sh}<div className="ov dlg"><h3>Free GPU memory on {name}?</h3>
      <div className="gt"><span>⚠</span><span>Unloads every model NexusHub loaded there. Calls already running finish first; the next call reloads its model (slower once).</span></div>
      <div className="gt"><span>🔒</span><span>YUGA standby memory is not touched.</span></div>
      <div style={{ marginTop: 12 }}><span className="btn pri" data-guide="c-ok2" style={{ fontSize: 12, marginRight: 6 }} onClick={async () => { try { const r = await api.purgeNode(M[k].node); flash(r.message ?? '✓ memory freed'); } catch (e) { flash(`Not done: ${e instanceof Error ? e.message : e}`); } close(); await load(); }}>Free memory</span>
        <span className="btn gh" style={{ fontSize: 12 }} onClick={close}>Cancel</span></div></div></>);
    if (ov === 'temp') return (<div className="ov pop" style={{ left: 200, top: 300 }}>{X}<h3>Where these numbers will come from</h3>
      <div className="gt"><span>①</span><span>GPU: nvidia-smi on 419c (built in, nothing installed)</span></div>
      <div className="gt"><span>②</span><span>Board: Linux temperature sensors</span></div>
      <div className="gt"><span>③</span><span>Read every minute; "—" if 419c doesn't answer</span></div>
      <div className="gt"><span>ⓘ</span><span>{g?.at ? `Last read ${clock(g.at)}.` : g?.why ?? 'Not read yet.'}</span></div></div>);
    if (ov === 'down') return (<div className="ov dr">{X}<h3 className="bad">{name} is not answering</h3>
      <div className="kv" style={{ gridTemplateColumns: '130px 1fr', borderTop: 0 }}>
        <div>Since</div><div>—</div><div>Jobs on backups</div><div>{jobsOn(k)} jobs whose main runs here</div><div>Phone alert</div><div>at 15 min, and again when it is back</div></div>
      <div style={{ marginTop: 12 }}><span className="btn pri" data-guide="ping2" style={{ fontSize: 12 }} onClick={async () => { try { const r = await api.pingNode(M[k].node); flash(r.latencyMs != null ? `${name} answered in ${r.latencyMs} ms` : r.message ?? 'no answer'); } catch (e) { flash(`No answer: ${e instanceof Error ? e.message : e}`); } }}>Ping again</span></div>
      <div className="dim" style={{ marginTop: 10 }}>Nothing is restarted or installed on {name} from here.</div></div>);
    return null;
  }
}

function BookDrawer({ close, done }: { close: () => void; done: (t: string) => void }) {
  const [base] = useState(() => Date.now());
  // Starts at the next whole hour + 1 (a window can't start in the past); 3 hours long, rolling to tomorrow if needed.
  const [f, setF] = useState(() => {
    const h = Math.floor(((base / 3600_000 + 4) % 24)) + 2, late = h + 3 > 23;
    const pad = (n: number) => `${String(n).padStart(2, '0')}:00`;
    return { provider: 'ollama-419c', day: late ? 1 : 0, from: pad(late ? 9 : h), to: pad(late ? 12 : h + 3), what: 'Stage 2 training' };
  });
  const [res, setRes] = useState<BookingResult | null>(null);
  const when = (dayOff: number, t: string) => `${new Date(base + 4 * 3600_000 + dayOff * 86_400_000).toISOString().slice(0, 10)}T${t}+04:00`;
  const body = { provider: f.provider, start: when(f.day, f.from), end: when(f.day, f.to), what: f.what };
  const key = JSON.stringify(body);
  useEffect(() => { const t = setTimeout(() => { api.bookWindow({ ...JSON.parse(key), dryRun: true }).then(setRes).catch(() => setRes(null)); }, 250); return () => clearTimeout(t); }, [key]);
  const inp = { background: '#03050a', border: '1px solid var(--ln)', color: 'var(--tx)', padding: '4px 6px', font: 'inherit' } as const;
  return (
    <div className="ov dr"><span className="tbtn" style={{ float: 'right' }} onClick={close}>✕</span><h3>📅 Book a window</h3>
      <div className="kv" style={{ gridTemplateColumns: '90px 1fr', borderTop: 0 }}>
        <div>Machine</div><div><select style={inp} value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value })}><option value="ollama-419c">419c</option><option value="lmstudio-macbook">Mac</option></select></div>
        <div>When</div><div><select style={inp} value={f.day} onChange={(e) => setF({ ...f, day: Number(e.target.value) })}><option value={0}>today</option><option value={1}>tomorrow</option><option value={2}>in 2 days</option></select>{' '}
          <input type="time" style={inp} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /> – <input type="time" style={inp} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /> UAE</div>
        <div>Job</div><div><input style={{ ...inp, width: '100%' }} value={f.what} onChange={(e) => setF({ ...f, what: e.target.value })} /></div>
      </div>
      <div style={{ color: 'var(--cy)', fontSize: 10, letterSpacing: '.12em', margin: '12px 0 3px' }}>CHECKS</div>
      {res?.error && <div className="n">{res.error}</div>}
      {res?.checks?.map((c) => <div className="gt" key={c.id}><span className={c.ok === null ? 'w' : c.ok ? 'y' : 'n'}>{c.ok === null ? '⧗' : c.ok ? '✓' : '✗'}</span><span>{c.words}</span></div>)}
      <div style={{ marginTop: 12 }}>
        {res && !res.ok && res.nextFree
          ? <span className="btn pri" data-guide="bk-next" style={{ fontSize: 12, marginRight: 6 }} onClick={() => {
              const s = res.nextFree!.start, e = res.nextFree!.end;
              const dayOff = Math.round((Date.parse(s.slice(0, 10)) - Date.parse(new Date(base + 4 * 3600_000).toISOString().slice(0, 10))) / 86_400_000);
              setF({ ...f, day: dayOff, from: s.slice(11, 16), to: e.slice(11, 16) });
            }}>Next free slot ▸</span>
          : <span className="btn pri" data-guide="bk-ok" style={{ fontSize: 12, marginRight: 6, opacity: res?.ok ? 1 : 0.5 }} onClick={async () => {
              if (!res?.ok) return;
              const r = await api.bookWindow(body);
              done(r.ok ? `✓ Booked: ${f.provider === 'ollama-419c' ? '419c' : 'Mac'} ${f.from}–${f.to} · ${f.what}` : `Not booked: ${r.error ?? 'a check failed'}`);
            }}>Confirm booking</span>}
        <span className="btn gh" style={{ fontSize: 12 }} onClick={close}>Cancel</span>
      </div>
    </div>
  );
}
