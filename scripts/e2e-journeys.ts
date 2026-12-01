// End-to-end journey test (owner, 19 Nov): plays every page's "? Guide" as a user would — one page load, steps in
// order on its own address; each step's control must be on screen, and a step marked `act: 'click'` must do something
// when clicked, with no error. Saves and real work are answered locally (scripts/e2e-cdp.mjs), so SIT is not changed.
//   npx tsx scripts/e2e-journeys.ts [base=http://127.0.0.1:3400]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openBrowser, sleep } from './e2e-cdp.mjs';
import { GUIDE_LIST, stepPath } from '../shared/guides/index.ts';

const BASE = process.argv[2] || 'http://127.0.0.1:3400';
// Phase 12: guide steps say which ones are clicked (`act: 'click'`, only opens, closes or moves) and which need data
// SIT may not hold (`needs`). Nothing is saved: every save and real-work request stays blocked (e2e-cdp BLOCK).
const b = await openBrowser(BASE, Number(process.env.E2E_CDP_PORT || 9334));
const js = (s: string) => b.evalJs(s);

// What a person does before some steps (run scripts/e2e-seed.ts first for the data): pick seats and Debate in New
// chat, press Promote…, Confirm (answered locally), the SIT "pretend" switches, the next free booking slot, the seeded
// published recipe. Each runs once, before its step's control is looked for.
const tap = (sel: string) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); return true; })()`);
const tapText = (sel: string, re: string) => js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => new RegExp(${JSON.stringify(re)}).test(x.textContent)); if (!e) return false; e.click(); return true; })()`);
const PREP: Record<string, () => Promise<unknown>> = {
  'lc-next': () => js(`(async () => { // seat 1 a cloud AI (Claude), Kimi in a seat, nothing else, Debate as the type
    const w = (ms) => new Promise((r) => setTimeout(r, ms)), blocks = () => [...document.querySelectorAll('button[aria-pressed]')].filter((b) => b.querySelector('b'));
    const name = (b) => b.querySelector('b').textContent;
    for (const re of [/^Claude/, /^Kimi/]) { const b = blocks().find((x) => re.test(name(x))); if (b && b.getAttribute('aria-pressed') !== 'true') { b.click(); await w(300); } }
    for (const b of blocks()) if (b.getAttribute('aria-pressed') === 'true' && !/^(Claude|Kimi)/.test(name(b))) { b.click(); await w(300); }
    if (!document.querySelector('[data-guide="tm-debate"]')) { document.querySelector('[data-guide="lc-type"]')?.click(); await w(300); }
    document.querySelector('[data-guide="tm-debate"]')?.click(); await w(300); return true; })()`),
  'tp-ok': () => tap('[data-guide="tp-nexushub.drafter"]'),
  'toast-act': () => tap('[data-guide="tp-ok"]'),
  'al-see': () => tapText('.s2 .tbtn', 'pretend a main model is down'),
  'bk-ok': () => tap('[data-guide="bk-next"]'),
  'al-open': () => tapText('.s2 .tbtn', 'pretend 419c is down'),
  'rc-run-checks': () => js(`[...document.querySelectorAll('.it')].find((e) => e.querySelector('b')?.textContent === 'E2E · published recipe')?.click()`),
};
const prepped = new Set<string>();

type Row = { page: string; step: number; title: string; target: string; result: string; note: string };
const rows: Row[] = [];
const covered: Record<string, Set<string>> = {};
for (const guide of GUIDE_LIST) {
  const page = guide.page;
  covered[page] = new Set();
  await b.go(guide.path, 3500);
  for (let i = 0; i < guide.steps.length; i++) {
    const st = guide.steps[i], n = i + 1, at = stepPath(guide, st);
    if (!(await js(`location.pathname === ${JSON.stringify(at)} || location.pathname.startsWith(${JSON.stringify(at + '/')})`))) await b.go(at, 3000);
    if (PREP[st.target] && !prepped.has(st.target)) { prepped.add(st.target); await PREP[st.target](); await sleep(1200); }
    await sleep(400);
    b.take();
    const click = st.act === 'click';
    const pre = await js(`(() => { const e = document.querySelector('[data-guide="${st.target}"]'); if (!e) return null;
      const nb = /not built yet/.test(e.nextElementSibling?.className === 'tag' ? e.nextElementSibling.textContent : '');
      window.__mut = 0; window.__obs?.disconnect(); window.__obs = new MutationObserver((m) => { window.__mut += m.length; }); window.__obs.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
      window.__url = location.href; ${click ? "e.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));" : ''} return { nb }; })()`);
    if (!pre) {
      rows.push({ page, step: n, title: st.title, target: st.target, result: st.needs ? 'needs data' : 'FAIL', note: st.needs ? `needs ${st.needs}` : 'its button is not on screen' });
      continue;
    }
    covered[page].add(st.target);
    await sleep(click ? 1200 : 200);
    const after = await js(`({ mut: window.__mut || 0, url: location.href !== window.__url, toast: document.querySelector('.toast')?.textContent || '' })`);
    const { net, errors } = b.take();
    const effect = !click || after.mut > 0 || after.url || net.length > 0;
    const result = errors.length ? 'FAIL' : pre.nb ? 'not built yet (declared)' : effect ? 'pass' : 'FAIL';
    rows.push({ page, step: n, title: st.title, target: st.target, result,
      note: [errors.join('; '), !effect ? 'the click did nothing' : '', net.filter((x) => x.blocked).map((x) => `${x.method} ${x.url} answered locally`).join('; '), after.toast && `toast: ${after.toast.slice(0, 80)}`].filter(Boolean).join(' · ') });
  }
}
b.close();
const out = path.join(process.env.E2E_OUT || os.tmpdir(), 'e2e-journeys.json');
fs.writeFileSync(out, JSON.stringify({ rows, covered: Object.fromEntries(Object.entries(covered).map(([k, v]) => [k, [...v]])) }, null, 1));
for (const { page } of GUIDE_LIST) {
  const r = rows.filter((x) => x.page === page), c = (v: string) => r.filter((x) => x.result === v).length;
  console.log(`${page.padEnd(9)} ${r.length} steps · pass ${c('pass')} · not built (declared) ${c('not built yet (declared)')} · needs data ${c('needs data')} · FAIL ${c('FAIL')}`);
}
for (const r of rows.filter((x) => x.result !== 'pass')) console.log(`  ${r.result.padEnd(32)} ${r.page} ${String(r.step).padStart(2)} ${r.title} [${r.target}] ${r.note}`);
console.log(`→ ${out}`);
