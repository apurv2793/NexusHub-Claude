import { useEffect, useState } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router';
import { req, type Health } from '@/lib/api';
import { NAV } from './nav';
import { Placeholder } from './pages/Placeholder';
import { GuidePlayer } from './guide/GuidePlayer';
import { guideFor } from './guide/registry';
import './studio2.css';

/** NexusHub Studio v2 (spec 2026-11-18). Pages arrive one plan at a time; until then each shows a placeholder. */
export default function StudioV2App() {
  useEffect(() => {
    const h = document.documentElement;
    h.classList.remove('studio', 'dark');
    h.classList.add('studio2');
    return () => h.classList.remove('studio2');
  }, []);
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => { req<Health>('/api/v1/system/health').then(setHealth).catch(() => setHealth(null)); }, []);
  const [guideOpen, setGuideOpen] = useState(false);
  const { pathname } = useLocation();
  const guide = guideFor(pathname);

  return (
    <div className="s2-app">
      <nav className="s2-rail" aria-label="Main">
        <span className="lg">N</span>
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === '/'} title={n.label} aria-label={n.label} data-guide={n.guide}
            className={({ isActive }) => (isActive ? 'active' : '')}>{n.icon}</NavLink>
        ))}
      </nav>
      <div className="s2-main">
        {health?.env === 'sit'
          ? <div className="s2-sit" role="status">SIT test copy · changes here never reach the live NexusHub · loading or unloading models is switched off</div>
          : <div />}
        <header className="s2-top">
          <b>{NAV.find((n) => (n.to === '/' ? pathname === '/' : pathname.startsWith(n.to)))?.label ?? 'NexusHub'}</b>
          <button className="s2-chip s2-guide" onClick={() => setGuideOpen(true)} disabled={!guide} title={guide ? 'Step-by-step guide' : 'No guide for this page yet'}>? Guide</button>
        </header>
        <main className="s2-body">
          <Routes>
            <Route index element={<Placeholder title="Home" status="Home arrives in plan 6. Use the rail to reach the pages being tested." />} />
            <Route path="chats/*" element={<Placeholder title="Workspace" status="Chats and projects arrive in plan 6." />} />
            <Route path="products/*" element={<Placeholder title="Products" status="Products arrive in plan 6." />} />
            <Route path="models/*" element={<Placeholder title="Models" status="Models arrives in plan 2." />} />
            <Route path="machines/*" element={<Placeholder title="Machines" status="Machines arrives in plan 3." />} />
            <Route path="recipes/*" element={<Placeholder title="Recipe studio" status="Recipe studio arrives in plan 5." />} />
            <Route path="settings/*" element={<Placeholder title="Settings" status="Settings arrives in plan 4." />} />
            <Route path="*" element={<Placeholder title="Not found" status="This address is not a NexusHub page." />} />
          </Routes>
        </main>
      </div>
      {guideOpen && guide && <GuidePlayer guide={guide} onClose={() => setGuideOpen(false)} />}
    </div>
  );
}
