/**
 * W7 (15 Nov 2026): Studio moved from /studio to the site root. Where an old /studio link now lives:
 * /studio → /, /studio/runs/x?tab=1 → /runs/x?tab=1. Always a path on this site: leading slashes collapse
 * to one, so "/studio//evil.example" can never become a link to another site.
 */
export function studioRedirect(url: string): string {
  const rest = url.replace(/^\/studio(?=\/|\?|#|$)/, '');
  const path = ('/' + rest).replace(/^[/\\]+/, '/');
  return path.startsWith('/?') || path.startsWith('/#') || path === '/' ? path : path.replace(/\/$/, '') || '/';
}
