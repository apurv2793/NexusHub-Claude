import type { Guide } from '../types';

// Draft guide for Products (spec: Product template FINAL), built from the page's real controls; owner to review.
export const productsGuide: Guide = {
  page: 'products',
  areas: ['Products', 'Modules', 'Service keys', 'Template', 'New product'],
  steps: [
    { area: 0, title: 'Open Products', youDo: 'Click **▣** in the side rail.', youSee: 'The products on the left; the first product\'s control room as a Mondrian of modules.', target: 'r-products', test: 'Only Manifold, Greyspace, CineForge and SIDESHOW are listed; YUGA never appears.' },
    { area: 0, title: 'Pick a product', youDo: 'Click **Greyspace** in the list.', youSee: 'Greyspace\'s own template: its use cases, rules, exams, recipes, code and health.', target: 'p-greyspace', test: 'Each product shows its own layout; "—" where nothing is measured.' },
    { area: 1, title: 'Grow a module', youDo: 'Click **Use cases served**.', youSee: 'It grows on the left; the other modules shrink to a column on the right (✕ shrink puts them back).', target: 'md-uses', test: 'Every use case shows its main model, fallback and stage, matching Models › Use-case map.' },
    { area: 2, title: 'Another product', youDo: 'Click **SIDESHOW** in the list.', youSee: 'SIDESHOW leads with its use cases and its service keys.', target: 'p-sideshow', test: 'The layout changes with the product; nothing from Greyspace carries over.' },
    { area: 2, title: 'Service keys', youDo: 'Click **Service keys**.', youSee: 'Who has a key and when it was made and last used. Keys themselves are never shown.', target: 'md-keys', test: 'Only callers and dates are listed; no key text anywhere.' },
    { area: 2, title: 'Mint a key', youDo: 'Click **＋ Mint a key…**.', youSee: 'A panel: which service, who uses it. The key is shown once after minting, then only its hash is kept.', target: 'mint', test: 'Mint stays off until you say who uses it; the key is never shown again after you close the panel.' },
    { area: 3, title: 'Edit the template', youDo: 'Click **✎ Edit template**.', youSee: 'The 12-column grid: modules on the left to drag in, the product\'s AIs and rules on the right.', target: 'edit', test: 'Core modules say "core" and cannot be removed.' },
    { area: 3, title: 'Remove a module', youDo: 'Click **✕** on **Recipes**.', youSee: 'Recipes leaves the grid and its space is free. Core modules have no ✕.', target: 'x-rec', test: 'Only optional modules can be removed; nothing is saved yet.' },
    { area: 3, title: 'Add a module', youDo: 'Click **exams & scores** in the module list (or drag it onto the grid).', youSee: 'It lands in the free space; drag it to move it, drag its corner ⤡ to resize.', target: 'pal-exams', test: 'Modules snap to the grid; an overlap shows red and cannot be saved.' },
    { area: 3, title: 'Save the template', youDo: 'Click **Save template ▸**.', youSee: '"Template saved · only SIDESHOW changed". History lists the new version.', target: 'save', test: 'Other products are unchanged; the old version is kept.' },
    { area: 3, title: 'Undo', youDo: 'Click **↶ Undo last save**.', youSee: 'SIDESHOW is back on its previous template, with Recipes where it was.', target: 'undo', test: 'The undone version is kept aside, never erased; other products are unchanged.' },
    { area: 4, title: 'Make a product', youDo: 'Click **＋** next to PRODUCTS.', youSee: 'The five linked steps: name, use cases, template, toolbelt and rules, keys.', target: 'p-new', test: 'Says "not built yet" until making a product is built.' },
  ],
};
