import fs from 'node:fs';
import path from 'node:path';
import { type Action, begin, continueWith, type Ctx, dropAi, followUp, onAnswer, onOwner, type Recipe, type RunState, swapAi, withFirstInputs } from '../../shared/engine.ts';
import { assertModelAllowed, deployments, isCloudProvider, modelEntry, writeJsonAtomic } from '../modelRegistry.ts';
import { state } from '../state.ts';
import { drafter, drafterOpts, localComplete, stripThinking } from './brain.ts';
import { cards, DockError, dropJob, dropQueued, forgetTurn, enqueue as dockTurn, isOut, onFiled } from './dock.ts';
import { cancel as cancelMachine, enqueue as machineTurn } from './machineQueue.ts';
import { runFolder } from './runs.ts';

// Chat redesign phase 3 (owner, 5 Dec; spec §3, §4): carries out what the blocks engine (shared/engine.ts) decides.
// A turn for a dock provider goes to its desk queue (the owner presses Enter); a turn for a local model waits in its
// machine's line and runs here. Answers come back through the dock's onFiled hook or the local call, the state is
// saved in the chat's run folder (recipe-run.json) after every event, so a restart picks up where it was.
export class EngineError extends Error { constructor(msg: string, public status = 400) { super(msg); } }
const FILE = (chat: string) => path.join(runFolder(chat), 'recipe-run.json');
export type Saved = RunState & { chatId: string; kimiOn: boolean; updatedAt: string; autoAt?: number | null; digests?: Record<string, { text: string; by: string }> };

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
    if (a.do === 'file') { const f = path.join(runFolder(s.chatId), a.path); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, a.text); if (a.path === 'verdict.md' || a.path === 'final.md') void lessons(s.chatId, a.text); }
    if (a.do === 'turn' && a.ai.startsWith('local:')) void runLocal(s.chatId, a.ai, a.label, a.input);
    else if (a.do === 'turn') {
      try { dockTurn(a.ai, { owner: s.chatId, label: a.label, input: a.input }); } catch (e) { s.log.push(`${a.label}: ${a.ai} could not take the turn: ${e instanceof DockError ? e.message : String(e)}`); }
    }
    if (a.do === 'done' && s.status === 'done') s.log.push(`finished ${new Date().toISOString()}`);
  }
  // A left step (Draft treaty now, a stop): its turns still waiting in a queue are taken out.
  const open = new Set(s.steps.filter((x) => !x.done).map((x) => x.key));
  const dropped = dropQueued(s.chatId, (label) => s.status !== 'stopped' && open.has(label));
  if (s.status === 'stopped') while (cancelMachine(s.chatId, 0, 0)) { /* its local turns and summaries waiting in a machine's line go too */ }
  if (dropped) s.log.push(`${dropped} waiting turn${dropped === 1 ? '' : 's'} taken out of the queue`);
  // Countdown (spec part 9): the run goes on by itself unless the owner holds it.
  s.autoAt = s.status === 'owner' && s.waiting?.auto ? s.autoAt ?? Date.now() + (s.ctx.countdown ?? 10) * 1000 : null;
  if (s.autoAt) autos.add(s.chatId);
  store(s);
  const done = s.steps.filter((x) => x.done && Object.keys(x.answers).length && !s.digests?.[x.key]);
  for (const st of done) void digest(s.chatId, st.key, s.recipe.blocks[st.index]?.title ?? st.key, st.answers);
}

// Owner (6 Dec): local models take part however long they take (419c's link is bursty). A turn that times out or can't
// reach its machine is tried again after a pause, in the machine's line, for as long as the chat still asks this AI;
// the owner's Stop, Drop or Swap ends it (a running try is cut within seconds). A real refusal (a missing model, a bad
// request) is filed as before. ponytail: no cap on tries; the owner's Stop is the cap.
const RETRY_MS = () => Number(process.env.NEXUSHUB_LOCAL_RETRY_MS) || 30_000;
const TRY_MS = 30 * 60_000;
const TRANSIENT = /timeout|timed out|abort|fetch failed|ECONN|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|socket|status 5\d\d/i;
const stillAsked = (chat: string, label: string, who: string) => {
  const s = loadRun(chat);
  return !!s && s.status !== 'stopped' && s.steps.some((x) => x.key === label && !x.done && x.who.includes(who) && !(who in x.answers));
};

async function runLocal(chat: string, who: string, label: string, input: string) {
  let text = '';
  for (let tries = 1; ; tries++) {
    try {
      const { provider, model } = localOf(who);
      let out = '', ran = false, failed: unknown = null;
      await machineTurn({ chatId: chat, n: 0, i: 0, label: `${label} · ${model}`, provider, model, run: async () => {
        if (!stillAsked(chat, label, who)) return;
        ran = true;
        const ac = new AbortController(), watch = setInterval(() => { if (!stillAsked(chat, label, who)) ac.abort(); }, 5000);
        // The machine's line swallows a turn's error, so it is caught here (it used to be filed as "(empty answer)").
        const m = modelEntry(model); // owner 6 Dec: a model's chat settings spare the Mac (Inkling: medium thinking, unloaded after)
        try { out = await localComplete(provider, model, '', input, { timeoutMs: TRY_MS, maxTokens: 3000, signal: ac.signal, ...(m?.chatThink ? { think: m.chatThink } : {}), ...(m?.chatUnload ? { keepAlive: 0 } : {}) }); } catch (e) { failed = e; } finally { clearInterval(watch); }
      } });
      if (failed) throw failed;
      if (!ran || !stillAsked(chat, label, who)) return; // taken out of the line, stopped, dropped or swapped: nothing to file
      text = out.trim() || '(empty answer)';
      break;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!stillAsked(chat, label, who)) return;
      if (!TRANSIENT.test(`${e instanceof Error ? e.name : ''} ${msg}`)) { text = `(${who} did not answer: ${msg})`; break; }
      if (tries === 1 || tries % 10 === 0) void serial(chat, () => { const s = loadRun(chat); if (s) { s.log.push(`${displayNames([who])[who]} is slow to answer ${label} (${msg}); trying again (try ${tries + 1})`); store(s); } });
      await new Promise((r) => setTimeout(r, RETRY_MS()));
      if (!stillAsked(chat, label, who)) return;
    }
  }
  const dir = path.join(runFolder(chat), 'steps', label);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${who.replace(/[^\w.-]/g, '_')}.md`), text);
  await answer(chat, label, who, text);
}

/** An answer for one of a chat's steps (from the dock or a local model). */
export const answer = (chat: string, label: string, who: string, text: string) => serial(chat, () => {
  const s = loadRun(chat);
  if (!s || s.status === 'stopped') return;
  const used = s.steps.some((x) => x.key === label && !x.done && x.who.includes(who));
  const out = onAnswer(s, label, who, text);
  apply(out.state as Saved, out.actions);
  if (used) void summarise(chat, label, who, text);
});
onFiled((job, provider, text) => { if (fs.existsSync(FILE(job.owner))) void answer(job.owner, job.label, provider, text); });

export function startRun(chat: string, recipe: Recipe, ctx: Ctx, kimiOn: boolean, firstInputs: Record<string, string> = {}): Promise<Saved> {
  return serial(chat, () => {
    let out;
    try { out = withFirstInputs(begin(recipe, ctx), firstInputs); } catch (e) { throw new EngineError(e instanceof Error ? e.message : String(e)); }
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

// ---- summaries (spec §4 step 3, §5.2 part 8): a local AI writes two lines per answer and one digest line per step ----
async function draft(chat: string, label: string, ask: string, max: number): Promise<{ text: string; by: string } | null> {
  try {
    const d = drafter();
    let out = '';
    await machineTurn({ chatId: chat, n: 0, i: 0, label: `${label} · summary`, provider: d.provider, model: d.model, run: async () => { out = await localComplete(d.provider, d.model, '', ask, { timeoutMs: 120_000, ...drafterOpts(d, max) }); } });
    const text = stripThinking(out).trim();
    return text ? { text: text.slice(0, 600), by: d.model } : null;
  } catch { return null; } // no summary: the card shows the answer's first lines instead
}
async function summarise(chat: string, label: string, who: string, text: string) {
  const s0 = loadRun(chat);
  const others = s0?.steps.find((x) => x.key === label)?.answers ?? {};
  const ask = `Summarise one AI's answer in exactly two short lines:\nMain point: <its main point>\nVs others: <how it differs from the others, or "first to answer">\n\nThe answer:\n${text.slice(0, 8000)}\n\nThe others so far:\n${Object.entries(others).filter(([a]) => a !== who).map(([a, t]) => `${a}: ${t.slice(0, 1500)}`).join('\n') || '(none)'}`;
  const r = await draft(chat, label, ask, 160);
  if (r) await serial(chat, () => { const s = loadRun(chat); if (!s) return; ((s.summaries ??= {})[label] ??= {})[who] = r; store(s); });
}
const digesting = new Set<string>();
async function digest(chat: string, label: string, title: string, answers: Record<string, string>) {
  const key = `${chat}:${label}`;
  if (digesting.has(key)) return;
  digesting.add(key);
  const ask = `In ONE line of at most 25 words, say where this step stands: what the AIs agree on and where they split.\nStep: ${title}\n\n${Object.entries(answers).map(([a, t]) => `${a}: ${t.slice(0, 3000)}`).join('\n\n')}`;
  const r = await draft(chat, label, ask, 80);
  if (r) await serial(chat, () => { const s = loadRun(chat); if (!s) return; (s.digests ??= {})[label] = r; store(s); });
}

// ---- countdown timers: kept in the state (autoAt), so a restart still goes on ----
const autos = new Set<string>();
let autoTimer: NodeJS.Timeout | undefined;
export function startAutos() {
  if (autoTimer) return;
  try { for (const d of fs.readdirSync(runFolder('x').replace(/x$/, ''))) { const s = loadRun(d); if (s?.autoAt) autos.add(d); } } catch { /* no runs yet */ }
  autoTimer = setInterval(() => {
    for (const chat of autos) {
      const s = loadRun(chat);
      if (!s?.autoAt || s.status !== 'owner' || !s.waiting?.auto) { autos.delete(chat); continue; }
      if (Date.now() >= s.autoAt) { autos.delete(chat); void ownerAct(chat, { act: 'continue' }).catch(() => undefined); }
    }
  }, 500);
  autoTimer.unref();
}

/** Follow-up, swap: owner actions that are not answers to a waiting question. */
export const ownerFollowUp = (chat: string, text: string, who: string[]) => serial(chat, () => {
  const s = loadRun(chat);
  if (!s) throw new EngineError('No such run.', 404);
  let out;
  try { out = followUp(s, text, who); } catch (e) { throw new EngineError(e instanceof Error ? e.message : String(e), 409); }
  (out.state as Saved).ctx.names = { ...(out.state as Saved).ctx.names, ...displayNames(who) };
  apply(out.state as Saved, out.actions);
  return out.state as Saved;
});
export const ownerSwap = (chat: string, from: string, to: string) => serial(chat, () => {
  const s = loadRun(chat);
  if (!s) throw new EngineError('No such run.', 404);
  if (s.status === 'done' || s.status === 'stopped') throw new EngineError('This run has finished.', 409);
  checkAis([to], s.kimiOn, false);
  const st = s.steps.find((x) => !x.done && x.who.includes(from) && !(from in x.answers));
  if (st && isOut(from, chat, st.key)) throw new EngineError(`${displayNames([from])[from]} has this turn typed already: it can't be swapped now. Let it finish first.`, 409);
  let out;
  try { out = swapAi(s, from, to, displayNames([to])[to]); } catch (e) { throw new EngineError(e instanceof Error ? e.message : String(e)); }
  if (st) dropJob(from, chat, st.key); // its waiting turn for that step goes; the new AI's is queued by apply
  apply(out.state as Saved, out.actions);
  return out.state as Saved;
});

export const ownerDrop = (chat: string, ai: string) => serial(chat, () => {
  const s = loadRun(chat);
  if (!s) throw new EngineError('No such run.', 404);
  if (s.status === 'done' || s.status === 'stopped') throw new EngineError('This run has finished.', 409);
  const st = s.steps.find((x) => !x.done && x.who.includes(ai) && !(ai in x.answers));
  let out;
  try { out = dropAi(s, ai); } catch (e) { throw new EngineError(e instanceof Error ? e.message : String(e)); }
  if (st) forgetTurn(ai, chat, st.key); // its typed or waiting turn is no longer waited for
  apply(out.state as Saved, out.actions);
  return out.state as Saved;
});

export const ownerContinue = (chat: string, recipe: Recipe, ais: string[], note: string) => serial(chat, () => {
  const s = loadRun(chat);
  if (!s) throw new EngineError('No such run.', 404);
  let out;
  try { out = continueWith(s, recipe, ais, displayNames(ais), note); } catch (e) { throw new EngineError(e instanceof Error ? e.message : String(e), 409); }
  apply(out.state as Saved, out.actions);
  return out.state as Saved;
});

/** Verdict sheet (spec part 10): up to three lessons from the run, drafted by the local drafter into lessons.md. */
async function lessons(chat: string, outcome: string) {
  const s = loadRun(chat);
  if (!s) return;
  const steps = s.steps.filter((x) => Object.keys(x.answers).length).map((x) => `${x.key}: ${Object.entries(x.answers).map(([a, t]) => `${s.ctx.names[a] ?? a}: ${t.slice(0, 1200)}`).join(' | ')}`).join('\n');
  const r = await draft(chat, 'lessons', `From this run, draft at most three short lessons for next time (what worked, what to change), one per line starting with "- ".\nQuestion: ${s.ctx.question}\nOutcome:\n${outcome.slice(0, 3000)}\n\nSteps:\n${steps.slice(0, 12_000)}`, 300);
  if (r) fs.writeFileSync(path.join(runFolder(chat), 'lessons.md'), `# Lessons (drafted by ${r.by}; yours to keep or bin)\n\n${r.text}\n`);
}
