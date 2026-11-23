import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { uid } from '../util.ts';

// Piece 3 (owner, 23 Nov: "build it"): the subscription CLIs answer a chat's turns themselves. NexusHub runs the
// real CLI in one-prompt mode (claude -p, gemini -p, kimi -p) inside the chat's task folder, shows its output live in
// the tool's tile and keeps the answer. Qwen Code (Alibaba Token Plan) is never started here: its plan forbids
// automated use, so its tile is a terminal the owner drives (server/services/terminals.ts).
export const CLI_TOOLS = ['claude', 'gemini', 'kimi'] as const;
export type CliTool = (typeof CLI_TOOLS)[number];

const HOME = () => process.env.NEXUSHUB_CLI_HOME || os.homedir();
const DEFAULT_BIN: Record<CliTool, string> = { claude: '.local/bin/claude', gemini: '.local/bin/gemini', kimi: '.kimi-code/bin/kimi' };
export const binOf = (t: CliTool) => process.env[`NEXUSHUB_${t.toUpperCase()}_BIN`] || path.join(HOME(), DEFAULT_BIN[t]);
const ARGS: Record<CliTool, (model: string, prompt: string) => string[]> = {
  claude: (m, p) => ['-p', '--model', m, p],
  gemini: (m, p) => ['-m', m, '-p', p],
  kimi: (m, p) => ['-m', m, '-p', p],
};
export const TASKS_DIR = () => process.env.NEXUSHUB_CLI_TASKS_DIR || path.join(ROOT_DIR, 'data', 'cli-tasks');
const TIMEOUT_MS = () => Number(process.env.NEXUSHUB_CLI_TIMEOUT_MS) || 10 * 60_000;

// No colour from any CLI: FORCE_COLOR (set by npm) made Gemini's model list unreadable (SIT, 23 Nov).
const plainEnv = () => { const e: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: '1' }; delete e.FORCE_COLOR; delete e.COLOR; return e; };
const run = (bin: string, args: string[], ms = 8000) => new Promise<string | null>((resolve) => execFile(bin, args, { timeout: ms, env: plainEnv() }, (err, out) => resolve(err ? null : strip(out))));

/** Models each CLI offers, read from the CLI itself (Claude's are its fixed aliases). */
async function modelsOf(t: CliTool): Promise<string[]> {
  if (t === 'claude') return ['opus', 'sonnet', 'haiku'];
  if (t === 'gemini') {
    const out = await run(binOf('gemini'), ['models', 'list'], 15_000);
    const ids = [...(out ?? '').matchAll(/^([a-z0-9][\w.-]*) \(/gm)].map((m) => m[1]);
    return ids.length ? ids : ['auto'];
  }
  try {
    const toml = fs.readFileSync(path.join(HOME(), '.kimi-code', 'config.toml'), 'utf8');
    const ids = [...toml.matchAll(/^\[models\."([^"]+)"\]/gm)].map((m) => m[1]);
    const def = /^default_model\s*=\s*"([^"]+)"/m.exec(toml)?.[1];
    return def ? [def, ...ids.filter((x) => x !== def)] : ids;
  } catch {
    return [];
  }
}

export type ToolInfo = { tool: CliTool; installed: boolean; version: string | null; models: string[] };
let cache: { at: number; tools: ToolInfo[] } | null = null;
/** What is installed and which models it offers (cached 10 min; ?fresh=1 re-reads). */
export async function listTools(fresh = false): Promise<ToolInfo[]> {
  if (!fresh && cache && Date.now() - cache.at < 600_000) return cache.tools;
  const tools = await Promise.all(CLI_TOOLS.map(async (tool): Promise<ToolInfo> => {
    const installed = fs.existsSync(binOf(tool));
    const version = installed ? (await run(binOf(tool), ['--version']))?.trim().split('\n')[0] ?? null : null;
    return { tool, installed, version, models: installed ? await modelsOf(tool) : [] };
  }));
  cache = { at: Date.now(), tools };
  return tools;
}

export type CliRun = { id: string; tool: CliTool; model: string; chatId: string; state: 'running' | 'done' | 'error'; output: string; answer: string | null; error: string | null; startedAt: string; ms: number | null; folder: string };
const runs = new Map<string, CliRun & { kill?: () => void }>();
function strip(s: string) { return s.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '').replace(/\r(?!\n)/g, '\n'); }
const safe = (s: string) => s.replace(/[^\w.-]/g, '_').slice(0, 80);

/** Start one turn. Resolves when the CLI has started; poll getRun() for live output and the answer. */
export function startRun(tool: CliTool, model: string, prompt: string, chatId: string, label: string): CliRun {
  const folder = path.join(TASKS_DIR(), safe(chatId));
  fs.mkdirSync(folder, { recursive: true });
  const id = uid('cli');
  const base = path.join(folder, `${safe(label)}-${tool}`);
  fs.writeFileSync(`${base}.prompt.md`, prompt);
  // A prompt that starts with "-" would be read as a flag.
  const p = prompt.startsWith('-') ? ` ${prompt}` : prompt;
  const t0 = Date.now();
  const r: CliRun & { kill?: () => void } = { id, tool, model, chatId, state: 'running', output: '', answer: null, error: null, startedAt: new Date(t0).toISOString(), ms: null, folder };
  runs.set(id, r);
  const child = spawn(binOf(tool), ARGS[tool](model, p), { cwd: folder, stdio: ['ignore', 'pipe', 'pipe'], env: plainEnv() });
  let stdout = '';
  const add = (chunk: Buffer, isOut: boolean) => {
    const s = strip(chunk.toString('utf8'));
    if (isOut) stdout += s;
    r.output = (r.output + s).slice(-200_000);
  };
  child.stdout.on('data', (c: Buffer) => add(c, true));
  child.stderr.on('data', (c: Buffer) => add(c, false));
  const timer = setTimeout(() => { r.error = `stopped after ${Math.round(TIMEOUT_MS() / 60_000)} min with no end`; child.kill('SIGTERM'); }, TIMEOUT_MS());
  r.kill = () => { r.error = 'stopped by you'; child.kill('SIGTERM'); };
  const finish = (code: number | null, err?: Error) => {
    clearTimeout(timer);
    if (r.state !== 'running') return;
    r.ms = Date.now() - t0;
    const answer = stdout.trim();
    if (!err && code === 0 && answer && !r.error) {
      r.state = 'done';
      r.answer = answer;
      fs.writeFileSync(`${base}.answer.md`, answer);
    } else {
      r.state = 'error';
      r.error = r.error ?? (err ? `${tool} could not start: ${err.message}` : (r.output.trim().split('\n').slice(-3).join(' ').slice(-300) || `${tool} ended with code ${code} and no answer`));
    }
  };
  child.on('error', (e) => finish(null, e));
  child.on('close', (code) => finish(code));
  return r;
}

export const getRun = (id: string): CliRun | undefined => runs.get(id);
export function stopRun(id: string): boolean { const r = runs.get(id); if (!r || r.state !== 'running') return false; r.kill?.(); return true; }
