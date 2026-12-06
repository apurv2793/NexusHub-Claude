import { lazy, Suspense, useEffect, useState } from 'react';
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router';
import { req, type Health } from '@/lib/api';
import { productsApi } from './api/products';
import { NAV } from './nav';
import { Placeholder } from './pages/Placeholder';
import { GuidePlayer } from './guide/GuidePlayer';
import { GUIDE_LIST, guideFor } from './guide/registry';
import { Ask, Ghost, Nudge, Threads } from './guide/Helper';
import { runJourney, type JourneyRow } from './guide/journey';
import { GuideCtx, type HelpMode, type Stopping } from './frameCtx';
import './studio2.css';
import './studio2-app.css';
import { startTheme } from './theme';

const Models = lazy(() => import('./pages/Models').then((m) => ({ default: m.Models })));
const Settings = lazy(() => import('./pages/Settings').then((m) => ({ default: m.Settings })));
const Home = lazy(() => import('./pages/Home').then((m) => ({ default: m.Home })));
const Workspace = lazy(() => import('./pages/Workspace').then((m) => ({ default: m.Workspace })));
const DockWindow = lazy(() => import('./pages/ws/Dock').then((m) => ({ default: m.DockWindow })));
const Machines = lazy(() => import('./pages/Machines').then((m) => ({ default: m.Machines })));
const Products = lazy(() => import('./pages/Products').then((m) => ({ default: m.Products })));
const Toolbelt = lazy(() => import('./pages/Toolbelt').then((m) => ({ default: m.Toolbelt })));
const Recipes = lazy(() => import('./pages/Recipes').then((m) => ({ default: m.Recipes })));

/**
 * NexusHub Studio v2 (spec 2026-11-18). The frame and pages reuse the owner-approved mockups' markup and classes
 * (studio2.css is generated from those mockups), so what is tested in SIT is the agreed design.
 */
export default function StudioV2App() {
  useEffect(() => {
    const h = document.documentElement;
    h.classList.remove('studio', 'dark');
    h.classList.add('studio2');
    startTheme(); // phase 11: the saved theme
  }, []);
  const [ready, setReady] = useState(false); // step 10: the made products are on the list before any page reads it
  useEffect(() => { let live = true; const go = () => { if (live) setReady(true); }; productsApi.list().then(go, go); return () => { live = false; }; }, []);
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => { req<Health>('/api/v1/system/health').then(setHealth).catch(() => setHealth(null)); }, []);
  const [mode, setMode] = useState<HelpMode | null>(null), [from, setFrom] = useState(0);
  const { pathname, search } = useLocation();
  const nav = useNavigate();
  // Settings › Guides › ▶ Replay and the ⌘/ sources open a page with ?guide=1 (&step=N); ✦ Show me with ?show=1
  const qs = new URLSearchParams(search), linked: HelpMode | null = qs.get('show') === '1' ? 'show' : qs.get('guide') === '1' ? 'guide' : null;
  const at = Math.max(0, Number(qs.get('step') ?? 1) - 1);
  const open = (m: HelpMode = 'guide', i = 0) => { setFrom(i); setMode(m); };
  const close = () => { setMode(null); if (linked) nav(pathname, { replace: true }); };
  useEffect(() => { // ⌘/ (Ctrl-/ off a Mac) asks from any page
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key === '/') { e.preventDefault(); setMode('ask'); } };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, []);
  // Settings › Guides › "Check every guide": the journey test on the real pages (nx-journey starts it)
  const [journey, setJourney] = useState<{ rows: JourneyRow[]; done: boolean } | null>(null);
  useEffect(() => {
    const go = () => { setMode(null); setJourney({ rows: [], done: false });
      void runJourney(GUIDE_LIST, (p) => nav(p), (r) => setJourney((j) => ({ rows: [...(j?.rows ?? []), r], done: false }))).finally(() => setJourney((j) => ({ rows: j?.rows ?? [], done: true }))); };
    addEventListener('nx-journey', go);
    return () => removeEventListener('nx-journey', go);
  }, [nav]);
  // Appearance: motion and density apply everywhere (Settings saves them; nx-settings says they changed)
  const [look, setLook] = useState<Record<string, string>>({});
  useEffect(() => {
    const get = () => { req<{ values: Record<string, string> }>('/api/v1/settings').then((r) => setLook(r.values)).catch(() => {}); };
    const t = setTimeout(get, 0);
    window.addEventListener('nx-settings', get);
    return () => { clearTimeout(t); window.removeEventListener('nx-settings', get); };
  }, []);
  // Phase 10 (FG-1): the stopped runs for the rail badge and the counter, read every 20 s and on every page change.
  const [stopping, setStopping] = useState<Stopping>([]);
  useEffect(() => {
    const get = () => { req<{ items: Array<Omit<Stopping[number], 'stops' | 'title' | 'at'> & { stops: boolean; title?: string; at?: string | null }> }>('/api/v1/needs').then((r) => setStopping(r.items.filter((x) => x.stops).map((x) => ({ key: x.key, stops: true as const, at: x.at ?? null, title: x.title ?? 'A run waits for you', why: x.why, link: x.link })))).catch(() => {}); };
    const first = setTimeout(get, 0), t = setInterval(get, 20_000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [pathname]);
  // The browser tab names the page (walkthrough, 7 Dec: it said "NexusHub · Today" everywhere).
  useEffect(() => { const n = NAV.find((x) => (x.to === '/' ? pathname === '/' : pathname.startsWith(x.to))); document.title = n ? `${n.label} · NexusHub` : 'NexusHub'; }, [pathname]);
  const guide = guideFor(pathname);
  const sit = health?.env === 'sit';

  return (
    <GuideCtx.Provider value={{ open, has: !!guide, sit, stopping }}>
      <div className={`s2${look['appearance.motion'] === 'reduced' ? ' reduced' : ''}${look['appearance.density'] === 'compact' ? ' compact' : ''}`}>
        <div className="app" style={{ gridTemplateColumns: '56px minmax(0,1fr)' }}>
          <nav className="rail" aria-label="Main">
            <span className="lg">N</span>
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.to === '/'} aria-label={n.label} data-l={n.label} data-guide={n.guide}
                className={({ isActive }) => (isActive ? 'active' : '')}>
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={n.icon} /></svg>
                {n.to === '/' && stopping.length > 0 && <span data-guide="home-badge" aria-label={`${stopping.length} waiting for you`} style={{ position: 'absolute', top: 2, right: 2, minWidth: 16, height: 16, borderRadius: 8, background: '#ff5a7a', color: '#06141b', fontSize: 10, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 3px' }}>{stopping.length}</span>}</NavLink>
            ))}
          </nav>
          <div className="main" style={{ gridTemplateRows: `${sit ? 'auto ' : ''}44px minmax(0,1fr)` }}>
            {sit && <div className="sitbar" role="status">SIT test copy · changes here never reach the live NexusHub · loading or unloading models is switched off</div>}
            <Suspense fallback={<><div className="top" /><div className="body" /></>}>
              {ready && <Routes>
                <Route index element={<Home />} />
                <Route path="chats/*" element={<Workspace />} />
                <Route path="products/*" element={<Products />} />
                <Route path="toolbelt/*" element={<Toolbelt />} />
                <Route path="models/*" element={<Models />} />
                <Route path="machines/*" element={<Machines />} />
                <Route path="recipes/*" element={<Recipes />} />
                <Route path="settings/*" element={<Settings />} />
                <Route path="dock" element={<DockWindow />} />
                <Route path="*" element={<Placeholder title="Not found" status="This address is not a NexusHub page." />} />
              </Routes>}
            </Suspense>
          </div>
        </div>
        {(mode ?? linked) === 'guide' && guide && <GuidePlayer key={`${guide.page}-${mode ? from : at}`} guide={guide} start={mode ? from : at} onClose={close} onShow={(i) => open('show', i)} />}
        {(mode ?? linked) === 'show' && guide && <Ghost key={guide.page} guide={guide} start={mode ? from : at} onClose={close} onHandOver={(i) => open('guide', i)} />}
        {mode === 'threads' && guide && <Threads guide={guide} onClose={close} />}
        {mode === 'ask' && <Ask page={guide?.page} onClose={close} />}
        {!mode && !journey && <Nudge items={stopping} />}
        {journey && <div className="s2-journey" role="status" data-guide="journey-box">
          <b>JOURNEY CHECK · {journey.done ? 'done' : 'running'}</b> {journey.rows.filter((r) => r.result === 'pass').length} found · {journey.rows.filter((r) => r.result === 'missing').length} missing · {journey.rows.filter((r) => r.result === 'needs').length} need data · of {GUIDE_LIST.reduce((n, g) => n + g.steps.length, 0)}
          {journey.rows.filter((r) => r.result !== 'pass').map((r) => <div key={`${r.page}-${r.step}`} className={r.result === 'missing' ? 'warn' : 'dim'}>{r.page} step {r.step} · {r.title}: {r.result === 'missing' ? 'control not found' : `needs ${r.needs}`}</div>)}
          {journey.done && <button onClick={() => setJourney(null)}>Close</button>}
        </div>}
      </div>
    </GuideCtx.Provider>
  );
}
