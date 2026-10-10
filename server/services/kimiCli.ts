import { spawn } from 'child_process';
import os from 'os';
import path from 'path';
import { config } from '../config.ts';

/**
 * Kimi CLI transport — the preferred way NexusHub talks to Kimi.
 *
 * The local Kimi Code CLI (`kimi -p … --output-format stream-json`) uses the
 * user's own CLI login (oauth device flow), so NO API key is stored in the
 * database, env, or seed. The cloud coding endpoint (config.kimi) remains as
 * an explicit fallback for machines without the CLI installed.
 *
 * stream-json framing: one JSON object per line; the answer is the LAST line
 * with {"role":"assistant","content":...}. Meta lines (version, resume hint)
 * are ignored. The CLI reports no token usage — callers estimate tokens.
 */

export function kimiCliPath(): string {
  const p = config.kimiCli.path;
  return p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p;
}

function runProcess(args: string[], timeoutMs: number, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(args[0], args.slice(1), { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`kimi cli timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    const onAbort = () => {
      child.kill('SIGKILL');
      reject(new DOMException('Workflow cancelled', 'AbortError'));
    };
    if (signal?.aborted) {
      clearTimeout(timer);
      reject(new DOMException('Workflow cancelled', 'AbortError'));
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (code === 0) resolve(out);
      else reject(new Error(`kimi cli exited with code ${code}: ${err.slice(0, 300)}`));
    });
  });
}

export interface KimiCliProbe {
  available: boolean;
  version?: string;
  latencyMs?: number;
  error?: string;
}

let probeCache: { at: number; result: KimiCliProbe } | null = null;
const PROBE_CACHE_TTL_MS = 60000;

/** Check the CLI exists and runs. Cached for 60s — the watchdog probes every 30s anyway. */
export async function probeKimiCli(): Promise<KimiCliProbe> {
  if (probeCache && Date.now() - probeCache.at < PROBE_CACHE_TTL_MS) return probeCache.result;
  const start = Date.now();
  let result: KimiCliProbe;
  try {
    const out = await runProcess([kimiCliPath(), '--version'], 10000);
    result = { available: true, version: out.trim().split('\n')[0] || 'unknown', latencyMs: Date.now() - start };
  } catch (err: any) {
    result = { available: false, error: err.message };
  }
  probeCache = { at: Date.now(), result };
  return result;
}

export interface KimiCompleteOpts {
  timeoutMs?: number;
  signal?: AbortSignal;
}

/** One completion via the local CLI. Throws on timeout/abort/empty output. */
export async function kimiCliComplete(system: string, user: string, opts: KimiCompleteOpts = {}): Promise<string> {
  const prompt = system ? `${system}\n\n${user}` : user;
  // N6: the Kimi CLI only takes its prompt as an argument (`-p`, no stdin mode in its --help), so the
  // prompt is visible in `ps` and bounded by the OS argument limit (1 MB on macOS). Fail clearly well
  // before that limit instead of an opaque spawn error.
  // ponytail: switch to stdin when the CLI gains a stdin prompt mode.
  if (Buffer.byteLength(prompt) > 512_000) throw new Error(`Kimi CLI prompt too long (${Buffer.byteLength(prompt)} bytes; the CLI only accepts the prompt as an argument)`);
  const args = [kimiCliPath(), '-p', prompt, '--output-format', 'stream-json'];
  if (config.kimiCli.model) args.push('-m', config.kimiCli.model);
  const stdout = await runProcess(args, opts.timeoutMs ?? config.kimiCli.timeoutMs, opts.signal);
  let last = '';
  for (const line of stdout.split('\n')) {
    const t = line.trim();
    if (!t.startsWith('{')) continue;
    try {
      const obj = JSON.parse(t);
      if (obj.role === 'assistant' && typeof obj.content === 'string') last = obj.content;
    } catch {
      /* partial/garbled line — skip */
    }
  }
  if (!last) throw new Error('Kimi CLI returned no assistant message');
  return last;
}

/** Cloud fallback (only when the CLI is unavailable AND an API key exists). */
async function kimiApiComplete(system: string, user: string, opts: KimiCompleteOpts = {}): Promise<string> {
  const controller = new AbortController();
  const timeoutMs = opts.timeoutMs ?? 90000;
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  opts.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(`${config.kimi.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.kimi.apiKey}` },
      // Kimi coding endpoint rejects temperature != 1 — never send it.
      body: JSON.stringify({
        model: config.kimi.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Kimi API returned ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content || '';
    if (!text) throw new Error('Kimi API returned empty completion');
    return text;
  } finally {
    clearTimeout(timeout);
    opts.signal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Unified Kimi completion: local CLI first (no key, user's own login),
 * cloud API as documented fallback. Every Kimi call in the platform —
 * participant turns, judge scoring, consensus reports, advisor — goes
 * through here so the transport policy lives in exactly one place.
 */
export async function kimiComplete(system: string, user: string, opts: KimiCompleteOpts = {}): Promise<string> {
  const probe = await probeKimiCli();
  if (probe.available) return kimiCliComplete(system, user, opts);
  if (config.kimi.apiKey) return kimiApiComplete(system, user, opts);
  throw new Error(`Kimi unavailable: CLI probe failed (${probe.error || 'not installed'}) and no KIMI_API_KEY fallback configured`);
}
