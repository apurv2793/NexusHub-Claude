import path from 'node:path';
import { chained, needsSummary, promptFor, QUOTE_NOTE, ready } from '../../shared/prompts.ts';
import { state } from '../state.ts';
import { assertModelAllowed, isCloudProvider } from '../modelRegistry.ts';
import { chatLocalOnly, extendRecipe, patchAnswer, runnerChat, sentAnswers } from '../routes/workspace.ts';
import { drafter, drafterOpts, localComplete } from './brain.ts';
import { getRun, listTools, startRun, stopRun } from './cliTools.ts';
import { qwenUsageFor } from './qwenUsage.ts';
import { seatFolder, seatOf, toolTag, turnLabel } from './runs.ts';
import { liveTerminal, stableAnswer } from './terminals.ts';
import { withFiles } from './projectFiles.ts';
import { cancel, enqueue } from './machineQueue.ts';

// Phase 3a (owner-approved design, 26 Nov 2026): chat turns run here, not in the browser tab. A closed tab or a reload
// no longer stops a debate. The runner never holds a chat across an await: every change goes through patchAnswer()
// (read, change, save in one tick), so it cannot overwrite a concurrent HTTP change; result saves are guarded so a
// Stop that happened meanwhile wins. Owner-driven tools (Qwen, Antigravity, Kimi) are never started here: the owner
// types the turn and presses Enter; the pick-up below reads the answer file from the seat folder.
const walking = new Map<string, number | null>(); // chat → queued entry to walk again (latest wins)
const inFlight = new Map<string, { stop: () => void }>(); // "chat:n:i" → how to stop it
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const running = (a: { state: string }) => a.state === 'running';

/** Turns running right now (deploys wait for these: GET /api/v1/system/health busy.chatTurns). */
export const runningTurns = () => inFlight.size;

/** Walk entry n of a chat; a kick while the chat is already walking runs once more afterwards. */
export function kick(chatId: string, n: number): void {
  if (walking.has(chatId)) { walking.set(chatId, n); return; }
  walking.set(chatId, null);
  walk(chatId, n).catch((e) => console.error('[runner]', msg(e))).finally(() => {
    const again = walking.get(chatId);
    walking.delete(chatId);
    if (typeof again === 'number') kick(chatId, again);
  });
}

/** Stop a turn: Claude's CLI is stopped, a local call is aborted, a turn waiting in a machine's line leaves it.
 *  The caller marks the answer. */
export function stopTurn(chatId: string, n: number, i: number): boolean {
  const t = inFlight.get(`${chatId}:${n}:${i}`);
  t?.stop();
  return !!t || cancel(chatId, n, i);
}

async function walk(chatId: string, n: number) {
  // Phase 3b: in side-by-side modes local turns wait in their machines' lines together, not one after another.
  const side: Array<Promise<void>> = [];
  try { await steps(chatId, n, side); } finally { await Promise.all(side); }
}
async function steps(chatId: string, n: number, side: Array<Promise<void>>) {
  for (let i = 0; ; i++) {
    const got = runnerChat(chatId);
    const e = got?.chat.entries[n];
    if (!got || !e) return;
    // Phase 6a: at the end of a recipe chat's turns, the recipe adds its next stages; walk on into them.
    if (i >= e.answers.length) { if (got.chat.recipe && extendRecipe(chatId, n)) { i--; continue; } return; }
    const { chat: c, project } = got, a = e.answers[i];
    if (a.state === 'done' || a.state === 'error' || running(a)) continue;
    if (!ready(c, n, i)) return;
    // Phase 5a (EC-3 B): in "review each round" debates the owner reviews round r before round r+1 (and the last round
    // before the verdict).
    // Round scores (phase 5b) come before their round's review, so they never wait for one.
    if (c.mode === 'debate' && c.review !== 'auto' && a.role !== 'Score') {
      const need = a.role === 'Judge' ? c.rounds : a.round - 1;
      if (need >= 1 && !e.reviews?.[need]) return;
    }
    if (a.kind !== 'local') { // cloud tools, and your own turn in a recipe (phase 6a)
      if (!a.prompt) {
        if (needsSummary(c, n, i).length) await ensureSummaries(chatId, n, i); // only waits when summaries are due
        const now = runnerChat(chatId);
        if (now) patchAnswer(chatId, n, i, { prompt: promptFor(now.chat, n, i, withFiles(now.project)) }, (x) => !x.prompt);
      }
      // Owner, 23 Nov: a Claude prompt waits for review (▶ Send) unless the chat sends automatically after Ready.
      if (a.key === 'cloud:claude' && (a.approved || (c.autoSend && c.started))) await runClaude(chatId, n, i);
      else if (chained(c.mode)) return; // the owner's turn (review, or a terminal they drive) comes first
      else continue;
    } else if (chained(c.mode)) await runLocal(chatId, n, i);
    else { side.push(runLocal(chatId, n, i)); continue; }
    const after = runnerChat(chatId)?.chat.entries[n]?.answers[i];
    if (after?.state === 'error' && chained(c.mode)) return;
  }
}

async function runLocal(chatId: string, n: number, i: number) {
  const got = runnerChat(chatId);
  if (!got) return;
  const { chat: c } = got, a = c.entries[n].answers[i];
  const [pid, ...rest] = a.key.slice('local:'.length).split('/'), model = rest.join('/');
  const provider = state.providers.find((p) => p.id === pid);
  const fail = (error: string) => void patchAnswer(chatId, n, i, { state: 'error', error });
  if (!provider) return fail(`${pid} is not a known machine.`);
  if (isCloudProvider(provider)) return fail('This AI is not local.');
  try { assertModelAllowed(model, 'local.chat'); } catch (e) { return fail(msg(e)); }
  await ensureSummaries(chatId, n, i);
  // Phase 3b: wait in the machine's line (one chat turn at a time; quiet hours and the memory floor park it).
  if (!patchAnswer(chatId, n, i, { queuedAt: new Date().toISOString(), error: null }, (x) => x.state === 'pending')) return;
  const key = `${chatId}:${n}:${i}`;
  await enqueue({ chatId, n, i, label: `${c.title} · ${a.label}`, provider, model, run: async () => {
    const now = runnerChat(chatId), cur = now?.chat.entries[n]?.answers[i];
    if (!now || cur?.state !== 'pending' || !cur.queuedAt) return; // stopped while it waited
    const ctl = new AbortController(), t0 = Date.now(), meta: { tokens?: number } = {};
    if (!patchAnswer(chatId, n, i, { state: 'running', queuedAt: null, error: null }, (x) => x.state === 'pending')) return;
    inFlight.set(key, { stop: () => ctl.abort() });
    try {
      const answer = await localComplete(provider, model, '', promptFor(now.chat, n, i, withFiles(now.project)), { ...(now.chat.entries[n].ask ? { timeoutMs: 300_000, maxTokens: 4000 } : { timeoutMs: 120_000, maxTokens: 800 }), meta, signal: ctl.signal });
      patchAnswer(chatId, n, i, { state: 'done', text: answer || '(empty answer)', by: 'model', ms: Date.now() - t0, machine: provider.name, error: null, tokens: meta.tokens ?? null, tokenSource: typeof meta.tokens === 'number' ? 'measured' : null }, running);
    } catch (e) {
      patchAnswer(chatId, n, i, { state: 'error', error: ctl.signal.aborted ? 'stopped by you' : `${provider.name} did not answer: ${msg(e)}` }, running);
    } finally {
      inFlight.delete(key);
    }
  } });
}

async function runClaude(chatId: string, n: number, i: number) {
  const got = runnerChat(chatId);
  if (!got) return;
  const { chat: c } = got, a = c.entries[n].answers[i];
  const fail = (error: string) => void patchAnswer(chatId, n, i, { state: 'error', error });
  if (chatLocalOnly(chatId)) return fail('This chat stays inside NexusHub, so cloud AIs are never used here.');
  const info = (await listTools()).find((t) => t.tool === 'claude');
  if (!info?.installed) return fail('Claude Code is not installed on this Mac.');
  const seat = seatOf(c, a), slot = seat === 'judge' ? c.judge : c.slots.find((s, k) => (s.seat ?? `s${k + 1}`) === seat);
  const model = slot?.model ?? info.models[0] ?? 'opus';
  const r = startRun('claude', model, a.prompt ?? '', chatId, turnLabel(a, n), seat);
  const key = `${chatId}:${n}:${i}`;
  if (!patchAnswer(chatId, n, i, { state: 'running', runId: r.id, error: null })) { stopRun(r.id); return; }
  inFlight.set(key, { stop: () => stopRun(r.id) });
  try { while (getRun(r.id)?.state === 'running') await sleep(500); } finally { inFlight.delete(key); }
  const d = getRun(r.id);
  if (d?.state === 'done' && d.answer) patchAnswer(chatId, n, i, { state: 'done', text: d.answer, by: 'model', ms: d.ms, machine: `Claude Code · ${model}`, error: null, runId: null, tokens: d.usage?.output ?? null, tokensIn: d.usage?.input ?? null, tokenSource: d.usage ? 'measured' : null }, running);
  else patchAnswer(chatId, n, i, { state: 'error', error: d?.error ?? 'Claude Code gave no answer', runId: null }, running);
}

// ---- phase 4: local summaries of earlier answers, made before a prompt that quotes them as summaries ----
/** Summaries this prompt needs, one at a time through the local model's machine line. A failure never blocks the chat:
 *  that one quote stays whole (and the reason is logged). */
async function ensureSummaries(chatId: string, n: number, i: number) {
  const got = runnerChat(chatId);
  if (!got) return;
  for (const [en, ei] of needsSummary(got.chat, n, i)) await summarise(chatId, en, ei);
}
async function summarise(chatId: string, en: number, ei: number) {
  const got = runnerChat(chatId), a = got?.chat.entries[en]?.answers[ei];
  if (!got || !a?.text || a.summary) return;
  let brain: ReturnType<typeof drafter>;
  try { brain = drafter(); } catch (e) { return void console.error('[runner] no local model for summaries:', msg(e)); }
  const text = a.text, ask = `Summarise this answer in 3 to 5 short bullet points. Keep its claims and numbers; add nothing of your own.\n${QUOTE_NOTE}\n<<<${text.slice(0, 6000).replace(/<<<|>>>/g, '')}>>>`;
  await enqueue({ chatId, n: en, i: ei, label: `${got.chat.title} · summary`, provider: brain.provider, model: brain.model, run: async () => {
    try {
      const s = (await localComplete(brain.provider, brain.model, '', ask, { timeoutMs: 120_000, ...drafterOpts(brain, 220) })).trim(); // non-thinking unless the drafter job names a level
      if (s) patchAnswer(chatId, en, ei, { summary: { text: s, by: brain.model, at: new Date().toISOString() } }, (x) => x.state === 'done' && x.text === text);
    } catch (e) { console.error('[runner] summary failed:', msg(e)); }
  } });
}

// ---- owner-driven turns: the answer file in the seat folder, picked up by the server (survives a closed tab) ----
/** Phase 3c: typed turns whose terminal is open. A deploy waits for these (never kills the owner's terminal mid-turn). */
export function ownerTurns(): number {
  return sentAnswers().filter(({ chatId, n, i }) => {
    const got = runnerChat(chatId), a = got?.chat.entries[n]?.answers[i];
    return !!got && !!a && liveTerminal(chatId, seatOf(got.chat, a));
  }).length;
}
const NAME: Record<string, string> = { qwen: 'Qwen Code', agy: 'Antigravity', kimi: 'Kimi Code' };
async function pickup() {
  for (const { chatId, n, i } of sentAnswers()) {
    const got = runnerChat(chatId);
    const a = got?.chat.entries[n]?.answers[i];
    if (!got || !a?.sentAt) continue;
    const tool = toolTag(a.key), folder = seatFolder(chatId, seatOf(got.chat, a));
    const text = stableAnswer(path.join(folder, `${turnLabel(a, n)}-${tool}.answer.md`));
    if (!text) continue;
    const usage = tool === 'qwen' ? await qwenUsageFor(folder, Date.parse(a.sentAt), Date.now()).catch(() => null) : null;
    const done = patchAnswer(chatId, n, i, { state: 'done', text, by: 'model', machine: `${NAME[tool] ?? tool} (you pressed Enter)`, sentAt: null, error: null, tokens: usage?.outputTokens ?? null, tokensIn: usage?.inputTokens ?? null, tokenSource: usage ? 'attributed' : null }, (x) => x.state === 'paste' && !!x.sentAt);
    if (done) kick(chatId, n);
  }
}
let picking = false;
/** Check typed owner-driven turns for their answer file every few seconds (one check at a time). */
export function startPickup(ms = 3000) {
  setInterval(() => {
    if (picking) return;
    picking = true;
    pickup().catch((e) => console.error('[runner] pick-up', msg(e))).finally(() => { picking = false; });
  }, ms).unref();
}
