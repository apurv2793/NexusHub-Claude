import { useEffect } from 'react'
import App from './App.tsx'

/**
 * The old Control Room at /legacy (W7). It uses its own dark tokens, so the Studio class comes off while it is
 * open. Deleting it waits for the owner's yes (docs/UI-AUDIT-2026-11.md).
 */
export default function LegacyApp() {
  useEffect(() => {
    const html = document.documentElement
    html.classList.remove('studio', 'dark', 'light')
    const prev = document.title
    document.title = 'NexusHub · old Control Room'
    return () => {
      html.classList.add('studio')
      document.title = prev
    }
  }, [])
  return <App />
}
