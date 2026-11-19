// Shared headless-Chrome driver for the Studio v2 end-to-end tests (e2e-clicks, e2e-journeys). Talks the DevTools
// protocol over Node's built-in WebSocket; no test framework. Anything that would start real work or save something
// is answered locally and never sent, so a test run changes nothing (owner, 19 Nov).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const BLOCK = [/\/exams\/[^/]+\/runs/, /\/models\/try/, /\/providers\/[^/]+\/(load|unload)/, /purge-vram/, /benchmark/, /\/auth\/logout/, /\/settings\//, /\/poc-tests\//, /\/deployments\//, /\/models\/[^/]+\/(retire|restore)/, /\/today\/reviewed/, /\/workspace/];
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STUB = Buffer.from(JSON.stringify({ success: true, ok: true, message: 'e2e: answered locally, not sent', answer: 'e2e', ms: 1, machine: 'e2e', checks: [] })).toString('base64');

export async function openBrowser(base, port = 9333) {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-e2e-'));
  const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
  let ws;
  for (let i = 0; i < 50 && !ws; i++) {
    try { const t = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); const pg = t.find((x) => x.type === 'page'); if (pg) ws = new WebSocket(pg.webSocketDebuggerUrl); } catch { await sleep(200); }
  }
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let seq = 0; const waiting = new Map(); let net = []; let errors = [];
  const send = (method, params = {}) => new Promise((r) => { const id = ++seq; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  ws.addEventListener('message', async (m) => {
    const d = JSON.parse(m.data);
    if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); return; }
    if (d.method === 'Fetch.requestPaused') {
      const { requestId, request } = d.params;
      const blocked = request.method !== 'GET' && (BLOCK.some((re) => re.test(request.url)) || (/\/api\/v1\/bookings$/.test(request.url) && !/"dryRun":true/.test(request.postData || '')));
      net.push({ method: request.method, url: request.url.replace(base, ''), blocked });
      if (blocked) await send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: STUB });
      else await send('Fetch.continueRequest', { requestId });
    }
    if (d.method === 'Network.responseReceived' && d.params.response.status >= 400 && d.params.response.url.includes('/api/')) errors.push(`HTTP ${d.params.response.status} ${d.params.response.url.replace(base, '')}`);
    if (d.method === 'Runtime.exceptionThrown') errors.push(`JS: ${d.params.exceptionDetails.exception?.description?.split('\n')[0] ?? d.params.exceptionDetails.text}`);
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(`console: ${d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 160)}`);
  });
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/*', requestStage: 'Request' }] });
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  return {
    send,
    evalJs: async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value,
    go: async (url, wait = 3500) => { await send('Page.navigate', { url: base + url }); await sleep(wait); },
    /** requests and errors seen since the last reset */
    take: () => { const out = { net, errors }; net = []; errors = []; return out; },
    close: () => chrome.kill(),
  };
}
