import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { uid } from '../util.ts';
import { TASKS_DIR } from './cliTools.ts';
import { seatFolder } from './runs.ts';
import { prepareQwenSeat } from './seatTools.ts';

// Piece 3: a real terminal in a chat tile (spec: "Every tool window is a live terminal"; Qwen paste flow). It opens
// the owner's shell in the chat's task folder through scripts/pty-bridge.py (Python's own pty, nothing native).
// NexusHub only TYPES into it (⤓ Paste, and the start command); it never presses Enter for the owner, so Qwen Code
// (Token Plan), Antigravity (agy) and Kimi Code (owner, 26 Nov: D-7) are always started and driven by the owner.
export const TERM_TOOLS = ['qwen', 'agy', 'kimi'] as const;
export type TermTool = (typeof TERM_TOOLS)[number];
type Term = { id: string; chatId: string; tool: TermTool | 'claude' | 'dock'; /** Dock terminals (chat redesign phase 1): the provider card id. */ provider?: string; seat: string | null; folder: string; child: ChildProcess; buffer: string; listeners: Set<(b64: string) => void>; ended: boolean; bracketed: boolean; startedAt: string; lastAt: number; /** A (owner, 2 Dec): the start command was typed ahead, at Start. */ launched?: boolean; /** Typed before the shell's first prompt: waits for it (else the shell echoes it twice). */ pending?: string };
const terms = new Map<string, Term>();
const BRIDGE = path.join(ROOT_DIR, 'scripts', 'pty-bridge.py');
const shell = () => process.env.NEXUSHUB_TERMINAL_SHELL || process.env.SHELL || '/bin/zsh';
const safe = (s: string) => s.replace(/[^\w.-]/g, '_').slice(0, 80);

/** One terminal per chat and seat, kept across rounds (phase 1); without a seat, one per chat and tool (older turns). */
export function openTerminal(chatId: string, tool: TermTool = 'qwen', seat: string | null = null): Term {
  const live = [...terms.values()].find((t) => t.chatId === chatId && t.tool === tool && t.seat === seat && !t.ended);
  if (live) return live;
  const folder = seat ? seatFolder(chatId, seat) : path.join(TASKS_DIR(), safe(chatId));
  fs.mkdirSync(folder, { recursive: true });
  if (tool === 'qwen') prepareQwenSeat(folder); // B: it may save its answer file here without asking
  return openProgram({ owner: chatId, tool, seat, folder, env: process.env });
}
/** A terminal on the owner's shell, or on a program started through it (`program`: the shell's own options). */
export function openProgram(x: { owner: string; tool: Term['tool']; provider?: string; seat?: string | null; folder: string; program?: string[]; env: NodeJS.ProcessEnv }): Term {
  const child = spawn('python3', [BRIDGE, shell(), ...(x.program ?? [])], { cwd: x.folder, stdio: ['pipe', 'pipe', 'pipe', 'pipe'], env: { ...x.env, TERM: 'xterm-256color' } });
  const t: Term = { id: uid('term'), chatId: x.owner, tool: x.tool, provider: x.provider, seat: x.seat ?? null, folder: x.folder, child, buffer: '', listeners: new Set(), ended: false, bracketed: false, startedAt: new Date().toISOString(), lastAt: Date.now() };
  const out = (c: Buffer) => {
    const s = c.toString('latin1');
    // Like a real terminal: wrap a paste only while the program asked for it (ESC[?2004h on, ESC[?2004l off).
    const on = s.lastIndexOf('\x1b[?2004h'), off = s.lastIndexOf('\x1b[?2004l');
    if (on !== off) t.bracketed = on > off;
    t.lastAt = Date.now();
    t.buffer = (t.buffer + s).slice(-200_000);
    if (t.pending) { const p = t.pending; t.pending = ''; setTimeout(() => { if (!t.ended) t.child.stdin!.write(t.bracketed ? `\x1b[200~${p}\x1b[201~` : p); }, 150); }
    const b64 = c.toString('base64');
    for (const l of t.listeners) l(b64);
  };
  child.stdout!.on('data', out);
  child.stderr!.on('data', out);
  child.on('close', () => { t.ended = true; for (const l of t.listeners) l(''); });
  child.on('error', () => { t.ended = true; });
  terms.set(t.id, t);
  return t;
}

/** Dock terminals take their turns from the dock's queue only (server/services/dock.ts). */
export const DOCK_ONLY = 'This terminal belongs to the dock: its turns come from the dock queue.';
export const getTerminal = (id: string) => terms.get(id);
export const terminalsOf = (owner?: string) => [...terms.values()].filter((t) => owner === undefined || t.chatId === owner);
/** Phase 3c: is the owner's terminal for this chat seat still open? */
export const liveTerminal = (chatId: string, seat: string) => [...terms.values()].some((t) => t.chatId === chatId && t.seat === seat && !t.ended);
export const terminalInfo = (t: Term) => ({ id: t.id, chatId: t.chatId, tool: t.tool, provider: t.provider ?? null, seat: t.seat, ended: t.ended, startedAt: t.startedAt });
/** Keys the owner pressed in the tile (xterm.js), passed through as they are. */
export function keys(t: Term, data: string) { if (!t.ended) { t.lastAt = Date.now(); t.child.stdin!.write(data); } }
/** A product's own session (step 9): only the owner types there. */
export const NEVER_TYPES = "NexusHub never types into a product's own session.";
/** ⤓ Paste: typed (as a bracketed paste when the program supports it) and NOT sent. Line ends are dropped so nothing presses Enter for the owner. */
export function typeInto(t: Term, text: string) {
  if (t.tool === 'claude') throw new Error(NEVER_TYPES);
  if (t.ended) return;
  const clean = text.replace(/\r?\n+/g, ' ').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').trim();
  if (!t.buffer) { t.pending = `${t.pending ?? ''}${clean}`; return; } // the shell hasn't shown its prompt yet
  t.child.stdin!.write(t.bracketed ? `\x1b[200~${clean}\x1b[201~` : clean);
}
export function resize(t: Term, cols: number, rows: number) { if (!t.ended) (t.child.stdio[3] as NodeJS.WritableStream).write(`\x00R${cols}x${rows}\n`); }
export function closeTerminal(t: Term) { if (!t.ended) t.child.stdin!.end(); }
// ---- step 1 (owner, 24 Nov): pointer paste and automatic pick-up ----
const kids = (pid: number | undefined): number[] => {
  if (!pid) return [];
  try { return execFileSync('pgrep', ['-P', String(pid)], { encoding: 'utf8' }).split('\n').filter(Boolean).map(Number); } catch { return []; }
};
/** True when something runs inside the terminal's shell (the tool the owner started). The bridge's child is the shell. */
export function toolRunning(t: Term): boolean {
  if (t.ended) return false;
  return kids(t.child.pid).some((shell) => kids(shell).length > 0);
}
// SIT can point these at scripts/paste-standin.sh (NEXUSHUB_QWEN_CMD / NEXUSHUB_AGY_CMD) to play whole chats without
// the real tools; the command is still only TYPED, never run by NexusHub.
// A path with spaces ("Claude only") is quoted so the shell keeps it whole.
const CMD_ENV: Record<TermTool, string> = { qwen: 'NEXUSHUB_QWEN_CMD', agy: 'NEXUSHUB_AGY_CMD', kimi: 'NEXUSHUB_KIMI_CMD' };
const cmd = (t: TermTool) => { const c = process.env[CMD_ENV[t]] || t; return /\s/.test(c) ? `'${c.replace(/'/g, `'\\''`)}'` : c; };
/** Tools that can start with the turn's prompt: one Enter starts them and sends the turn. */
const START: Partial<Record<TermTool, (model: string, file: string) => string>> = {
  qwen: (m, f) => `${cmd('qwen')}${m ? ` -m ${m}` : ''} -i "$(cat '${f}')"`,
  // B (owner, 2 Dec): accept-edits lets Antigravity save its answer in its working folder without asking; commands still ask.
  agy: (m, f) => `${cmd('agy')} --mode=accept-edits${m ? ` --model ${m}` : ''} -i "$(cat '${f}')"`,
};
/** Tools with no start-with-a-prompt option (Kimi Code: only -p, which is headless). Their first turn types just the
 *  start command ("launch"); once the tool runs, ⤓ Type it in again sends the one-line pointer. Two Enters, once. */
const LAUNCH: Partial<Record<TermTool, (model: string) => string>> = {
  kimi: (m) => `${cmd('kimi')}${m ? ` -m ${m}` : ''}`,
};
export type TurnMode = 'start' | 'pointer' | 'launch';
/** A (Run console): a tool that can't take its turn at start (Kimi) gets its start command typed when the chat opens,
 *  so you can start it before its turn comes. Once only, and never while it already runs. Never Enter. */
export function launchAhead(t: Term, model = ''): boolean {
  if (t.tool === 'dock') return false;
  const launch = t.tool === 'claude' ? undefined : LAUNCH[t.tool];
  if (!launch || t.launched || toolRunning(t)) return false;
  if (!/^[\w.:/-]*$/.test(model)) throw new Error('A model name is letters, digits and . : / - only.');
  t.launched = true;
  typeInto(t, launch(model));
  return true;
}
/** One turn for an owner-driven tool. The whole prompt goes to a file in the task folder; what gets TYPED is short:
 *  the tool's start command carrying this prompt when the tool isn't running yet (one Enter starts it and sends the
 *  turn), the bare start command for a tool that can't take a prompt at start, or a one-line pointer to the file when
 *  it is running. Never a line end: the owner presses Enter, always. */
export function deliverTurn(t: Term, label: string, prompt: string, model = '') {
  if (t.tool === 'claude') throw new Error(NEVER_TYPES); // before any file is written
  if (t.tool === 'dock') throw new Error(DOCK_ONLY);
  if (!/^[\w.:/-]*$/.test(model)) throw new Error('A model name is letters, digits and . : / - only.');
  const promptFile = `${safe(label)}-${t.tool}.prompt.md`, answer = answerName(label, t.tool);
  const save = `When you have answered, also save your full answer, and nothing else, to the file ${answer} in this folder.`;
  fs.writeFileSync(path.join(t.folder, promptFile), `${prompt}\n\n${save}\n`);
  const start = START[t.tool], launch = LAUNCH[t.tool];
  let mode: TurnMode, line: string;
  if (toolRunning(t)) { mode = 'pointer'; line = `Read ${promptFile} in this folder and follow it. Save your full answer, and nothing else, to ${answer} in this folder.`; }
  else if (start) { mode = 'start'; line = start(model, promptFile); }
  else if (launch) { mode = 'launch'; line = t.launched ? '' : launch(model); t.launched = true; } // typed ahead already: never twice on one line
  else throw new Error(`NexusHub has no start command for ${t.tool}.`);
  if (line) typeInto(t, line);
  return { mode, promptFile, answerFile: answer, typed: line };
}
const seen = new Map<string, { size: number; at: number }>();
/** The answer file, once it has stopped growing (same size at least 1.5 s apart): a half-written file is never taken. */
export const answerFile = (t: Term, label: string, now = Date.now()) => stableAnswer(path.join(t.folder, answerName(label, t.tool === 'claude' || t.tool === 'dock' ? undefined : t.tool)), now);
/** Same rule for any answer file path (phase 3a: the server's pick-up reads seat folders directly). */
export function stableAnswer(f: string, now = Date.now()): string | null {
  let size: number;
  try { size = fs.statSync(f).size; } catch { return null; }
  const prev = seen.get(f);
  if (!prev || prev.size !== size) { seen.set(f, { size, at: now }); return null; }
  if (now - prev.at < 1500 || size === 0) return null;
  try { const s = fs.readFileSync(f, 'utf8').trim(); return s || null; } catch { return null; }
}
export const answerName = (label: string, tool: TermTool = 'qwen') => `${safe(label)}-${tool}.answer.md`;
