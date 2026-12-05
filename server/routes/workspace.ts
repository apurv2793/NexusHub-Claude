import { lessonsFor } from '../services/memory.ts';
import { trackRuns } from '../../shared/trackRecord.ts';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, NextFunction, Request, Response } from '../http.ts';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';
import { uid } from '../util.ts';
import { TASKS_DIR } from '../services/cliTools.ts';
import { migrateChat, readRunFile, RunError, runFiles, runFolder, writeRun } from '../services/runs.ts';
import { moveToTrash, toTrash } from '../trash.ts';
import { kick, startPickup, stopTurn } from '../services/runner.ts';
import { readDefaults } from '../services/defaults.ts';
import { recipeForRun, stageSlot } from './recipes.ts';
import { firstStage, nextSpots, runnable } from '../../shared/recipeRun.ts';
import type { RecipeBody } from '../../shared/recipes.ts';
import { judgingOf, scoredRounds, type Judging } from '../../shared/judging.ts';
import { LOCAL_ONLY_PRODUCTS, staysInside } from '../../shared/runPlan.ts';
import { archivedTrack } from '../services/archive.ts';
import { ratedProductRuns } from '../services/productGallery.ts';
import { recordDecision } from '../services/productHistory.ts';
import { pickFolder, FilesError, checkAttached, withFiles } from '../services/projectFiles.ts';
import type { AttachedFile } from '../../shared/projectFiles.ts';
import { cardState, overBy, passable, PASS_MAX, type Passed, type PlanCard } from '../../shared/projectPlan.ts';
import { baseOf, mergeMaterial, mergerOf, mergeShape, shapeFor, type Planning, type PlanMode } from '../../shared/planSession.ts';
import { promptFor } from '../../shared/prompts.ts';
import { loopbackOnly } from './cli.ts';
import { isPaused } from '../services/productState.ts';
import { pausedWords, productOf } from '../../shared/products.ts';

// Studio v2 › Workspace (spec: Workspace structure, Side rail, New chat, Moving, Existing chat/project; 19 Nov).
// Stores chats, projects and their answers in one JSON file. It never calls a model: the screen asks local models
// through POST /api/v1/models/try and saves what came back here; cloud answers are pasted back by the owner.
// Moves never delete anything and can be undone for 10 minutes. YUGA models are refused; Kimi only when the owner
// switches it on for that chat (owner, 23 Nov: "on when required for the debate or any mandate").
const MODES = ['single', 'duel', 'debate', 'all', 'recipe'] as const;
const STATES = ['pending', 'paste', 'running', 'done', 'error'] as const;
const CONTEXTS = ['full', 'summary', 'none'] as const;
type ContextMode = (typeof CONTEXTS)[number];
type Mode = (typeof MODES)[number];
type Answer = { lessons?: Array<{ id: string; text: string }>; seat?: string; role: string; round: number; key: string; label: string; kind: 'cloud' | 'local' | 'you'; stage?: string; from?: number | null; via?: number | null; state: (typeof STATES)[number]; prompt: string | null; text: string | null; by: 'model' | 'pasted' | null; ms: number | null; machine: string | null; error: string | null; kept: boolean; tokens?: number | null; tokensIn?: number | null; tokenSource?: 'measured' | 'attributed' | null; runId?: string | null; sentAt?: string | null; approved?: boolean; queuedAt?: string | null; summary?: { text: string; by: string; at: string } | null; original?: string | null; restartAt?: string | null; skipped?: boolean };
type Entry = { q: string; at: string; files?: AttachedFile[]; passed?: Passed[]; /** The answer shape a planning session asks for; `merge` = the turn that merges the proposals. */ ask?: string; merge?: boolean; answers: Answer[]; recipeWait?: string | null; rating?: number | null; reviews?: Record<string, { steer: string; at: string; changed: boolean }> };
export type Slot = { role: string; key: string; label: string; kind: 'cloud' | 'local' | 'you'; model?: string; seat?: string; stage?: string };
type Chat = { id: string; title: string; /** 'blocks' (chat redesign phase 3): run by the blocks engine, made by its own route. */ mode: Mode | 'blocks'; blocks?: { id: string; name: string; version: number }; /** Project extras step 3: thread 0. */ planning?: Planning; /** Scouts step 2: a scouting chat (its links can go to the Toolbelt Inbox). */ scout?: boolean; kimiOn?: boolean; /** Toolbelt step 3: the "Ask me" add-ons given to this chat. */ addons?: string[]; autoSend?: boolean; started?: boolean; context?: ContextMode; review?: 'each' | 'auto'; judging?: Judging; view?: 'sentences' | 'track'; mixedLineup?: boolean; recipe?: { id: string; title: string; label: string; body: RecipeBody }; slots: Slot[]; rounds: number; judge: Slot | null; projectId: string | null; movedAt: string | null; createdAt: string; updatedAt: string; entries: Entry[] };
type Project = { id: string; name: string; goal: string; done: string; deadline: string; team: Slot[]; runType: Mode; machines: string[]; toolbelt: 'all' | 'pick'; /** Toolbelt step 4: exceptions under "all", the picked ones under "pick". */ toolbeltItems?: string[]; folder: string; rules: string[]; product: string | null; staysInside?: boolean; /** Project extras step 2: the planned threads, in order. */ plan?: PlanCard[]; movedAt: string | null; createdAt: string; updatedAt: string };
type Undo = { at: string; label: string; chatId: string | null; prevProjectId: string | null; projectId: string | null; prevProduct: string | null; createdProjectId: string | null };
type Store = { chats: Chat[]; projects: Project[]; undo: Undo | null };

const FILE = () => process.env.NEXUSHUB_WORKSPACE_FILE || path.join(ROOT_DIR, 'data', 'workspace.json');
const read = (): Store => { try { return { undo: null, ...JSON.parse(fs.readFileSync(FILE(), 'utf8')) } as Store; } catch { return { chats: [], projects: [], undo: null }; } };
/** Save the store, then mirror the changed chats into their run folders (phase 1). A mirror error never loses the save. */
const save = (s: Store, ...touched: Chat[]) => {
  writeJsonAtomic(FILE(), s);
  for (const c of touched) { mirror(s, c); chatEvents.emit(`chat:${c.id}`, c); }
};
/** Phase 3c: every saved chat change, pushed to pages that have the chat open (GET /chats/:id/stream). */
const chatEvents = new EventEmitter();
chatEvents.setMaxListeners(0);
const now = () => new Date().toISOString();
const UNDO_MS = 10 * 60_000;

export class Bad extends Error { constructor(msg: string, public status = 400) { super(msg); } }
export const str = (v: unknown, what: string, max: number, required = true): string => {
  if (v === undefined || v === null || v === '') { if (required) throw new Bad(`${what} is needed.`); return ''; }
  if (typeof v !== 'string' || v.length > max) throw new Bad(`${what} must be text of at most ${max} characters.`);
  return v.trim();
};
const forbidden = (s: string) => /yuga|koinon/i.test(s);
function slot(v: unknown, kimiOn = false): Slot {
  const o = (v ?? {}) as Record<string, unknown>;
  const key = str(o.key, 'An AI', 200), label = str(o.label, 'An AI name', 80), role = str(o.role, 'A role', 30, false) || 'AI';
  if (forbidden(key) || forbidden(label)) throw new Bad('YUGA models are never offered.');
  if (key === 'cloud:kimi' && !kimiOn) throw new Bad('Kimi is off. Switch it on for this chat to use it.');
  // Phase 6a: a recipe's You stage (or a decision without an AI) is the owner's turn.
  if (o.kind === 'you') { if (key !== 'you') throw new Bad('Your own turn has the key "you".'); return { role, key: 'you', label: 'You', kind: 'you' }; }
  if (o.kind !== 'cloud' && o.kind !== 'local') throw new Bad('An AI is cloud or local.');
  if (o.kind === 'local' && !/^local:[^/]+\/.+/.test(key)) throw new Bad('A local AI key is local:<provider>/<model>.');
  const model = str(o.model, 'A model', 80, false);
  if (model && !/^[\w.:/-]+$/.test(model)) throw new Bad('A model name is letters, digits and . : / - only.');
  return { role, key, label, kind: o.kind, ...(model ? { model } : {}) };
}
export const slots = (v: unknown, min: number, max: number, kimiOn = false) => {
  if (!Array.isArray(v) || v.length < min || v.length > max) throw new Bad(max === Infinity ? `Pick at least ${min} AIs.` : `Pick ${min}–${max} AIs.`);
  return v.map((x) => slot(x, kimiOn));
};
/** A slot's stable seat id (phase 5a): new chats store it; older slots use their place in the line-up. */
const seatId = (sl: Slot, i: number) => sl.seat ?? `s${i + 1}`;
// Phase 7a (PJ-5 C): a new turn carries the lessons kept for its model with "add to prompts" on (and still current).
const withLessons = (a: Answer, ls: Array<{ id: string; text: string }>): Answer => (ls.length ? { ...a, lessons: [...(a.lessons ?? []), ...ls] } : a);
const spot = (sl: Slot, seat: string, round: number, role = sl.role): Answer => withLessons({ seat, role, round, key: sl.key, label: sl.label, kind: sl.kind, state: sl.kind === 'local' ? 'pending' : 'paste', prompt: null, text: null, by: null, ms: null, machine: null, error: null, kept: false }, lessonsFor(sl.key));
/** Phase 6a: a recipe stage's turn (its seat is the slot carrying that stage). */
function recipeSpot(c: Chat, stage: string, round: number, from: number | null, via: number | null): Answer {
  const k = c.slots.findIndex((x) => x.stage === stage);
  if (k < 0) throw new Bad('This recipe chat has no seat for that stage.', 409);
  return withLessons({ ...spot(c.slots[k], seatId(c.slots[k], k), round), stage, from, via }, c.recipe ? lessonsFor(`recipe:${c.recipe.id}`) : []);
}
/** Phase 6a: after a turn, add the recipe's next stages (or note why the run waits). True when turns were added. */
export function extendRecipe(id: string, n: number): boolean {
  const s = read(), c = s.chats.find((x) => x.id === id), e = c?.entries[n];
  if (!c?.recipe || !e) return false;
  const { spots, wait } = nextSpots(c.recipe.body, e.answers), note = spots.length ? null : wait ?? null;
  if (!spots.length && (e.recipeWait ?? null) === note) return false;
  for (const x of spots) e.answers.push(recipeSpot(c, x.stage, e.answers.filter((a) => a.stage === x.stage).length + 1, x.from, x.via));
  e.recipeWait = note;
  c.updatedAt = now();
  save(s, c);
  return spots.length > 0;
}
/** A debate's answer spots from `from` to the last round for the current line-up, then the judge. */
// Phase 5b (EC-4): with a judge, the rounds the level scores get a judge-seat "Score" turn after their speakers.
const debateSpots = (c: Chat, from: number): Answer[] => {
  const scored = new Set(c.judge ? scoredRounds(judgingOf(c), c.rounds) : []);
  return Array.from({ length: c.rounds - from + 1 }, (_, k) => from + k)
    .flatMap((r) => [...c.slots.map((sl, i) => spot(sl, seatId(sl, i), r)), ...(c.judge && scored.has(r) ? [spot(c.judge, 'judge', r, 'Score')] : [])])
    .concat(c.judge ? [spot(c.judge, 'judge', c.rounds, 'Judge')] : []);
};
/** Not started yet: no prompt sent, nothing typed, nothing back. */
const fresh = (a: Answer) => (a.state === 'pending' || a.state === 'paste') && !a.text && !a.sentAt && !a.approved;
/** A changed judging level: add or drop the round-score turns that have not started (started ones stay). A score is
 *  added only while everything after its place is still fresh, so a running turn's place never shifts. */
function replanScores(c: Chat) {
  if (c.mode !== 'debate' || !c.judge) return;
  const want = new Set(scoredRounds(judgingOf(c), c.rounds));
  for (const e of c.entries) {
    e.answers = e.answers.filter((a) => a.role !== 'Score' || want.has(a.round) || !fresh(a));
    for (const r of want) {
      if (e.answers.some((a) => a.role === 'Score' && a.round === r)) continue;
      const at = e.answers.reduce((k, a, i) => (a.role !== 'Score' && a.role !== 'Judge' && a.round === r ? i + 1 : k), 0);
      if (at > 0 && e.answers.slice(at).every(fresh)) e.answers.splice(at, 0, spot(c.judge, 'judge', r, 'Score'));
    }
  }
}
export const mode = (v: unknown): Mode => { if (!MODES.includes(v as Mode)) throw new Bad(`The run type is one of ${MODES.join(', ')}.`); return v as Mode; };
const product = (v: unknown) => { const p = str(v, 'A product', 40); if (forbidden(p)) throw new Bad('YUGA is never shown or used.'); return p; };
function findChat(s: Store, id: string) { const c = s.chats.find((x) => x.id === id); if (!c) throw new Bad('No such chat.', 404); return c; }
// Phase 9 (PR-3 B): a paused product (Greyspace) is read-only. Its chats and projects stay readable; nothing new starts.
export const paused = (prod: string | null | undefined) => { if (prod && isPaused(prod)) throw new Bad(pausedWords(productOf(prod)?.name ?? prod), 409); };
function openChat(s: Store, id: string) { const c = findChat(s, id); paused(s.projects.find((p) => p.id === c.projectId)?.product); return c; }
/** A product project's rules and toolbelt changes go in that product's History. */
export const inHistory = (p: Project, what: string) => recordDecision(productOf(p.product)?.id ?? null, `Project ${p.name}: ${what}`);
function findProject(s: Store, id: string) { const p = s.projects.find((x) => x.id === id); if (!p) throw new Bad('No such project.', 404); return p; }
const firstRunning = (c: Chat) => { for (const [n, e] of c.entries.entries()) { const i = e.answers.findIndex((x) => x.state === 'running'); if (i >= 0) return `${n}:${i}`; } return null; };
const summary = (c: Chat) => ({ ...c, entries: undefined, running: firstRunning(c), asked: c.entries.length, waiting: c.entries.flatMap((e) => e.answers).filter((a) => a.state === 'paste' && a.prompt).length, kept: c.entries.flatMap((e) => e.answers).filter((a) => a.kept).length });
const listing = (s: Store) => ({ chats: s.chats.map(summary).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), projects: [...s.projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), undo: s.undo && Date.now() - Date.parse(s.undo.at) < UNDO_MS ? { at: s.undo.at, label: s.undo.label } : null });
/** Toolbelt add-on ids from a request (none when absent); anything else is refused. */
function addonIds(v: unknown): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 50 || !v.every((x) => typeof x === 'string' && /^ad-[a-z0-9]{8}$/.test(x))) throw new Bad('Add-ons are given by their ids.');
  return v as string[];
}
/** Project extras step 1 (§2): a new project's folder passes the folder checks; it is kept as it really is on disk. */
function folderOf(b: Record<string, unknown>): string {
  const f = pickFolder(str(b.folder, 'A folder', 300));
  if (typeof f === 'string') throw new Bad(f);
  return f.folder;
}
export function setProjectFolder(id: string, folder: string) {
  const s = read(), p = findProject(s, id);
  p.folder = folder; p.updatedAt = now();
  save(s);
  inHistory(p, `folder set, ${folder}`);
}
/** Project extras step 2: change one project's plan (read, change, save in one tick). A thrown Bad changes nothing. */
export function changePlan(id: string, fn: (plan: PlanCard[], p: Project, chats: Chat[]) => PlanCard[]): Project {
  const s = read(), p = findProject(s, id);
  paused(p.product);
  p.plan = fn(p.plan ?? [], p, s.chats);
  p.updatedAt = now();
  save(s);
  return p;
}
export const insideProblem = (p: Project, team: Slot[]) => { if (localOnlyProject(p) && cloudIn(team)) throw new Bad(`This project ${STAYS}. Pick local AIs for its team.`); };
/** §5, 6: the first question of a chat starts its card: it must be ready, and what is passed on must be exactly what
 *  the owner was shown (the ★ answers of the threads it needs, the answer it was spun off). Links the two. */
function startCard(s: Store, c: Chat, cardId: unknown, given: unknown, files: AttachedFile[]): Passed[] {
  const p = s.projects.find((x) => x.id === c.projectId), card = p?.plan?.find((x) => x.id === cardId);
  if (!p?.plan || !card) throw new Bad('No such planned thread in this chat\'s project.', 404);
  const state = cardState(card, p.plan);
  if (state === 'planned') throw new Bad(`"${card.name}" waits for the threads it needs.`, 409);
  if (state !== 'ready') throw new Bad(`"${card.name}" has already started.`, 409);
  if (c.entries.length || p.plan.some((x) => x.chatId === c.id)) throw new Bad('A planned thread starts with a new chat.', 409);
  if (given !== undefined && (!Array.isArray(given) || given.length > PASS_MAX)) throw new Bad(`Pass on at most ${PASS_MAX} answers.`);
  const can = passable(p.plan, card, s.chats, p.id).items;
  const passed = ((given ?? []) as Array<Record<string, unknown>>).map((g) => {
    const x = can.find((y) => y.chatId === g?.chatId && y.n === g.n && y.i === g.i);
    if (!x) throw new Bad('One of the answers to pass on is not one this thread can have (★ it first, in a thread this one needs).', 409);
    if (x.text !== g.text) throw new Bad(`The answer from "${x.thread}" changed since you looked. Look again before you start.`, 409);
    return x;
  }).filter((x, k, xs) => xs.indexOf(x) === k);
  const over = overBy(files, passed);
  if (over) throw new Bad(`The answers and files going along are ${over.toLocaleString('en-GB')} characters too long together. Untick one or take a file out.`);
  inHistory(p, `planned thread started, ${card.name}`);
  card.chatId = c.id; card.startedAt = p.updatedAt = now();
  return passed;
}
/** Toolbelt scouts step 2 (design §4): a scouting chat, standalone, asking the cloud AIs you ticked. Nothing is sent
 *  before your ▶ Send (Claude) or Enter (Qwen, Antigravity). */
export function newScoutChat(title: string, q: string, team: Slot[]): Chat {
  const s = read(), d = readDefaults();
  if (!team.length || team.some((t) => t.key === 'cloud:kimi' || t.kind !== 'cloud')) throw new Bad('A scouting chat asks Claude, Qwen or Antigravity.');
  const c: Chat = { id: uid('chat'), title, mode: 'all', scout: true, autoSend: false, slots: team.map((x, i) => ({ ...x, role: String(i + 1), seat: `s${i + 1}` })), view: d.chatView, rounds: 1, judge: null, projectId: null, movedAt: null, createdAt: now(), updatedAt: now(), entries: [] };
  c.entries.push({ q, at: now(), answers: c.slots.map((sl, i) => spot(sl, seatId(sl, i), 1)) });
  s.chats.unshift(c);
  save(s, c);
  return c;
}
/** Project extras step 3 (§7): thread 0, an Ask all run of the project's team that proposes the threads. */
export function newPlanningChat(id: string, team: Slot[], left: string[], modes: PlanMode[]): Chat {
  const s = read(), p = findProject(s, id);
  paused(p.product);
  insideProblem(p, team);
  const plan = p.plan ?? [], shape = shapeFor(plan, modes), d = readDefaults();
  const c: Chat = { id: uid('chat'), title: plan.length ? 'Re-plan' : 'Planning session', mode: 'all', planning: { projectId: p.id, base: baseOf(plan), modes, left, shape, added: null }, autoSend: d.cliPrompts === 'auto', slots: team.map((x, i) => ({ ...x, role: String(i + 1), seat: `s${i + 1}` })), view: d.chatView, rounds: 1, judge: null, projectId: p.id, movedAt: null, createdAt: now(), updatedAt: now(), entries: [] };
  c.entries.push({ q: plan.length ? 'Look at the plan again, from the brief: what should be added or changed?' : 'Plan the threads this project needs, from the brief.', at: now(), ask: shape, answers: c.slots.map((sl, i) => spot(sl, seatId(sl, i), 1)) });
  s.chats.unshift(c);
  save(s, c);
  inHistory(p, plan.length ? 're-plan started' : 'planning session started');
  return c;
}
/** The owner asked to merge: one more turn, by the first AI that runs by itself (else the local model given). */
export function addMerge(chatId: string, local: Slot | null): Chat {
  const s = read(), c = openChat(s, chatId), pl = c.planning, first = c.entries[0];
  if (!pl || !first) throw new Bad('This chat is not a planning session.', 404);
  if (c.entries.slice(1).some((e) => e.merge && e.answers.some((a) => a.state !== 'done' && a.state !== 'error'))) throw new Bad('A merge is already under way.', 409);
  const passed = mergeMaterial(first.answers, pl, c.id);
  if (passed.length < 2) throw new Bad(passed.length ? 'Only one proposal fits the shape, so there is nothing to merge: use it as it is.' : 'No proposal fits the shape yet, so there is nothing to merge.', 409);
  let m: Slot | null = mergerOf(c.slots, first.answers);
  if (!m) {
    if (local?.kind !== 'local') throw new Bad('Pick a local model for the merge: the AIs in this session are all driven by you.');
    c.judge = m = { ...local, role: 'Merge', seat: 'judge' };
  }
  insideProblem(findProject(s, pl.projectId), [m]);
  c.entries.push({ q: `Merge the ${passed.length} proposals into one plan.`, at: now(), ask: mergeShape(pl.shape), merge: true, passed, answers: [spot(m, m.seat ?? 'judge', 1, 'Merge')] });
  c.updatedAt = now();
  save(s, c);
  return c;
}
/** Add to project: the plan and the session's mark, in one save. */
export function addSession(id: string, chatId: string, fn: (plan: PlanCard[], p: Project, pl: Planning) => { plan: PlanCard[]; names: string[]; changed: string[] }): { project: Project; chat: Chat } {
  const s = read(), p = findProject(s, id), c = findChat(s, chatId), pl = c.planning;
  paused(p.product);
  if (!pl || pl.projectId !== p.id || c.projectId !== p.id) throw new Bad('That is not a planning session of this project.', 404);
  if (pl.added) throw new Bad('This session\'s plan was already added. ↻ Re-plan proposes changes to it.', 409);
  const r = fn(p.plan ?? [], p, pl);
  p.plan = r.plan;
  pl.added = { at: now(), names: r.names, changed: r.changed };
  p.updatedAt = c.updatedAt = now();
  save(s, c);
  inHistory(p, `plan added, ${r.names.length} new, ${r.changed.length} changed`);
  return { project: p, chat: c };
}
function newProject(s: Store, b: Record<string, unknown>, from?: Chat): Project {
  paused(typeof b.product === 'string' ? b.product : null);
  const p: Project = {
    id: uid('proj'), name: str(b.name, 'A project name', 80), goal: str(b.goal, 'A goal', 400, !from), done: str(b.done, '"Done looks like"', 400, false), deadline: str(b.deadline, 'The deadline', 40, false),
    team: from ? from.slots : slots(b.team ?? [], 0, 8), runType: from ? (from.mode === 'blocks' ? 'single' : from.mode) : b.runType === undefined ? 'single' : mode(b.runType),
    machines: Array.isArray(b.machines) ? b.machines.filter((m): m is string => m === 'Mac' || m === '419c') : [], toolbelt: b.toolbelt === 'pick' ? 'pick' : 'all', ...(addonIds(b.toolbeltItems).length ? { toolbeltItems: addonIds(b.toolbeltItems) } : {}),
    folder: b.folder || !from ? folderOf(b) : '', rules: Array.isArray(b.rules) ? b.rules.slice(0, 20).map((r) => str(r, 'A rule', 300)).filter(Boolean) : [],
    product: b.product ? product(b.product) : null, ...(b.staysInside === true && !from ? { staysInside: true } : {}), movedAt: null, createdAt: now(), updatedAt: now(),
  };
  if (localOnlyProject(p) && cloudIn(p.team)) throw new Bad(`This project ${STAYS}. Pick local AIs for its team.`);
  s.projects.unshift(p);
  return p;
}

/** Every chat as stored (the memory service counts runs with and without a lesson). */
export const workspaceChats = (): Chat[] => read().chats;
/** One chat as stored (the CLI routes check its Kimi switch). */
export const workspaceChat = (id: string): Chat | undefined => read().chats.find((c) => c.id === id);

/** Phase 7b: the projects as stored (the archive files a run under its project's name). */
export const workspaceProjects = (): Project[] => read().projects;
/** Chat redesign phase 3: a chat run by the blocks engine. It has no seats or entries of the old kind; its steps live
 *  in its run folder (recipe-run.json). Shown in the sidebar like any chat. */
export function addBlocksChat(x: { title: string; projectId: string | null; kimiOn: boolean; recipe: { id: string; name: string; version: number } }): Chat {
  const s = read(), proj = x.projectId ? findProject(s, x.projectId) : null;
  if (x.projectId && !proj) throw new Bad('No such project.', 404);
  paused(proj?.product);
  const c = { id: uid('chat'), title: str(x.title, 'A title', 120), mode: 'blocks', blocks: x.recipe, ...(x.kimiOn ? { kimiOn: true } : {}), slots: [], rounds: 1, judge: null, projectId: proj?.id ?? null, movedAt: null, createdAt: now(), updatedAt: now(), entries: [] } as unknown as Chat;
  s.chats.unshift(c);
  save(s, c);
  return c;
}
/** Chat redesign phase 5 (⋯ Trash): a blocks chat leaves the list; its record is copied to the Trash first (no copy = no
 *  removal) and its run folder is moved there, so Settings › Trash can put it back. */
export function trashBlocksChat(id: string): void {
  const s = read(), c = s.chats.find((x) => x.id === id);
  if (!c || c.mode !== 'blocks') throw new Bad('No such chat.', 404);
  toTrash('chat', id, c);
  s.chats = s.chats.filter((x) => x.id !== id);
  writeJsonAtomic(FILE(), s);
  if (fs.existsSync(runFolder(id))) moveToTrash(runFolder(id), `run-${id}`);
}
/** Phase 3: does this project keep its work on this Mac only (no cloud AIs)? */
export const projectStaysInside = (id: string | null) => { const p = id ? read().projects.find((x) => x.id === id) : null; return !!p && localOnlyProject(p); };
/** Step 10 (Formalize): why this project can't become a product's first project, or null. Nothing is changed. */
export function formalizeProblem(id: string, name: string, locked: boolean): string | null {
  const s = read(), p = s.projects.find((x) => x.id === id);
  if (!p) return 'No such project.';
  if (p.product) return `${p.name} is already inside ${p.product}.`;
  if (locked && (cloudIn(p.team) || s.chats.some((c) => c.projectId === id && cloudIn(c.slots, c.judge)))) return `${name} ${STAYS}. ${p.name} uses cloud AIs, so it can't be its first project.`;
  return null;
}
/** Step 10: the project, with all its chats, goes into the product (null = back out, when its making is undone). */
export function setProjectProduct(id: string, name: string | null) {
  const s = read(), p = s.projects.find((x) => x.id === id);
  if (!p) return;
  p.product = name; p.movedAt = name ? now() : null; p.updatedAt = now();
  if (s.undo?.projectId === id) s.undo = null; // an older move of it can't be undone over this
  save(s, ...s.chats.filter((c) => c.projectId === id));
}
/** Phase 7b: take a chat out of the live index. `pack` writes and checks its archive first; if it throws, nothing changes. */
export function takeChat<T>(id: string, pack: (c: Chat, p: Project | null) => T): T | null {
  const s = read(), i = s.chats.findIndex((c) => c.id === id);
  if (i < 0) return null;
  const out = pack(s.chats[i], s.projects.find((p) => p.id === s.chats[i].projectId) ?? null);
  s.chats.splice(i, 1);
  if (s.undo?.chatId === id) s.undo = null;
  writeJsonAtomic(FILE(), s);
  return out;
}
/** Phase 7b: an archived chat opened again goes back into the live index (its 180 days start again). */
export function returnChat(c: Chat): void {
  const s = read();
  if (s.chats.some((x) => x.id === c.id)) throw Object.assign(new Error('That chat is already open.'), { status: 409 });
  if (c.projectId && !s.projects.some((p) => p.id === c.projectId)) c.projectId = null; // its project is gone: it lands loose
  (c as Chat & { reopenedAt?: string }).reopenedAt = now();
  s.chats.push(c);
  save(s, c);
}

// Privacy tier (owner rule: Manifold data never leaves the owner's machines; step 0, 24 Nov). A chat is "stays on
// your machines" when its project sits in a product on this list. No override: the rule is the owner's.
export { LOCAL_ONLY_PRODUCTS } from '../../shared/runPlan.ts';
const localOnlyProject = (p: Project | undefined | null) => staysInside(p);
const mirror = (s: Store, c: Chat) => {
  try { const p = s.projects.find((x) => x.id === c.projectId) ?? null; writeRun(c, p, localOnlyProject(p)); } catch (e) { console.error('[runs]', e); }
};
const cloudIn = (slots: Slot[], judge?: Slot | null) => [...slots, ...(judge ? [judge] : [])].some((x) => x.kind === 'cloud');
const STAYS = 'stays on your machines (it stays inside NexusHub), so cloud AIs are never used here';
/** True when this chat must never reach a cloud AI. */
export function chatLocalOnly(id: string): boolean {
  const s = read(), c = s.chats.find((x) => x.id === id);
  return !!c && localOnlyProject(s.projects.find((p) => p.id === c.projectId));
}

// ---- phase 3a: the server runner changes chats only through these (read, change, save in one tick) ----
/** A chat and its project, read fresh. */
export function runnerChat(id: string): { chat: Chat; project: Project | null } | null {
  const s = read(), c = s.chats.find((x) => x.id === id);
  const p = s.projects.find((x) => x.id === c?.projectId) ?? null, rules = productOf(p?.product)?.rules ?? []; // step 10: a made product's rules hold in all its projects
  return c ? { chat: c, project: p && rules.length ? { ...p, rules: [...rules, ...p.rules] } : p } : null;
}
/** Change one answer and save, unless `when` says the answer has moved on (e.g. a Stop came first). */
export function patchAnswer(id: string, n: number, i: number, patch: Partial<Answer>, when?: (a: Answer) => boolean): Chat | null {
  const s = read(), c = s.chats.find((x) => x.id === id), a = c?.entries[n]?.answers[i];
  if (!c || !a || (when && !when(a))) return null;
  Object.assign(a, patch);
  c.updatedAt = now();
  save(s, c);
  return c;
}
/** Owner-driven turns typed and waiting for their answer file. */
export function sentAnswers(): Array<{ chatId: string; n: number; i: number }> {
  return read().chats.flatMap((c) => c.entries.flatMap((e, n) => e.answers.flatMap((a, i) => (a.state === 'paste' && a.sentAt ? [{ chatId: c.id, n, i }] : []))));
}

export function registerWorkspaceRoutes(app: Express) {
  // Phase 6c (RC-3): one recipe's runs, read from the chats that ran it (the Recipes page builds the stats from them).
  app.get('/api/v1/workspace/recipes/:id/track', (req: Request, res: Response) => { res.json({ runs: [...trackRuns(read().chats, req.params.id), ...archivedTrack(req.params.id), ...ratedProductRuns(req.params.id)].sort((a, b) => b.at.localeCompare(a.at)) }); });

  // Phase 1: older chats get their run folder once; answers without a seat get one (by slot order).
  try {
    const s0 = read();
    let changed = false;
    for (const c of s0.chats) {
      c.entries.forEach((e) => e.answers.forEach((a) => {
        if (a.seat) return;
        const i = c.slots.findIndex((x) => x.key === a.key && x.role === a.role), j = i >= 0 ? i : c.slots.findIndex((x) => x.key === a.key);
        a.seat = a.role === 'Judge' && c.judge?.key === a.key ? 'judge' : j >= 0 ? `s${j + 1}` : 'judge';
        changed = true;
      }));
      const p = s0.projects.find((x) => x.id === c.projectId) ?? null;
      migrateChat(c, p, localOnlyProject(p), TASKS_DIR());
    }
    // Phase 3a: a turn the server was running when it stopped is never re-run by itself (EC-6). Phase 5c: each such
    // turn is marked with the restart time, for the chat's banner and the run folder.
    const restartAt = now();
    for (const c of s0.chats) for (const e of c.entries) for (const a of e.answers) {
      if (a.state === 'pending' && a.queuedAt) {
        Object.assign(a, { state: 'error', queuedAt: null, error: "Interrupted by a NexusHub restart while it was waiting in the machine's line. ↻ Redo queues it again.", restartAt });
        changed = true;
      }
      // Phase 3c: the owner's terminal ended with the restart; the answer file may still arrive (kept watching).
      if (a.state === 'paste' && a.sentAt) {
        const tool = ({ 'cloud:alibaba': 'Qwen Code', 'cloud:gemini': 'Antigravity', 'cloud:kimi': 'Kimi Code' } as Record<string, string>)[a.key] ?? 'The tool';
        a.error = `${tool}'s terminal ended in a NexusHub restart. ⤓ Type it in starts it again.`;
        a.restartAt = restartAt;
        changed = true;
      }
      if (a.state !== 'running') continue;
      Object.assign(a, { state: 'error', runId: null, error: 'Interrupted by a NexusHub restart. ↻ Redo runs it again (a cloud turn uses quota again).', restartAt });
      changed = true;
    }
    if (changed) writeJsonAtomic(FILE(), s0);
  } catch (e) { console.error('[runs] migration', e); }
  startPickup();
  const route = (fn: (req: Request, s: Store, res: Response) => unknown, status = 200) => (req: Request, res: Response) => {
    try {
      const s = read(), out = fn(req, s, res);
      res.status(status).json(out);
    } catch (e) {
      if (e instanceof Bad) return void res.status(e.status).json({ error: e.message });
      console.error('[workspace]', e);
      res.status(500).json({ error: 'Internal server error' });
    }
  };

  app.get('/api/v1/workspace', route((_req, s) => listing(s)));

  app.post('/api/v1/workspace/chats', route((req, s) => {
    const b = (req.body ?? {}) as Record<string, unknown>, m = mode(b.mode);
    // Debate: up to 4 speakers (owner, 23 Nov; the spec said 2–3).
    const lim = { single: [1, 1], duel: [2, 2], debate: [2, 4], all: [3, Infinity] /* owner, 26 Nov (D-8): any number of AIs */, recipe: [2, 4] }[m], kimiOn = b.kimiOn === true;
    const proj = b.projectId ? findProject(s, String(b.projectId)) : null, projectId = proj?.id ?? null;
    paused(proj?.product);
    // Phase 5f (ST-4 A): what the request does not choose comes from "Your defaults".
    const d = readDefaults(), pickOf = <T extends string>(v: unknown, ok: readonly T[], dflt: T): T => (ok.includes(v as T) ? (v as T) : dflt);
    const context = pickOf(b.context, CONTEXTS, d.context), review = pickOf(b.review, ['each', 'auto'] as const, d.roundReview), judging = pickOf(b.judging, ['standard', 'thorough'] as const, d.judging);
    // Phase 6a (RC-4, NC-4): a recipe chat keeps a copy of the recipe version it runs; one seat per runnable stage,
    // from the launcher (changeable) or from the recipe itself (⚡ Run now).
    let recipe: Chat['recipe'], seats: Slot[] | undefined;
    if (m === 'recipe' && b.recipeId) {
      const r = recipeForRun(String(b.recipeId), b.draft === true);
      if (typeof r === 'string') throw new Bad(r, r === 'No such recipe.' ? 404 : 409);
      const st = runnable(r.body), tool = r.body.stages.find((x) => x.kind === 'tool');
      if (tool) throw new Bad(`Stage "${tool.name}" is a tool stage; tool stages can't run in chats yet.`);
      if (!st.length || !firstStage(r.body)) throw new Bad('This recipe has no stages to run.');
      const given = Array.isArray(b.slots) ? slots(b.slots, st.length, st.length, kimiOn) : st.map((x) => {
        const sl = stageSlot(x);
        if (typeof sl === 'string') throw new Bad(sl);
        if (sl.key === 'cloud:kimi' && !kimiOn) throw new Bad(`Stage "${x.name}" uses Kimi, which is off by your rule. Use ▶ Run with checks and switch Kimi on for this chat.`);
        return sl;
      });
      recipe = r;
      seats = given.map((x, i) => ({ ...x, role: (st[i].name || x.role).slice(0, 30), seat: `s${i + 1}`, stage: st[i].id }));
    }
    const addons = b.addons === undefined ? [] : b.addons;
    if (!Array.isArray(addons) || addons.length > 20 || !addons.every((x) => typeof x === 'string' && /^ad-[a-z0-9]{8}$/.test(x))) throw new Bad('Add-ons are given by their ids (up to 20).');
    const c: Chat = { id: uid('chat'), title: str(b.title, 'A title', 120), mode: m, ...(recipe ? { recipe } : {}), ...(kimiOn ? { kimiOn } : {}), ...(addons.length ? { addons: addons as string[] } : {}), autoSend: typeof b.autoSend === 'boolean' ? b.autoSend : d.cliPrompts === 'auto', ...(context !== 'full' ? { context } : {}), slots: seats ?? slots(b.slots, lim[0], lim[1], kimiOn).map((x, i) => ({ ...x, seat: `s${i + 1}` })), ...(review === 'auto' ? { review } : {}), ...(judging === 'thorough' ? { judging } : {}), view: pickOf(b.view, ['sentences', 'track'] as const, d.chatView), rounds: m === 'debate' ? Math.min(5, Math.max(1, Number(b.rounds) || 3)) : 1,
      judge: m === 'debate' && b.judge ? slot(b.judge, kimiOn) : null, projectId, movedAt: null, createdAt: now(), updatedAt: now(), entries: [] };
    if (localOnlyProject(proj) && cloudIn(c.slots, c.judge)) throw new Bad(`This project ${STAYS}. Pick local models only.`);
    s.chats.unshift(c);
    save(s, c);
    return { chat: c };
  }, 201));

  app.get('/api/v1/workspace/chats/:id', route((req, s) => ({ chat: findChat(s, req.params.id) })));

  // Phase 5a (EC-3 B, EC-7 B): the owner reviews a debate round: a note for the next round and, for the rounds still to
  // come, a changed line-up (swap a seat's model, drop a seat, add one). Page-1 checks run again; Continue resumes.
  app.post('/api/v1/workspace/chats/:id/entries/:n/review', route((req, s) => {
    const c = openChat(s, req.params.id), e = c.entries[Number(req.params.n)], b = (req.body ?? {}) as Record<string, unknown>;
    if (!e || c.mode !== 'debate') throw new Bad('Round review is for debates.', 404);
    const round = Number(b.round);
    if (!Number.isInteger(round) || round < 1 || round > c.rounds) throw new Bad('Which round?');
    if (e.answers.some((a) => a.role !== 'Judge' && a.round <= round && a.state !== 'done' && a.state !== 'error')) throw new Bad('That round has not finished yet.', 409);
    if (e.answers.some((a) => (a.round > round || a.role === 'Judge') && a.state !== 'pending' && a.state !== 'paste')) throw new Bad('Later turns have already started; the line-up can no longer change.', 409);
    const steer = str(b.steer, 'The note', 2000, false);
    let changed = false;
    if (Array.isArray(b.swap) || Array.isArray(b.drop) || Array.isArray(b.add)) {
      let next = [...c.slots];
      for (const x of (Array.isArray(b.swap) ? b.swap : []) as Array<{ seat?: unknown; slot?: unknown }>) {
        const k = next.findIndex((sl, i) => seatId(sl, i) === x.seat);
        if (k < 0) throw new Bad('No such seat.', 404);
        next[k] = { ...slot(x.slot, c.kimiOn), role: next[k].role, seat: seatId(next[k], k) };
      }
      const drop = new Set((Array.isArray(b.drop) ? b.drop : []) as string[]);
      next = next.map((sl, i) => ({ ...sl, seat: seatId(sl, i) })).filter((sl) => !drop.has(sl.seat as string));
      let top = Math.max(0, ...next.map((sl) => Number(String(sl.seat).slice(1)) || 0), ...c.slots.map((sl, i) => Number(seatId(sl, i).slice(1)) || 0));
      for (const v of (Array.isArray(b.add) ? b.add : [])) next.push({ ...slot(v, c.kimiOn), seat: `s${++top}` });
      if (next.length < 2 || next.length > 4) throw new Bad('A debate has 2 to 4 speakers.');
      const p = s.projects.find((x) => x.id === c.projectId);
      if (localOnlyProject(p) && cloudIn(next, c.judge)) throw new Bad(`This project ${STAYS}. Pick local models only.`);
      changed = JSON.stringify(next.map((sl) => [sl.seat, sl.key, sl.model ?? ''])) !== JSON.stringify(c.slots.map((sl, i) => [seatId(sl, i), sl.key, sl.model ?? '']));
      if (changed) {
        c.slots = next;
        c.mixedLineup = true;
        e.answers = e.answers.filter((a) => a.role !== 'Judge' && a.round <= round).concat(round < c.rounds ? debateSpots(c, round + 1) : c.judge ? [spot(c.judge, 'judge', c.rounds, 'Judge')] : []);
      }
    }
    e.reviews = { ...(e.reviews ?? {}), [round]: { steer, at: now(), changed } };
    c.updatedAt = now();
    save(s, c);
    kick(c.id, Number(req.params.n));
    return { chat: runnerChat(c.id)?.chat ?? c };
  }));

  // Phase 3a: the server runs the turns. These only mark what the owner decided and wake the runner.
  const entryNo = (c: Chat, v: unknown) => { const n = Number(v); if (!Number.isInteger(n) || !c.entries[n]) throw new Bad('No such question.', 404); return n; };
  const answerOf = (c: Chat, n: unknown, i: unknown) => { const a = c.entries[Number(n)]?.answers[Number(i)]; if (!a) throw new Bad('No such answer.', 404); return a; };
  app.post('/api/v1/workspace/chats/:id/run', route((req, s) => {
    const c = openChat(s, req.params.id), n = entryNo(c, req.body?.n);
    kick(c.id, n);
    return { chat: runnerChat(c.id)?.chat ?? c }; // what the runner already did (e.g. built a prompt)
  }));
  app.post('/api/v1/workspace/chats/:id/start', route((req, s) => {
    const c = openChat(s, req.params.id), n = entryNo(c, req.body?.n);
    c.started = true; c.updatedAt = now();
    save(s, c);
    kick(c.id, n);
    return { chat: runnerChat(c.id)?.chat ?? c }; // what the runner already did (e.g. built a prompt)
  }));
  app.post('/api/v1/workspace/chats/:id/entries/:n/answers/:a/send', route((req, s) => {
    const c = openChat(s, req.params.id), a = answerOf(c, req.params.n, req.params.a);
    a.approved = true; c.updatedAt = now();
    save(s, c);
    kick(c.id, Number(req.params.n));
    return { chat: runnerChat(c.id)?.chat ?? c };
  }));
  app.post('/api/v1/workspace/chats/:id/entries/:n/answers/:a/stop', route((req, s) => {
    const c = findChat(s, req.params.id), a = answerOf(c, req.params.n, req.params.a);
    if (a.state === 'running') { stopTurn(c.id, Number(req.params.n), Number(req.params.a)); Object.assign(a, { state: 'error', error: 'stopped by you', runId: null }); }
    else if (a.state === 'pending' && a.queuedAt) { stopTurn(c.id, Number(req.params.n), Number(req.params.a)); Object.assign(a, { state: 'error', error: 'stopped by you', queuedAt: null }); }
    else if (a.state === 'paste' && a.sentAt) Object.assign(a, { state: 'error', error: 'stopped by you · a late answer is ignored', sentAt: null });
    else throw new Bad('This turn is not running.', 409);
    c.updatedAt = now();
    save(s, c);
    return { chat: c };
  }));

  // Phase 3c: the open chat, pushed as it changes (a snapshot first, then one event per saved change).
  app.get('/api/v1/workspace/chats/:id/stream', (req: Request, res: Response) => {
    const c = read().chats.find((x) => x.id === req.params.id);
    if (!c) return void res.status(404).json({ error: 'No such chat.' });
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    const send = (chat: Chat) => res.write(`event: chat\ndata: ${JSON.stringify({ chat })}\n\n`);
    send(c);
    chatEvents.on(`chat:${c.id}`, send);
    const ping = setInterval(() => res.write(': ping\n\n'), 20_000);
    ping.unref();
    req.on('close', () => { clearInterval(ping); chatEvents.off(`chat:${c.id}`, send); });
  });

  // Phase 1: the chat's run folder, file by file with plain names (the 📁 panel arrives in phase 5).
  app.get('/api/v1/workspace/chats/:id/files', route((req, s) => {
    const c = findChat(s, req.params.id);
    try { return { files: runFiles(c.id) }; } catch (e) { if (e instanceof RunError) throw new Bad(e.message, e.status); throw e; }
  }));

  // Phase 5e (PJ-2 A): "Open files" shows one file of the run folder.
  app.get('/api/v1/workspace/chats/:id/files/read', route((req, s) => {
    const c = findChat(s, req.params.id);
    try { return { text: readRunFile(c.id, typeof req.query.path === 'string' ? req.query.path : '') }; } catch (e) { if (e instanceof RunError) throw new Bad(e.message, e.status); throw e; }
  }));

  app.patch('/api/v1/workspace/chats/:id', route((req, s) => {
    const c = openChat(s, req.params.id), b = (req.body ?? {}) as Record<string, unknown>;
    // Owner, 23 Nov: CLI prompts can be reviewed and edited before they go ("not always instant answering").
    if (b.autoSend !== undefined) c.autoSend = b.autoSend === true;
    // Phase 4 (RC-2 A): how much earlier work each turn sees.
    if (b.review !== undefined) { if (b.review !== 'each' && b.review !== 'auto') throw new Bad('Round review is each or auto.'); c.review = b.review; }
    if (b.context !== undefined) { if (!CONTEXTS.includes(b.context as ContextMode)) throw new Bad('Earlier work is full, summary or none.'); c.context = b.context as ContextMode; }
    // Phase 5b (EC-4): Standard or Thorough, changeable between rounds.
    if (b.judging !== undefined) { if (b.judging !== 'standard' && b.judging !== 'thorough') throw new Bad('Judging is standard or thorough.'); c.judging = b.judging; replanScores(c); }
    // Phase 5c (EC-1 Y): Sentences or Track + sentences.
    if (b.view !== undefined) { if (b.view !== 'sentences' && b.view !== 'track') throw new Bad('The view is sentences or track.'); c.view = b.view; }
    if (b.title !== undefined || (b.autoSend === undefined && b.context === undefined && b.review === undefined && b.judging === undefined && b.view === undefined)) c.title = str(b.title, 'A title', 120);
    c.updatedAt = now();
    save(s, c);
    return { chat: c };
  }));

  // Phase 5b (EC-4): the owner's 1–5 ★ rating closes a question (null clears it).
  app.put('/api/v1/workspace/chats/:id/entries/:n/rating', route((req, s) => {
    const c = openChat(s, req.params.id), e = c.entries[Number(req.params.n)], v = req.body?.rating;
    if (!e) throw new Bad('No such question.', 404);
    if (v !== null && !(Number.isInteger(v) && v >= 1 && v <= 5)) throw new Bad('A rating is 1 to 5 stars.');
    e.rating = v;
    c.updatedAt = now();
    save(s, c);
    return { chat: c };
  }));

  // One question: an answer spot for every AI (and every round), in the order they run.
  // Project extras step 1 (§4): files attached to the question, exactly as the owner saw them (this Mac only).
  app.post('/api/v1/workspace/chats/:id/entries', async (req: Request, res: Response, next: NextFunction) => {
    if (req.body?.files === undefined) return next();
    if (!loopbackOnly(req, res)) return;
    try {
      const s = read(), c = openChat(s, req.params.id), p = s.projects.find((x) => x.id === c.projectId);
      if (!p) throw new Bad('Only a chat in a project can attach its files.');
      res.locals.files = await checkAttached(p, req.body.files);
      next();
    } catch (e) {
      if (e instanceof Bad || e instanceof FilesError) return void res.status(e.status).json({ error: e.message });
      next(e);
    }
  });
  // The turn's prompt as NexusHub builds it now (✎ Edit › Reset to original).
  app.get('/api/v1/workspace/chats/:id/entries/:n/answers/:a/prompt', route((req) => {
    const got = runnerChat(req.params.id), n = Number(req.params.n), a = Number(req.params.a);
    if (!got?.chat.entries[n]?.answers[a]) throw new Bad('No such answer.', 404);
    return { prompt: promptFor(got.chat, n, a, withFiles(got.project)) };
  }));
  app.post('/api/v1/workspace/chats/:id/entries', route((req, s, res) => {
    const files = (res.locals.files ?? []) as AttachedFile[], c = openChat(s, req.params.id), q = str(req.body?.q, 'A question', 4000);
    if (req.body?.card === undefined && req.body?.passed !== undefined) throw new Bad('Answers are passed on only when a planned thread starts.');
    const passed = req.body?.card === undefined ? [] : startCard(s, c, req.body.card, req.body.passed, files);
    const answers = c.recipe ? [recipeSpot(c, firstStage(c.recipe.body)?.id ?? '', 1, null, null)] : c.mode === 'debate' ? debateSpots(c, 1) : c.slots.map((sl, i) => spot(sl, seatId(sl, i), 1));
    c.entries.push({ q, at: now(), ...(files.length ? { files } : {}), ...(passed.length ? { passed } : {}), answers });
    c.updatedAt = now();
    save(s, c);
    return { chat: c };
  }, 201));

  // Save what came back (a local model's answer, a pasted answer, an edited prompt, ★ keep).
  app.put('/api/v1/workspace/chats/:id/entries/:n/answers/:a', route((req, s) => {
    const c = openChat(s, req.params.id), a = c.entries[Number(req.params.n)]?.answers[Number(req.params.a)];
    if (!a) throw new Bad('No such answer.', 404);
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (b.state !== undefined) {
      if (!STATES.includes(b.state as Answer['state'])) throw new Bad('Unknown state.');
      if (b.state !== a.state) { a.restartAt = null; a.skipped = false; } // the owner acted on it
      a.state = b.state as Answer['state'];
    }
    // Phase 5c (EC-5 B): a stopped or failed turn can be skipped, so the run goes on without it.
    if (b.skipped !== undefined) { if (b.skipped === true && a.state !== 'error') throw new Bad('Only a stopped or failed turn can be skipped.'); a.skipped = b.skipped === true; }
    if (b.prompt !== undefined) a.prompt = str(b.prompt, 'The prompt', 20_000, false) || null;
    if (b.text !== undefined) {
      const t = str(b.text, 'The answer', 20000, false) || null;
      // Phase 5a (EC-3): an edited answer keeps its first text, so "Show original" always works.
      if (a.state === 'done' && a.text && t && t !== a.text && b.state === undefined) a.original ??= a.text;
      a.text = t; a.summary = null; // a new text needs a new summary
    }
    if (b.by !== undefined) a.by = b.by === 'pasted' ? 'pasted' : b.by === 'model' ? 'model' : null;
    if (b.error !== undefined) a.error = str(b.error, 'The error', 600, false) || null;
    if (b.machine !== undefined) a.machine = str(b.machine, 'The machine', 80, false) || null;
    if (b.ms !== undefined) a.ms = typeof b.ms === 'number' && b.ms >= 0 ? Math.round(b.ms) : null;
    // Measured output tokens (local models report them); null = not measured, shown as "—".
    if (b.tokens !== undefined) a.tokens = typeof b.tokens === 'number' && Number.isInteger(b.tokens) && b.tokens >= 0 ? b.tokens : null;
    if (b.tokensIn !== undefined) a.tokensIn = typeof b.tokensIn === 'number' && Number.isInteger(b.tokensIn) && b.tokensIn >= 0 ? b.tokensIn : null;
    // Where the numbers came from: the tool's own report (measured) or its log matched by folder and time (attributed).
    if (b.tokenSource !== undefined) a.tokenSource = b.tokenSource === 'measured' || b.tokenSource === 'attributed' ? b.tokenSource : null;
    if (b.kept !== undefined) a.kept = b.kept === true;
    // Phase 3a: an owner-driven turn was typed at this time; the server picks its answer file up from then on.
    if (b.sentAt !== undefined) a.sentAt = typeof b.sentAt === 'string' && !Number.isNaN(Date.parse(b.sentAt)) ? b.sentAt : null;
    if (b.sentAt && a.state === 'paste') { a.error = null; a.restartAt = null; } // typed again: a restart note no longer applies
    if (a.state === 'done' && !a.text) throw new Bad('A done answer has text.');
    c.updatedAt = now();
    save(s, c);
    if (c.recipe) kick(c.id, Number(req.params.n)); // phase 6a: a finished or fixed turn decides the next stage
    return { chat: c };
  }));

  app.post('/api/v1/workspace/projects', route((req, s) => {
    const p = newProject(s, (req.body ?? {}) as Record<string, unknown>);
    save(s);
    if (p.rules.length || p.staysInside) inHistory(p, `created with ${p.rules.length} rule${p.rules.length === 1 ? '' : 's'}${p.staysInside ? ', stays inside NexusHub' : ''}`);
    return { project: p };
  }, 201));

  // Phase 5e (PJ-1 A): "Stays inside NexusHub" in Space & rules: locked on in Manifold, a switch elsewhere.
  app.patch('/api/v1/workspace/projects/:id', route((req, s) => {
    const p = findProject(s, req.params.id), b = (req.body ?? {}) as Record<string, unknown>;
    paused(p.product);
    if (b.staysInside !== true && b.staysInside !== false) throw new Bad('Say whether the project stays inside NexusHub.');
    if (!b.staysInside && p.product && LOCAL_ONLY_PRODUCTS.includes(p.product)) throw new Bad(`${p.product} projects always stay inside NexusHub.`);
    const threads = s.chats.filter((c) => c.projectId === p.id);
    if (b.staysInside && (cloudIn(p.team) || threads.some((c) => cloudIn(c.slots, c.judge)))) throw new Bad("This project uses cloud AIs in its team or threads, so it can't be switched to stay inside NexusHub. Take them out first, or start a new local-only project.", 409);
    p.staysInside = b.staysInside;
    p.updatedAt = now();
    save(s, ...threads); // their run folders record the new tier
    inHistory(p, p.staysInside ? 'rule on, stays inside NexusHub' : 'rule off, stays inside NexusHub');
    return { project: p };
  }));

  // Toolbelt step 4 (design §7.2): "Everything on" with exceptions, or "Pick for this project"; permissions stay in the Library.
  app.patch('/api/v1/workspace/projects/:id/toolbelt', route((req, s) => {
    const p = findProject(s, req.params.id), b = (req.body ?? {}) as Record<string, unknown>;
    paused(p.product);
    if (b.toolbelt !== 'all' && b.toolbelt !== 'pick') throw new Bad('A project toolbelt is "all" or "pick".');
    p.toolbelt = b.toolbelt;
    p.toolbeltItems = addonIds(b.toolbeltItems);
    p.updatedAt = now();
    save(s);
    inHistory(p, p.toolbelt === 'all' ? 'toolbelt, every add-on' : `toolbelt, ${p.toolbeltItems.length} picked`);
    return { project: p };
  }));

  // Move (spec M1/M2): a chat to a new or existing project or into a product; a project into a product.
  app.post('/api/v1/workspace/move', route((req, s) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const undo: Undo = { at: now(), label: '', chatId: null, prevProjectId: null, projectId: null, prevProduct: null, createdProjectId: null };
    const needAck = (prod: string | null) => { if (prod && b.ack !== true) throw new Bad(`Tick that ${prod}'s rules apply first.`); };
    let dest: string, fresh: string;
    if (b.kind === 'project') {
      const to = product(b.product), p = findProject(s, String(b.id));
      paused(to); paused(p.product);
      if (p.product) throw new Bad('This project is already inside a product.', 409);
      needAck(to);
      if (LOCAL_ONLY_PRODUCTS.includes(to) && (cloudIn(p.team) || s.chats.some((c) => c.projectId === p.id && cloudIn(c.slots, c.judge)))) throw new Bad(`${to} ${STAYS}. This project uses cloud AIs; move it somewhere else or start a local-only project.`);
      Object.assign(undo, { projectId: p.id, prevProduct: p.product, label: `${p.name} → ${to}` });
      p.product = to; p.movedAt = p.updatedAt = now();
      dest = to; fresh = p.id;
    } else if (b.kind === 'chat') {
      const c = findChat(s, String(b.id));
      let p: Project;
      if (b.to === 'new') p = newProject(s, { name: b.name ?? c.title }, c);
      else if (b.to === 'project') p = findProject(s, String(b.projectId));
      else if (b.to === 'product') { const to = product(b.product); needAck(to); p = newProject(s, { name: c.title, product: to }, c); }
      else throw new Bad('Move to a new project, an existing project or a product.');
      if (p.id === c.projectId) throw new Bad('The chat is already in that project.', 409);
      paused(p.product); paused(s.projects.find((x) => x.id === c.projectId)?.product);
      needAck(p.product);
      if (localOnlyProject(p) && cloudIn(c.slots, c.judge)) throw new Bad(`${p.product} ${STAYS}. This chat uses cloud AIs, so it can't move there.`);
      Object.assign(undo, { chatId: c.id, prevProjectId: c.projectId, createdProjectId: b.to === 'project' ? null : p.id, label: `${c.title} → ${p.name}` });
      c.projectId = p.id; c.movedAt = c.updatedAt = p.updatedAt = now();
      dest = p.product && b.to === 'product' ? p.product : p.name; fresh = p.id;
    } else throw new Bad('Say what moves: a chat or a project.');
    s.undo = undo;
    save(s, ...s.chats);
    return { ...listing(s), dest, fresh };
  }));

  // Undo the last move (10 minutes). A project the move created goes again only if nothing else landed in it.
  app.post('/api/v1/workspace/undo', route((_req, s) => {
    const u = s.undo;
    if (!u || Date.now() - Date.parse(u.at) >= UNDO_MS) throw new Bad('Nothing to undo (moves can be undone for 10 minutes).', 404);
    if (u.chatId) {
      const c = findChat(s, u.chatId);
      c.projectId = u.prevProjectId; c.movedAt = null; c.updatedAt = now();
      if (u.createdProjectId && !s.chats.some((x) => x.projectId === u.createdProjectId)) s.projects = s.projects.filter((p) => p.id !== u.createdProjectId || !!p.plan?.length); // a plan made meanwhile is never lost
    }
    if (u.projectId) { const p = findProject(s, u.projectId); p.product = u.prevProduct; p.movedAt = null; }
    s.undo = null;
    save(s, ...s.chats);
    return { ...listing(s), undone: u.label };
  }));
}
