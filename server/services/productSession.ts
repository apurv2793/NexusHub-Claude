import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { binOf } from './cliTools.ts';
import { openProgram, terminalsOf } from './terminals.ts';

// Product extras step 9 (owner-approved design 29 Nov, §5 T3): the product's own session. A terminal tab in NexusHub opens
// in the product's folder with Claude Code started; the owner types, NexusHub never does (no prompt, no note, no Enter),
// keeps none of what it shows on disk, and hands it none of NexusHub's own settings. Or Copy gives the same command.
export const SECRET = new Set(['.ssh', '.aws', '.gnupg', '.claude', '.qwen', '.kimi', '.kimi-code', '.nexushub', 'provider-keys', 'service-keys', 'Keychains']);
const inside = (dir: string, child: string) => child === dir || child.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);
/** The folder as it really is on disk, or why it can't be a product's folder. */
export function productFolder(given: unknown): { folder: string } | string {
  const raw = typeof given === 'string' ? given.trim() : '';
  if (!raw || raw.length > 400) return 'Give the folder’s full path.';
  const abs = raw === '~' || raw.startsWith('~/') ? path.join(os.homedir(), raw.slice(1)) : raw;
  if (!path.isAbsolute(abs)) return 'Give the folder’s full path, like ~/Projects/CineForge.';
  let folder: string;
  try { folder = fs.realpathSync(abs); if (!fs.statSync(folder).isDirectory()) return 'That is a file, not a folder.'; } catch { return 'There is no such folder on this Mac.'; }
  const problem = folderProblem(folder);
  return problem ?? { folder };
}
/** Why this real path can't be a product's (or a project's) folder, or null. */
export function folderProblem(folder: string): string | null {
  const home = fs.realpathSync(os.homedir()), hub = fs.realpathSync(ROOT_DIR);
  if (/yuga/i.test(folder)) return 'YUGA is never a product here.';
  if (inside(folder, home)) return 'Pick the product’s own folder, not your whole home or disk.';
  if (inside(hub, folder) || inside(folder, hub)) return 'That folder holds NexusHub itself.';
  if (folder.split(path.sep).some((s) => SECRET.has(s))) return 'That folder holds settings or keys.';
  return null;
}
const word = (s: string) => (/^[\w./:@%+=-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);
/** For the owner's own terminal (or to find the folder in the Claude app). */
export const startCommand = (folder: string) => `cd ${word(folder)} && claude`;
const OWNER = (product: string) => `product:${product}`;
export const liveSession = (product: string) => terminalsOf(OWNER(product)).find((t) => !t.ended) ?? null;
/** NexusHub's own settings, tokens and any Claude Code markers stay out of the session. */
export const sessionEnv = (env: NodeJS.ProcessEnv) => Object.fromEntries(Object.entries(env).filter(([k]) => !/^(NEXUSHUB_|CLAUDECODE$|CLAUDE_CODE_|npm_)/.test(k) && !/(TOKEN|SECRET|PASSWORD|API_?KEY)/i.test(k)));
export function openSession(product: string, folder: string) {
  const live = liveSession(product);
  if (live) return live;
  // Through a login shell, so it has the owner's own PATH; the shell is replaced by Claude Code.
  return openProgram({ owner: OWNER(product), tool: 'claude', folder, program: ['-l', '-c', 'exec "$0"', binOf('claude')], env: sessionEnv(process.env) });
}
/** Sessions in use (a key or output in the last 10 minutes): a deploy waits for them instead of cutting them off. */
export const sessionsInUse = (now = Date.now()) => terminalsOf().filter((t) => t.tool === 'claude' && !t.ended && now - t.lastAt < 600_000).length;
