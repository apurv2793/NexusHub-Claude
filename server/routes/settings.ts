import fs from 'node:fs';
import { moveFile, TRASH_DIR, trashOrigins, writeTrashOrigins } from '../trash.ts';
import path from 'node:path';
import type { Express, Request, Response } from '../http.ts';
import { config, ROOT_DIR } from '../config.ts';
import { quietWords, setQuiet } from '../services/phoneAlert.ts';
import { ARCHIVE_DIR } from '../services/archive.ts';
import { MEMORY_DIR } from '../services/memory.ts';
import { RUNS_DIR } from '../services/runs.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';
import { OWNER_SWITCHES, SETTINGS } from '../../shared/settings.ts';
import { cleanTheme, readability, THEMES, type ThemeSpec } from '../../shared/theme.ts';

// Studio v2 › Settings (spec: Settings FINAL features, owner 19 Nov). Every change is logged and can be undone;
// undo adds a new log entry, nothing is erased. Key files and the Trash are shown by name, size and date only.
type Change = { at: string; key: string; from: string; to: string; undoOf?: number };
type Store = { values: Record<string, string>; log: Change[] };
const QUIET = 'notifications.quietHours'; // kept in the alerts file, not here; logged here so it can be undone
const FILE = () => process.env.NEXUSHUB_SETTINGS_FILE || path.join(ROOT_DIR, 'data', 'studio-prefs.json');
const KEYS_DIR = () => process.env.NEXUSHUB_PROVIDER_KEYS_DIR || path.join(ROOT_DIR, 'data', 'provider-keys');
const read = (): Store => { try { return JSON.parse(fs.readFileSync(FILE(), 'utf8')) as Store; } catch { return { values: {}, log: [] }; } };
/** Phase 10: one setting's value now (the owner's, else its default). */
export const settingValue = (key: string) => values(read())[key];
const CHANGEABLE = [...SETTINGS, ...OWNER_SWITCHES.filter((x) => !x.standing)];
const values = (s: Store) => Object.fromEntries(CHANGEABLE.map((d) => [d.key, s.values[d.key] ?? d.default]));
const days = (ms: number) => Math.floor((Date.now() - ms) / 86_400_000);
/** name, size and date of each file in a folder; never its contents. */
function listing(dir: string) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => !e.name.startsWith('.')).map((e) => {
      const st = fs.statSync(path.join(dir, e.name));
      let readable = true;
      try { fs.accessSync(path.join(dir, e.name), fs.constants.R_OK); } catch { readable = false; }
      return { name: e.name, folder: e.isDirectory(), bytes: e.isDirectory() ? null : st.size, changedAt: st.mtime.toISOString(), ageDays: days(st.mtimeMs), readable };
    }).sort((a, b) => b.changedAt.localeCompare(a.changedAt));
  } catch { return []; }
}

export function registerSettingsRoutes(app: Express) {
  // Phase 11 (ST-1 A): Terms, one dated card per tool, read from docs/TERMS-NOTES.md (an open item is one still "to confirm").
  app.get('/api/v1/settings/terms', (_req: Request, res: Response) => {
    let md = '';
    try { md = fs.readFileSync(path.join(ROOT_DIR, 'docs', 'TERMS-NOTES.md'), 'utf8'); } catch { return void res.json({ cards: [], source: null }); }
    const plain = (x: string) => x.replace(/\*\*/g, '').replace(/`/g, '').trim();
    const cards = md.split('\n').filter((l) => l.startsWith('| ') && !/^\|\s*Tool\s*\|/.test(l)).map((l) => l.split('|').slice(1, -1).map(plain))
      .filter((c) => c.length >= 4).map(([tool, what, basis, checked]) => ({ tool, what, basis, checked, open: /to confirm|not checked|open item/i.test(`${what} ${basis} ${checked}`) }));
    res.json({ cards, source: 'docs/TERMS-NOTES.md' });
  });

  // Phase 11 (ST-3 C, VS-1): the theme file. A made theme or a custom one (saved alongside); hard-to-read ones are refused.
  const THEME_FILE = () => process.env.NEXUSHUB_THEME_FILE || path.join(ROOT_DIR, 'data', 'theme.json');
  const readTheme = (): { theme: ThemeSpec; custom: ThemeSpec[] } => { try { return JSON.parse(fs.readFileSync(THEME_FILE(), 'utf8')); } catch { return { theme: { base: 'holo' }, custom: [] }; } };
  app.get('/api/v1/theme', (_req: Request, res: Response) => { res.json({ ...readTheme(), made: THEMES }); });
  app.put('/api/v1/theme', (req: Request, res: Response) => {
    const t = cleanTheme(req.body?.theme);
    if (!t) return void res.status(400).json({ error: `A theme starts from one of: ${Object.keys(THEMES).join(', ')} (hue -180…180, contrast 0.2…1.6).` });
    const r = readability(t);
    if (!r.ok) return void res.status(400).json({ error: `That theme is hard to read: text ${r.ratio.toFixed(1)} : 1 (needs 4.5), dim text ${r.dim.toFixed(1)} : 1 (needs 3). Raise the contrast.` });
    const cur = readTheme();
    if (req.body?.save === true) {
      if (!t.name) return void res.status(400).json({ error: 'Give the custom theme a name.' });
      cur.custom = [...cur.custom.filter((x) => x.name !== t.name), t].slice(-20);
    }
    cur.theme = t;
    writeJsonAtomic(THEME_FILE(), cur);
    res.json({ ...cur, made: THEMES });
  });

  // Owner switches as NexusHub really runs (a standing rule's setting comes from where it is enforced, not this file).
  const switches = (s: Store) => OWNER_SWITCHES.map(({ key, words, values: vs, standing }) => ({ key, words, values: vs, standing,
    now: key === 'switch.kimi' ? config.localOnly ? 'off (local-only) · on only in a chat you switch it on for' : 'on for background jobs · in chats only where you switch it on' : standing ? OWNER_SWITCHES.find((x) => x.key === key)!.default : values(s)[key] }));
  app.get('/api/v1/settings', (_req: Request, res: Response) => { const s = read(); res.json({ values: values(s), quietHours: quietWords(), switches: switches(s), log: s.log.slice(-50).map((c, i, a) => ({ ...c, index: s.log.length - a.length + i })).reverse() }); });

  // Notifications › Alert quiet hours (28 Nov): written into the alerts file the phone alert reads; the channel address
  // in that file is kept and never shown. Logged with Undo like every other change here.
  app.put('/api/v1/settings/alert-quiet-hours', (req: Request, res: Response) => {
    const hm = /^([01]\d|2[0-3]):[0-5]\d$/, from = String(req.body?.from ?? ''), to = String(req.body?.to ?? '');
    if (!hm.test(from) || !hm.test(to)) return void res.status(400).json({ error: 'Quiet hours are two times as HH:MM, like 23:00 and 07:00.' });
    if (from === to) return void res.status(400).json({ error: 'The start and end of quiet hours must differ.' });
    const s = read(), was = quietWords() ?? 'none', now = `${from}–${to}`;
    if (was === now) return void res.json({ quietHours: now, changed: false });
    setQuiet(now);
    s.log.push({ at: new Date().toISOString(), key: QUIET, from: was, to: now });
    writeJsonAtomic(FILE(), s);
    res.json({ quietHours: now, changed: true, index: s.log.length - 1 });
  });

  app.put('/api/v1/settings/:key', (req: Request, res: Response) => {
    const sw = OWNER_SWITCHES.find((d) => d.key === req.params.key);
    if (sw?.standing) return void res.status(403).json({ error: `${sw.words} is a standing rule: it changes only by telling Claude in a session, never here. ${sw.standing}` });
    if (sw && req.body?.confirm !== true) return void res.status(400).json({ error: `Changing ${sw.words} needs your Confirm.` });
    const def = CHANGEABLE.find((d) => d.key === req.params.key);
    if (!def) return void res.status(404).json({ error: 'Not a setting that can be changed here.' });
    const to = String(req.body?.value ?? '');
    if (!def.values.includes(to)) return void res.status(400).json({ error: `${def.words} can be ${def.values.join(' or ')}.` });
    const s = read(), from = values(s)[def.key];
    if (from === to) return void res.json({ values: values(s), changed: false });
    s.values[def.key] = to;
    s.log.push({ at: new Date().toISOString(), key: def.key, from, to });
    writeJsonAtomic(FILE(), s);
    res.json({ values: values(s), changed: true, index: s.log.length - 1 });
  });

  app.post('/api/v1/settings/undo/:index', (req: Request, res: Response) => {
    const s = read(), i = Number(req.params.index), c = s.log[i];
    if (!c || c.undoOf !== undefined) return void res.status(404).json({ error: 'No such change to undo.' });
    if (s.log.some((x) => x.undoOf === i)) return void res.status(409).json({ error: 'That change was already undone.' });
    const quiet = c.key === QUIET, now = quiet ? (quietWords() ?? 'none') : values(s)[c.key];
    if (quiet) setQuiet(c.from === 'none' ? null : c.from); else s.values[c.key] = c.from;
    s.log.push({ at: new Date().toISOString(), key: c.key, from: now, to: c.from, undoOf: i });
    writeJsonAtomic(FILE(), s);
    res.json({ values: values(s) });
  });

  // Keys: which key files exist, if they can be read, when they last changed. Never a value.
  app.get('/api/v1/settings/keys', (_req: Request, res: Response) => { res.json({ files: listing(KEYS_DIR()).filter((f) => !f.folder).map(({ name, readable, changedAt, ageDays }) => ({ name, readable, changedAt, ageDays })) }); });
  // Trash: what is in ~/.nexushub-trash (deletes go there, nothing is hard-deleted).
  // Each item says if it can be put back: only files whose origin was recorded when they were moved in (28 Nov on).
  app.get('/api/v1/settings/trash', (_req: Request, res: Response) => { const o = trashOrigins(); res.json({ folder: '~/.nexushub-trash', items: listing(TRASH_DIR()).map((x) => ({ ...x, restorable: x.name in o })) }); });
  // Restore: move it back to where it came from. Never over something already there; never outside NexusHub's data folders.
  app.post('/api/v1/settings/trash/restore', (req: Request, res: Response) => {
    const name = String(req.body?.name ?? '');
    if (!name || name !== path.basename(name) || name.startsWith('.')) return void res.status(400).json({ error: 'Name one item in the Trash.' });
    const from = path.join(TRASH_DIR(), name);
    if (!fs.existsSync(from)) return void res.status(404).json({ error: 'That is not in the Trash.' });
    const o = trashOrigins(), back = o[name];
    if (!back) return void res.status(409).json({ error: `${name}: where it came from was not recorded: it stays in the Trash.` });
    const to = path.resolve(back), inside = [path.join(ROOT_DIR, 'data'), ARCHIVE_DIR(), MEMORY_DIR(), RUNS_DIR()].some((d) => { const r = path.relative(path.resolve(d), to); return !!r && !r.startsWith('..') && !path.isAbsolute(r); });
    if (!inside) return void res.status(403).json({ error: `${name} would go outside NexusHub's data folders: it stays in the Trash.` });
    if (fs.existsSync(to)) return void res.status(409).json({ error: `Something is already there (${path.basename(to)}): nothing was overwritten, and it stays in the Trash.` });
    fs.mkdirSync(path.dirname(to), { recursive: true });
    moveFile(from, to);
    delete o[name];
    writeTrashOrigins(o);
    res.json({ restored: name, to: path.relative(ROOT_DIR, to).startsWith('..') ? path.basename(to) : path.relative(ROOT_DIR, to) });
  });

  // About › Changes: what changed in each version, read from CHANGELOG.md (read-only: there is no route that writes it).
  app.get('/api/v1/settings/changes', (_req: Request, res: Response) => {
    let md = '';
    try { md = fs.readFileSync(path.join(ROOT_DIR, 'CHANGELOG.md'), 'utf8'); } catch { return void res.json({ versions: [], source: null }); }
    const versions: Array<{ version: string; date: string; lines: string[] }> = [];
    for (const l of md.split('\n')) {
      const h = l.match(/^## (\S+) — (.+)$/);
      if (h) versions.push({ version: h[1], date: h[2].trim(), lines: [] });
      else if (l.startsWith('- ') && versions.length) versions.at(-1)!.lines.push(l.slice(2).replace(/\*\*/g, '').replace(/`/g, '').trim());
    }
    res.json({ versions, source: 'CHANGELOG.md' });
  });
}
