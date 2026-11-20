import { lazy, Suspense, useEffect, useState } from 'react';
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router';
import { req, type Health } from '@/lib/api';
import { NAV } from './nav';
import { Placeholder } from './pages/Placeholder';
import { GuidePlayer } from './guide/GuidePlayer';
import { guideFor } from './guide/registry';
import { GuideCtx } from './frameCtx';
import './studio2.css';
import './studio2-app.css';

const Models = lazy(() => import('./pages/Models').then((m) => ({ default: m.Models })));
const Settings = lazy(() => import('./pages/Settings').then((m) => ({ default: m.Settings })));
const Home = lazy(() => import('./pages/Home').then((m) => ({ default: m.Home })));
const Workspace = lazy(() => import('./pages/Workspace').then((m) => ({ default: m.Workspace })));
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
  }, []);
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => { req<Health>('/api/v1/system/health').then(setHealth).catch(() => setHealth(null)); }, []);
  const [guideOpen, setGuideOpen] = useState(false);
  const { pathname, search } = useLocation();
  const nav = useNavigate();
  // Settings › Guides › ▶ Replay opens a page with ?guide=1
  const replay = new URLSearchParams(search).get('guide') === '1';
  const closeGuide = () => { setGuideOpen(false); if (replay) nav(pathname, { replace: true }); };
  // Appearance: motion and density apply everywhere (Settings saves them; nx-settings says they changed)
  const [look, setLook] = useState<Record<string, string>>({});
  useEffect(() => {
    const get = () => { req<{ values: Record<string, string> }>('/api/v1/settings').then((r) => setLook(r.values)).catch(() => {}); };
    const t = setTimeout(get, 0);
    window.addEventListener('nx-settings', get);
    return () => { clearTimeout(t); window.removeEventListener('nx-settings', get); };
  }, []);
  const guide = guideFor(pathname);
  const sit = health?.env === 'sit';

  return (
    <GuideCtx.Provider value={{ open: () => setGuideOpen(true), has: !!guide, sit }}>
      <div className={`s2${look['appearance.motion'] === 'reduced' ? ' reduced' : ''}${look['appearance.density'] === 'compact' ? ' compact' : ''}`}>
        <div className="app" style={{ gridTemplateColumns: '56px minmax(0,1fr)' }}>
          <nav className="rail" aria-label="Main">
            <span className="lg">N</span>
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.to === '/'} aria-label={n.label} data-l={n.label} data-guide={n.guide}
                className={({ isActive }) => (isActive ? 'active' : '')}>
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={n.icon} /></svg></NavLink>
            ))}
          </nav>
          <div className="main" style={{ gridTemplateRows: `${sit ? 'auto ' : ''}44px minmax(0,1fr)` }}>
            {sit && <div className="sitbar" role="status">SIT test copy · changes here never reach the live NexusHub · loading or unloading models is switched off</div>}
            <Suspense fallback={<><div className="top" /><div className="body" /></>}>
              <Routes>
                <Route index element={<Home />} />
                <Route path="chats/*" element={<Workspace />} />
                <Route path="products/*" element={<Products />} />
                <Route path="toolbelt/*" element={<Toolbelt />} />
                <Route path="models/*" element={<Models />} />
                <Route path="machines/*" element={<Machines />} />
                <Route path="recipes/*" element={<Recipes />} />
                <Route path="settings/*" element={<Settings />} />
                <Route path="*" element={<Placeholder title="Not found" status="This address is not a NexusHub page." />} />
              </Routes>
            </Suspense>
          </div>
        </div>
        {(guideOpen || replay) && guide && <GuidePlayer guide={guide} onClose={closeGuide} />}
      </div>
    </GuideCtx.Provider>
  );
}
