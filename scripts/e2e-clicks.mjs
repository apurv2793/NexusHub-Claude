#!/usr/bin/env node
// End-to-end click test for Studio v2 (owner, 19 Nov: "no duds"). Drives headless Chrome over the DevTools protocol
// against SIT, clicks every clickable thing on each page (and inside any panel a click opens), and reports what each
// click did. Requests that would start real work (exams, model calls, load/unload, free GPU memory, saved bookings,
// sign-out) are answered locally and never sent.
//   node scripts/e2e-clicks.mjs [base=http://127.0.0.1:3400] [pages=/models,/machines,/settings,/,/chats,/products,/recipes]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = process.argv[2] || 'http://127.0.0.1:3400';
const PAGES = (process.argv[3] || '/models,/machines,/settings,/,/chats,/products,/recipes').split(',');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = Number(process.env.E2E_CDP_PORT || 9333); // give parallel runs different ports
// Anything that starts real work or saves something is answered locally, so a test run changes nothing.
const BLOCK = [/\/exams\/[^/]+\/runs/, /\/models\/try/, /\/providers\/[^/]+\/(load|unload)/, /purge-vram/, /benchmark/, /\/auth\/logout/, /\/settings\//, /\/poc-tests\//, /\/deployments\//, /\/models\/[^/]+\/(retire|restore)/, /\/today\/reviewed/, /\/workspace/];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-e2e-'));
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', `--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`, '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
let ws;
for (let i = 0; i < 50 && !ws; i++) {
  try { const t = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); const pg = t.find((x) => x.type === 'page'); if (pg) ws = new WebSocket(pg.webSocketDebuggerUrl); } catch { await sleep(200); }
}
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let seq = 0; const waiting = new Map(); const handlers = [];
ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); } else handlers.forEach((h) => h(d)); });
const send = (method, params = {}) => new Promise((r) => { const id = ++seq; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;

let net = []; let errors = [];
handlers.push(async (d) => {
  if (d.method === 'Fetch.requestPaused') {
    const { requestId, request } = d.params;
    const blocked = request.method !== 'GET' && (BLOCK.some((re) => re.test(request.url)) || (/\/api\/v1\/bookings$/.test(request.url) && !/"dryRun":true/.test(request.postData || '')));
    net.push({ method: request.method, url: request.url.replace(BASE, ''), blocked });
    if (blocked) await send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify({ success: true, ok: true, message: 'e2e: answered locally, not sent', answer: 'e2e', ms: 1, machine: 'e2e', checks: [] })).toString('base64') });
    else await send('Fetch.continueRequest', { requestId });
  }
  if (d.method === 'Network.responseReceived' && d.params.response.status >= 400 && d.params.response.url.includes('/api/')) errors.push(`HTTP ${d.params.response.status} ${d.params.response.url.replace(BASE, '')}`);
  if (d.method === 'Runtime.exceptionThrown') errors.push(`JS: ${d.params.exceptionDetails.exception?.description?.split('\n')[0] ?? d.params.exceptionDetails.text}`);
  if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(`console: ${d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 160)}`);
});
await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/*', requestStage: 'Request' }] });
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

// In-page: the clickable things, each with a stable signature. Scope = inside the newest panel, or the whole app.
const FIND = (scope) => `(() => {
  const SEL = 'a,button,.btn,.tbtn,.chip,.src,.it,.md,[data-guide],.menu div,.mx td,.dots span,label,input[type=checkbox],select';
  const root = ${scope ? `[...document.querySelectorAll('.ov,.menu,.s2-guidebox')].pop()` : `document.querySelector('.s2')`};
  if (!root) return [];
  const seen = new Map();
  return [...root.querySelectorAll(SEL)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.closest('.sitbar'); })
    // only what looks clickable: real controls, or anything with a pointer cursor (a pointer that does nothing is a dud)
    .filter((e) => /^(A|BUTTON|INPUT|SELECT|LABEL)$/.test(e.tagName) || getComputedStyle(e).cursor === 'pointer')
    .map((e) => { const sig = (e.dataset.guide || '') + '|' + e.tagName + '|' + (e.textContent || e.title || '').trim().slice(0, 40); const n = seen.get(sig) || 0; seen.set(sig, n + 1); return sig + '#' + n; });
})()`;
const CLICK = (sig, scope) => `(() => {
  const SEL = 'a,button,.btn,.tbtn,.chip,.src,.it,.md,[data-guide],.menu div,.mx td,.dots span,label,input[type=checkbox],select';
  const root = ${scope ? `[...document.querySelectorAll('.ov,.menu,.s2-guidebox')].pop()` : `document.querySelector('.s2')`};
  const seen = new Map();
  const el = [...root.querySelectorAll(SEL)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.closest('.sitbar'); })
    .filter((e) => /^(A|BUTTON|INPUT|SELECT|LABEL)$/.test(e.tagName) || getComputedStyle(e).cursor === 'pointer')
    .find((e) => { const s = (e.dataset.guide || '') + '|' + e.tagName + '|' + (e.textContent || e.title || '').trim().slice(0, 40); const n = seen.get(s) || 0; seen.set(s, n + 1); return s + '#' + n === ${JSON.stringify(sig)}; });
  if (!el) return 'missing @ ' + location.pathname + location.search + ' :: ' + (document.querySelector('.s2 .top')?.textContent || 'no app').slice(0, 40);
  if (el.tagName === 'SELECT') return 'select';
  if (el.disabled) return 'disabled';
  const current = el.classList.contains('on') || el.classList.contains('active') || el.getAttribute('aria-current') || (el.tagName === 'A' && el.getAttribute('href') === location.pathname);
  window.__mut = 0; window.__obs?.disconnect(); window.__obs = new MutationObserver((m) => { window.__mut += m.length; }); window.__obs.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  window.__url = location.href;
  const notBuilt = !!(el.closest('div,span')?.parentElement?.textContent || '').match(/not built yet/) || getComputedStyle(el).opacity <= 0.55;
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); // SVG parts have no .click()
  return current ? 'clicked-current' : notBuilt ? 'clicked-nb' : 'clicked';
})()`;
const AFTER = `({ mut: window.__mut || 0, url: location.href !== window.__url, panel: !!document.querySelector('.ov,.menu,.s2-guidebox'), toast: document.querySelector('.toast')?.textContent || '' })`;

async function fresh(page) {
  await send('Page.navigate', { url: BASE + page });
  await sleep(3500);
}
async function run(page, pathSigs) {
  await fresh(page);
  for (const [sig, scope] of pathSigs.slice(0, -1)) { await evalJs(CLICK(sig, scope)); await sleep(700); }
  const [sig, scope] = pathSigs.at(-1);
  net = []; errors = [];
  const how = await evalJs(CLICK(sig, scope));
  await sleep(1100);
  const a = await evalJs(AFTER);
  const req = net.filter((n) => !/\/api\/v1\/(fleet\/load|metrics\/live|calendar|model-register|model-platform|exams|system\/health|providers|settings|poc-tests|auth\/status)$/.test(n.url) || n.method !== 'GET');
  const effect = a && (a.mut > 0 || a.url || req.length > 0);
  return { how, effect, ...a, req, errors: [...errors] };
}

const report = [];
for (const page of PAGES) {
  await fresh(page);
  const top = await evalJs(FIND(false)) || [];
  const tested = new Set(top);
  console.error(`${page}: ${top.length} clickables`);
  for (const sig of top) {
    const r = await run(page, [[sig, false]]);
    report.push({ page, path: sig, ...r });
    if (r.how !== 'clicked' || !r.effect || r.url) continue;
    // One level deeper: what the click revealed (a panel, a section, a view) that this page hasn't tested yet.
    const inner = r.panel ? (await evalJs(FIND(true)) || []).map((s) => [s, true]) : (await evalJs(FIND(false)) || []).filter((s) => !tested.has(s)).map((s) => [s, false]);
    for (const [s2, scope] of inner) {
      if (!scope) tested.add(s2);
      report.push({ page, path: `${sig} › ${s2}`, ...(await run(page, [[sig, false], [s2, scope]])) });
    }
  }
}
chrome.kill();
const verdict = (r) => (r.how?.startsWith('missing') ? r.how : r.how === 'select' ? 'select (works by choosing)' : r.how === 'disabled' ? 'disabled (by design)' : r.how === 'clicked-current' && !r.effect ? 'already selected' : r.errors.length ? 'ERROR' : r.effect ? 'works' : r.how === 'clicked-nb' ? 'not built yet (declared)' : 'DUD');
const rows = report.map((r) => ({ page: r.page, path: r.path.replace(/#0$/, ''), verdict: verdict(r), requests: r.req.map((x) => `${x.method} ${x.url}${x.blocked ? ' (answered locally)' : ''}`).join('; '), errors: r.errors.join('; '), toast: r.toast }));
const out = path.join(process.env.E2E_OUT || os.tmpdir(), 'e2e-clicks.json');
fs.writeFileSync(out, JSON.stringify(rows, null, 1));
const count = (v) => rows.filter((r) => r.verdict === v).length;
console.log(`clicks ${rows.length} · works ${count('works')} · not built (declared) ${count('not built yet (declared)')} · DUD ${count('DUD')} · ERROR ${count('ERROR')} · missing ${rows.filter((r) => r.verdict.startsWith('missing')).length} → ${out}`);
for (const r of rows.filter((x) => ['DUD', 'ERROR'].includes(x.verdict) || x.verdict.startsWith('missing'))) console.log(`${r.verdict.padEnd(7)} ${r.page} ${r.path}${r.errors ? ' :: ' + r.errors : ''}`);
process.exit(0);
