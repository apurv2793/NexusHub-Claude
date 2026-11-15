import fs from 'fs';
import os from 'os';
import path from 'path';
import { ROOT_DIR } from '../config.ts';
import { state } from '../state.ts';
import { uid } from '../util.ts';
import { QWEN_DIR } from './qwenUsage.ts';
import type { DeskTask } from '../../shared/types.ts';

// ---------------------------------------------------------------
// Hand-off desk (docs/TOKEN-PLAN-DESK.md). The Token Plan's terms allow interactive use in a coding tool only,
// never from scripts or app backends. So this module only (1) prepares a task folder with TASK.md, (2) gives the
// owner the command to run by hand, (3) collects RESULT.md when the owner's session writes it. It never calls a
// model API, never starts the tool, never reads the tool's settings or keys. One task, one human, every time.
// ---------------------------------------------------------------

export class DeskError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface DeskLane {
  label: string;
  tool: string;
  plan?: string;
  monthlyCredits?: number;
  rule: string;
  /** Run inside the task folder; {model} becomes modelPrefix + model, shell-quoted. */
  command: string;
  modelPrefix: string;
  usageProvider?: string;
  defaultModel: string;
  models: string[];
}

/** Task folders live in <desk dir>/<lane>/<taskId>/ (default data/token-plan/<taskId>/). */
export const DESK_DIR = () => process.env.NEXUSHUB_DESK_DIR || path.join(ROOT_DIR, 'data');
const LANES_FILE = () => process.env.NEXUSHUB_DESK_LANES || path.join(ROOT_DIR, 'config', 'desk-lanes.json');

export const LIMITS = {
  title: 200,
  prompt: 100_000, // the whole TASK.md goes on the command line as "$(cat TASK.md)"; macOS allows ~1 MB
  files: 10,
  uploadBytes: 512 * 1024,
  copyBytes: 5 * 1024 * 1024,
  resultBytes: 256 * 1024,
} as const;

const RESERVED = new Set(['task.md', 'result.md']);
/** Folders a desk task may never copy from: tool settings and keys. */
const SECRET_SEGMENTS = new Set(['.qwen', '.kimi', '.ssh', '.aws', '.gnupg', 'provider-keys', 'service-keys']);

export function deskLanes(): Record<string, DeskLane> {
  const raw = JSON.parse(fs.readFileSync(LANES_FILE(), 'utf8'));
  return raw?.lanes ?? {};
}

function laneOf(id: string): DeskLane {
  const lane = deskLanes()[id];
  if (!lane) throw new DeskError(400, `Unknown lane "${id}". Lanes: ${Object.keys(deskLanes()).join(', ')}`);
  return lane;
}

export const taskFolder = (t: Pick<DeskTask, 'lane' | 'id'>) => path.resolve(DESK_DIR(), t.lane, t.id);

/** A word zsh and sh read literally: bare when it is plainly safe, otherwise single-quoted. */
export function shellWord(s: string): string {
  return /^[\w./:@%+=-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}

/** What the owner pastes into their own terminal. */
export function ownerCommand(t: DeskTask): string {
  const lane = laneOf(t.lane);
  return `cd ${shellWord(taskFolder(t))} && ${lane.command.replaceAll('{model}', shellWord(lane.modelPrefix + t.model))}`;
}

export function taskMarkdown(t: DeskTask): string {
  const folder = taskFolder(t);
  const files = t.files.length ? `\n## Input files (in this folder)\n\n${t.files.map((f) => `- ${f.name}`).join('\n')}\n` : '';
  return `# Task: ${t.title}\n\n${t.prompt.trim()}\n${files}\n## When you are done\n\n` +
    `Save your final answer to RESULT.md in this folder:\n${path.join(folder, 'RESULT.md')}\n\n` +
    'Write the whole answer in that one file. NexusHub picks it up from there.\n';
}

function safeName(name: unknown): string {
  const base = typeof name === 'string' ? path.basename(name.replace(/\\/g, '/')).trim() : '';
  if (!base || base.startsWith('.') || RESERVED.has(base.toLowerCase())) {
    throw new DeskError(400, `File name "${String(name)}" is not allowed (no hidden files, TASK.md or RESULT.md)`);
  }
  return base;
}

/** Real path of a file the owner asked to attach, or a refusal for anything that could hold keys. */
function attachablePath(p: unknown): string {
  if (typeof p !== 'string' || !path.isAbsolute(p)) throw new DeskError(400, 'filePaths must be absolute paths on this Mac');
  let real: string;
  try {
    real = fs.realpathSync(p);
  } catch {
    throw new DeskError(400, `File not found: ${p}`);
  }
  const qwen = (() => { try { return fs.realpathSync(QWEN_DIR()); } catch { return path.resolve(QWEN_DIR()); } })();
  const home = os.homedir();
  const secret = real.split(path.sep).some((seg) => SECRET_SEGMENTS.has(seg) || seg.startsWith('.env')) ||
    real === qwen || real.startsWith(qwen + path.sep) || real.startsWith(path.join(home, '.qwen') + path.sep);
  if (secret) throw new DeskError(400, `Refused: ${p} is in a folder that holds settings or keys`);
  const st = fs.statSync(real);
  if (!st.isFile()) throw new DeskError(400, `Not a file: ${p}`);
  if (st.size > LIMITS.copyBytes) throw new DeskError(400, `Too big: ${p} (limit ${LIMITS.copyBytes / 1024 / 1024} MB)`);
  return real;
}

export interface CreateInput {
  lane?: unknown;
  title?: unknown;
  prompt?: unknown;
  model?: unknown;
  filePaths?: unknown;
  files?: unknown;
  createdBy?: unknown;
}

export function createTask(body: CreateInput): DeskTask {
  const laneId = typeof body.lane === 'string' && body.lane ? body.lane : 'token-plan';
  const lane = laneOf(laneId);
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const prompt = typeof body.prompt === 'string' ? body.prompt : '';
  if (!title || title.length > LIMITS.title) throw new DeskError(400, `title is required (up to ${LIMITS.title} characters)`);
  if (!prompt.trim() || prompt.length > LIMITS.prompt) throw new DeskError(400, `prompt is required (up to ${LIMITS.prompt} characters)`);
  const model = typeof body.model === 'string' && body.model ? body.model : lane.defaultModel;
  if (!lane.models.includes(model)) throw new DeskError(400, `Unknown model "${model}". Models: ${lane.models.join(', ')}`);

  const paths = body.filePaths === undefined ? [] : body.filePaths;
  const uploads = body.files === undefined ? [] : body.files;
  if (!Array.isArray(paths) || !Array.isArray(uploads)) throw new DeskError(400, 'filePaths and files must be lists');
  if (paths.length + uploads.length > LIMITS.files) throw new DeskError(400, `Up to ${LIMITS.files} files per task`);
  // Check everything before writing anything.
  const copies = paths.map((p) => ({ from: attachablePath(p), name: safeName(p) }));
  const writes = uploads.map((u: any) => {
    const name = safeName(u?.name);
    if (typeof u?.contentBase64 !== 'string') throw new DeskError(400, `File "${name}" has no contentBase64`);
    const data = Buffer.from(u.contentBase64, 'base64');
    if (data.length > LIMITS.uploadBytes) throw new DeskError(400, `Too big: ${name} (limit ${LIMITS.uploadBytes / 1024} KB)`);
    return { name, data };
  });
  const names = [...copies, ...writes].map((f) => f.name.toLowerCase());
  if (new Set(names).size !== names.length) throw new DeskError(400, 'Two attached files have the same name');

  const cb = body.createdBy as any;
  const createdBy: DeskTask['createdBy'] = cb?.kind === 'service' && typeof cb.name === 'string' && cb.name.trim()
    ? { kind: 'service', name: cb.name.trim().slice(0, 100), ...(typeof cb.ref === 'string' ? { ref: cb.ref.slice(0, 200) } : {}) }
    : { kind: 'owner' };

  const task: DeskTask = {
    id: uid('tp'),
    lane: laneId,
    title,
    prompt,
    model,
    files: [],
    status: 'ready',
    createdAt: new Date().toISOString(),
    handedOffAt: null,
    doneAt: null,
    abandonedAt: null,
    createdBy,
    result: null,
  };
  const folder = taskFolder(task);
  fs.mkdirSync(folder, { recursive: true });
  for (const c of copies) {
    fs.copyFileSync(c.from, path.join(folder, c.name));
    task.files.push({ name: c.name, bytes: fs.statSync(path.join(folder, c.name)).size });
  }
  for (const w of writes) {
    fs.writeFileSync(path.join(folder, w.name), w.data);
    task.files.push({ name: w.name, bytes: w.data.length });
  }
  fs.writeFileSync(path.join(folder, 'TASK.md'), taskMarkdown(task));
  state.deskTasks.push(task);
  return task;
}

/** RESULT.md from the task folder, size-limited; null when it isn't there (or is empty, or not a plain file). */
export function readResult(t: DeskTask): DeskTask['result'] {
  const file = path.join(taskFolder(t), 'RESULT.md');
  let st: fs.Stats;
  try {
    st = fs.lstatSync(file); // lstat: a symlink to somewhere else is never followed
  } catch {
    return null;
  }
  if (!st.isFile() || st.size === 0) return null;
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(Math.min(st.size, LIMITS.resultBytes));
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    const text = buf.subarray(0, n).toString('utf8');
    if (!text.trim()) return null;
    return { text, bytes: st.size, truncated: st.size > LIMITS.resultBytes, collectedAt: new Date().toISOString() };
  } finally {
    fs.closeSync(fd);
  }
}

/** Called on every list/get: a waiting task whose RESULT.md has appeared becomes done. */
export function collect(t: DeskTask): DeskTask {
  if (t.status !== 'ready' && t.status !== 'handed_off') return t;
  const result = readResult(t);
  if (result) {
    t.result = result;
    t.status = 'done';
    t.doneAt = result.collectedAt;
  }
  return t;
}

export function findTask(id: string): DeskTask {
  const t = state.deskTasks.find((x) => x.id === id);
  if (!t) throw new DeskError(404, 'Task not found');
  return t;
}

export function markHandedOff(t: DeskTask): DeskTask {
  collect(t);
  if (t.status === 'handed_off') return t;
  if (t.status !== 'ready') throw new DeskError(409, `This task is already ${t.status === 'done' ? 'done' : 'abandoned'}`);
  t.status = 'handed_off';
  t.handedOffAt = new Date().toISOString();
  return t;
}

export function markAbandoned(t: DeskTask): DeskTask {
  if (t.status === 'abandoned') return t;
  if (t.status === 'done') throw new DeskError(409, 'This task is already done');
  t.status = 'abandoned';
  t.abandonedAt = new Date().toISOString();
  return t; // the folder stays: nothing the owner made is deleted
}

/** The API view: the task plus where it lives, what to copy and what to run. */
export function present(t: DeskTask) {
  let command: string | null = null;
  try {
    command = ownerCommand(t);
  } catch {
    /* lane removed from config/desk-lanes.json: no command to offer */
  }
  return { ...t, folder: taskFolder(t), taskText: taskMarkdown(t), command };
}
