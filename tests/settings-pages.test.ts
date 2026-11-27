import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';
import { contrast, mapColour, readability, THEMES, TOOL_COLOURS } from '../shared/theme.ts';

// Phase 11 (ST-1 A, ST-3 C, ST-4 A, VS-1, owner 26 Nov): Terms cards from docs/TERMS-NOTES.md; made themes plus a
// Customise… editor with a readability check (tool colours never change with the theme); Your defaults in one place.
test('themes: tool colours never change; every made theme is readable; light themes are light', () => {
  for (const [id, t] of Object.entries(THEMES)) {
    for (const c of TOOL_COLOURS) assert.equal(mapColour(c, t.spec), c, `${id} keeps ${c}`);
    assert.ok(readability(t.spec).ok, `${id} readable (${readability(t.spec).ratio.toFixed(1)})`);
  }
  assert.equal(mapColour('#03050a', THEMES.holo.spec), '#03050a', 'Holo is the design as approved');
  const bg = mapColour('#03050a', THEMES.daylight.spec), text = mapColour('#dffcff', THEMES.daylight.spec);
  assert.ok(contrast(bg, '#000000') > contrast(bg, '#ffffff'), `Daylight background is light (${bg})`);
  assert.ok(contrast(text, '#ffffff') > 4.5, `Daylight text is dark (${text})`);
  assert.equal(mapColour('rgba(0,255,240,.08)', THEMES.holo.spec), 'rgba(0,255,240,0.08)', 'see-through colours keep their alpha');
  assert.equal(readability({ base: 'daylight', contrast: 0.3 }).ok, false, 'washed out = refused');
});

const srv = testServer(3924);
before(() => srv.start());
after(() => srv.stop());

test('Terms: one dated card per tool, from docs/TERMS-NOTES.md', async () => {
  const cards = (await call(srv.base, 'GET', '/api/v1/settings/terms')).body.cards;
  assert.ok(cards.length >= 6);
  const qwen = cards.find((c: any) => /Qwen Code/.test(c.tool));
  assert.match(qwen.what, /owner presses Enter/);
  assert.match(qwen.basis, /interactive use only/);
  assert.equal(qwen.checked, '15 Nov 2026');
  assert.ok(cards.every((c: any) => typeof c.open === 'boolean'));
});

test('Appearance: pick a made theme, save a custom one; a hard-to-read one is refused', async () => {
  const first = (await call(srv.base, 'GET', '/api/v1/theme')).body;
  assert.equal(first.theme.base, 'holo');
  assert.deepEqual(Object.keys(first.made), ['holo', 'studio', 'daylight', 'paper']);
  assert.equal((await call(srv.base, 'PUT', '/api/v1/theme', { theme: { base: 'daylight' } })).status, 200);
  assert.equal((await call(srv.base, 'GET', '/api/v1/theme')).body.theme.base, 'daylight');
  const bad = await call(srv.base, 'PUT', '/api/v1/theme', { theme: { base: 'paper', contrast: 0.3, name: 'Faint' }, save: true });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /hard to read/);
  const ok = await call(srv.base, 'PUT', '/api/v1/theme', { theme: { base: 'studio', hue: 40, name: 'Warm studio' }, save: true });
  assert.equal(ok.status, 200);
  const now = (await call(srv.base, 'GET', '/api/v1/theme')).body;
  assert.deepEqual(now.custom.map((t: any) => t.name), ['Warm studio']);
  assert.equal(now.theme.name, 'Warm studio');
  assert.equal((await call(srv.base, 'PUT', '/api/v1/theme', { theme: { base: 'neon' } })).status, 400);
});

test('Your defaults: a standing rule cannot be changed from the page (server refuses)', async () => {
  const r = await call(srv.base, 'PUT', '/api/v1/defaults', { rules: [] });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /telling Claude in a session/);
});
