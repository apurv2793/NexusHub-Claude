# Product extras step 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each product gets its own **recipes** (linked to it, shown in a Recipes box, offered first in its projects) and its own **toolbelt limit**, which its projects can only narrow. Product calls don't change in this step.

**Spec:** `docs/superpowers/specs/2026-11-29-product-extras-design.md` §2.2, §2.3, §8 step 1.

**Scope note:**
- The spec's step 1 says "products as data". This step only stores the **per-product settings** (recipes, toolbelt) in a data file.
- The product list itself stays in `shared/products.ts` until step 10 (making a new product), the first step that needs new products.
- Reason: nothing before step 10 needs a data-backed list. `ponytail:` it moves when step 10 needs it.

**Architecture:**
- `server/services/productSettings.ts` keeps `data/product-settings.json` (`{ products: { <id>: { recipes, toolbelt, toolbeltItems } } }`). The SIT copy and the tests each use their own file.
- `server/routes/products.ts` returns each product's settings and gains routes to link or unlink a recipe and to set the toolbelt.
- `allowedFor()` (`shared/toolbelt.ts`) gains the product limit. The hand-off to Claude passes it in.
- On the pages:
  - Products gets a **Recipes** box and toolbelt tick boxes in **Rules & toolbelt**;
  - the project tick boxes show what the product blocks;
  - New chat honours the product limit and lists the product's recipes first.

**Tech stack:** as before (tsx tests with `tests/helpers.ts`; React studio2).

**Branch:** `product-1` off `claude/main`, in a scratchpad worktree.

---

## File map

| File | Change | Responsibility |
|---|---|---|
| `server/services/productSettings.ts` | create | Read and save per-product settings; validation |
| `server/routes/products.ts` | modify | Settings in `GET /api/v1/products`; `PUT …/:id/toolbelt`; `POST …/:id/recipes`; `DELETE …/:id/recipes/:rid` |
| `shared/toolbelt.ts` | modify | `HandProject.productLimit`; `allowedFor` applies it |
| `server/routes/toolbelt.ts` | modify | `handOff` passes the project's product limit |
| `tests/helpers.ts`, `scripts/sit.sh` | modify | `NEXUSHUB_PRODUCT_SETTINGS_FILE` per test server and SIT |
| `tests/product-setup.test.ts` | create | Offline tests |
| `tests/toolbelt-step4.test.ts` | modify | The product-limit rule |
| `web/src/studio2/pages/Products.tsx` | modify | Recipes box (all products), toolbelt ticks in Rules & toolbelt |
| `web/src/studio2/pages/ws/Projects.tsx` | modify | Export `ToolbeltTicks`; it shows items blocked by the product |
| `web/src/studio2/pages/ws/Launcher.tsx` | modify | Product limit in the Tools row; the product's recipes first |
| `shared/guides/products.ts` | modify | Guide steps for the two new boxes |

---

### Task 1: Product settings store and API

**Files:** create `server/services/productSettings.ts`, `tests/product-setup.test.ts`; modify `server/routes/products.ts`, `tests/helpers.ts`, `scripts/sit.sh`.

- [ ] **Step 1: Keep tests and SIT off the real file**

In `tests/helpers.ts`, after the `NEXUSHUB_PRODUCT_LAYOUTS_FILE` line:

```ts
          NEXUSHUB_PRODUCT_SETTINGS_FILE: `${db}.product-settings.json`, // product recipes and toolbelts made in tests never touch the real data/
```

In `scripts/sit.sh`, on the `exec env` line next to `NEXUSHUB_PRODUCT_LAYOUTS_FILE=…`:

```bash
NEXUSHUB_PRODUCT_SETTINGS_FILE="$DATA/product-settings.json" \
```

- [ ] **Step 2: Write the failing tests** (`tests/product-setup.test.ts`)

```ts
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';

// Product extras step 1 (owner-approved design 29 Nov, §2.2 §2.3): a product's own recipes and its toolbelt limit.
const srv = testServer(3944);
before(async () => { await srv.start(); });
after(async () => { await srv.stop(); });
const P = '/api/v1/products';
const product = async (id: string) => (await call(srv.base, 'GET', P)).body.products.find((p: { id: string }) => p.id === id);

test('every product starts with no recipes and "Everything on"', async () => {
  const a = await product('ashbound');
  assert.deepEqual(a.settings, { recipes: [], toolbelt: 'all', toolbeltItems: [] });
});

test('recipes: link, refuse unknown or one that belongs to another product, unlink', async () => {
  const r = (await call(srv.base, 'POST', '/api/v1/recipes', { copyOf: 'template-code-review-panel' })).body.recipe;
  assert.equal((await call(srv.base, 'POST', `${P}/ashbound/recipes`, { recipeId: 'recipe-nope' })).status, 404);
  assert.equal((await call(srv.base, 'POST', `${P}/ashbound/recipes`, { recipeId: r.id })).status, 200);
  assert.deepEqual((await product('ashbound')).settings.recipes, [r.id]);
  const twice = await call(srv.base, 'POST', `${P}/cineforge/recipes`, { recipeId: r.id });
  assert.equal(twice.status, 409);
  assert.match(twice.body.error, /belongs to Ashbound/);
  assert.equal((await call(srv.base, 'DELETE', `${P}/ashbound/recipes/${r.id}`)).status, 200);
  assert.deepEqual((await product('ashbound')).settings.recipes, []);
});

test('toolbelt: "all" with exceptions or "pick"; ids checked; a paused product refuses changes', async () => {
  assert.equal((await call(srv.base, 'PUT', `${P}/ashbound/toolbelt`, { toolbelt: 'pick', toolbeltItems: ['ad-abcdef12'] })).status, 200);
  assert.deepEqual((await product('ashbound')).settings, { recipes: [], toolbelt: 'pick', toolbeltItems: ['ad-abcdef12'] });
  assert.equal((await call(srv.base, 'PUT', `${P}/ashbound/toolbelt`, { toolbelt: 'some' })).status, 400);
  assert.equal((await call(srv.base, 'PUT', `${P}/ashbound/toolbelt`, { toolbelt: 'all', toolbeltItems: ['../x'] })).status, 400);
  assert.equal((await call(srv.base, 'PUT', `${P}/greyspace/toolbelt`, { toolbelt: 'all', toolbeltItems: [] })).status, 409, 'Greyspace is paused');
  assert.equal((await call(srv.base, 'PUT', `${P}/nope/toolbelt`, { toolbelt: 'all' })).status, 404);
});
```

Run: `node_modules/.bin/tsx --test tests/product-setup.test.ts`. Expected: FAIL (no `settings`, routes 404).

- [ ] **Step 3: Write `server/services/productSettings.ts`**

```ts
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';

// Product extras step 1 (owner-approved design 29 Nov, §2.2 §2.3): each product's own recipes and its toolbelt limit
// ("all" = everything on minus the exceptions, "pick" = only these). Its projects can only narrow it.
// ponytail: the product list itself stays in shared/products.ts until "making a new product" (step 10) needs data.
export type ProductSettings = { recipes: string[]; toolbelt: 'all' | 'pick'; toolbeltItems: string[] };
const FILE = () => process.env.NEXUSHUB_PRODUCT_SETTINGS_FILE || path.join(ROOT_DIR, 'data', 'product-settings.json');
const EMPTY: ProductSettings = { recipes: [], toolbelt: 'all', toolbeltItems: [] };
const readAll = (): Record<string, ProductSettings> => { try { return (JSON.parse(fs.readFileSync(FILE(), 'utf8')) as { products: Record<string, ProductSettings> }).products ?? {}; } catch { return {}; } };
export const productSettings = (id: string): ProductSettings => ({ ...EMPTY, ...readAll()[id] });
/** Which product a recipe belongs to, or null. */
export const recipeOwner = (recipeId: string): string | null => Object.entries(readAll()).find(([, s]) => s.recipes?.includes(recipeId))?.[0] ?? null;
export function saveProductSettings(id: string, next: ProductSettings) {
  const all = readAll();
  all[id] = next;
  writeJsonAtomic(FILE(), { products: all, at: new Date().toISOString() });
}
```

- [ ] **Step 4: Routes in `server/routes/products.ts`**

Add the imports:
- `import { productSettings, recipeOwner, saveProductSettings } from '../services/productSettings.ts';`
- `import { state } from '../state.ts';`

In `GET /api/v1/products`, add `settings: productSettings(p.id)` to each product object. Then, inside `registerProductRoutes`, after the pause routes:

```ts
  // Product extras step 1: a product's own recipes and its toolbelt limit. A paused product is read-only.
  const editable = (req: Request, res: Response) => {
    const p = PRODUCT_LIST.find((x) => x.id === req.params.id);
    if (!p) { res.status(404).json({ error: `No product "${req.params.id}"` }); return null; }
    if (isPaused(p.id)) { res.status(409).json({ error: pausedWords(p.name) }); return null; }
    return p;
  };
  const ADDON_ID = /^ad-[a-z0-9]{8}$/;
  app.put('/api/v1/products/:id/toolbelt', (req: Request, res: Response) => {
    const p = editable(req, res); if (!p) return;
    const t = req.body?.toolbelt, items = req.body?.toolbeltItems ?? [];
    if (t !== 'all' && t !== 'pick') return void res.status(400).json({ error: 'A product toolbelt is "all" or "pick".' });
    if (!Array.isArray(items) || items.length > 50 || !items.every((x: unknown) => typeof x === 'string' && ADDON_ID.test(x))) return void res.status(400).json({ error: 'Add-ons are given by their ids.' });
    saveProductSettings(p.id, { ...productSettings(p.id), toolbelt: t, toolbeltItems: items });
    res.json({ settings: productSettings(p.id) });
  });
  app.post('/api/v1/products/:id/recipes', (req: Request, res: Response) => {
    const p = editable(req, res); if (!p) return;
    const rid = String(req.body?.recipeId ?? '');
    if (!state.templates.some((t) => t.id === rid && t.recipe && !t.recipe.retiredAt)) return void res.status(404).json({ error: 'No such recipe.' });
    const owner = recipeOwner(rid);
    if (owner && owner !== p.id) return void res.status(409).json({ error: `That recipe belongs to ${PRODUCT_LIST.find((x) => x.id === owner)?.name ?? owner}. Unlink it there first.` });
    const s = productSettings(p.id);
    saveProductSettings(p.id, { ...s, recipes: [...new Set([...s.recipes, rid])] });
    res.json({ settings: productSettings(p.id) });
  });
  app.delete('/api/v1/products/:id/recipes/:rid', (req: Request, res: Response) => {
    const p = editable(req, res); if (!p) return;
    const s = productSettings(p.id);
    saveProductSettings(p.id, { ...s, recipes: s.recipes.filter((x) => x !== req.params.rid) });
    res.json({ settings: productSettings(p.id) });
  });
```

`pausedWords` comes from `../../shared/products.ts`; add it to that import. Check how recipes are stored: `rtk proxy grep -n "recipe?.retiredAt\|retiredAt" server/routes/recipes.ts`. Match the field names used there, `t.recipe` and `retiredAt`.

- [ ] **Step 5: Run and see the tests pass**

Run: `node_modules/.bin/tsx --test tests/product-setup.test.ts`. Expected: 3 pass.

- [ ] **Step 6: Commit**

```bash
git add server/services/productSettings.ts server/routes/products.ts tests/helpers.ts scripts/sit.sh tests/product-setup.test.ts
git commit -m "Product extras step 1: product recipes and toolbelt limit (store + API)"
```

---

### Task 2: The product limit in who gets which add-on

**Files:** modify `shared/toolbelt.ts`, `server/routes/toolbelt.ts`, `tests/toolbelt-step4.test.ts`.

- [ ] **Step 1: Write the failing test** (append to `tests/toolbelt-step4.test.ts`)

```ts
test('product limit: its projects can only narrow it, never add', () => {
  const productLimit = { toolbelt: 'pick' as const, toolbeltItems: ['ad-github00'] };
  assert.deepEqual(allowedFor(LIB, chat(), { toolbelt: 'all', productLimit }, 's1'), ['ad-github00'], '"Everything on" in the project still stops at the product');
  assert.deepEqual(allowedFor(LIB, chat(), { toolbelt: 'pick', toolbeltItems: ['ad-brave000'], productLimit }, 's1'), [], 'a project cannot pick what the product blocks');
  assert.deepEqual(allowedFor(LIB, chat(), { toolbelt: 'all', productLimit: { toolbelt: 'all', toolbeltItems: ['ad-brave000'] } }, 's1'), ['ad-github00'], 'product exceptions apply');
});
```

Run: `node_modules/.bin/tsx --test tests/toolbelt-step4.test.ts`. Expected: FAIL (a type error, or `ad-brave000` still allowed).

- [ ] **Step 2: Apply the limit in `shared/toolbelt.ts`**

Change `HandProject`:

```ts
export interface HandLimit { toolbelt: 'all' | 'pick'; toolbeltItems?: string[] }
export interface HandProject extends HandLimit { staysInside?: boolean; /** Product extras step 1: the product's limit, which the project can only narrow. */ productLimit?: HandLimit | null }
```

In `allowedFor`, after the project filter line, add:

```ts
    .filter((a) => !project?.productLimit || (project.productLimit.toolbelt === 'pick' ? (project.productLimit.toolbeltItems ?? []).includes(a.id) : !(project.productLimit.toolbeltItems ?? []).includes(a.id)))
```

- [ ] **Step 3: Pass it in the hand-off** (`server/routes/toolbelt.ts`, in `handOff`)

Replace the `const project = …` line with:

```ts
  const proj = chat.projectId ? workspaceProjects().find((p) => p.id === chat.projectId) ?? null : null;
  const prod = proj?.product ? productOf(proj.product) : undefined;
  const project = proj ? { ...proj, productLimit: prod ? productSettings(prod.id) : null } : null;
```

Imports: `productOf` from `../../shared/products.ts`, and `productSettings` from `../services/productSettings.ts`.

- [ ] **Step 4: Run the tests**

Run: `node_modules/.bin/tsx --test tests/toolbelt-step4.test.ts tests/toolbelt-handoff.test.ts`. Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add shared/toolbelt.ts server/routes/toolbelt.ts tests/toolbelt-step4.test.ts
git commit -m "Product extras step 1: a product's toolbelt limits its projects' chats"
```

---

### Task 3: Products page (Recipes box, toolbelt ticks)

**Files:** modify `web/src/studio2/pages/ws/Projects.tsx`, `web/src/studio2/pages/Products.tsx`.

- [ ] **Step 1: Make `ToolbeltTicks` reusable** (`Projects.tsx`)

Export the component and give it an optional `limit` (the product's). Items the product blocks show unticked and disabled, marked "blocked by <product>":

```tsx
export function ToolbeltTicks({ tm, items, onChange, inside, limit }: { tm: 'all' | 'pick'; items: string[]; onChange: (x: string[]) => void; inside?: boolean; limit?: { name: string; toolbelt: 'all' | 'pick'; toolbeltItems: string[] } | null }) {
  // …existing body; replace the row renderer with:
  //   const blocked = !!limit && (limit.toolbelt === 'pick' ? !limit.toolbeltItems.includes(a.id) : limit.toolbeltItems.includes(a.id));
  //   <input type="checkbox" checked={!blocked && on(a.id)} disabled={blocked} … />  … {blocked ? ` · blocked by ${limit!.name}` : ''}
}
```

Write the full component with those three lines merged into its current `tb.map` row. It is the only change.

Where the project page and New project use it, pass `limit`. Fetch `/api/v1/products` once in each place that has a product: `project.product` on the project page, and the `product` the New project form starts in, when it has one. From the matching entry build `{ name, ...settings }`.

- [ ] **Step 2: The Recipes box** (`Products.tsx`)

1. Add `'rec'` to the `cineforge` and `manifold` START layouts. This affects only products with no saved layout. Saved layouts are kept; the owner adds the box via ✎ Edit template.
2. Replace `case 'rec'` with a list of the product's linked recipes, from `product.settings.recipes` matched to `recipesApi.list()`. Each row shows the title, the version label, and "track record ↗" (navigates to `/recipes?id=<id>`). Below the list:
   - **＋ New recipe for <name>**: `POST /api/v1/recipes`, then `POST …/recipes` to link it, then navigate to the recipe.
   - **Link an existing recipe**: a select listing recipes that no product owns yet, then link.
   - **Unlink**: a ✕ on each row.

   Empty state: "No recipes yet. ＋ New recipe for <name> starts one here."
3. In `case 'rules'`, replace `Toolbelt: — <NotBuilt …>` with the two options (Everything on, Pick for <name>) and `<ToolbeltTicks tm={…} items={…} onChange={save} />`. `save` calls `PUT /api/v1/products/:id/toolbelt` and reloads.

   Under it, add a dim line: "The limit for every <name> project (they can only narrow it). Recipes answering <name>'s calls will get its Auto add-ons only."

   A paused product shows the ticks disabled with `pausedWords`.

Use `req` from `@/lib/api`. Keep `NotBuilt` for the modules still to come: pipeline, gallery, requests, session, tenancy.

- [ ] **Step 3: Type check and lint**

Run: `cd web && node node_modules/typescript/bin/tsc --noEmit -p tsconfig.app.json && rtk proxy node node_modules/eslint/bin/eslint.js src/studio2/pages/Products.tsx src/studio2/pages/ws/Projects.tsx`. Expected: clean.

- [ ] **Step 4: Commit**

```bash
git add web/src/studio2/pages/Products.tsx web/src/studio2/pages/ws/Projects.tsx
git commit -m "Product extras step 1: Recipes box and toolbelt limit on product pages"
```

---

### Task 4: New chat follows the product

**Files:** modify `web/src/studio2/pages/ws/Launcher.tsx`.

- [ ] **Step 1: The product limit in the Tools row**

The Launcher already filters by `project` (`allowed(id)`). Add the product limit:
1. Fetch `/api/v1/products` once into state.
2. When `project?.product` matches a product, `allowed(id)` also applies that product's settings, the same way `allowedFor` does.

- [ ] **Step 2: The product's recipes first**

Where the recipe rows are listed in recipe mode, sort them: rows whose id is in the product's `settings.recipes` come first, marked "◆ <product>". The order of the rest is unchanged.

- [ ] **Step 3: Type check, lint, commit**

```bash
git add web/src/studio2/pages/ws/Launcher.tsx
git commit -m "Product extras step 1: New chat follows the product's toolbelt and lists its recipes first"
```

---

### Task 5: Guide steps, full check, SIT, PR

- [ ] **Step 1:** In `shared/guides/products.ts`, add two steps:
  - "The product's recipes", target `pr-recipes`, with `needs: 'a product page with its Recipes box'`;
  - "The product's toolbelt", target `pr-tools`.

  Add the `data-guide` attributes in `Products.tsx`. Run `node_modules/.bin/tsx --test tests/guides.test.ts` (expect 6 pass).
- [ ] **Step 2:** Run `export PATH=~/.hermes/node/bin:$PATH && bash scripts/check.sh`. Expected: all pass.
- [ ] **Step 3:** On SIT (launch config `nexushub-sit-product-1`):
  1. On Ashbound, link the "Code Review Panel (copy)" recipe and see it in the Recipes box.
  2. Try to link it on CineForge and see the refusal.
  3. Set Ashbound's toolbelt to Pick with nothing ticked.
  4. Open a project in Ashbound: its tick boxes show "blocked by Ashbound".
  5. In New chat inside that project, the Tools row offers no add-ons.
  6. Take screenshots.
- [ ] **Step 4:** Push `product-1` and open the PR, with the body ending "🤖 Generated with [Claude Code](https://claude.com/claude-code)". Merge and deploy happen only on the owner's word.

---

## Self-review

- **Spec coverage:**
  - §2.2: belongs to a product → Task 1; Recipes box with New and Link → Task 3; offered first in its projects → Task 4.
  - §2.3: the limit (product tick boxes) → Tasks 1 and 3; projects only narrow it → Tasks 2 and 3; New chat follows it → Task 4.
  - "Recipes answering calls get Auto only": no recipe answers calls before step 2. The rule is stated on the page, and step 2 enforces it.
- **Deferred on purpose:** the data-backed product list (step 10), recipes answering use cases (step 2), and the "answers <use case>" column (step 2).
- **Types:** `ProductSettings` (server) has the same fields as `HandLimit` plus `recipes`. `ToolbeltTicks`' `limit` is `{ name, toolbelt, toolbeltItems }`.
