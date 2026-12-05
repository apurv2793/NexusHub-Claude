import fs from 'node:fs';
import path from 'node:path';

// Run console B (owner, 2 Dec): before a seat's tool starts, its own seat folder gets a project settings file so the
// tool can save its answer file there without asking "Apply this change?". Only that folder, only *.answer.md files,
// and commands still ask (approvalMode "default"). NexusHub writes this one file in its own run folder; it never
// reads or changes the owner's own tool settings (tests/token-plan-desk.test.ts allows exactly this file).
export const QWEN_SEAT_FILE = path.join('.qwen', 'settings.json');
export const QWEN_SEAT_SETTINGS = { permissions: { allow: ['Edit(./*.answer.md)'] }, tools: { approvalMode: 'default' } };
/** Write the seat folder's Qwen project settings (never anywhere else). */
export function prepareQwenSeat(folder: string) {
  const f = path.join(folder, QWEN_SEAT_FILE);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, `${JSON.stringify(QWEN_SEAT_SETTINGS, null, 2)}\n`);
}

// Chat redesign phase 1 (owner, 5 Dec): Claude Code works in its own dock desk. Same rule as Qwen: it may save only
// *.answer.md files in that folder without asking; everything else still asks. Only this one file, only in the desk.
export const CLAUDE_DESK_FILE = path.join('.claude', 'settings.json');
export const CLAUDE_DESK_SETTINGS = { permissions: { allow: ['Edit(./*.answer.md)'] } };
/** Write the desk's Claude Code project settings (never anywhere else). */
export function prepareClaudeDesk(folder: string) {
  const f = path.join(folder, CLAUDE_DESK_FILE);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, `${JSON.stringify(CLAUDE_DESK_SETTINGS, null, 2)}\n`);
}
