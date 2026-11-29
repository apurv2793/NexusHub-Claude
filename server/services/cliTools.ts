import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { uid } from '../util.ts';
import { seatFolder } from './runs.ts';

// Piece 3 (owner, 23 Nov: "build it"): Claude Code answers a chat's turns itself: NexusHub runs `claude -p` inside the
// chat's task folder, shows its output live in the tool's tile and keeps the answer. Qwen Code (Token Plan),
// Antigravity (Gemini; Gemini CLI stopped serving personal accounts in June 2026) and, since 26 Nov (D-7), Kimi Code
// are never started here: they are terminals the owner drives (server/services/terminals.ts). Kimi stays in
// CLI_TOOLS only so /api/v1/cli/tools reports whether it is installed and which models its config.toml offers.
export const CLI_TOOLS = ['claude', 'kimi'] as const;
export type CliTool = (typeof CLI_TOOLS)[number];

const HOME = () => process.env.NEXUSHUB_CLI_HOME || os.homedir();
const DEFAULT_BIN: Record<CliTool, string> = { claude: '.local/bin/claude', kimi: '.kimi-code/bin/kimi' };
export const binOf = (t: CliTool) => process.env[`NEXUSHUB_${t.toUpperCase()}_BIN`] || path.join(HOME(), DEFAULT_BIN[t]);
const ARGS: Record<CliTool, (model: string, prompt: string) => string[]> = {
  // Phase 2: stream-json gives the live text and, in the final "result" event, the answer and its usage (measured).
  claude: (m, p) => ['-p', '--output-format', 'stream-json', '--verbose', '--model', m, p],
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

export type CliRun = { id: string; tool: CliTool; model: string; chatId: string; state: 'running' | 'done' | 'error'; output: string; answer: string | null; error: string | null; startedAt: string; ms: number | null; usage: { input: number; output: number } | null; folder: string };
const runs = new Map<string, CliRun & { kill?: () => void }>();
/** Toolbelt step 3: what Claude is handed for a chat (extra options and the add-ons' keys). Set by the toolbelt
 *  routes; anything that goes wrong there means "no add-ons", never a failed turn. */
type HandOff = (chatId: string, folder: string) => { args: string[]; env: Record<string, string> };
let handOff: HandOff | null = null;
export const setHandOff = (f: HandOff) => { handOff = f; };
function strip(s: string) { return s.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '').replace(/\r(?!\n)/g, '\n'); }
const safe = (s: string) => s.replace(/[^\w.-]/g, '_').slice(0, 80);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);

// A product's question answered by a recipe's Claude stage (owner, 29 Nov: "fix the Claude-stage files"): the text is
// kept only where the product's data rule says. So this turn writes no prompt or answer file, hands the question over
// on stdin (arguments show in the process list), saves no Claude session, and loads none of the owner's own Claude
// setup (hooks, plugins, memory, connectors), which could write it down elsewhere. No tools: it only answers.
const PRIVATE_ARGS = ['--safe-mode', '--restricted', '--strict-mcp-config', '--no-session-persistence', '--tools', ''];
/** Why a private turn failed, in fixed words: what Claude printed may hold the question or the answer. */
const plainReason = (said: string, code: number | null) => (/usage limit|rate.?limit|hit your limit|out of .*usage/i.test(said) ? 'Claude has used up its allowance for now'
  : /\/login|log ?in|authenticat|oauth|api key/i.test(said) ? 'Claude is not signed in'
    : /unknown option/i.test(said) ? 'this Claude Code version lacks an option NexusHub needs: update Claude Code'
      : code ? `Claude ended with an error (code ${code})` : 'Claude gave no answer');

/** Start one turn. Resolves when the CLI has started; poll getRun() for live output and the answer. */
export function startRun(tool: CliTool, model: string, prompt: string, chatId: string, label: string, seat?: string, leaveNothing = false): CliRun {
  // Phase 1: a seat's own run folder; no seat = the old shared task folder (turns started before phase 1).
  const folder = leaveNothing ? path.join(TASKS_DIR(), 'private') : seat ? seatFolder(chatId, seat) : path.join(TASKS_DIR(), safe(chatId));
  fs.mkdirSync(folder, { recursive: true });
  const id = uid('cli');
  const base = path.join(folder, `${safe(label)}-${tool}`);
  if (!leaveNothing) fs.writeFileSync(`${base}.prompt.md`, prompt);
  // A prompt that starts with "-" would be read as a flag.
  const p = prompt.startsWith('-') ? ` ${prompt}` : prompt;
  const t0 = Date.now();
  const r: CliRun & { kill?: () => void } = { id, tool, model, chatId, state: 'running', output: '', answer: null, error: null, startedAt: new Date(t0).toISOString(), ms: null, usage: null, folder };
  runs.set(id, r);
  let h: ReturnType<HandOff> = { args: [], env: {} };
  if (leaveNothing) h = { args: PRIVATE_ARGS, env: { CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' } };
  else if (tool === 'claude' && handOff) { try { h = handOff(chatId, folder); } catch { h = { args: [], env: {} }; } }
  // Its options go before -p, so --allowedTools never swallows the prompt.
  const args = ARGS[tool](model, p);
  const child = spawn(binOf(tool), [...h.args, ...(leaveNothing ? args.slice(0, -1) : args)], { cwd: folder, stdio: [leaveNothing ? 'pipe' : 'ignore', 'pipe', 'pipe'], env: { ...plainEnv(), ...h.env } });
  child.stdin?.on('error', () => { /* it ended before reading: its exit says why */ });
  if (leaveNothing) child.stdin?.end(prompt);
  // stdout: stream-json events (Claude) or plain text (older CLIs, stand-ins). Live output shows text, never raw JSON.
  let stdout = '', buf = '', json = false, result: string | null = null, failed = false;
  const show = (s: string) => { r.output = (r.output + s).slice(-200_000); };
  const onLine = (line: string) => {
    let ev: { type?: unknown; message?: { content?: Array<{ type?: string; text?: unknown }> }; result?: unknown; is_error?: unknown; usage?: Record<string, unknown> } | null = null;
    if (line.startsWith('{')) { try { ev = JSON.parse(line); } catch { ev = null; } }
    if (!ev || typeof ev.type !== 'string') { show(`${line}\n`); return; }
    json = true;
    if (ev.type === 'assistant') for (const b of ev.message?.content ?? []) if (b?.type === 'text' && typeof b.text === 'string') show(b.text);
    if (ev.type === 'result') {
      if (typeof ev.result === 'string') result = ev.result;
      failed = ev.is_error === true;
      const u = ev.usage;
      if (!failed && u && typeof u.output_tokens === 'number') r.usage = { input: num(u.input_tokens) + num(u.cache_read_input_tokens) + num(u.cache_creation_input_tokens), output: num(u.output_tokens) };
    }
  };
  const add = (chunk: Buffer, isOut: boolean) => {
    const s = strip(chunk.toString('utf8'));
    if (!isOut) { show(s); return; }
    stdout += s; buf += s;
    for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) { onLine(buf.slice(0, i)); buf = buf.slice(i + 1); }
  };
  child.stdout!.on('data', (c: Buffer) => add(c, true));
  child.stderr!.on('data', (c: Buffer) => add(c, false));
  const timer = setTimeout(() => { r.error = `stopped after ${Math.round(TIMEOUT_MS() / 60_000)} min with no end`; child.kill('SIGTERM'); }, TIMEOUT_MS());
  r.kill = () => { r.error = 'stopped by you'; child.kill('SIGTERM'); };
  const finish = (code: number | null, err?: Error) => {
    clearTimeout(timer);
    if (r.state !== 'running') return;
    r.ms = Date.now() - t0;
    const ours = r.error; // set by us (stopped, time limit), never by what it printed
    if (buf) { onLine(buf); buf = ''; }
    if (json && failed && !r.error) r.error = (result ?? '').slice(0, 300) || `${tool} reported an error`;
    const answer = (json ? result ?? '' : stdout).trim();
    if (!err && code === 0 && answer && !r.error) {
      r.state = 'done';
      r.answer = tool === 'kimi' ? answer.replace(/^•\s+/, '') : answer; // Kimi marks its reply with a bullet
      if (!leaveNothing) fs.writeFileSync(`${base}.answer.md`, answer);
    } else {
      r.usage = null;
      r.state = 'error';
      r.error = r.error ?? (err ? `${tool} could not start: ${err.message}` : (r.output.trim().split('\n').slice(-3).join(' ').slice(-300) || `${tool} ended with code ${code} and no answer`));
      if (leaveNothing && !err) r.error = ours ?? plainReason(`${result ?? ''}\n${r.output}`, code);
    }
    if (leaveNothing) { runs.delete(id); r.output = ''; } // its caller holds the answer; nothing stays in memory here
  };
  child.on('error', (e) => finish(null, e));
  child.on('close', (code) => finish(code));
  return r;
}

export const getRun = (id: string): CliRun | undefined => runs.get(id);
export function stopRun(id: string): boolean { const r = runs.get(id); if (!r || r.state !== 'running') return false; r.kill?.(); return true; }
