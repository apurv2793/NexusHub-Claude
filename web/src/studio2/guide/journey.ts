import { stepPath, type Guide } from './registry';

export const find = (t: string) => document.querySelector(`[data-guide="${t}"]`);
export type JourneyRow = { page: string; step: number; title: string; result: 'pass' | 'missing' | 'needs'; needs?: string };
/** The journey test on the real page: each guide in order, each step's control must show (clicked only where the step
 *  only opens, closes or moves: `act: 'click'`). Returns one row per step. */
export async function runJourney(guides: Guide[], nav: (p: string) => void, onRow: (r: JourneyRow) => void) {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  for (const g of guides) {
    nav(g.path); await wait(600);
    for (const [i, s] of g.steps.entries()) {
      const p = stepPath(g, s);
      if (location.pathname !== p && !location.pathname.startsWith(`${p}/`)) { nav(p); await wait(600); }
      let el: Element | null = null;
      // by the clock, not by count: a hidden tab slows timers to one a second or less
      for (const end = Date.now() + 4000; !(el = find(s.target)) && Date.now() < end;) await wait(100);
      onRow({ page: g.page, step: i + 1, title: s.title, result: el ? 'pass' : s.needs ? 'needs' : 'missing', needs: s.needs });
      // a real click event: canvas parts are SVG, which has no .click()
      if (el && s.act === 'click') { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); await wait(400); }
    }
  }
}
