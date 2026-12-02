import { state } from '../state.ts';
import { toTrash } from '../trash.ts';
import { drafter, drafterOpts, localComplete } from './brain.ts';
import { enqueue, whyWait } from './machineQueue.ts';
import { addToInbox, read, saveToolbelt } from '../routes/toolbelt.ts';
import { newScoutChat, workspaceChat, workspaceProjects } from '../routes/workspace.ts';
import { kick } from './runner.ts';
import { ROOT_DIR } from '../config.ts';
import fs from 'node:fs';
import path from 'node:path';
import { staysInside } from '../../shared/runPlan.ts';
import { ASIDE_DAYS, BATCH, CLOUD_SEATS, cloudQuestion, findKey, pluginFrom, type CloudSeat, narrow, pick, rankAsk, readRank, type Find, type List, type Need, type Ranked, type RunLog, type ScoutState } from '../../shared/scout.ts';
import { BUILTIN_TOOLS, norm } from '../../shared/toolbelt.ts';

// Toolbelt scouts step 1 (owner-approved design 2 Dec 2026, §2): the weekly local scout. It reads three public lists
// (no account, no keys), keeps what fits the owner's wishes and needs, asks the local drafter to rank them, and puts
// the best 5 in the Inbox through the normal "Read it" checklist. Nothing is downloaded, installed or run; no cloud AI.
const REGISTRY = () => process.env.NEXUSHUB_SCOUT_REGISTRY_URL || 'https://registry.modelcontextprotocol.io';
const PLUGINS = () => process.env.NEXUSHUB_SCOUT_PLUGINS_URL || 'https://raw.githubusercontent.com/anthropics/claude-plugins-official/HEAD/.claude-plugin/marketplace.json';
const GITHUB = () => process.env.NEXUSHUB_SCOUT_GITHUB_URL || 'https://api.github.com';
const DAY = 86_400_000, PAGES = 60;
const get = async (url: string) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { Accept: 'application/json', 'User-Agent': 'nexushub-scout' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json() as Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- public JSON, read field by field below
};
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const link = (v: unknown) => (/^https?:\/\/\S+$/.test(str(v)) ? str(v) : '');
const find = (list: List, name: string, from: string, desc: string): Find => ({ key: findKey(from), name: name.slice(0, 80), from, desc: desc.slice(0, 600), list });

/** The official MCP registry: entries changed since `since`, latest versions, with a page to read (repository or site). */
async function registry(since: string): Promise<Find[]> {
  const out: Find[] = [];
  let cursor = '';
  for (let p = 0; p < PAGES; p++) {
    const d = await get(`${REGISTRY()}/v0/servers?limit=100&version=latest&updated_since=${encodeURIComponent(since)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    for (const x of d?.servers ?? []) { const s = x?.server ?? {}, from = link(s.repository?.url) || link(s.websiteUrl); if (from) out.push(find('registry', str(s.title) || str(s.name), from, str(s.description))); }
    cursor = str(d?.metadata?.nextCursor);
    if (!cursor) break;
  }
  return out;
}
/** Claude's official plugin list. */
async function plugins(): Promise<Find[]> {
  const d = await get(PLUGINS());
  return (d?.plugins ?? []).flatMap((x: Record<string, unknown>) => { const from = pluginFrom(x); return from && str(x.name) ? [find('plugins', str(x.name), from, str(x.description))] : []; });
}
/** New public projects of the GitHub owners on the sources list (github.com/<owner>, Trusted or Known). */
async function github(since: string): Promise<Find[]> {
  const owners = read().sources.map((s) => /^github\.com\/([\w.-]+)$/.exec(norm(s.match))?.[1]).filter((x): x is string => !!x);
  const out: Find[] = [];
  for (const o of [...new Set(owners)]) {
    const d = await get(`${GITHUB()}/users/${encodeURIComponent(o)}/repos?sort=created&direction=desc&per_page=30`);
    for (const r of Array.isArray(d) ? d : []) if (!r.fork && !r.archived && str(r.created_at) >= since && link(r.html_url)) out.push(find('github', str(r.name), link(r.html_url), str(r.description)));
  }
  return out;
}

/** What to look for: the owner's wishes, then needs read from their own work (step 1: projects, recipe stages, red add-ons). */
export function needs(): Need[] {
  const s = read(), lib = s.addons.filter((a) => a.state === 'library');
  const wishes: Need[] = (s.wishlist ?? []).map((w) => ({ id: w.id, text: w.text, kind: 'wish', label: 'your wish' }));
  const projects: Need[] = workspaceProjects().filter((p) => p.goal?.trim()).map((p) => ({ id: `proj:${p.id}`, text: p.goal, kind: 'project', label: `project ${p.name}'s goal`, ...(staysInside(p) ? { local: true } : {}) }));
  const missing = new Map<string, string>();
  for (const t of state.templates) for (const st of t.recipe?.stages ?? []) for (const x of st.tools ?? []) if (!BUILTIN_TOOLS.includes(x) && !s.addons.some((a) => a.id === x)) missing.set(x, t.recipe!.title);
  const recipes: Need[] = [...missing].map(([x, r]) => ({ id: `tool:${x}`, text: x, kind: 'recipe', label: `recipe ${r}, which asks for "${x}"` }));
  const red: Need[] = lib.filter((a) => a.health.light === 'red').map((a) => ({ id: `red:${a.id}`, text: `${a.name} ${a.reaches ?? ''}`, kind: 'red', label: `${a.name}, which is red` }));
  return [...wishes, ...projects, ...recipes, ...red];
}

let running: Promise<RunLog> | null = null;
export const scoutRunning = () => !!running;
/** One run. A second ask while it runs gets the same run. */
export function runScout(now = Date.now()): Promise<RunLog> {
  running ??= doRun(now).finally(() => { running = null; });
  return running;
}
async function doRun(t0: number): Promise<RunLog> {
  const sc: ScoutState = read().scout ?? { lastRunAt: null, seen: [], runs: [], aside: [] };
  const since = sc.lastRunAt ?? new Date(t0 - 7 * DAY).toISOString(), week = new Date(t0).toISOString().slice(0, 10);
  const log: RunLog = { at: new Date(t0).toISOString(), ms: 0, read: { registry: 0, plugins: 0, github: 0 }, passed: 0, ranked: 0, cards: 0, aside: 0, skipped: [], by: null };
  const all: Find[] = [];
  for (const [list, go] of [['registry', () => registry(since)], ['plugins', plugins], ['github', () => github(since)]] as Array<[List, () => Promise<Find[]>]>) {
    try { const f = await go(); log.read[list] = f.length; all.push(...f); } catch (e) { log.read[list] = `couldn't be read: ${e instanceof Error ? e.message : String(e)}`.slice(0, 160); }
  }
  const s0 = read(), want = needs();
  const skip = new Set([...s0.addons.map((a) => findKey(a.from)), ...sc.seen, ...sc.aside.map((a) => a.key)]);
  const kept = narrow(all, want, skip);
  log.passed = kept.length;
  const ranked: Ranked[] = [];
  if (kept.length) {
    let brain: ReturnType<typeof drafter> | null = null;
    try { brain = drafter(); } catch (e) { log.skipped.push(`no local model to rank with: ${e instanceof Error ? e.message : String(e)}`); }
    const wait = brain ? await whyWait(brain.provider, brain.model) : null;
    if (wait) log.skipped.push(`the local model can't run now: ${wait.reason}`);
    else if (brain) {
      const b = brain;
      log.by = b.model;
      for (let i = 0; i < kept.length; i += BATCH) {
        const batch = kept.slice(i, i + BATCH);
        let text = '', err = '';
        await enqueue({ chatId: 'toolbelt-scout', n: i, i: -1, label: `Toolbelt scout · ranking ${i + 1}–${i + batch.length}`, provider: b.provider, model: b.model, run: async () => {
          try { text = await localComplete(b.provider, b.model, '', rankAsk(batch, want), { timeoutMs: 180_000, ...drafterOpts(b, 60 + 30 * batch.length) }); } catch (e) { err = e instanceof Error ? e.message : String(e); }
        } });
        const r = text ? readRank(text, batch, want) : null;
        if (r) ranked.push(...r); else log.skipped.push(`listings ${i + 1}–${i + batch.length}: ${err ? `the local model failed (${err.slice(0, 100)})` : "its answer didn't fit, so they wait for next week"}`);
      }
    }
  }
  log.ranked = ranked.length;
  const { cards, aside } = pick(ranked, want), label = (id: string | null) => want.find((n) => n.id === id)?.label ?? null;
  for (const c of cards) {
    try { await addToInbox(c.from, { by: 'scout', week, why: c.why, need: label(c.need), score: c.score }); log.cards++; }
    catch (e) { log.skipped.push(`${c.name}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200)); }
  }
  const s = read(), cur = s.scout ?? sc, old = (a: { week: string }) => t0 - Date.parse(a.week) >= ASIDE_DAYS * DAY;
  for (const a of cur.aside.filter(old)) toTrash('scout-aside', a.key.replace(/[^\w.-]/g, '_').slice(0, 60), a);
  const keepAside = [...cur.aside.filter((a) => !old(a)), ...aside.map((a) => ({ ...a, week }))];
  log.aside = aside.length;
  log.wishes = Object.fromEntries(want.filter((n) => n.kind === 'wish').map((n) => [n.id, [...cards, ...aside].filter((x) => x.need === n.id).length]));
  log.ms = Date.now() - t0;
  s.scout = { lastRunAt: log.at, seen: [...new Set([...cur.seen, ...ranked.map((r) => r.key)])].slice(-20_000), runs: [...cur.runs, log].slice(-20), aside: keepAside };
  saveToolbelt(s, `Scout ran: ${log.cards} card${log.cards === 1 ? '' : 's'}, ${log.aside} kept aside`);
  // Step 2 (design §4, B2): the week's scouting chat, ready on Home. Nothing is sent before the owner's press.
  try { prepareChat(want, [...cards, ...aside], new Date(t0)); } catch (e) { const s2 = read(); s2.scout!.runs.at(-1)!.skipped.push(`the scouting chat wasn't made: ${e instanceof Error ? e.message : String(e)}`); saveToolbelt(s2, 'Scouting chat not made'); }
  return log;
}

// ---- Step 2 (design §4): the cloud half. The scouting chat asks the AIs the owner ticked (Claude by default).
const LANES = () => { try { return JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'config', 'desk-lanes.json'), 'utf8')).lanes ?? {}; } catch { return {}; } };
export function seatSlot(k: CloudSeat) {
  const l = LANES(), m = (lane: string) => `${l[lane]?.modelPrefix ?? ''}${l[lane]?.defaultModel ?? ''}`;
  return k === 'cloud:claude' ? { role: '1', key: k, label: 'Claude', kind: 'cloud' as const, model: 'opus' }
    : k === 'cloud:alibaba' ? { role: '1', key: k, label: 'Qwen · Alibaba', kind: 'cloud' as const, model: m('token-plan') }
      : { role: '1', key: k, label: 'Antigravity', kind: 'cloud' as const, model: m('antigravity') };
}
export const seatsOf = (): CloudSeat[] => { const x = (read().scout?.seats ?? []).filter((k) => (CLOUD_SEATS as readonly string[]).includes(k)); return x.length ? x : ['cloud:claude']; };
/** A chat with the cloud AIs ticked; `ask` = a Deep look's own question. */
export function scoutChat(want: Need[], finds: Array<{ name: string; from: string }>, ask?: string) {
  const c = newScoutChat(ask ? `Deep look: ${ask.slice(0, 60)}` : `Scouting · week of ${new Date().toISOString().slice(0, 10)}`, cloudQuestion(want, finds, ask), seatsOf().map(seatSlot));
  kick(c.id, 0); // builds the prompts; each waits for ▶ Send or your Enter
  return c;
}
function prepareChat(want: Need[], finds: Array<{ name: string; from: string }>, at: Date) {
  if (!want.some((n) => !n.local)) return; // nothing that may leave this Mac
  const c = scoutChat(want, finds), s = read();
  s.scout = { ...(s.scout ?? { lastRunAt: null, seen: [], runs: [], aside: [] }), chat: { id: c.id, at: at.toISOString() } };
  saveToolbelt(s, 'Scouting chat ready on Home');
}
/** Home's "when you have time" item: this week's scouting chat, until it is opened and asked, or skipped. */
export function scoutChatWaiting(): { id: string; at: string } | null {
  const ch = read().scout?.chat;
  if (!ch || ch.skipped || Date.now() - Date.parse(ch.at) > 7 * DAY) return null;
  const c = workspaceChat(ch.id);
  return c && c.entries[0]?.answers.every((a) => a.state !== 'done' && !a.sentAt && !(a as { approved?: boolean }).approved) ? ch : null;
}

/** Saturday 02:00 (the Mac's clock is UAE time), outside quiet hours. ponytail: the last run day lives in memory and in
 *  the file's lastRunAt, so a restart at 02:xx never runs it twice. */
export function startScout() {
  setInterval(() => {
    const d = new Date(), last = read().scout?.lastRunAt;
    if (d.getDay() !== 6 || d.getHours() !== 2 || (last && Date.now() - Date.parse(last) < 20 * 3600_000)) return;
    void runScout().catch(() => undefined);
  }, 10 * 60_000).unref();
}
