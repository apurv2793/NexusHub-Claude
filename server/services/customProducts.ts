import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { assertModelAllowed, assertNotExcluded, deployments, isCloudProvider, isYugaModel, modelRegistry, setRegistryExtras, statusOverrides, writeJsonAtomic, type Deployment, type ServiceCard } from '../modelRegistry.ts';
import { state } from '../state.ts';
import { toTrash } from '../trash.ts';
import { PRODUCT_LIST, setCustomProducts, type CustomProduct, type CustomUseCase } from '../../shared/products.ts';

// Product extras step 10 (owner-approved design 29 Nov, §6): products made in NexusHub. The five built in stay in code
// (shared/products.ts); a made one lives in data/products.json with its use cases, which join the registry from there
// (the git-tracked registry always wins over them). YUGA is refused; local models only.
const FILE = () => process.env.NEXUSHUB_PRODUCTS_FILE || path.join(ROOT_DIR, 'data', 'products.json');
export const MADE_MAX = 20, USES_MAX = 10, KEEP_DAYS = [0, 7, 30, 90];
export const customProducts = (): CustomProduct[] => { try { return (JSON.parse(fs.readFileSync(FILE(), 'utf8')) as { products: CustomProduct[] }).products ?? []; } catch { return []; } };
let extras: ReturnType<Parameters<typeof setRegistryExtras>[0]> = { services: {}, useCases: {}, deployments: {}, localOnlyUseCases: [] };
/** Put the made products on the one list and their use cases in the registry. */
export function applyCustom(list = customProducts()) {
  setCustomProducts(list);
  const services: Record<string, ServiceCard> = {}, useCases: Record<string, { product: string; description: string }> = {}, deps: Record<string, Deployment> = {};
  for (const p of list) for (const u of p.useCases) {
    useCases[u.key] = { product: p.id, description: u.description || u.label };
    deps[u.key] = { useCase: u.key, primary: u.primary, fallbacks: u.fallback ? [u.fallback] : [], stage: 'live', notes: `Made in NexusHub for ${p.name}.` } as Deployment;
    services[u.key] = { label: u.label, kind: 'model', deployment: u.key, stage: 'live', deadlineSeconds: u.deadlineSeconds, concurrency: 1, maxTokens: 4000, ...(p.keepDays ? { retainDays: p.keepDays } : {}),
      dataRule: `${p.locked ? 'Local models only; stays inside NexusHub' : 'Local models only'}. ${p.keepDays ? `Answers kept ${p.keepDays} days unless verified.` : 'Questions and answers are not kept.'}` };
  }
  extras = { services, useCases, deployments: deps, localOnlyUseCases: list.filter((p) => p.locked).flatMap((p) => p.useCases.map((u) => u.key)) };
}
setRegistryExtras(() => extras);
const save = (list: CustomProduct[]) => { writeJsonAtomic(FILE(), { products: list }); applyCustom(list); };
applyCustom();

const ID = /^[a-z][a-z0-9]{2,23}$/, RESERVED = ['nexushub', 'seat', 'rated', 'claude', 'local', 'laya', 'yuga', 'new', 'layouts', 'recipe', 'planner', 'product', 'products', 'services', 'exams', 'models'];
const words = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max + 1) : '');
/** Would this text be taken for another product's (its page finds its own things by name)? */
const taken = (text: string, self?: string) => PRODUCT_LIST.find((p) => p.id !== self && p.match.test(text));
/** The local models a use case may name: what NexusHub's own use cases run on, never YUGA's, never cloud. */
export function modelChoices(): Array<{ provider: string; model: string; label: string }> {
  const reg = modelRegistry().models, out = new Map<string, { provider: string; model: string; label: string }>();
  for (const [key, d] of Object.entries(deployments())) for (const t of key.startsWith('yuga.') ? [] : [d.primary, ...(d.fallbacks ?? [])]) {
    const p = t && state.providers.find((x) => x.id === t.provider), m = t && reg[t.model];
    if (!t || !p || !m || p.enabled === false || isCloudProvider(p) || p.type === 'simulation' || isYugaModel(t.model) || m.roleLock || (statusOverrides()[t.model] ?? m.status) !== 'live') continue;
    out.set(`${t.provider}|${t.model}`, { provider: t.provider, model: t.model, label: m.label ?? t.model });
  }
  return [...out.values()];
}
/** One use case as it will be stored, or what is wrong with it. */
export function checkUse(productId: string, b: Record<string, unknown>, have: CustomUseCase[]): CustomUseCase | string {
  const slug = words(b.slug, 40), label = words(b.label, 80), description = words(b.description, 300), key = `${productId}.${slug}`, seconds = b.deadlineSeconds === undefined ? 120 : Number(b.deadlineSeconds);
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(slug)) return 'A use case’s short name is 2 to 40 lowercase letters, digits or _ (like story_ideas).';
  if (!label || label.length > 80) return 'Say what the use case does (1 to 80 characters).';
  if (description.length > 300) return 'A use case’s description is at most 300 characters.';
  if (/yuga/i.test(`${key} ${label} ${description}`)) return 'YUGA is never shown or used.';
  const other = taken(`${key} ${label}`, productId); if (other) return `"${label}" reads as ${other.name}'s: name it differently.`;
  if (have.some((u) => u.key === key)) return `"${slug}" is there twice.`;
  if (!Number.isInteger(seconds) || seconds < 10 || seconds > 900) return 'A use case’s time limit is 10 to 900 seconds.';
  const choices = modelChoices(), pick = (v: unknown) => { const t = (v ?? {}) as { provider?: unknown; model?: unknown }; return choices.find((c) => c.provider === t.provider && c.model === t.model); };
  const primary = pick(b.primary), fallback = b.fallback ? pick(b.fallback) : null;
  if (!primary || fallback === undefined) return `Pick ${label}'s model${primary ? ' for when the first is out' : ''} from the list (local models NexusHub serves).`;
  if (fallback && fallback.provider === primary.provider && fallback.model === primary.model) return `${label}: the second model must be another one.`;
  for (const m of [primary, fallback]) if (m) { try { assertModelAllowed(m.model, key); assertNotExcluded(m.model, key); } catch (e) { return e instanceof Error ? e.message : String(e); } }
  const t = (m: { provider: string; model: string }) => ({ provider: m.provider, model: m.model });
  return { key, label, description, primary: t(primary), fallback: fallback ? t(fallback) : null, deadlineSeconds: seconds };
}
export type Draft = Pick<CustomProduct, 'id' | 'name' | 'what' | 'color' | 'locked' | 'keepDays' | 'rules' | 'useCases'>;
/** Steps 1, 2 and the rules of 4, or what is wrong with them. Nothing is written. */
export function checkProduct(b: Record<string, unknown>): Draft | string {
  const id = words(b.id, 24), name = words(b.name, 40), what = words(b.what, 120), color = words(b.color, 7);
  if (customProducts().length >= MADE_MAX) return `NexusHub holds at most ${MADE_MAX} made products.`;
  if (!name || name.length > 40) return 'A product needs a name of 1 to 40 characters.';
  if (!ID.test(id)) return 'A product’s short name is 3 to 24 lowercase letters or digits, starting with a letter.';
  if (/yuga/i.test(`${id} ${name} ${what}`)) return 'YUGA is never a product.';
  if (!what || what.length > 120) return 'Say in one line what the product is (up to 120 characters).';
  if (!/^#[0-9a-f]{6}$/i.test(color)) return 'Pick a colour.';
  const r = modelRegistry(), reserved = new Set([...RESERVED, ...[...Object.keys(r.services ?? {}), ...Object.keys(r.useCases), ...Object.keys(deployments())].map((k) => k.split('.')[0])]);
  if (reserved.has(id) || PRODUCT_LIST.some((p) => p.id === id || p.name.toLowerCase() === id)) return `The short name "${id}" is already in use.`;
  if (PRODUCT_LIST.some((p) => p.name.toLowerCase() === name.toLowerCase() || p.id === name.toLowerCase())) return `There is already a product called ${name}.`;
  const other = taken(name) ?? taken(id) ?? taken(`${id}.x ${name}`); if (other) return `That name reads as ${other.name}'s: pick another.`;
  const keepDays = Number(b.keepDays ?? 30);
  if (!KEEP_DAYS.includes(keepDays)) return `Answers are kept ${KEEP_DAYS.join(', ')} days (0 = not kept).`;
  if (typeof b.locked !== 'boolean') return 'Say whether the product stays inside NexusHub.';
  const rules = Array.isArray(b.rules) ? b.rules.map((x) => words(x, 300)).filter(Boolean) : [];
  if (rules.length > 20 || rules.some((x) => x.length > 300)) return 'At most 20 rules of 300 characters.';
  const uses = Array.isArray(b.useCases) ? b.useCases : [];
  if (uses.length > USES_MAX) return `At most ${USES_MAX} use cases.`;
  const useCases: CustomUseCase[] = [];
  for (const u of uses) { const c = checkUse(id, (u ?? {}) as Record<string, unknown>, useCases); if (typeof c === 'string') return c; useCases.push(c); }
  return { id, name, what, color: color.toLowerCase(), locked: b.locked, keepDays, rules, useCases };
}
export function addProduct(d: Draft, fromProject: string | null): CustomProduct {
  const p: CustomProduct = { ...d, createdAt: new Date().toISOString(), fromProject };
  save([...customProducts(), p]);
  return p;
}
export function addUse(id: string, u: CustomUseCase) { save(customProducts().map((p) => (p.id === id ? { ...p, useCases: [...p.useCases, u] } : p))); }
/** Was one of its use cases' models changed since it was made? */
export const modelChanged = (p: CustomProduct) => p.useCases.some((u) => deployments()[u.key] !== extras.deployments[u.key]);
export function dropProduct(id: string) {
  const p = customProducts().find((x) => x.id === id);
  if (!p) return;
  toTrash('product', id, p);
  save(customProducts().filter((x) => x.id !== id));
}
