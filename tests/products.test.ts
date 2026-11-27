import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';

// Studio v2 › Products (spec: Product template FINAL): each product's PT2 grid is saved for that product only; core
// modules can be moved, not removed; old versions are kept for undo; YUGA is never a product.
const srv = testServer(3973);
before(() => srv.start());
after(() => srv.stop());

const CORE = [
  { m: 'over', x: 0, y: 0, w: 8, h: 1 }, { m: 'hist', x: 8, y: 0, w: 4, h: 1 },
  { m: 'uses', x: 0, y: 1, w: 6, h: 2 }, { m: 'health', x: 6, y: 1, w: 6, h: 2 },
  { m: 'proj', x: 0, y: 3, w: 6, h: 2 }, { m: 'rules', x: 6, y: 3, w: 6, h: 2 },
];

test('products: a saved layout changes only that product, and undo brings the old one back', async () => {
  const first = await call(srv.base, 'GET', '/api/v1/products/layouts');
  assert.deepEqual(Object.keys(first.body.layouts), ['manifold', 'ashbound', 'greyspace', 'cineforge', 'sideshow']);
  assert.equal(first.body.layouts.greyspace.tiles, null, 'starting layout until the owner saves one');
  const save = await call(srv.base, 'PUT', '/api/v1/products/greyspace/layout', { tiles: [...CORE, { m: 'keys', x: 0, y: 5, w: 3, h: 2 }] });
  assert.equal(save.status, 200);
  assert.equal(save.body.tiles.length, 7);
  const again = await call(srv.base, 'PUT', '/api/v1/products/greyspace/layout', { tiles: CORE });
  assert.equal(again.body.versions.length, 2);
  const now = (await call(srv.base, 'GET', '/api/v1/products/layouts')).body.layouts;
  assert.equal(now.greyspace.tiles.length, 6);
  assert.equal(now.manifold.tiles, null, 'other products are untouched');
  const undo = await call(srv.base, 'POST', '/api/v1/products/greyspace/layout/undo');
  assert.equal(undo.body.tiles.length, 7, 'back to the version with the keys module');
  await call(srv.base, 'POST', '/api/v1/products/greyspace/layout/undo');
  assert.equal((await call(srv.base, 'POST', '/api/v1/products/greyspace/layout/undo')).status, 409, 'nothing left to undo');
});

test('products: core modules stay, tiles fit the grid and never overlap, YUGA is not a product', async () => {
  const put = (p: string, tiles: unknown) => call(srv.base, 'PUT', `/api/v1/products/${p}/layout`, { tiles });
  assert.equal((await put('manifold', CORE.filter((t) => t.m !== 'hist'))).status, 400);
  assert.equal((await put('manifold', [...CORE, { m: 'keys', x: 0, y: 0, w: 2, h: 1 }])).status, 400, 'overlap');
  assert.equal((await put('manifold', [...CORE, { m: 'keys', x: 10, y: 5, w: 3, h: 1 }])).status, 400, 'off the grid');
  assert.equal((await put('manifold', [...CORE, { m: 'stocks', x: 0, y: 5, w: 1, h: 1 }])).status, 400, 'unknown module');
  assert.equal((await put('yuga', CORE)).status, 404);
});
