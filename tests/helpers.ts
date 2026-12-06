import { execSync, spawn, type ChildProcess } from 'child_process';
import fs from 'fs';
import http from 'http';
import type { AddressInfo } from 'net';
import os from 'os';
import path from 'path';

// ---------------------------------------------------------------
// Test harness: boots the REAL server (tsx server/index.ts) on a
// throwaway SQLite file and talks to it over HTTP. No mocks of our
// own code — external services (Laya, Kimi, model providers) are
// pointed at dead ports or local stubs so nothing real is called.
// ---------------------------------------------------------------

export const TOKEN = 'test-admin-token';
export const ADMIN = { Authorization: `Bearer ${TOKEN}` };
export const JSON_ADMIN = { ...ADMIN, 'Content-Type': 'application/json' };
export const KIMI_KEY = 'test-kimi-key-do-not-leak';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A real folder for a project made in a test (project folders are checked). */
export const projectFolder = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nx-proj-')));

export interface TestServer {
  base: string;
  db: string;
  start: (extraEnv?: Record<string, string>) => Promise<void>;
  stop: () => Promise<void>;
}

export function testServer(port: number): TestServer {
  const db = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nx-test-')), 'test.db');
  const base = `http://127.0.0.1:${port}`;
  let child: ChildProcess | undefined;

  return {
    base,
    db,
    async start(extraEnv = {}) {
      // A leftover server on this port (e.g. from a killed CI run) would answer instead of ours: refuse, loudly.
      // A port can be held for a moment by another test's short-lived server; wait up to 20 s before calling it taken.
      const busy = () => fetch(`${base}/api/v1/system/health`).then(() => true, () => false);
      for (let i = 0; i < 40 && (await busy()); i++) await sleep(500);
      if (await busy()) {
        // Say who holds it (read-only listings; whichever this machine has).
        let who = '';
        for (const cmd of [`ss -ltnpH 'sport = :${port}'`, `lsof -nP -iTCP:${port} -sTCP:LISTEN`]) { try { who = execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); if (who) break; } catch { /* not on this machine */ } }
        let cmdline = '';
        const pid = who.match(/pid=(\d+)/)?.[1] ?? who.split('\n')[1]?.trim().split(/\s+/)[1];
        if (pid) {
          try { cmdline = execSync(`ps -o pid=,ppid=,etime=,args= -p ${pid}`, { encoding: 'utf8' }).trim(); } catch { /* no ps */ }
          try { cmdline ||= `${fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0/g, ' ')} (cwd ${fs.readlinkSync(`/proc/${pid}/cwd`)}, started ${fs.statSync(`/proc/${pid}`).mtime.toISOString()})`; } catch { /* not Linux, or gone */ }
        }
        let range = '';
        try { range = fs.readFileSync('/proc/sys/net/ipv4/ip_local_port_range', 'utf8').trim(); } catch { /* not Linux */ }
        throw new Error(`port ${port} is already in use by another process: ${who || 'unknown'} ${cmdline}${range ? ` (this machine's random-port range: ${range})` : ''}`);
      }
      // Own process group (detached), so stop() can signal the real server and
      // not just the `npx` wrapper — otherwise a "stopped" server can keep
      // answering on its port and a restart test talks to the old process.
      // NEXUSHUB_ENGINE=rust: the same tests against the Rust engine (rust/PARITY.md). Build it first: rust/scripts/parity.sh.
      const rust = process.env.NEXUSHUB_ENGINE === 'rust';
      child = spawn(rust ? path.join(process.cwd(), 'rust/target/debug/nexushub-engine') : 'npx', rust ? [] : ['tsx', 'server/index.ts'], {
        detached: true,
        env: {
          ...process.env,
          PORT: String(port),
          HOST: '127.0.0.1',
          NODE_ENV: 'production', // skips the Vite dev middleware
          NEXUSHUB_DB: db,
          NEXUSHUB_ALERTS_FILE: '/nonexistent/alerts.json', // tests never reach the owner's phone
          NEXUSHUB_ALERT_STATE_FILE: `${db}.alert-state.json`,
          NEXUSHUB_BACKUP_LOG: `${db}.backup.log`,
          NEXUSHUB_DEPLOYMENT_OVERRIDES: `${db}.deployment-overrides.json`,
          NEXUSHUB_LMS_BIN: "/nonexistent/lms", // tests never ask the real LM Studio
          NEXUSHUB_GH_BIN: '/nonexistent/gh', // ...nor GitHub (the Machines CI tile)
          NEXUSHUB_419C_SSH: '', // ...nor 419c over ssh (the Machines temperature tile)
          NEXUSHUB_PLANNER_FILE: `${db}.planner.json`, // planner jobs made in tests never touch the real data/
          NEXUSHUB_PLANNER_TICK: 'off', // ...and nothing starts on its own in a test
          NEXUSHUB_MODEL_STATUS: `${db}.model-status.json`, // retiring a model in a test never touches the real data/ // promotions never touch the real data/
          NEXUSHUB_PROVIDER_KEYS_DIR: `${db}.keys`, // a test never reads a real provider key file (W6)
          NEXUSHUB_CLOUD_USAGE: `${db}.cloud-usage.json`, // ...nor writes the real cloud token ledger
          NEXUSHUB_QWEN_DIR: `${db}.qwen`, // ...nor reads the owner's real ~/.qwen (Qwen Code usage)
          NEXUSHUB_DESK_DIR: `${db}.desk`, // ...nor writes hand-off desk task folders into the real data/
          NEXUSHUB_MEMORY_DIR: `${db}.memory`, // ...nor the owner's real lessons
          NEXUSHUB_ARCHIVE_DIR: `${db}.archive`, // ...nor packs anything into the real data/archive
          NEXUSHUB_RUNS_DIR: `${db}.runs`, // ...nor writes run folders into the real data/runs (they leaked there before 7b)
          NEXUSHUB_DEFAULTS_FILE: `${db}.defaults.json`, // ...nor reads or writes the owner's real "Your defaults"
          NEXUSHUB_NEEDS_ALERT_STATE_FILE: `${db}.needs-alert.json`, // ...nor remembers alerts in the real data/
          NEXUSHUB_THEME_FILE: `${db}.theme.json`, // ...nor changes the owner's real theme
          NEXUSHUB_PRODUCT_STATE_FILE: `${db}.product-state.json`, // ...nor pauses or resumes the owner's real products
          NEXUSHUB_ADMIN_TOKEN: TOKEN,
          PERSIST_INTERVAL_MS: '300',
          KIMI_API_KEY: KIMI_KEY,
          KIMI_CLI_PATH: '/nonexistent/kimi', // never invoke a real Kimi CLI from tests
          KIMI_BASE_URL: 'http://127.0.0.1:1/v1', // ...nor the real Kimi cloud endpoint
          LAYA_BASE_URL: 'http://127.0.0.1:1', // referee unreachable → honest "unavailable" paths
          LAYA_HEADS_URL: 'http://127.0.0.1:1', // trained heads (shadow) unreachable unless a test stubs them
          GEMINI_API_KEY: '',
          // Pin every setting the project's own .env could supply, so a developer's
          // local config (e.g. local-only mode pointing at a real GPU box) can
          // never make tests touch real machines. Tests that need local-only
          // mode pass it explicitly via extraEnv.
          NEXUSHUB_LOCAL_ONLY: 'false',
          NEXUSHUB_QUIET: '{"ollama-419c":[]}', // no quiet hours unless a test sets them: a test never depends on the hour it runs
          NEXUSHUB_SIT: 'false', // a developer's .env must not switch tests into SIT mode
          NEXUSHUB_POC_FILE: `${db}.poc-tests.json`, // POC results never touch the real data/
          NEXUSHUB_SETTINGS_FILE: `${db}.studio-prefs.json`, // Settings changes in tests never touch the real data/
          NEXUSHUB_CHAT_TEMPLATES_FILE: `${db}.chat-templates.json`, // New chat templates saved in tests never touch the real data/
          NEXUSHUB_WORKSPACE_FILE: `${db}.workspace.json`, // chats and projects made in tests never touch the real data/
          // the scout's public lists: never the internet in a test (a test points them at its own stub)
          NEXUSHUB_SCOUT_REGISTRY_URL: 'http://127.0.0.1:9', NEXUSHUB_SCOUT_PLUGINS_URL: 'http://127.0.0.1:9/plugins.json', NEXUSHUB_SCOUT_GITHUB_URL: 'http://127.0.0.1:9',
          NEXUSHUB_TOOLBELT_FILE: `${db}.toolbelt.json`, // add-ons and sources made in tests never touch the real data/
          NEXUSHUB_ADDON_KEYS_DIR: `${db}.addon-keys`, // ...nor look at the owner's real key files
          NEXUSHUB_CLAUDE_HOME: `${db}.claude-home`, // ...nor read the owner's real ~/.claude
          NEXUSHUB_ADDON_CHECK_MS: '5000', // a stub add-on that hangs fails fast
          NEXUSHUB_TRASH_DIR: `${db}.trash`, // ...nor list the owner's real Trash
          NEXUSHUB_BOOKINGS_FILE: `${db}.bookings.json`, // windows booked in tests never reach the real calendar
          NEXUSHUB_PRODUCT_LAYOUTS_FILE: `${db}.product-layouts.json`, // product templates saved in tests never touch the real data/
          NEXUSHUB_PRODUCT_HISTORY_FILE: `${db}.product-history.jsonl`,
          NEXUSHUB_STAGE_RUNS_FILE: `${db}.stage-runs.jsonl`,
          NEXUSHUB_GALLERY_RATINGS_FILE: `${db}.gallery-ratings.jsonl`,
          NEXUSHUB_PRODUCT_WORK_FILE: `${db}.product-work.json`,
          NEXUSHUB_PRODUCTS_FILE: `${db}.products.json`,
          NEXUSHUB_RATED_EXAMPLES_FILE: `${db}.rated-examples.json`,
          NEXUSHUB_PROJECT_FILES_FILE: `${db}.project-files.json`,
          NEXUSHUB_PRODUCT_REQUESTS_FILE: `${db}.product-requests.json`,
          NEXUSHUB_PRODUCT_SETTINGS_FILE: `${db}.product-setup.json`, // product recipes and toolbelts made in tests never touch the real data/
          LOCAL_BRAIN_PROVIDER: 'ollama-macbook',
          LOCAL_BRAIN_MODEL: 'stub-model',
          ALLOWED_PROVIDER_HOSTS: '',
          ...extraEnv,
        },
        // Not verbose: the server's output goes to <db>.stderr.log, so a dead test server can be read afterwards.
        stdio: process.env.NX_TEST_VERBOSE ? 'inherit' : ['ignore', fs.openSync(`${db}.stderr.log`, 'a'), fs.openSync(`${db}.stderr.log`, 'a')],
      });
      for (let i = 0; i < 100; i++) {
        try {
          const res = await fetch(`${base}/api/v1/system/health`);
          if (res.status === 200 || res.status === 503) return;
        } catch {
          /* not up yet */
        }
        await sleep(150);
      }
      throw new Error(`server on :${port} did not start`);
    },
    async stop() {
      if (child && child.exitCode === null) {
        const exited = new Promise((r) => child!.once('exit', r));
        process.kill(-child.pid!, 'SIGTERM'); // whole group: npx + tsx + node
        await exited;
      }
      // Belt and braces: the port must be free before anyone restarts on it.
      for (let i = 0; i < 50; i++) {
        try {
          await fetch(`${base}/api/v1/system/health`);
        } catch {
          return; // connection refused — nothing is listening
        }
        await sleep(100);
      }
      throw new Error(`server on :${port} is still answering after stop()`);
    },
  };
}

/** Admin-authenticated JSON call. */
export async function call(base: string, method: string, p: string, body?: unknown) {
  const res = await fetch(base + p, {
    method,
    headers: JSON_ADMIN,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* non-JSON */
  }
  return { status: res.status, body: json, text, headers: res.headers };
}

export const simAgent = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `agent-${n}`,
  name: `Agent ${n}`,
  role: 'Contributor-Debater',
  stance: 'contributor',
  systemPrompt: '',
  providerId: 'simulation-dryrun',
  modelId: 'sim',
  temperature: 0.7,
  avatarColor: '#6366f1',
  ...extra,
});

export async function createWorkflow(base: string, overrides: Record<string, unknown> = {}) {
  const res = await call(base, 'POST', '/api/v1/workflows', {
    title: 'test workflow',
    taskDescription: 'test task',
    protocol: 'dialectic',
    agents: [simAgent(1), simAgent(2)],
    maxRounds: 1,
    dryRun: true,
    ...overrides,
  });
  if (res.status !== 201 && res.status !== 200) throw new Error(`createWorkflow: ${res.status} ${res.text}`);
  return res.body.workflow;
}

export async function createApi(base: string, overrides: Record<string, unknown> = {}) {
  const wf = await createWorkflow(base, overrides.workflow as Record<string, unknown> | undefined);
  const { workflow: _w, ...rest } = overrides;
  const res = await call(base, 'POST', '/api/v1/published-apis', {
    name: `api-${Math.random().toString(36).slice(2, 8)}`,
    workflowTemplateId: wf.id,
    ...rest,
  });
  if (res.status !== 201) throw new Error(`createApi: ${res.status} ${res.text}`);
  return { ...res.body.api, apiKey: res.body.apiKey as string, workflowId: wf.id as string };
}

export async function waitForWorkflow(base: string, id: string, statuses: string[], timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  let last: any;
  while (Date.now() < deadline) {
    last = (await call(base, 'GET', `/api/v1/workflows/${id}`)).body?.workflow;
    if (last && statuses.includes(last.status)) return last;
    await sleep(200);
  }
  throw new Error(`workflow ${id} never reached ${statuses.join('/')} (last: ${last?.status})`);
}

export interface Stub {
  url: string;
  /** Base URL for an Ollama-type provider (the stub also speaks /api/chat). */
  origin: string;
  bodies: string[];
  auth: string[];
  calls: () => number;
  /** Most chat calls answering at the same time (phase 3b: one turn per machine). */
  maxConcurrent: () => number;
  /** Chat calls being answered right now. */
  active: () => number;
  close: () => void;
}

/** Minimal OpenAI-compatible stub: records what it was sent. */
export async function openAiStub(opts: { delayMs?: number; reply?: string | ((body: string) => string); ps?: Array<{ name: string; size_vram?: number }>; digest?: () => string } = {}): Promise<Stub> {
  const bodies: string[] = [];
  const auth: string[] = [];
  let chatCalls = 0, active = 0, maxActive = 0;
  const server = http.createServer((req, res) => {
    auth.push(req.headers.authorization ?? '');
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url?.endsWith('/models')) {
        res.end(JSON.stringify({ data: [{ id: 'stub-model' }] }));
        return;
      }
      if (req.url === '/api/tags') {
        res.end(JSON.stringify({ models: [{ name: 'stub-model', ...(opts.digest ? { digest: opts.digest() } : {}) }] }));
        return;
      }
      if (req.url === '/api/ps' || req.url === '/api/version') {
        res.end(JSON.stringify({ models: opts.ps ?? [], version: 'stub' }));
        return;
      }
      chatCalls += 1;
      bodies.push(b);
      active += 1; maxActive = Math.max(maxActive, active);
      res.on('close', () => { active -= 1; });
      const reply = () => {
        if (res.writableEnded || res.destroyed) return;
        const content = typeof opts.reply === 'function' ? opts.reply(b) : opts.reply ?? 'stub answer';
        if (req.url === '/api/generate') {
          res.end(JSON.stringify({ response: content, done: true, eval_count: 3 }));
          return;
        }
        if (req.url === '/api/chat') {
          res.end(JSON.stringify({ message: { role: 'assistant', content }, done: true, eval_count: 3 }));
          return;
        }
        res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { completion_tokens: 3 } }));
      };
      if (opts.delayMs) setTimeout(reply, opts.delayMs);
      else reply();
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}/v1`,
    origin: `http://127.0.0.1:${port}`,
    bodies,
    auth,
    calls: () => chatCalls,
    maxConcurrent: () => maxActive,
    active: () => active,
    close: () => server.close(),
  };
}

/** Read a streaming response for `ms`, return the text that arrived. */
export async function readFor(res: Response, ms: number): Promise<string> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let text = '';
  const stop = setTimeout(() => reader.cancel().catch(() => undefined), ms);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      text += dec.decode(value, { stream: true });
    }
  } catch {
    /* cancelled */
  }
  clearTimeout(stop);
  return text;
}

/**
 * Stand-in for the Laya referee (POST /v1/systemone). `yesNo(state, question)`
 * decides each noul answer; score questions get level 3, choice the first option.
 */
export async function layaStub(yesNo: (state: string, question: string) => number) {
  const calls: Array<{ state: string; questions: Record<string, any> }> = [];
  const server = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/health') return void res.end('{"status":"ok"}');
      const { state, questions } = JSON.parse(b || '{}');
      const text = typeof state === 'string' ? state : state?.body ?? JSON.stringify(state);
      calls.push({ state: text, questions });
      const answers: Record<string, any> = {};
      for (const [k, q] of Object.entries<any>(questions ?? {})) {
        if (q.type === 'noul') answers[k] = { noul: yesNo(text, q.instructions), answer_confidence: 0.9 };
        else if (q.type === 'score') answers[k] = { score: 3, answer_confidence: 0.8 };
        else answers[k] = { choice: Object.keys(q.criteria ?? { a: 1 })[0], answer_confidence: 0.6 };
      }
      res.end(JSON.stringify({ answers }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  return { url: `http://127.0.0.1:${port}`, calls, close: () => server.close() };
}

/** Chat redesign (5 Dec): a shell for test terminals that can never start the real qwen / agy / kimi / claude.
 *  NexusHub's terminals start a LOGIN shell, which re-reads the profile and puts them back on PATH; this one reads no
 *  profile, gets a PATH without them and a fixed prompt ("desk$ "), so even a stray Enter runs nothing. Never run agy. */
export function deskShell(dir: string): string {
  const safe = (process.env.PATH ?? '').split(':').filter((d) => !/\.local\/bin|\.kimi-code|\.qwen|antigravity|\.npm|node\/bin|homebrew/i.test(d)).join(':') || '/usr/bin:/bin';
  const f = path.join(dir, 'desk-shell.sh');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(f, `#!/bin/sh\nexport PATH='${safe}' PS1='desk$ ' ENV= BASH_ENV=\nexec /bin/bash --noprofile --norc -i\n`, { mode: 0o755 });
  return f;
}
