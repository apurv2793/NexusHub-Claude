import { req } from '@/lib/api';

// Studio v2 › Workspace calls (server/routes/workspace.ts). Local models answer through /api/v1/models/try.
export type Mode = 'single' | 'duel' | 'debate' | 'all' | 'recipe';
export interface Slot { role: string; key: string; label: string; kind: 'cloud' | 'local'; model?: string }
export interface Answer extends Slot { round: number; state: 'pending' | 'paste' | 'done' | 'error'; prompt: string | null; text: string | null; by: 'model' | 'pasted' | null; ms: number | null; machine: string | null; error: string | null; kept: boolean }
export interface Entry { q: string; at: string; answers: Answer[] }
export interface ChatBase { id: string; title: string; mode: Mode; kimiOn?: boolean; autoSend?: boolean; slots: Slot[]; rounds: number; judge: Slot | null; projectId: string | null; movedAt: string | null; createdAt: string; updatedAt: string }
export interface Chat extends ChatBase { entries: Entry[] }
export interface ChatSummary extends ChatBase { asked: number; waiting: number; kept: number }
export interface Project { id: string; name: string; goal: string; done: string; deadline: string; team: Slot[]; runType: Mode; machines: string[]; toolbelt: 'all' | 'pick'; folder: string; rules: string[]; product: string | null; movedAt: string | null; createdAt: string; updatedAt: string }
export interface Listing { chats: ChatSummary[]; projects: Project[]; undo: { at: string; label: string } | null }
export type MoveBody = { kind: 'chat'; id: string; to: 'new' | 'project' | 'product'; name?: string; projectId?: string; product?: string; ack?: boolean } | { kind: 'project'; id: string; product: string; ack?: boolean };

const W = '/api/v1/workspace';
const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
export const ws = {
  list: () => req<Listing>(W),
  chat: (id: string) => req<{ chat: Chat }>(`${W}/chats/${id}`),
  createChat: (b: { title: string; mode: Mode; slots: Slot[]; rounds?: number; judge?: Slot | null; projectId?: string | null; kimiOn?: boolean; autoSend?: boolean }) => req<{ chat: Chat }>(`${W}/chats`, json('POST', b)),
  rename: (id: string, title: string) => req<{ chat: Chat }>(`${W}/chats/${id}`, json('PATCH', { title })),
  setAutoSend: (id: string, autoSend: boolean) => req<{ chat: Chat }>(`${W}/chats/${id}`, json('PATCH', { autoSend })),
  ask: (id: string, q: string) => req<{ chat: Chat }>(`${W}/chats/${id}/entries`, json('POST', { q })),
  answer: (id: string, n: number, a: number, b: Partial<Answer>) => req<{ chat: Chat }>(`${W}/chats/${id}/entries/${n}/answers/${a}`, json('PUT', b)),
  createProject: (b: Partial<Project>) => req<{ project: Project }>(`${W}/projects`, json('POST', b)),
  move: (b: MoveBody) => req<Listing & { dest: string; fresh: string }>(`${W}/move`, json('POST', b)),
  undo: () => req<Listing & { undone: string }>(`${W}/undo`, json('POST', {})),
  /** one question to one local model (local only; YUGA refused by the server) */
  tryLocal: (provider: string, model: string, message: string) => req<{ answer: string; ms: number; machine: string }>('/api/v1/models/try', json('POST', { provider, model, message })),
};

// Piece 3: subscription CLIs (server/routes/cli.ts). Claude, Gemini and Kimi answer in one-prompt mode; Qwen Code's
// tile is a live terminal the owner drives (NexusHub types, never presses Enter).
export type CliToolName = 'claude' | 'gemini' | 'kimi';
export interface CliTool { tool: CliToolName; installed: boolean; version: string | null; models: string[] }
export interface CliRun { id: string; tool: CliToolName; model: string; state: 'running' | 'done' | 'error'; output: string; answer: string | null; error: string | null; ms: number | null; folder: string }
const C = '/api/v1/cli';
export const cli = {
  tools: () => req<{ tools: CliTool[] }>(`${C}/tools`),
  qwenModels: () => req<{ lanes: Record<string, { models: string[]; modelPrefix?: string; defaultModel?: string }> }>('/api/v1/desk/lanes')
    .then((r) => { const l = r.lanes['token-plan']; return { models: l?.models ?? [], prefix: l?.modelPrefix ?? '', def: l?.defaultModel ?? l?.models[0] ?? '' }; }),
  start: (b: { chatId: string; tool: CliToolName; model: string; prompt: string; label: string }) => req<{ run: CliRun }>(`${C}/runs`, json('POST', b)),
  run: (id: string) => req<{ run: CliRun }>(`${C}/runs/${id}`),
  stop: (id: string) => req<{ stopped: boolean }>(`${C}/runs/${id}/stop`, json('POST', {})),
  openTerminal: (chatId: string) => req<{ terminal: { id: string; ended: boolean } }>(`${C}/terminals`, json('POST', { chatId })),
  type: (id: string, text: string) => req<{ ok: boolean }>(`${C}/terminals/${id}/type`, json('POST', { text })),
  keys: (id: string, data: string) => req<{ ok: boolean }>(`${C}/terminals/${id}/keys`, json('POST', { data })),
  resize: (id: string, cols: number, rows: number) => req<{ ok: boolean }>(`${C}/terminals/${id}/resize`, json('POST', { cols, rows })),
  answer: (id: string, label: string) => req<{ file: string; text: string | null }>(`${C}/terminals/${id}/answer?label=${encodeURIComponent(label)}`),
  streamUrl: (id: string) => `${C}/terminals/${id}/stream`,
};
/** Which CLI answers a cloud key: claude/gemini/kimi run by NexusHub; Qwen (Alibaba) is the owner's terminal. */
export const cliOf = (key: string): CliToolName | 'qwen' | null => (key === 'cloud:claude' ? 'claude' : key === 'cloud:gemini' ? 'gemini' : key === 'cloud:kimi' ? 'kimi' : key === 'cloud:alibaba' ? 'qwen' : null);
/** The file name a turn's answer is saved under in the chat's task folder. */
export const turnLabel = (a: { round: number; role: string }, n: number) => `q${n + 1}-r${a.round}-${a.role.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
