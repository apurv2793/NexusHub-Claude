import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import type { RecipeBody } from '../../shared/recipes.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';

// Product extras step 1 (owner-approved design 29 Nov, §2.2 §2.3): each product's own recipes and its toolbelt limit
// ("all" = everything on minus the exceptions, "pick" = only these). Its projects can only narrow it.
// ponytail: the product list itself stays in shared/products.ts until "making a new product" (step 10) needs data.
/** Step 2 (§2.1): a recipe answering one of the product's use cases, approved by the owner after its exam. */
export type Answerer = { recipeId: string; title: string; mode: 'live' | 'queued'; limitSec: number; approvedAt: string; exam: { runId: string; score: number | null; modelScore: number | null } | null;
  /** What was examined and approved (owner, 30 Nov: "close both gaps"): this version keeps answering, with these lessons,
   *  until a newer version or lesson is examined and approved in its turn. */
  version?: string; body?: RecipeBody; lessons?: string[] };
export type ProductSettings = { recipes: string[]; toolbelt: 'all' | 'pick'; toolbeltItems: string[]; answers?: Record<string, Answerer>;
  /** Step 9: the product's folder on this Mac, for its own session. */ folder?: string;
  /** Step 6: the Pipeline's order: "uc:<use case>" (NexusHub's steps) and "own:<name>" (the product's own steps). */ pipeline?: string[];
  /** The last try that answered, per "<use case>|<recipe>": the recipe version and when. */ tries?: Record<string, { label: string; at: string; lessons?: string }> };
const FILE = () => process.env.NEXUSHUB_PRODUCT_SETTINGS_FILE || path.join(ROOT_DIR, 'data', 'product-setup.json');
const EMPTY: ProductSettings = { recipes: [], toolbelt: 'all', toolbeltItems: [], answers: {} };
const readAll = (): Record<string, ProductSettings> => { try { return (JSON.parse(fs.readFileSync(FILE(), 'utf8')) as { products: Record<string, ProductSettings> }).products ?? {}; } catch { return {}; } };
export const productSettings = (id: string): ProductSettings => ({ ...EMPTY, ...readAll()[id] });
/** Which product a recipe belongs to, or null. */
export const recipeOwner = (recipeId: string): string | null => Object.entries(readAll()).find(([, s]) => s.recipes?.includes(recipeId))?.[0] ?? null;
export function saveProductSettings(id: string, next: ProductSettings) {
  const all = readAll();
  all[id] = next;
  writeJsonAtomic(FILE(), { products: all, at: new Date().toISOString() });
}

/** Step 10: a product whose making was undone leaves no settings behind. */
export function dropProductSettings(id: string) { const { [id]: _gone, ...rest } = readAll(); writeJsonAtomic(FILE(), { products: rest, at: new Date().toISOString() }); }

/** The recipe answering a deployment (use case) key, if the owner switched one on, and which product owns it. */
export function answererFor(key: string | undefined): { product: string; a: Answerer } | null {
  if (!key) return null;
  for (const [id, s] of Object.entries(readAll())) { const a = s.answers?.[key]; if (a) return { product: id, a }; }
  return null;
}
