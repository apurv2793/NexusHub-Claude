// End-to-end journey test (owner, 19 Nov): plays every page's "? Guide" as a user would — one page load, steps in
// order, each step's click on the button the guide names — and checks the click did something, raised no error,
// and left the next step's button on screen. Saves and real work are answered locally (scripts/e2e-cdp.mjs), except
// Settings changes in the SIT copy, which are put back afterwards.
//   npx tsx scripts/e2e-journeys.ts [base=http://127.0.0.1:3400]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BLOCK, openBrowser, sleep } from './e2e-cdp.mjs';
import { GUIDES } from '../web/src/studio2/guide/registry.ts';

const BASE = process.argv[2] || 'http://127.0.0.1:3400';
// Journeys need some real saves (a Settings change to undo, a chat to keep and move); their files are moved to the
// Trash afterwards, so the SIT copy is left as it was.
for (const name of ['settings', 'workspace']) BLOCK.splice(BLOCK.findIndex((re) => String(re).includes(name)), 1);

const b = await openBrowser(BASE, Number(process.env.E2E_CDP_PORT || 9334));
const js = (s: string) => b.evalJs(s);
const click = (sel: string) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.click(); return true; })()`);
const clickText = (text: string) => js(`(() => { const e = [...document.querySelectorAll('.s2 .tbtn,.s2 button,.s2 .btn')].find((x) => x.textContent.includes(${JSON.stringify(text)})); if (!e) return false; e.click(); return true; })()`);
/** set a React-controlled field: the native setter plus the event React listens for */
const setField = (sel: string, value: string) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false;
  const proto = e.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true; })()`);
const setNth = (sel: string, n: number, value: string) => js(`(() => { const e = document.querySelectorAll(${JSON.stringify(sel)})[${n}]; if (!e) return false;
  const proto = e.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true; })()`);
const g = (t: string) => `[data-guide="${t}"]`;

// What a person does before a step's click (picking times, typing a search, the SIT pretend switch).
const PREP: Record<string, Record<number, () => Promise<unknown>>> = {
  models: {
    2: () => click(g('t-laguna')), // the guide starts from another model selected
    11: () => clickText('SIT: pretend a main model is down'),
    16: () => click(g('t-gemma')),
  },
  machines: {
    7: async () => { // the guide's bad pick: tomorrow 05:00–08:00, inside quiet hours
      await setNth('.ov.dr select', 1, '1'); await setNth('.ov.dr input[type=time]', 0, '05:00'); await setNth('.ov.dr input[type=time]', 1, '08:00'); await sleep(900);
    },
    12: () => click(g('more-e')), // the menu closes after Ping; open it again
    16: () => clickText('SIT: pretend 419c is down'),
  },
  settings: {
    3: async () => { // SIT never gets real keys: a dummy file lets the Keys screen be tested, moved to Trash afterwards
      fs.mkdirSync(path.dirname(DUMMY_KEY), { recursive: true }); fs.writeFileSync(DUMMY_KEY, 'not a real key'); fs.utimesSync(DUMMY_KEY, new Date(Date.now() - 100 * 86_400_000), new Date(Date.now() - 100 * 86_400_000));
      await b.go('/settings', 3000);
    },
    19: async () => { await b.go('/settings', 3000); await click(g('s-9')); await sleep(500); },
    21: async () => { await setField(g('sbox'), 'quiet'); await sleep(400); },
  },
  recipes: { // the Describe box is a textarea
    4: () => js(`(() => { const e = document.querySelector('[data-guide="describe-box"]'); if (!e) return false;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(e, 'Every time we pick a seed count I want a draft from a local model, a second model to check it, then me to decide.');
      e.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`),
  },
};
const DUMMY_KEY = path.join(os.homedir(), '.nexushub-sit', 'keys', 'e2e-example.key');
const START: Record<string, string> = { models: '/', machines: '/', settings: '/', recipes: '/' };

type Row = { page: string; step: number; title: string; target: string; result: string; note: string };
const rows: Row[] = [];
const covered: Record<string, Set<string>> = {};
for (const [page, guide] of Object.entries(GUIDES)) {
  covered[page] = new Set();
  await b.go(START[page] ?? '/', 3500);
  let prevNotBuilt = false; // once a step on this page is not built, later missing buttons count as blocked by it
  for (let i = 0; i < guide.steps.length; i++) {
    const st = guide.steps[i], n = i + 1;
    await PREP[page]?.[n]?.();
    await sleep(500);
    b.take();
    const pre = await js(`(() => { const e = document.querySelector('[data-guide="${st.target}"]'); if (!e) return null;
      const nb = /not built yet/.test(e.nextElementSibling?.className === 'tag' ? e.nextElementSibling.textContent : '') || getComputedStyle(e).opacity <= 0.55;
      window.__mut = 0; window.__obs?.disconnect(); window.__obs = new MutationObserver((m) => { window.__mut += m.length; }); window.__obs.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
      window.__url = location.href; window.__ov = [...document.querySelectorAll('.ov')].pop() || null; e.click(); return { nb }; })()`);
    if (!pre) {
      const pageBuilt = await js(`!document.querySelector('.s2 .body h1') || !/arrives in plan/.test(document.querySelector('.s2 .body')?.textContent || '')`);
      rows.push({ page, step: n, title: st.title, target: st.target, result: !pageBuilt ? 'page not built yet' : prevNotBuilt ? 'blocked by a step not built yet' : 'FAIL', note: !pageBuilt ? '' : 'its button is not on screen' });
      continue;
    }
    covered[page].add(st.target);
    await sleep(1300);
    // a step whose click opens a box that only says the feature is not built yet (no main action) counts as not built
    const after = await js(`(() => { const o = [...document.querySelectorAll('.ov')].pop(); const fresh = o && o !== window.__ov; return { mut: window.__mut || 0, url: location.href !== window.__url, toast: document.querySelector('.toast')?.textContent || '', stub: !!fresh && /not built yet/.test(o.textContent) && !o.querySelector('.pri') }; })()`);
    if (after.stub) pre.nb = true;
    const { net, errors } = b.take();
    const look = /^Look at|^Nothing to do/.test(st.youDo);
    const effect = look || after.mut > 0 || after.url || net.length > 0;
    const result = errors.length ? 'FAIL' : pre.nb ? 'not built yet (declared)' : effect ? 'pass' : 'FAIL';
    prevNotBuilt ||= pre.nb;
    const nextT = guide.steps[i + 1]?.target;
    const nextHere = nextT ? await js(`!!document.querySelector('[data-guide="${nextT}"]')`) : true;
    rows.push({ page, step: n, title: st.title, target: st.target, result,
      note: [errors.join('; '), !effect && !pre.nb ? 'the click did nothing' : '', net.filter((x) => x.blocked).map((x) => `${x.method} ${x.url} answered locally`).join('; '), after.toast && `toast: ${after.toast.slice(0, 80)}`, nextHere ? '' : `next step's button not on screen yet${PREP[page]?.[i + 2] ? ' (its setup comes first)' : ''}`].filter(Boolean).join(' · ') });
  }
}
b.close();
// put back the Settings changes the journey made in the SIT copy, and its dummy key file
if (fs.existsSync(DUMMY_KEY)) fs.renameSync(DUMMY_KEY, path.join(os.homedir(), '.nexushub-trash', `sit-e2e-example-key-${Date.now()}`));
for (const f of ['studio-prefs.json', 'workspace.json', 'product-layouts.json']) {
  const from = path.join(os.homedir(), '.nexushub-sit', f);
  if (fs.existsSync(from)) { const trash = path.join(os.homedir(), '.nexushub-trash', `sit-journey-${Date.now()}-${f}`); fs.mkdirSync(path.dirname(trash), { recursive: true }); fs.renameSync(from, trash); }
}

const out = path.join(process.env.E2E_OUT || os.tmpdir(), 'e2e-journeys.json');
fs.writeFileSync(out, JSON.stringify({ rows, covered: Object.fromEntries(Object.entries(covered).map(([k, v]) => [k, [...v]])) }, null, 1));
for (const page of Object.keys(GUIDES)) {
  const r = rows.filter((x) => x.page === page), c = (v: string) => r.filter((x) => x.result === v).length;
  console.log(`${page.padEnd(9)} ${r.length} steps · pass ${c('pass')} · not built (declared) ${c('not built yet (declared)')} · blocked ${c('blocked by a step not built yet')} · page not built ${c('page not built yet')} · FAIL ${c('FAIL')}`);
}
for (const r of rows.filter((x) => x.result !== 'pass')) console.log(`  ${r.result.padEnd(32)} ${r.page} ${String(r.step).padStart(2)} ${r.title} [${r.target}] ${r.note}`);
console.log(`→ ${out}`);
