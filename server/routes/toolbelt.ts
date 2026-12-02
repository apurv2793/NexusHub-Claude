import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Express, Request, Response } from '../http.ts';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';
import { toTrash } from '../trash.ts';
import { checkHttp, checkStdio, type Result } from '../services/addonHealth.ts';
import { setHandOff } from '../services/cliTools.ts';
import { productSettings } from '../services/productSettings.ts';
import { productOf } from '../../shared/products.ts';
import { workspaceChat, workspaceProjects } from './workspace.ts';
import { docUrl, allowedFor, draftPrompt, isLink, keyEnvOk, serverName, matchSource, norm, parseLaunch, readDraft, showLaunch, slug, START_SOURCES, type AddOn, type AddonState, type Level, type Perm, type Source, type ToolbeltFile, type Trust } from '../../shared/toolbelt.ts';
import { drafter, drafterOpts, localComplete, stripThinking } from '../services/brain.ts';
import { enqueue } from '../services/machineQueue.ts';
import { quietUntil } from './machines.ts';
import { registerScoutRoutes } from './scout.ts';

// Toolbelt Library step 1 (owner-approved design 29 Nov 2026, §3 §5 §6 §8.1-8.2): one file holds the owner's sources,
// the add-ons (Inbox, Library, declined) and a log. Nothing here installs, starts or runs an add-on; keys are only
// checked for being present, never read.
const FILE = () => process.env.NEXUSHUB_TOOLBELT_FILE || path.join(ROOT_DIR, 'data', 'toolbelt.json');
export const KEYS_DIR = () => process.env.NEXUSHUB_ADDON_KEYS_DIR || path.join(os.homedir(), '.nexushub', 'keys');
const now = () => new Date().toISOString();
const id = (p: string) => `${p}-${randomUUID().slice(0, 8)}`;
// Fixed ids, so a starting source can be changed before anything was ever saved.
const seed = (): ToolbeltFile => ({ sources: START_SOURCES.map((s) => ({ ...s, match: norm(s.match), id: `src-${norm(s.match).replace(/[^a-z0-9]+/g, '-')}`, addedAt: '2026-11-29T00:00:00.000Z' })), addons: [], log: [] });
export const read = (): ToolbeltFile => { try { return { ...seed(), ...JSON.parse(fs.readFileSync(FILE(), 'utf8')) }; } catch { return seed(); } };
export const saveToolbelt = (s: ToolbeltFile, what: string, addon?: string) => save(s, what, addon);
const save = (s: ToolbeltFile, what: string, addon?: string) => { s.log = [...s.log, { at: now(), what, ...(addon ? { addon } : {}) }].slice(-500); writeJsonAtomic(FILE(), s); };

class Bad extends Error { constructor(msg: string, public status = 400) { super(msg); } }
const route = (fn: (req: Request) => unknown | Promise<unknown>) => async (req: Request, res: Response) => {
  try { res.json(await fn(req)); } catch (e) { res.status(e instanceof Bad ? e.status : 500).json({ error: e instanceof Error ? e.message : String(e) }); }
};
const text = (v: unknown, what: string, max: number) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new Bad(`${what} is needed, at most ${max} characters.`);
  return v.trim();
};
const level = (v: unknown): Level => { if (v !== 'trusted' && v !== 'known') throw new Bad('A source is Trusted or Known.'); return v; };

/** What the page sees: trust worked out now, key file present or missing (its contents are never read). */
export function view(s: ToolbeltFile, a: AddOn) {
  const src = matchSource(a.from, s.sources);
  const trust: Trust = src?.level ?? 'unknown';
  const keyPresent = a.keyFile ? fs.existsSync(path.join(KEYS_DIR(), a.keyFile)) : null;
  return { ...a, trust, sourceLabel: src?.label ?? null, keyPath: a.keyFile ? `~/.nexushub/keys/${a.keyFile}` : null, keyPresent };
}
const counts = (s: ToolbeltFile) => {
  const lib = s.addons.filter((a) => a.state === 'library').map((a) => view(s, a));
  return { connectors: lib.filter((a) => a.kind === 'connector').length, skills: lib.filter((a) => a.kind === 'skill').length,
    fix: lib.filter((a) => a.keyPresent === false || a.health.light === 'red').length, inbox: s.addons.filter((a) => a.state === 'inbox').length };
};
/** Home's "when you have time" item. */
export function toolbeltInbox() {
  const w = read().addons.filter((a) => a.state === 'inbox');
  return { n: w.length, oldest: w.map((a) => a.addedAt).sort()[0] ?? null };
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Read a page's text (no scripts run, nothing saved but the text the model sees). */
async function readPage(url: string): Promise<string> {
  const r = await fetch(url, { signal: AbortSignal.timeout(10_000), redirect: 'follow' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.text()).slice(0, 200_000).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}
/** The local drafter fills the checklist; quiet hours, a busy queue or no model leave every field "—". */
async function draft(from: string, text: string): Promise<{ fields: ReturnType<typeof readDraft>; by: string | null }> {
  const none = { fields: { kind: null, reaches: null, cost: null, launch: null, keyEnv: null }, by: null };
  let brain: ReturnType<typeof drafter>;
  try { brain = drafter(); } catch { return none; }
  if (quietUntil(brain.provider.id)) return none;
  const { system, user } = draftPrompt(from, text);
  let out = '';
  const job = enqueue({ chatId: 'toolbelt', n: 0, i: -1, label: 'Toolbelt Inbox checklist', provider: brain.provider, model: brain.model, run: async () => {
    try { out = stripThinking(await localComplete(brain.provider, brain.model, system, user, { timeoutMs: 60_000, ...drafterOpts(brain, 200) })); } catch { out = ''; }
  } });
  const done = await Promise.race([job.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 90_000).unref())]);
  return done && out ? { fields: readDraft(out), by: `${brain.model} on ${brain.provider.name ?? brain.provider.id}` } : none;
}
const PERMS: Perm[] = ['ask', 'auto', 'off'];

export class InboxError extends Error { constructor(msg: string, public status = 400) { super(msg); } }
/** A link or a name, read and checklisted by the local drafter, as an Inbox card (never straight to the Library). The
 *  owner's "Read it" and the scout's finds both come in here. */
export async function addToInbox(from: string, found?: AddOn['found']) {
  const before = read().addons.find((a) => norm(a.from) === norm(from));
  if (before) throw new InboxError(before.state === 'declined' ? `You declined this on ${before.decidedAt?.slice(0, 10)}. It stays declined.` : `Already in the ${before.state === 'inbox' ? 'Inbox' : 'Library'}.`, 409);
  let page = '';
  if (isLink(from)) { try { page = await readPage(docUrl(from)); } catch (e) { throw new InboxError(`Couldn't read ${docUrl(from)} (${msg(e)}). Nothing was added.`, 502); } }
  const { fields, by } = page ? await draft(from, page) : { fields: { kind: null, reaches: null, cost: null, launch: null, keyEnv: null }, by: null };
  const s = read(); // read again: the model may have taken a while
  if (s.addons.some((a) => norm(a.from) === norm(from))) throw new InboxError('Already in the Inbox.', 409);
  const name = isLink(from) ? slug(from) : from.slice(0, 60);
  const addon: AddOn = { id: id('ad'), name, kind: fields.kind, from, signed: null, reaches: fields.reaches, cost: fields.cost,
    keyFile: fields.cost === 'key' ? slug(from) : null, launch: fields.kind === 'connector' ? fields.launch : null, keyEnv: fields.keyEnv, state: 'inbox', permission: 'ask',
    health: { light: 'grey', why: 'not checked yet', at: null, actions: null },
    worksWith: { claude: 'yes', qwen: 'unchecked', antigravity: 'unchecked', kimi: 'unchecked' }, drafted: by, ...(found ? { found } : {}), addedAt: now(), decidedAt: null };
  s.addons.push(addon);
  save(s, `${found ? 'The scout added' : 'Added'} to the Inbox: ${name}`, addon.id);
  return view(s, addon);
}

// ---- Step 2: the health check (design §8.3). One check per add-on at a time; Mac only (this server).
const checking = new Map<string, Promise<AddOn>>();
/** Run one check and save its light. A missing key file is red without starting anything; the key is read only
 *  here, passed in the add-on's own environment variable, and blanked out of any reason it prints. */
export function runCheck(aid: string): Promise<AddOn> {
  const a0 = find(read(), aid);
  if (a0.state !== 'library') throw new Bad('Approve it first: nothing is started before you approve.', 409);
  const running = checking.get(aid); // a second ask waits for the check already running
  if (running) return running;
  const p = doCheck(a0).finally(() => checking.delete(aid));
  checking.set(aid, p);
  return p;
}
async function doCheck(a0: AddOn): Promise<AddOn> {
  const aid = a0.id;
  {
    let light: 'grey' | 'green' | 'red', why: string, actions: number | null = null;
    const keyPath = a0.keyFile ? path.join(KEYS_DIR(), a0.keyFile) : null;
    if (a0.kind && a0.kind !== 'connector') { light = 'grey'; why = 'skills and plugins are checked when handed to a chat (step 3)'; }
    else if (keyPath && !fs.existsSync(keyPath)) { light = 'red'; why = 'key file missing'; }
    else if (!a0.launch) { light = 'grey'; why = 'no start command: add one in the details below'; }
    else {
      const key = keyPath ? fs.readFileSync(keyPath, 'utf8').trim() : null;
      const r: Result = 'url' in a0.launch ? await checkHttp(a0.launch.url, key) : await checkStdio(a0.launch.command, a0.launch.args, key && a0.keyEnv ? { [a0.keyEnv]: key } : {});
      light = r.ok ? 'green' : 'red';
      why = r.ok ? `started, listed ${r.actions} action${r.actions === 1 ? '' : 's'}, stopped` : r.why;
      if (key) why = why.split(key).join('••••');
      actions = r.ok ? r.actions : null;
    }
    const s = read(), a = find(s, aid); // read again: the check may have taken a while
    a.health = { light, why, at: now(), actions };
    save(s, `Checked ${a.name}: ${light} (${why})`, a.id);
    return a;
  }
}
/** Daily at 03:00 (outside quiet hours), every approved connector, one after another.
 *  ponytail: the last run day lives in memory, so a restart at 03:xx may check twice; harmless. */
let lastDaily = '';
export function startToolbeltChecks() {
  setInterval(() => {
    const d = new Date(), day = d.toDateString();
    if (d.getHours() !== 3 || lastDaily === day) return;
    lastDaily = day;
    void (async () => { for (const a of read().addons.filter((x) => x.state === 'library' && x.kind !== 'skill' && x.kind !== 'plugin')) await runCheck(a.id).catch(() => undefined); })();
  }, 10 * 60_000).unref();
}
const find = (s: ToolbeltFile, aid: string) => { const a = s.addons.find((x) => x.id === aid); if (!a) throw new Bad('No such add-on.', 404); return a; };

const HOME = () => process.env.NEXUSHUB_CLAUDE_HOME || os.homedir();
const json = (f: string): Record<string, unknown> => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } };
/** Names only (connectors, installed plugins, skills) from Claude Code's own settings. Never edited, values never read out. */
function claudeInstalled(): string[] {
  const mcp = Object.keys((json(path.join(HOME(), '.claude.json')).mcpServers as object) ?? {});
  // Plugins from Claude Code's own install list (not its settings file: server code never opens a tool's settings).
  const plugins = Object.keys((json(path.join(HOME(), '.claude', 'plugins', 'installed_plugins.json')).plugins as object) ?? {}).map((k) => k.split('@')[0]);
  let skills: string[] = [];
  try { skills = fs.readdirSync(path.join(HOME(), '.claude', 'skills'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { skills = []; }
  return [...new Set([...mcp, ...plugins, ...skills])].sort();
}

// Toolbelt step 5 (design §3.4): what Antigravity, Kimi and Qwen already have, by name, from their own plugin folders and
// lists. Never their settings files (Qwen keeps its connectors in one, so those are not listed), never a value.
const dirs = (d: string) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((x) => x.isDirectory() && !x.name.startsWith('.')).map((x) => x.name); } catch { return []; } };
const there = (d: string) => fs.existsSync(d);
function othersInstalled() {
  const g = path.join(HOME(), '.gemini', 'config'), k = path.join(HOME(), '.kimi-code'), q = path.join(HOME(), '.qwen');
  const kimiList = json(path.join(k, 'plugins', 'installed.json')).plugins;
  return {
    antigravity: there(g) ? [...new Set([...dirs(path.join(g, 'plugins')), ...Object.keys((json(path.join(g, 'mcp_config.json')).mcpServers as object) ?? {})])].sort() : null,
    kimi: there(k) ? (Array.isArray(kimiList) ? kimiList : []).filter((p) => p?.enabled !== false && typeof p?.id === 'string').map((p) => String(p.id)).sort() : null,
    qwen: there(q) ? dirs(path.join(q, 'extensions')).sort() : null,
    notes: {
      claude: 'connectors, plugins and skills',
      antigravity: 'its plugins and connectors',
      kimi: 'its plugins (its built-in search and fetch are not listed)',
      qwen: "its extensions only: its connectors are kept in its settings file, which NexusHub never opens",
    },
  };
}

// ---- Step 3: hand-off to Claude (design §8.4). Allowed = Auto, plus the Ask me ones given to this chat; only
// approved, green connectors with a start command, whose key file (if any) is there now. "Stays inside NexusHub"
// projects get none. The config names each key as \${VAR}; the key itself goes only in Claude's environment.
export function handOff(chatId: string, folder: string): { args: string[]; env: Record<string, string> } {
  const none = { args: [], env: {} };
  const chat = workspaceChat(chatId);
  if (!chat) return none;
  const proj = chat.projectId ? workspaceProjects().find((p) => p.id === chat.projectId) ?? null : null;
  const prod = proj?.product ? productOf(proj.product) : undefined;
  const project = proj ? { ...proj, productLimit: prod ? productSettings(prod.id) : null } : null;
  const s = read(), servers: Record<string, unknown> = {}, env: Record<string, string> = {}, names: string[] = [];
  // Step 4: the project allows or blocks, a recipe stage picks; the seat is the run folder's name (seats/<seat>).
  const ok = new Set(allowedFor(s.addons, chat, project, path.basename(folder)));
  for (const a of s.addons) {
    if (!ok.has(a.id) || !a.launch) continue;
    let key: string | null = null;
    if (a.keyFile) { try { key = fs.readFileSync(path.join(KEYS_DIR(), a.keyFile), 'utf8').trim(); } catch { continue; } }
    let n = serverName(a.name);
    while (servers[n]) n = `${n}-2`;
    if ('url' in a.launch) {
      const v = `NX_KEY_${n.toUpperCase().replace(/-/g, '_')}`;
      servers[n] = { type: 'http', url: a.launch.url, ...(key ? { headers: { Authorization: `Bearer \${${v}}` } } : {}) };
      if (key) env[v] = key;
    } else {
      servers[n] = { command: a.launch.command, args: a.launch.args, ...(key && a.keyEnv ? { env: { [a.keyEnv]: `\${${a.keyEnv}}` } } : {}) };
      if (key && a.keyEnv) env[a.keyEnv] = key;
    }
    names.push(n);
    if (!s.log.some((l) => l.addon === a.id && l.chat === chatId)) { s.log = [...s.log, { at: now(), what: `Handed ${a.name} to Claude in "${chat.title}"`, addon: a.id, chat: chatId }].slice(-500); writeJsonAtomic(FILE(), s); }
  }
  if (!names.length) return none;
  const file = path.join(folder, 'nexushub-mcp.json');
  fs.writeFileSync(file, JSON.stringify({ mcpServers: servers }, null, 2));
  return { args: ['--mcp-config', file, '--allowedTools', names.map((n) => `mcp__${n}`).join(',')], env };
}

/** Step 4: what the recipe check needs about each approved add-on (ready = green, key file there, start command). */
export function addonStates(): AddonState[] {
  const s = read();
  return s.addons.filter((a) => a.state === 'library').map((a) => {
    const v = view(s, a);
    const why = v.keyPresent === false ? 'key file missing' : !a.launch && (!a.kind || a.kind === 'connector') ? 'no start command' : a.health.light !== 'green' ? a.health.why ?? 'not checked yet' : null;
    return { id: a.id, name: a.name, ready: why === null, why };
  });
}

export function registerToolbeltRoutes(app: Express) {
  setHandOff(handOff);
  // Qwen, Antigravity and Kimi: null = "not read yet" until the owner's real-tools test shows where each keeps its add-ons.
  app.get('/api/v1/toolbelt/installed', route(() => ({ claude: claudeInstalled(), ...othersInstalled() })));

  app.post('/api/v1/toolbelt/inbox', route(async (req) => {
    try { return { addon: await addToInbox(text(req.body?.from, 'A link or a name', 300)) }; } catch (e) { throw e instanceof InboxError ? new Bad(e.message, e.status) : e; }
  }));
  registerScoutRoutes(app);


  app.post('/api/v1/toolbelt/:id/decide', route((req) => {
    const s = read(), a = find(s, req.params.id), action = req.body?.action;
    if (a.state !== 'inbox') throw new Bad('Only an Inbox card can be decided.', 409);
    if (action === 'later') return { addon: view(s, a) };
    if (action === 'decline') { a.state = 'declined'; a.decidedAt = now(); save(s, `Declined: ${a.name}`, a.id); return { addon: view(s, a) }; }
    if (action !== 'approve') throw new Bad('Approve, Decline or Later.');
    if (a.cost === 'paid') throw new Bad("Paid per use can't be approved: your rule is no paid pay-per-use tools. Decline it, or keep it under Later.");
    if (view(s, a).trust === 'unknown' && req.body?.confirmUnknown !== true) throw new Bad('Unknown maker, not signed, can run commands on this Mac. Approve anyway?', 409);
    a.state = 'library'; a.permission = 'ask'; a.decidedAt = now();
    save(s, `Approved: ${a.name} (Ask me)`, a.id);
    runCheck(a.id).catch(() => undefined); // the first health check, right after approval, never before
    return { addon: view(s, a) };
  }));

  app.put('/api/v1/toolbelt/:id/permission', route((req) => {
    const s = read(), a = find(s, req.params.id), p = req.body?.permission as Perm;
    if (!PERMS.includes(p)) throw new Bad('Permission is Ask me, Auto or Off.');
    if (a.state !== 'library') throw new Bad('Approve it first.', 409);
    const was = a.permission;
    a.permission = p;
    save(s, `${a.name}: ${was} → ${p}`, a.id);
    return { addon: view(s, a) };
  }));

  app.put('/api/v1/toolbelt/:id/launch', route((req) => {
    const s = read(), a = find(s, req.params.id), b = req.body ?? {};
    // Only what is sent changes: no launch in the request keeps the start command it has.
    const launch = b.launch === undefined ? a.launch ?? null : b.launch === null || b.launch === '' ? null : parseLaunch(String(b.launch));
    if (b.launch && !launch) throw new Bad('A start command is npx, uvx or node with plain words (no spaces inside a word, no quotes, pipes or ;), or a web address.');
    const keyEnv = b.keyEnv === undefined || b.keyEnv === '' ? a.keyEnv ?? null : keyEnvOk(b.keyEnv);
    if (b.keyEnv && !keyEnv) throw new Bad('The key variable is capital letters, digits and _, e.g. BRAVE_API_KEY.');
    if (b.keyFile !== undefined && b.keyFile !== null && !/^[a-z0-9-]{1,40}$/.test(String(b.keyFile))) throw new Bad('A key file name is lower-case letters, digits and -.');
    a.launch = launch; a.keyEnv = keyEnv;
    if (b.keyFile !== undefined) a.keyFile = b.keyFile || null;
    a.health = { light: 'grey', why: 'not checked since the start command changed', at: null, actions: null };
    save(s, `${a.name}: start command set to ${showLaunch(launch) ?? 'none'}${keyEnv ? ` · key in ${keyEnv}` : ''}`, a.id);
    return { addon: view(s, a) };
  }));

  app.post('/api/v1/toolbelt/:id/check', route(async (req) => {
    await runCheck(req.params.id);
    const s = read();
    return { addon: view(s, find(s, req.params.id)) };
  }));

  app.post('/api/v1/toolbelt/:id/retire', route((req) => {
    const s = read(), a = find(s, req.params.id);
    toTrash('toolbelt-addon', a.id, a);
    s.addons = s.addons.filter((x) => x.id !== a.id);
    save(s, `Retired: ${a.name} (copy in the Trash)`, a.id);
    return { ok: true };
  }));

  app.get('/api/v1/toolbelt', route(() => {
    const s = read();
    return { sources: s.sources, addons: s.addons.filter((a) => a.state !== 'declined').map((a) => view(s, a)), declined: s.addons.filter((a) => a.state === 'declined').length, counts: counts(s), log: s.log.slice(-50) };
  }));

  app.post('/api/v1/toolbelt/sources', route((req) => {
    const s = read(), match = norm(text(req.body?.match, 'An address', 200));
    if (!/^[^/\s]+\.[^/\s]+(\/\S+)?$/.test(match)) throw new Bad('An address looks like github.com/owner or registry.example.org.');
    if (/^(github\.com|gitlab\.com|npmjs\.com|pypi\.org)$/.test(match)) throw new Bad('A whole site is never a source: name the owner, e.g. github.com/brave.');
    if (s.sources.some((x) => x.match === match)) throw new Bad(`${match} is already on your list.`, 409);
    const source: Source = { id: id('src'), match, label: text(req.body?.label, 'A name', 80), level: level(req.body?.level), provider: text(req.body?.provider, 'A provider', 40), addedAt: now() };
    s.sources.push(source);
    save(s, `Source added: ${match} (${source.level})`);
    return { source };
  }));

  app.put('/api/v1/toolbelt/sources/:id', route((req) => {
    const s = read(), source = s.sources.find((x) => x.id === req.params.id);
    if (!source) throw new Bad('No such source.', 404);
    const was = source.level;
    source.level = level(req.body?.level);
    save(s, `Source ${source.match}: ${was} → ${source.level}`);
    return { source };
  }));

  app.delete('/api/v1/toolbelt/sources/:id', route((req) => {
    const s = read(), source = s.sources.find((x) => x.id === req.params.id);
    if (!source) throw new Bad('No such source.', 404);
    toTrash('toolbelt-source', source.id, source);
    s.sources = s.sources.filter((x) => x.id !== source.id);
    save(s, `Source removed: ${source.match} (copy in the Trash)`);
    return { ok: true };
  }));
}
