import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from '../http.ts';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';

// POC test sheet (owner rule, 19 Nov): one pass / fail + note per "? Guide" step, per page.
// ponytail: a JSON file, not a table — a few hundred rows at most; move to SQLite if it ever grows.
type Row = { result: 'pass' | 'fail'; note: string; at: string };
type Sheet = { pages: Record<string, Record<string, Row>> };
const FILE = () => process.env.NEXUSHUB_POC_FILE || path.join(ROOT_DIR, 'data', 'poc-tests.json');

function read(): Sheet {
  try { return JSON.parse(fs.readFileSync(FILE(), 'utf8')) as Sheet; } catch { return { pages: {} }; }
}

export function registerPocTestRoutes(app: Express) {
  app.get('/api/v1/poc-tests', (_req: Request, res: Response) => { res.json(read()); });

  app.put('/api/v1/poc-tests/:page/:step', (req: Request, res: Response) => {
    const { page } = req.params;
    const step = Number(req.params.step);
    const { result, note = '' } = (req.body ?? {}) as { result?: unknown; note?: unknown };
    if (!/^[a-z][a-z0-9-]{0,30}$/.test(page)) return void res.status(400).json({ error: 'page must be a short lowercase name' });
    if (!Number.isInteger(step) || step < 1 || step > 200) return void res.status(400).json({ error: 'step must be 1–200' });
    if (result !== null && result !== 'pass' && result !== 'fail') return void res.status(400).json({ error: 'result must be pass, fail or null' });
    if (typeof note !== 'string' || note.length > 500) return void res.status(400).json({ error: 'note must be text up to 500 characters' });
    const sheet = read();
    const rows = (sheet.pages[page] ??= {});
    if (result === null) delete rows[String(step)];
    else rows[String(step)] = { result, note, at: new Date().toISOString() };
    writeJsonAtomic(FILE(), sheet);
    res.json({ page, step, row: rows[String(step)] ?? null });
  });
}
