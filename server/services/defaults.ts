import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';
import { cleanDefaults, RECOMMENDED, type Defaults } from '../../shared/defaults.ts';

// Phase 5f (ST-4 A): the owner's defaults file. Missing or unreadable values fall back to the recommended ones.
const FILE = () => process.env.NEXUSHUB_DEFAULTS_FILE || path.join(ROOT_DIR, 'data', 'defaults.json');
export function readDefaults(): Defaults {
  try { return { ...RECOMMENDED, ...cleanDefaults(JSON.parse(fs.readFileSync(FILE(), 'utf8')).defaults) }; } catch { return { ...RECOMMENDED }; }
}
export function writeDefaults(d: Defaults): void {
  writeJsonAtomic(FILE(), { schema: 1, updatedAt: new Date().toISOString(), defaults: d });
}
