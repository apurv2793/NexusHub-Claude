import { req } from '@/lib/api';
import { mapColour, THEMES, type ThemeSpec } from '../../../shared/theme.ts';

// Phase 11 (ST-3 C, VS-1): applying a theme. Every colour in the Studio v2 stylesheets (all scoped under .s2) is
// swapped, once, for a slot var(--tN, its own colour); a theme then fills the slots from shared/theme.ts. Holo fills
// none, so the approved design is exactly what it was. Tool colours map to themselves. Stylesheets a page loads later
// are swapped when they arrive.
// ponytail: colours written inline in a page's code are not themed yet; on light themes a few accents keep their neon.
const COLOUR = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g;
const slots: string[] = [], seen = new Map<string, number>();
let current: ThemeSpec = { base: 'holo' };

function swap() {
  const walk = (rs: CSSRuleList) => {
    for (const r of Array.from(rs)) {
      if (r instanceof CSSStyleRule) {
        if (!r.selectorText.includes('.s2')) continue;
        const st = r.style;
        for (let i = 0; i < st.length; i++) {
          const p = st[i], v = st.getPropertyValue(p);
          if (!v || v.includes('var(--t')) continue;
          const nv = v.replace(COLOUR, (c) => { let k = seen.get(c); if (k === undefined) { k = slots.length; slots.push(c); seen.set(c, k); } return `var(--t${k}, ${c})`; });
          if (nv !== v) st.setProperty(p, nv, st.getPropertyPriority(p));
        }
      } else if ('cssRules' in r) walk((r as CSSGroupingRule).cssRules);
    }
  };
  for (const sheet of Array.from(document.styleSheets)) { try { walk(sheet.cssRules); } catch { /* another site's sheet (fonts) */ } }
}
const isPlain = (t: ThemeSpec) => t.base === 'holo' && !t.hue && (!t.contrast || t.contrast === 1);
export function applyTheme(t: ThemeSpec) {
  current = t;
  if (!isPlain(t)) swap();
  let el = document.getElementById('nx-theme') as HTMLStyleElement | null;
  if (!el) { el = document.createElement('style'); el.id = 'nx-theme'; document.head.appendChild(el); }
  el.textContent = isPlain(t) ? '' : `html.studio2{${slots.map((c, i) => `--t${i}:${mapColour(c, t)}`).join(';')}}`;
}
let watching = false;
/** Load the saved theme and keep later stylesheets themed too. */
export function startTheme() {
  void req<{ theme: ThemeSpec }>('/api/v1/theme').then((r) => applyTheme(r.theme), () => undefined);
  if (watching) return;
  watching = true;
  new MutationObserver((ms) => {
    for (const m of ms) for (const n of Array.from(m.addedNodes)) {
      if (n instanceof HTMLStyleElement && n.id !== 'nx-theme') applyTheme(current);
      if (n instanceof HTMLLinkElement && n.rel === 'stylesheet') n.addEventListener('load', () => applyTheme(current), { once: true });
    }
  }).observe(document.head, { childList: true });
}
export const themeApi = {
  get: () => req<{ theme: ThemeSpec; custom: ThemeSpec[]; made: typeof THEMES }>('/api/v1/theme'),
  put: (theme: ThemeSpec, save = false) => req<{ theme: ThemeSpec; custom: ThemeSpec[] }>('/api/v1/theme', { method: 'PUT', body: JSON.stringify({ theme, save }) }),
};
