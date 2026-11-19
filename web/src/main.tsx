import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router'
import './index.css'
import { studioRedirect } from '../../shared/paths.ts'

// W7 (15 Nov 2026): Studio is the app at /. The old Control Room moved to /legacy (kept until the owner retires
// it). Both are separate downloads, so the first page paints without the other app's code (D2).
const StudioApp = lazy(() => import('./studio/StudioApp.tsx'))
const LegacyApp = lazy(() => import('./LegacyApp.tsx'))
// Studio v2 (spec 2026-11-18) is the app at /. Studio v1 stays at /classic (/v1 is the API gateway's) until v2 passes UAT (owner, 19 Nov): it runs
// under its own basename, so its links ("/runs", "/models"…) keep working unchanged.
const StudioV2App = lazy(() => import('./studio2/StudioV2App.tsx'))
const V1 = location.pathname === '/classic' || location.pathname.startsWith('/classic/')

/** Old /studio/... links and bookmarks land on the same page at its new address (the server redirects too). */
function OldStudioLink() {
  const { pathname, search, hash } = useLocation()
  return <Navigate to={studioRedirect(pathname + search + hash)} replace />
}

/** The light loading screen, matching the one in index.html, while a page's code arrives. */
function Loading() {
  return (
    <div className="nx-boot" role="status" aria-live="polite">
      <span className="nx-boot-mark">NX</span>
      <span>Loading NexusHub…</span>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={V1 ? '/classic' : undefined}>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/legacy/*" element={<LegacyApp />} />
          <Route path="/studio/*" element={<OldStudioLink />} />
          <Route path="*" element={V1 ? <StudioApp /> : <StudioV2App />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  </StrictMode>,
)
