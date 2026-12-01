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
  assert.deepEqual(a.settings, { recipes: [], toolbelt: 'all', toolbeltItems: [], answers: {} });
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
  assert.deepEqual((await product('ashbound')).settings, { recipes: [], toolbelt: 'pick', toolbeltItems: ['ad-abcdef12'], answers: {} });
  assert.equal((await call(srv.base, 'PUT', `${P}/ashbound/toolbelt`, { toolbelt: 'some' })).status, 400);
  assert.equal((await call(srv.base, 'PUT', `${P}/ashbound/toolbelt`, { toolbelt: 'all', toolbeltItems: ['../x'] })).status, 400);
  assert.equal((await call(srv.base, 'PUT', `${P}/greyspace/toolbelt`, { toolbelt: 'all', toolbeltItems: [] })).status, 409, 'Greyspace is paused');
  assert.equal((await call(srv.base, 'PUT', `${P}/nope/toolbelt`, { toolbelt: 'all' })).status, 404);
});
