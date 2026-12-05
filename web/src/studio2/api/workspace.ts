import type { AttachedFile } from '../../../../shared/projectFiles.ts';
import type { Passed, PlanCard } from '../../../../shared/projectPlan.ts';
import type { Planning } from '../../../../shared/planSession.ts';
import { req } from '@/lib/api';
import type { TermRow } from '../../../../shared/projectTerms.ts';
import type { Defaults } from '../../../../shared/defaults.ts';
import type { RecipeBody } from '../../../../shared/recipes.ts';
import type { ChatTemplate, TemplateSetup } from '../../../../shared/chatTemplates.ts';

// Studio v2 › Workspace calls (server/routes/workspace.ts). Local models answer through /api/v1/models/try.
export type Mode = 'single' | 'duel' | 'debate' | 'all' | 'recipe';
export interface Slot { role: string; key: string; label: string; kind: 'cloud' | 'local' | 'you'; model?: string; seat?: string; stage?: string }
export interface Answer extends Slot { seat?: string; round: number; from?: number | null; via?: number | null; restartAt?: string | null; skipped?: boolean; state: 'pending' | 'paste' | 'running' | 'done' | 'error'; prompt: string | null; text: string | null; by: 'model' | 'pasted' | null; ms: number | null; machine: string | null; error: string | null; kept: boolean; tokens?: number | null; tokensIn?: number | null; tokenSource?: 'measured' | 'attributed' | null; runId?: string | null; sentAt?: string | null; approved?: boolean; queuedAt?: string | null; summary?: { text: string; by: string; at: string } | null; original?: string | null }
/** Phase 3b: one machine's chat-turn line (GET /api/v1/system/lineup). */
export interface LineupTurn { id: string; chatId: string; n: number; i: number; label: string; provider: string }
export interface LineupLane { lane: string; machine: string; running: LineupTurn | null; waiting: LineupTurn[]; parked: { reason: string; until: number | null } | null }
export interface Entry { q: string; at: string; files?: AttachedFile[]; passed?: Passed[]; ask?: string; merge?: boolean; answers: Answer[]; recipeWait?: string | null; rating?: number | null; reviews?: Record<string, { steer: string; at: string; changed: boolean }> }
export interface ChatBase { id: string; title: string; /** blocks: run by the blocks engine (chat redesign) */ mode: Mode | 'blocks'; planning?: Planning; scout?: boolean; kimiOn?: boolean; autoSend?: boolean; started?: boolean; context?: 'full' | 'summary' | 'none'; review?: 'each' | 'auto'; judging?: 'standard' | 'thorough'; view?: 'sentences' | 'track'; recipe?: { id: string; title: string; label: string; body: RecipeBody }; mixedLineup?: boolean; slots: Slot[]; rounds: number; judge: Slot | null; projectId: string | null; movedAt: string | null; createdAt: string; updatedAt: string }
export interface Chat extends ChatBase { entries: Entry[] }
export interface ChatSummary extends ChatBase { asked: number; waiting: number; kept: number; running?: string | null }
export interface Project { id: string; name: string; goal: string; done: string; deadline: string; team: Slot[]; runType: Mode; machines: string[]; toolbelt: 'all' | 'pick'; toolbeltItems?: string[]; folder: string; rules: string[]; product: string | null; staysInside?: boolean; plan?: PlanCard[]; movedAt: string | null; createdAt: string; updatedAt: string }
export interface Listing { chats: ChatSummary[]; projects: Project[]; undo: { at: string; label: string } | null }
export type MoveBody = { kind: 'chat'; id: string; to: 'new' | 'project' | 'product'; name?: string; projectId?: string; product?: string; ack?: boolean } | { kind: 'project'; id: string; product: string; ack?: boolean };

const W = '/api/v1/workspace';
const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
/** Phase 5f (ST-4 A): "Your defaults", read by every page. */
export const defaultsApi = { get: () => req<{ defaults: Defaults }>('/api/v1/defaults') };
export const ws = {
  /** New chat's saved templates (a plain JSON file under data/; delete = Trash). */
  templates: () => req<{ templates: ChatTemplate[] }>(`${W}/templates`),
  saveTemplate: (name: string, setup: TemplateSetup) => req<{ template: ChatTemplate; templates: ChatTemplate[] }>(`${W}/templates`, json('POST', { name, setup })),
  trashTemplate: (id: string) => req<{ templates: ChatTemplate[] }>(`${W}/templates/${id}`, { method: 'DELETE' }),
  list: () => req<Listing>(W),
  chat: (id: string) => req<{ chat: Chat }>(`${W}/chats/${id}`),
  createChat: (b: { title: string; mode: Mode; slots?: Slot[]; recipeId?: string; draft?: boolean; rounds?: number; judge?: Slot | null; projectId?: string | null; kimiOn?: boolean; autoSend?: boolean; view?: 'sentences' | 'track'; judging?: 'standard' | 'thorough'; review?: 'each' | 'auto'; addons?: string[] }) => req<{ chat: Chat }>(`${W}/chats`, json('POST', b)),
  rename: (id: string, title: string) => req<{ chat: Chat }>(`${W}/chats/${id}`, json('PATCH', { title })),
  setAutoSend: (id: string, autoSend: boolean) => req<{ chat: Chat }>(`${W}/chats/${id}`, json('PATCH', { autoSend })),
  /** Phase 4 (RC-2 A): how much earlier work each turn sees. */
  setContext: (id: string, context: 'full' | 'summary' | 'none') => req<{ chat: Chat }>(`${W}/chats/${id}`, json('PATCH', { context })),
  /** Phase 5a (EC-3 B, EC-7 B): pause after each debate round, and the owner's review of a round. */
  setReview: (id: string, review: 'each' | 'auto') => req<{ chat: Chat }>(`${W}/chats/${id}`, json('PATCH', { review })),
  /** Phase 5b (EC-4): Standard / Thorough judging, and the owner's 1–5 ★ rating of a question. */
  setJudging: (id: string, judging: 'standard' | 'thorough') => req<{ chat: Chat }>(`${W}/chats/${id}`, json('PATCH', { judging })),
  /** Phase 5c (EC-1 Y): Sentences or Track + sentences. */
  setView: (id: string, view: 'sentences' | 'track') => req<{ chat: Chat }>(`${W}/chats/${id}`, json('PATCH', { view })),
  rate: (id: string, n: number, rating: number | null) => req<{ chat: Chat }>(`${W}/chats/${id}/entries/${n}/rating`, json('PUT', { rating })),
  review: (id: string, n: number, b: { round: number; steer?: string; swap?: Array<{ seat: string; slot: Slot }>; drop?: string[]; add?: Slot[] }) => req<{ chat: Chat }>(`${W}/chats/${id}/entries/${n}/review`, json('POST', b)),
  /** `start` = this first question starts that planned thread, with the answers passed on to it. */
  ask: (id: string, q: string, files: AttachedFile[] = [], start?: { card: string; passed: Passed[] }) => req<{ chat: Chat }>(`${W}/chats/${id}/entries`, json('POST', { q, ...(files.length ? { files } : {}), ...(start ?? {}) })),
  /** The turn's prompt as NexusHub builds it now (Reset to original). */
  prompt: (id: string, n: number, a: number) => req<{ prompt: string }>(`${W}/chats/${id}/entries/${n}/answers/${a}/prompt`),
  answer: (id: string, n: number, a: number, b: Partial<Answer>) => req<{ chat: Chat }>(`${W}/chats/${id}/entries/${n}/answers/${a}`, json('PUT', b)),
  // Phase 3a: the server runs the turns; these wake it or record the owner's decision.
  run: (id: string, n: number) => req<{ chat: Chat }>(`${W}/chats/${id}/run`, json('POST', { n })),
  start: (id: string, n: number) => req<{ chat: Chat }>(`${W}/chats/${id}/start`, json('POST', { n })),
  send: (id: string, n: number, a: number) => req<{ chat: Chat }>(`${W}/chats/${id}/entries/${n}/answers/${a}/send`, json('POST', {})),
  stop: (id: string, n: number, a: number) => req<{ chat: Chat }>(`${W}/chats/${id}/entries/${n}/answers/${a}/stop`, json('POST', {})),
  // Phase 3b: each machine's line (one chat turn at a time) and the owner's Move to front.
  lineup: () => req<{ lanes: LineupLane[] }>('/api/v1/system/lineup'),
  front: (id: string) => req<{ lanes: LineupLane[] }>(`/api/v1/system/lineup/${id}/front`, json('POST', {})),
  createProject: (b: Partial<Project>) => req<{ project: Project }>(`${W}/projects`, json('POST', b)),
  /** Phase 5e: PJ-1 stays-inside switch; PJ-2 Open files (the run folder's list and one file). */
  setProjectToolbelt: (id: string, toolbelt: 'all' | 'pick', toolbeltItems: string[]) => req<{ project: Project }>(`${W}/projects/${id}/toolbelt`, json('PATCH', { toolbelt, toolbeltItems })),
  setProjectStays: (id: string, staysInside: boolean) => req<{ project: Project }>(`${W}/projects/${id}`, json('PATCH', { staysInside })),
  files: (id: string) => req<{ files: Array<{ path: string; name: string; bytes: number }> }>(`${W}/chats/${id}/files`),
  readFile: (id: string, path: string) => req<{ text: string }>(`${W}/chats/${id}/files/read?path=${encodeURIComponent(path)}`),
  move: (b: MoveBody) => req<Listing & { dest: string; fresh: string }>(`${W}/move`, json('POST', b)),
  undo: () => req<Listing & { undone: string }>(`${W}/undo`, json('POST', {})),
  /** one question to one local model (local only; YUGA refused by the server) */
  tryLocal: (provider: string, model: string, message: string) => req<{ answer: string; ms: number; machine: string; tokens: number | null }>('/api/v1/models/try', json('POST', { provider, model, message })),
};

// Piece 3: subscription CLIs (server/routes/cli.ts). Claude answers in one-prompt mode; Qwen Code, Antigravity
// (Gemini) and Kimi Code (owner, 26 Nov: D-7) tiles are live terminals the owner drives (NexusHub types, never
// presses Enter). Kimi stays a CliToolName only because /cli/tools reports its install and models.
export type CliToolName = 'claude' | 'kimi';
export type TermToolName = 'qwen' | 'agy' | 'kimi';
/** Paste-only tools: lane in config/desk-lanes.json, how the owner starts it, its name. */
export const TERM: Record<TermToolName, { lane: string; name: string; start: (model?: string) => string }> = {
  qwen: { lane: 'token-plan', name: 'Qwen Code', start: (m) => (m ? `qwen -m ${m}` : 'qwen') },
  agy: { lane: 'antigravity', name: 'Antigravity', start: (m) => (m ? `agy --mode=accept-edits --model ${m}` : 'agy --mode=accept-edits') },
  // No desk lane: Kimi's models come from /cli/tools (its config.toml), so laneModels gives it an empty list.
  kimi: { lane: 'kimi-cli', name: 'Kimi Code', start: (m) => (m ? `kimi -m ${m}` : 'kimi') },
};
export interface CliTool { tool: CliToolName; installed: boolean; version: string | null; models: string[] }
export interface CliRun { id: string; tool: CliToolName; model: string; state: 'running' | 'done' | 'error'; output: string; answer: string | null; error: string | null; ms: number | null; usage: { input: number; output: number } | null; folder: string }
const C = '/api/v1/cli';
export const cli = {
  tools: () => req<{ tools: CliTool[] }>(`${C}/tools`),
  /** Models of each paste-only tool's lane (Token Plan for Qwen, Antigravity for Gemini). */
  laneModels: () => req<{ lanes: Record<string, { models: string[]; modelPrefix?: string; defaultModel?: string }> }>('/api/v1/desk/lanes')
    .then((r) => Object.fromEntries(Object.entries(TERM).map(([t, x]) => { const l = r.lanes[x.lane]; return [t, (l?.models ?? []).map((m) => (l?.modelPrefix ?? '') + m)]; })) as Record<TermToolName, string[]>),
  start: (b: { chatId: string; tool: CliToolName; model: string; prompt: string; label: string; seat?: string }) => req<{ run: CliRun }>(`${C}/runs`, json('POST', b)),
  run: (id: string) => req<{ run: CliRun }>(`${C}/runs/${id}`),
  stop: (id: string) => req<{ stopped: boolean }>(`${C}/runs/${id}/stop`, json('POST', {})),
  openTerminal: (chatId: string, tool: TermToolName, seat?: string) => req<{ terminal: { id: string; ended: boolean } }>(`${C}/terminals`, json('POST', { chatId, tool, seat })),
  /** Project extras step 4: the open terminals of a project's chats. */
  ofProject: (id: string) => req<{ terminals: TermRow[] }>(`/api/v1/workspace/projects/${id}/terminals`),
  type: (id: string, text: string) => req<{ ok: boolean }>(`${C}/terminals/${id}/type`, json('POST', { text })),
  /** Step 1: one turn for an owner-driven tool: the start command carrying the prompt, or a one-line pointer. Never sent. */
  turn: (id: string, label: string, prompt: string, model?: string) => req<{ mode: 'start' | 'pointer' | 'launch'; promptFile: string; answerFile: string; typed: string }>(`${C}/terminals/${id}/turn`, json('POST', { label, prompt, model })),
  /** Run console: start Kimi ahead of its turn (its start command is typed; you press Enter). */
  launch: (id: string, model?: string) => req<{ typed: boolean }>(`${C}/terminals/${id}/launch`, json('POST', { model })),
  status: (id: string) => req<{ ended: boolean; toolRunning: boolean }>(`${C}/terminals/${id}/status`),
  keys: (id: string, data: string) => req<{ ok: boolean }>(`${C}/terminals/${id}/keys`, json('POST', { data })),
  resize: (id: string, cols: number, rows: number) => req<{ ok: boolean }>(`${C}/terminals/${id}/resize`, json('POST', { cols, rows })),
  answer: (id: string, label: string, since?: number) => req<{ file: string; text: string | null; usage: { requests: number; inputTokens: number; outputTokens: number; cachedInputTokens: number } | null }>(`${C}/terminals/${id}/answer?label=${encodeURIComponent(label)}${since ? `&since=${since}` : ''}`),
  streamUrl: (id: string) => `${C}/terminals/${id}/stream`,
};
/** Which CLI answers a cloud key: Claude is run by NexusHub; Qwen (Alibaba), Gemini (Antigravity) and Kimi are the owner's terminals. */
export const cliOf = (key: string): CliToolName | TermToolName | null => (key === 'cloud:claude' ? 'claude' : key === 'cloud:kimi' ? 'kimi' : key === 'cloud:alibaba' ? 'qwen' : key === 'cloud:gemini' ? 'agy' : null);
export const isTerm = (t: string | null): t is TermToolName => t === 'qwen' || t === 'agy' || t === 'kimi';
/** The slot an answer belongs to: by its seat (s1…sN, judge); older answers by key. */
export const seatSlot = (c: Chat, a: Answer): Slot | undefined =>
  a.seat === 'judge' ? c.judge ?? undefined : a.seat ? c.slots.find((s, i) => (s.seat ?? `s${i + 1}`) === a.seat) : [...c.slots, ...(c.judge ? [c.judge] : [])].find((s) => s.key === a.key);
/** The file name a turn's answer is saved under in the chat's task folder. */
export const turnLabel = (a: { round: number; role: string }, n: number) => `q${n + 1}-r${a.round}-${a.role.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
