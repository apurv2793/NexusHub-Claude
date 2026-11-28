import type { Guide } from './types.ts';

// Phase 12 (FG-2): rewritten for the Products page as it is now (pages/Products.tsx, phase 9 product list).
export const productsGuide: Guide = {
  page: 'products',
  label: 'Products',
  path: '/products',
  areas: ['Product list', 'Product status', 'Modules', 'Service keys', 'Template'],
  steps: [
    { area: 0, title: 'Open Products', youDo: 'Click **Products** in the side rail.', youSee: 'The list on the left: Manifold, Ashbound, Greyspace, CineForge and SIDESHOW. CineForge opens first, as a grid of modules.', target: 'r-products', test: 'Exactly these five products are listed; YUGA never appears.' },
    { area: 0, title: 'Pick Manifold', youDo: 'Click **Manifold** in the list.', youSee: 'Manifold\'s own control room opens, with its own layout of modules.', target: 'p-manifold', act: 'click', test: 'The heading at the top changes to Manifold.' },
    { area: 1, title: 'Manifold stays inside', youDo: 'Look at the green **🔒 Stays inside NexusHub** badge at the top. Hover it.', youSee: 'It says every Manifold project uses only local models, and this can\'t be turned off.', target: 'pr-locked', path: '/products/manifold', needs: 'the product list from the server', test: 'The badge shows on Manifold only; its projects carry a 🔒 in the Projects module.' },
    { area: 0, title: 'Pick Ashbound', youDo: 'Click **Ashbound** in the list.', youSee: 'Ashbound, the game product built on its own modular engine, opens with its modules.', target: 'p-ashbound', act: 'click', test: 'The heading changes to Ashbound; nothing from Manifold carries over.' },
    { area: 2, title: 'Grow the exams module', youDo: 'Click **EXAMS & SCORES**.', youSee: 'It grows on the left; the other modules shrink to a column on the right. It lists Ashbound\'s engine code exam with its latest score, or "not run".', target: 'md-exams', path: '/products/ashbound', act: 'click', test: 'Every score shows which model and when; "—" if the exam was never run.' },
    { area: 0, title: 'Pick Greyspace', youDo: 'Click **Greyspace** in the list.', youSee: 'Greyspace, the paused Unity game, opens. The grown module goes back to normal.', target: 'p-greyspace', act: 'click', test: 'The heading changes to Greyspace.' },
    { area: 1, title: 'Paused means read-only', youDo: 'Look at the yellow **⏸ Paused · read-only** badge. Hover it.', youSee: 'Its projects, runs and exams stay, but nothing new starts. The Projects module says no new projects can be made.', target: 'pr-paused', path: '/products/greyspace', needs: 'Greyspace paused', test: 'New work for Greyspace is refused elsewhere in NexusHub while the badge shows.' },
    { area: 1, title: 'Resume Greyspace', youDo: 'Click **▶ Resume…** to bring it back (or **⏸ Pause…** on a running product).', youSee: 'A question appears beside it with **✓ Confirm** and **Cancel**. Nothing changes until you confirm.', target: 'pr-resume', path: '/products/greyspace', needs: 'a product that can be paused', test: 'Cancel leaves it as it was; Confirm removes the paused badge.' },
    { area: 2, title: 'A stale exam', youDo: 'Look at **EXAMS & SCORES** on Greyspace.', youSee: 'The Unity exam keeps its old score, marked with a yellow **stale, not run** tag. Hover the line for the reason.', target: 'md-exams', path: '/products/greyspace', test: 'A stale exam is never shown as a fresh result.' },
    { area: 0, title: 'Pick SIDESHOW', youDo: 'Click **SIDESHOW** in the list.', youSee: 'SIDESHOW opens with its use cases and its service keys near the top.', target: 'p-sideshow', act: 'click', test: 'The layout is SIDESHOW\'s own.' },
    { area: 3, title: 'Grow service keys', youDo: 'Click **SERVICE KEYS**.', youSee: 'It grows: who has a key, when it was made and when it was last used. The keys themselves are never shown.', target: 'md-keys', path: '/products/sideshow', act: 'click', test: 'Only callers and dates are listed; no key text anywhere.' },
    { area: 3, title: 'Mint a key', youDo: 'Click **＋ Mint a key…**.', youSee: 'A panel asks which service and who uses it. **Mint key** stays off until you say who uses it. The key is shown once, then only a scrambled copy is kept.', target: 'mint', path: '/products/sideshow', act: 'click', test: 'After closing the panel the key can never be seen again.' },
    { area: 4, title: 'Edit the template', youDo: 'Click **✎ Edit template** at the top right.', youSee: 'The grid editor: modules to add on the left, the grid in the middle, this product\'s AIs and rules on the right.', target: 'edit', path: '/products/sideshow', act: 'click', test: 'Core modules say "core" and have no ✕.' },
    { area: 4, title: 'Take out a module', youDo: 'Click **✕** on **RECIPES** (or drag **exams & scores** from the left onto the grid).', youSee: 'Recipes leaves the grid and its space is free. Drag a module to move it, or its corner to resize it.', target: 'x-rec', path: '/products/sideshow', test: 'Only optional modules can be taken out; overlapping modules turn red.' },
    { area: 4, title: 'Save the template', youDo: 'Click **Save template ▸** when the layout is right.', youSee: 'A note says the template was saved, only for SIDESHOW. **↶ Undo last save** then puts the old one back.', target: 'save', path: '/products/sideshow', test: 'Saving is refused while modules overlap; other products are unchanged.' },
    { area: 0, title: 'Make a product', youDo: 'Click **＋** next to PRODUCTS.', youSee: 'The five steps of making a product: name, use cases, template, toolbelt and rules, keys.', target: 'p-new', act: 'click', test: 'It says "not built yet"; nothing is made.' },
  ],
  threads: [
    { from: 'p-manifold', to: 'pr-locked', say: 'Manifold is locked: its work always stays on your own machines.' },
    { from: 'pr-paused', to: 'pr-resume', say: 'A paused product only comes back when you Resume and confirm.' },
    { from: 'md-keys', to: 'mint', say: 'Keys are listed here, but only you can mint a new one.' },
    { from: 'edit', to: 'save', say: 'Template changes count only after Save, and Undo can take them back.' },
  ],
};
