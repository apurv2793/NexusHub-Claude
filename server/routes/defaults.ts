import type { Express } from '../http.ts';
import { cleanDefaults, GROUPS, OPTIONS, RECOMMENDED, STANDING_RULES } from '../../shared/defaults.ts';
import { readDefaults, writeDefaults } from '../services/defaults.ts';

// Phase 5f (ST-4 A): "Your defaults". The Settings page that edits them comes in phase 11; every page reads them now.
export function registerDefaultsRoutes(app: Express) {
  const view = () => ({ defaults: readDefaults(), recommended: RECOMMENDED, options: OPTIONS, groups: GROUPS, rules: STANDING_RULES });
  app.get('/api/v1/defaults', (_req, res) => { res.json(view()); });
  app.put('/api/v1/defaults', (req, res) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    if ('rules' in b) return void res.status(400).json({ error: 'Standing rules change only by telling Claude in a session, never here.' });
    if (b.reset === true) { writeDefaults({ ...RECOMMENDED }); return void res.json(view()); }
    const bad: string[] = [], next = cleanDefaults(b, bad);
    if (bad.length || !Object.keys(next).length) return void res.status(400).json({ error: bad.length ? `Not a default, or not one of its choices: ${bad.join(', ')}.` : 'Nothing to change.' });
    writeDefaults({ ...readDefaults(), ...next });
    res.json(view());
  });
}
