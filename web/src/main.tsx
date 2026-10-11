import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router'
import './index.css'
import App from './App.tsx'
const StudioApp = lazy(() => import('./studio/StudioApp.tsx'))
const CitadelApp = lazy(() => import('./citadel/CitadelApp.tsx'))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        {/* Claude-designed UI (docs/STUDIO-DESIGN.md); the Control Room keeps / */}
        <Route path="/studio/*" element={<Suspense fallback={null}><StudioApp /></Suspense>} />
        {/* The Citadel: every screen as a building (docs/CITADEL-PLAN.md); Studio + Control Room stay as fallback */}
        <Route path="/citadel/*" element={<Suspense fallback={null}><CitadelApp /></Suspense>} />
        <Route path="*" element={<App />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
