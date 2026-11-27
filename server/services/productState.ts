import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';
import { PRODUCT_LIST, productOf } from '../../shared/products.ts';

// Phase 9 (PR-3 B): which products are paused. Missing file = the owner's decision of 25 Nov (Greyspace paused).
const FILE = () => process.env.NEXUSHUB_PRODUCT_STATE_FILE || path.join(ROOT_DIR, 'data', 'product-state.json');
export function pausedIds(): string[] {
  try { return (JSON.parse(fs.readFileSync(FILE(), 'utf8')) as { paused: string[] }).paused; } catch { return PRODUCT_LIST.filter((p) => p.pausedByDefault).map((p) => p.id); }
}
export const isPaused = (idOrName: string | null | undefined) => { const p = productOf(idOrName); return !!p && pausedIds().includes(p.id); };
export function setPaused(id: string, on: boolean) {
  const rest = pausedIds().filter((x) => x !== id);
  writeJsonAtomic(FILE(), { paused: on ? [...rest, id] : rest, at: new Date().toISOString() });
}
