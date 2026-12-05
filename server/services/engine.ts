import fs from 'node:fs';
import path from 'node:path';
import { type Action, begin, type Ctx, onAnswer, onOwner, type Recipe, type RunState } from '../../shared/engine.ts';
import { assertModelAllowed, deployments, isCloudProvider, writeJsonAtomic } from '../modelRegistry.ts';
import { state } from '../state.ts';
import { localComplete } from './brain.ts';
import { cards, DockError, dropQueued, enqueue as dockTurn, onFiled } from './dock.ts';
import { enqueue as machineTurn } from './machineQueue.ts';
import { runFolder } from './runs.ts';

// Chat redesign phase 3 (owner, 5 Dec; spec §3, §4): carries out what the blocks engine (shared/engine.ts) decides.
// A turn for a dock provider goes to its desk queue (the owner presses Enter); a turn for a local model waits in its
// machine's line and runs here. Answers come back through the dock's onFiled hook or the local call, the state is
// saved in the chat's run folder (recipe-run.json) after every event, so a restart picks up where it was.
export class EngineError extends Error { constructor(msg: string, public status = 400) { super(msg); } }
const FILE = (chat: string) => path.join(runFolder(chat), 'recipe-run.json');
export type Saved = RunState & { chatId: string; kimiOn: boolean; updatedAt: string };

export function loadRun(chat: string): Saved | null {
  try { return JSON.parse(fs.readFileSync(FILE(chat), 'utf8')); } catch { return null; }
}
const store = (s: Saved) => { s.updatedAt = new Date().toISOString(); writeJsonAtomic(FILE(s.chatId), s); };

// One event at a time per chat (answers can arrive together).
const chains = new Map<string, Promise<unknown>>();
function serial<T>(chat: string, f: () => Promise<T> | T): Promise<T> {
  const p = (chains.get(chat) ?? Promise.resolve()).then(f, f);
  chains.set(chat, p.catch(() => undefined));
  return p;
}

/** YUGA models are never used (owner rule). */
const YUGA = /koinon|qwen3:30b-a3b/i;
/** Who may sit in a chat: a dock provider, or a local model (local:<model> or local:<provider>/<model>). */
export function checkAis(ais: unknown, kimiOn: boolean, staysInside: boolean): string[] {
  if (!Array.isArray(ais) || !ais.length || ais.length > 8 || !ais.every((a) => typeof a === 'string')) throw new EngineError('Pick 1–8 AIs.');
  const ids = cards().map((c) => c.id);
  for (const a of ais as string[]) {
    if (YUGA.test(a)) throw new EngineError('YUGA models are never used here.');
    if (a.startsWith('local:')) { localOf(a); continue; }
    if (!ids.includes(a)) throw new EngineError(`"${a}" is not in the dock.`);
    if (a === 'kimi' && !kimiOn) throw new EngineError('Kimi is off. Switch it on for this chat first.', 403);
    if (staysInside) throw new EngineError('This project keeps its work on this Mac: pick local AIs only.');
  }
  return [...new Set(ais as string[])];
}
/** The machine and model for local:<model> (via the deployments) or local:<provider>/<model>. */
export function localOf(who: string): { provider: (typeof state.providers)[number]; model: string } {
  const rest = who.slice('local:'.length), slash = rest.indexOf('/');
  const direct = slash > 0 ? state.providers.find((p) => p.id === rest.slice(0, slash)) : undefined;
  const model = direct ? rest.slice(slash + 1) : rest;
  const pid = direct?.id ?? Object.values(deployments()).flatMap((d) => [d.primary, ...(d.fallbacks ?? []), ...(d.candidates ?? [])]).find((t) => t?.model === model)?.provider;
  const provider = state.providers.find((p) => p.id === pid);
  if (!provider) throw new EngineError(`No machine serves ${model}.`);
  if (isCloudProvider(provider)) throw new EngineError(`${model} is not a local model.`);
  try { assertModelAllowed(model, 'local.chat'); } catch (e) { throw new EngineError(e instanceof Error ? e.message : String(e)); }
  return { provider, model };
}
export const displayNames = (ais: string[]) => Object.fromEntries(ais.map((a) => [a, a.startsWith('local:') ? a.slice(6).split('/').pop()! : cards().find((c) => c.id === a)?.name ?? a]));

/** Do what the engine asked; answers that come back synchronously (none today) loop through `event`. */
function apply(s: Saved, actions: Action[]) {
  for (const a of actions) {
    if (a.do === 'file') { const f = path.join(runFolder(s.chatId), a.path); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, a.text); }
    if (a.do === 'turn' && a.ai.startsWith('local:')) void runLocal(s.chatId, a.ai, a.label, a.input);
    else if (a.do === 'turn') {
      try { dockTurn(a.ai, { owner: s.chatId, label: a.label, input: a.input }); } catch (e) { s.log.push(`${a.label}: ${a.ai} could not take the turn: ${e instanceof DockError ? e.message : String(e)}`); }
    }
    if (a.do === 'done' && s.status === 'done') s.log.push(`finished ${new Date().toISOString()}`);
  }
  // A left step (Draft treaty now, a stop): its turns still waiting in a queue are taken out.
  const open = new Set(s.steps.filter((x) => !x.done).map((x) => x.key));
  const dropped = dropQueued(s.chatId, (label) => s.status !== 'stopped' && open.has(label));
  if (dropped) s.log.push(`${dropped} waiting turn${dropped === 1 ? '' : 's'} taken out of the queue`);
  store(s);
}

async function runLocal(chat: string, who: string, label: string, input: string) {
  let text: string;
  try {
    const { provider, model } = localOf(who);
    let out = '';
    await machineTurn({ chatId: chat, n: 0, i: 0, label: `${label} · ${model}`, provider, model, run: async () => { out = await localComplete(provider, model, '', input, { timeoutMs: 300_000, maxTokens: 3000 }); } });
    text = out.trim() || '(empty answer)';
  } catch (e) { text = `(${who} did not answer: ${e instanceof Error ? e.message : String(e)})`; }
  const dir = path.join(runFolder(chat), 'steps', label);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${who.replace(/[^\w.-]/g, '_')}.md`), text);
  await answer(chat, label, who, text);
}

/** An answer for one of a chat's steps (from the dock or a local model). */
export const answer = (chat: string, label: string, who: string, text: string) => serial(chat, () => {
  const s = loadRun(chat);
  if (!s || s.status === 'stopped') return;
  const out = onAnswer(s, label, who, text);
  apply(out.state as Saved, out.actions);
});
onFiled((job, provider, text) => { if (fs.existsSync(FILE(job.owner))) void answer(job.owner, job.label, provider, text); });

export function startRun(chat: string, recipe: Recipe, ctx: Ctx, kimiOn: boolean): Promise<Saved> {
  return serial(chat, () => {
    let out;
    try { out = begin(recipe, ctx); } catch (e) { throw new EngineError(e instanceof Error ? e.message : String(e)); }
    const s: Saved = { ...out.state, chatId: chat, kimiOn, updatedAt: '' };
    fs.mkdirSync(runFolder(chat), { recursive: true });
    fs.writeFileSync(path.join(runFolder(chat), 'brief.md'), `# ${recipe.name}\n\n${ctx.question.trim()}\n${Object.entries(ctx.fields ?? {}).map(([k, v]) => `\n## ${k}\n\n${v}\n`).join('')}${Object.keys(ctx.files ?? {}).length ? `\nBrought in: ${Object.keys(ctx.files ?? {}).join(', ')}\n` : ''}`);
    for (const [n, t] of Object.entries(ctx.files ?? {})) { const f = path.join(runFolder(chat), 'inputs', path.basename(n)); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t, { mode: 0o444 }); }
    apply(s, out.actions);
    return s;
  });
}

export const ownerAct = (chat: string, d: Parameters<typeof onOwner>[1]) => serial(chat, () => {
  const s = loadRun(chat);
  if (!s) throw new EngineError('No such run.', 404);
  if (s.status === 'done' || s.status === 'stopped') throw new EngineError('This run has finished.', 409);
  let out;
  try { out = onOwner(s, d); } catch (e) { throw new EngineError(e instanceof Error ? e.message : String(e)); }
  apply(out.state as Saved, out.actions);
  return out.state as Saved;
});
