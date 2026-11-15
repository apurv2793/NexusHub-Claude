import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router'
import './index.css'
import { studioRedirect } from '../../shared/paths.ts'

// W7 (15 Nov 2026): Studio is the app at /. The old Control Room moved to /legacy (kept until the owner retires
// it). Both are separate downloads, so the first page paints without the other app's code (D2).
const StudioApp = lazy(() => import('./studio/StudioApp.tsx'))
const LegacyApp = lazy(() => import('./LegacyApp.tsx'))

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
    <BrowserRouter>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/legacy/*" element={<LegacyApp />} />
          <Route path="/studio/*" element={<OldStudioLink />} />
          <Route path="*" element={<StudioApp />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  </StrictMode>,
)
