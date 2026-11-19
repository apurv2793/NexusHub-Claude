import { lazy, Suspense, useEffect, useState } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router';
import { req, type Health } from '@/lib/api';
import { NAV } from './nav';
import { Placeholder } from './pages/Placeholder';
import { GuidePlayer } from './guide/GuidePlayer';
import { guideFor } from './guide/registry';
import { GuideCtx } from './frameCtx';
import './studio2.css';
import './studio2-app.css';

const Models = lazy(() => import('./pages/Models').then((m) => ({ default: m.Models })));
const Machines = lazy(() => import('./pages/Machines').then((m) => ({ default: m.Machines })));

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
  const { pathname } = useLocation();
  const guide = guideFor(pathname);
  const sit = health?.env === 'sit';

  return (
    <GuideCtx.Provider value={{ open: () => setGuideOpen(true), has: !!guide, sit }}>
      <div className="s2">
        <div className="app" style={{ gridTemplateColumns: '56px minmax(0,1fr)' }}>
          <nav className="rail" aria-label="Main">
            <span className="lg">N</span>
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.to === '/'} title={n.label} aria-label={n.label} data-guide={n.guide}
                className={({ isActive }) => (isActive ? 'active' : '')}>{n.icon}</NavLink>
            ))}
          </nav>
          <div className="main" style={{ gridTemplateRows: `${sit ? 'auto ' : ''}44px minmax(0,1fr)` }}>
            {sit && <div className="sitbar" role="status">SIT test copy · changes here never reach the live NexusHub · loading or unloading models is switched off</div>}
            <Suspense fallback={<><div className="top" /><div className="body" /></>}>
              <Routes>
                <Route index element={<Placeholder title="Home" status="Home arrives in plan 6." />} />
                <Route path="chats/*" element={<Placeholder title="Workspace" status="Chats and projects arrive in plan 6." />} />
                <Route path="products/*" element={<Placeholder title="Products" status="Products arrive in plan 6." />} />
                <Route path="models/*" element={<Models />} />
                <Route path="machines/*" element={<Machines />} />
                <Route path="recipes/*" element={<Placeholder title="Recipe studio" status="Recipe studio arrives in plan 5." />} />
                <Route path="settings/*" element={<Placeholder title="Settings" status="Settings arrives in plan 4." />} />
                <Route path="*" element={<Placeholder title="Not found" status="This address is not a NexusHub page." />} />
              </Routes>
            </Suspense>
          </div>
        </div>
        {guideOpen && guide && <GuidePlayer guide={guide} onClose={() => setGuideOpen(false)} />}
      </div>
    </GuideCtx.Provider>
  );
}
