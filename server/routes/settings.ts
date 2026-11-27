import fs from 'node:fs';
import { TRASH_DIR } from '../trash.ts';
import path from 'node:path';
import type { Express, Request, Response } from '../http.ts';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';
import { SETTINGS } from '../../shared/settings.ts';
import { cleanTheme, readability, THEMES, type ThemeSpec } from '../../shared/theme.ts';

// Studio v2 › Settings (spec: Settings FINAL features, owner 19 Nov). Every change is logged and can be undone;
// undo adds a new log entry, nothing is erased. Key files and the Trash are shown by name, size and date only.
type Change = { at: string; key: string; from: string; to: string; undoOf?: number };
type Store = { values: Record<string, string>; log: Change[] };
const FILE = () => process.env.NEXUSHUB_SETTINGS_FILE || path.join(ROOT_DIR, 'data', 'studio-prefs.json');
const KEYS_DIR = () => process.env.NEXUSHUB_PROVIDER_KEYS_DIR || path.join(ROOT_DIR, 'data', 'provider-keys');
const read = (): Store => { try { return JSON.parse(fs.readFileSync(FILE(), 'utf8')) as Store; } catch { return { values: {}, log: [] }; } };
/** Phase 10: one setting's value now (the owner's, else its default). */
export const settingValue = (key: string) => values(read())[key];
const values = (s: Store) => Object.fromEntries(SETTINGS.map((d) => [d.key, s.values[d.key] ?? d.default]));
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

  app.get('/api/v1/settings', (_req: Request, res: Response) => { const s = read(); res.json({ values: values(s), log: s.log.slice(-50).map((c, i, a) => ({ ...c, index: s.log.length - a.length + i })).reverse() }); });

  app.put('/api/v1/settings/:key', (req: Request, res: Response) => {
    const def = SETTINGS.find((d) => d.key === req.params.key);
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
    const now = values(s)[c.key];
    s.values[c.key] = c.from;
    s.log.push({ at: new Date().toISOString(), key: c.key, from: now, to: c.from, undoOf: i });
    writeJsonAtomic(FILE(), s);
    res.json({ values: values(s) });
  });

  // Keys: which key files exist, if they can be read, when they last changed. Never a value.
  app.get('/api/v1/settings/keys', (_req: Request, res: Response) => { res.json({ files: listing(KEYS_DIR()).filter((f) => !f.folder).map(({ name, readable, changedAt, ageDays }) => ({ name, readable, changedAt, ageDays })) }); });
  // Trash: what is in ~/.nexushub-trash (deletes go there, nothing is hard-deleted).
  app.get('/api/v1/settings/trash', (_req: Request, res: Response) => { res.json({ folder: '~/.nexushub-trash', items: listing(TRASH_DIR()) }); });
}
