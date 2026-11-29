import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkRecipe, type RecipeAi, type RecipeBody } from '../shared/recipes.ts';
import { allowedFor, type AddOn, type AddonState } from '../shared/toolbelt.ts';

// Toolbelt step 4 (design §7.2, §7.3, owner 29 Nov): projects allow or block add-ons; recipe stages pick theirs from
// the Library; the recipe check refuses unknown, red and wrongly placed ones.
type A = Pick<AddOn, 'id' | 'state' | 'kind' | 'launch' | 'health' | 'permission'>;
const ad = (id: string, permission: 'ask' | 'auto' | 'off', light: 'green' | 'red' | 'grey' = 'green'): A => ({
  id, state: 'library', kind: 'connector', launch: { command: 'npx', args: ['x'] }, health: { light, why: null, at: null, actions: null }, permission,
});
const LIB = [ad('ad-github00', 'auto'), ad('ad-brave000', 'auto'), ad('ad-asked000', 'ask'), ad('ad-red00000', 'auto', 'red'), ad('ad-off00000', 'off')];
const chat = (x: Record<string, unknown> = {}) => ({ slots: [{ seat: 's1' }], ...x });

test('no project: Auto and given Ask me, healthy only, never Off', () => {
  assert.deepEqual(allowedFor(LIB, chat(), null, 's1'), ['ad-github00', 'ad-brave000']);
  assert.deepEqual(allowedFor(LIB, chat({ addons: ['ad-asked000', 'ad-off00000'] }), null, 's1'), ['ad-github00', 'ad-brave000', 'ad-asked000']);
});

test('projects: "Everything on" minus its exceptions; "Pick" only the ticked; "Stays inside" none', () => {
  assert.deepEqual(allowedFor(LIB, chat(), { toolbelt: 'all', toolbeltItems: ['ad-brave000'] }, 's1'), ['ad-github00']);
  assert.deepEqual(allowedFor(LIB, chat({ addons: ['ad-asked000'] }), { toolbelt: 'pick', toolbeltItems: ['ad-asked000'] }, 's1'), ['ad-asked000']);
  assert.deepEqual(allowedFor(LIB, chat(), { toolbelt: 'pick', toolbeltItems: ['ad-red00000'] }, 's1'), [], 'a picked red one is still never handed over');
  assert.deepEqual(allowedFor(LIB, chat(), { toolbelt: 'all', staysInside: true }, 's1'), []);
});

test('recipe chats: a seat gets only what its own stage picked', () => {
  const recipe = { body: { stages: [{ id: 'st1', tools: ['ad-github00', 'read files'] }, { id: 'st2', tools: [] }] } };
  const c = chat({ recipe, slots: [{ seat: 's1', stage: 'st1' }, { seat: 's2', stage: 'st2' }] });
  assert.deepEqual(allowedFor(LIB, c, null, 's1'), ['ad-github00']);
  assert.deepEqual(allowedFor(LIB, c, null, 's2'), []);
  assert.deepEqual(allowedFor(LIB, c, null, 'judge'), [], 'a seat with no stage gets nothing');
});

// ---- the recipe check
const AIS: RecipeAi[] = [
  { key: 'cloud:claude', label: '☁ Claude', kind: 'subscription', status: 'live', fp: 'claude' },
  { key: 'local:ollama-419c/qwen3.8:27b', label: 'Qwen3.8 27B', kind: 'local', status: 'live', fp: 'q' },
];
const STATE: AddonState[] = [{ id: 'ad-github00', name: 'GitHub', ready: true, why: null }, { id: 'ad-red00000', name: 'PDF reader', ready: false, why: 'key file missing' }];
const body = (tools: string[] | null, ai = 'cloud:claude'): RecipeBody => ({
  title: 'R', stages: [{ id: 's1', kind: 'ai', name: 'Review', ai, role: 'Reviewer', gets: 'q', handsOn: '', tools, timeLimitMin: 10, x: 0, y: 0 }], links: [], chatView: { turn: 'a', view: 'Stages', result: 'r', terminal: 'none' },
} as unknown as RecipeBody);
const fails = (b: RecipeBody) => checkRecipe(b, AIS, STATE).filter((l) => l.s === 'n').map((l) => l.t).join(' | ');

test('recipe check: Library add-ons and the built-in tools pass', () => {
  assert.equal(fails(body(['ad-github00', 'read files', 'search'])), '');
  assert.equal(fails(body([])), '', '"No tools needed" passes');
});

test('recipe check: an unknown name, a red add-on, or an add-on on a local stage fails', () => {
  assert.match(fails(body(['git hub thing'])), /isn't in your Toolbelt Library \("git hub thing"\)/);
  assert.match(fails(body(['ad-red00000'])), /PDF reader, which can't be used now \(key file missing\)/);
  assert.match(fails(body(['ad-github00'], 'local:ollama-419c/qwen3.8:27b')), /only Claude takes add-ons/);
  assert.equal(fails(body(['read files'], 'local:ollama-419c/qwen3.8:27b')), '', 'built-in tools are fine for local stages');
  assert.equal(checkRecipe(body(['git hub thing']), AIS).filter((l) => l.s === 'n').length, 0, 'without the Library nothing is checked (old callers)');
});

test('product limit: its projects can only narrow it, never add', () => {
  const productLimit = { toolbelt: 'pick' as const, toolbeltItems: ['ad-github00'] };
  assert.deepEqual(allowedFor(LIB, chat(), { toolbelt: 'all', productLimit }, 's1'), ['ad-github00'], '"Everything on" in the project still stops at the product');
  assert.deepEqual(allowedFor(LIB, chat(), { toolbelt: 'pick', toolbeltItems: ['ad-brave000'], productLimit }, 's1'), [], 'a project cannot pick what the product blocks');
  assert.deepEqual(allowedFor(LIB, chat(), { toolbelt: 'all', productLimit: { toolbelt: 'all', toolbeltItems: ['ad-brave000'] } }, 's1'), ['ad-github00'], 'product exceptions apply');
});
