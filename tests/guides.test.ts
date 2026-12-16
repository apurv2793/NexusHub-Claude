import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, openAiStub, testServer, type Stub } from './helpers.ts';
import { GUIDE_LIST, guideFor } from '../shared/guides/index.ts';
import { findSteps, nudgeFor } from '../shared/helper.ts';

// Phase 12 (FG-2, helper B + D + F, owner 26 Nov): the guides are rewritten for the new flows and stay the journey
// tests; "✦ Show me" walks the same steps (points, never clicks); Synapse threads link related parts of a page; the
// ambient nudge is for stopping items only; ⌘/ is answered by a local model, with the guide steps it used as sources.

// Everything a data-guide can be named from in the page code: literal attributes, the static start of a template
// (`s-${i}` → "s-"), and any other quoted name (nav items and helpers pass names as plain strings).
const WEB = path.join(import.meta.dirname, '..', 'web', 'src');
const code = (dir: string): string => fs.readdirSync(dir, { withFileTypes: true })
  .map((e) => (e.isDirectory() ? code(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? fs.readFileSync(path.join(dir, e.name), 'utf8') : '')).join('\n');
const SRC = code(WEB);
const prefixes = [...SRC.matchAll(/data-guide=\{[^}`]*`([^`$]*)\$\{/g)].map((m) => m[1]).filter(Boolean);
const named = (t: string) => SRC.includes(`data-guide="${t}"`) || SRC.includes(`'${t}'`) || SRC.includes(`"${t}"`) || prefixes.some((p) => t.startsWith(p) && t.length > p.length);

test('journey (offline): every guide step and thread points at a control that exists in the page code', () => {
  const bad: string[] = [];
  for (const g of GUIDE_LIST) {
    for (const [i, s] of g.steps.entries()) {
      if (!named(s.target)) bad.push(`${g.page} step ${i + 1} "${s.title}": no data-guide "${s.target}"`);
      if (s.area < 0 || s.area >= g.areas.length) bad.push(`${g.page} step ${i + 1}: area ${s.area} out of range`);
      if (!s.youDo.trim() || !s.youSee.trim() || !s.test.trim()) bad.push(`${g.page} step ${i + 1}: empty text`);
      if (s.act && !['click', 'look'].includes(s.act)) bad.push(`${g.page} step ${i + 1}: act ${s.act}`);
      if (s.path && guideFor(s.path)?.page !== g.page) bad.push(`${g.page} step ${i + 1}: path ${s.path} is another page`);
    }
    for (const t of g.threads) for (const x of [t.from, t.to]) if (!named(x)) bad.push(`${g.page} thread "${t.say}": no data-guide "${x}"`);
    assert.ok(g.threads.length >= 2, `${g.page} has Synapse threads`);
  }
  assert.deepEqual(bad, []);
  const total = GUIDE_LIST.reduce((n, g) => n + g.steps.length, 0);
  assert.ok(total >= 122, `the 122 steps are rewritten, not dropped (${total})`);
});

test('journey (offline): a journey click only opens, closes or moves — never runs, sends, deletes or saves', () => {
  const risky = /\b(start|send|delete|remove|save|promote|run|stop|approve|keep|archive|pause|resume|reset|load|unload|download|publish|confirm)\b/i;
  for (const g of GUIDE_LIST) for (const s of g.steps) if (s.act === 'click') assert.doesNotMatch(s.title, risky, `${g.page} "${s.title}" is clicked by the journey test`);
});

test('every page in the rail has a guide; the guide follows its sub-pages', () => {
  for (const p of ['/', '/chats', '/products', '/toolbelt', '/models', '/machines', '/recipes', '/settings']) assert.ok(guideFor(p), p);
  assert.equal(guideFor('/chats/new')?.page, 'workspace');
  assert.equal(guideFor('/chatsx'), null);
});

test('⌘/ sources: the guide steps that match the question, the page you are on first', () => {
  const hits = findSteps('How do I change the theme colours?', GUIDE_LIST, 'settings');
  assert.ok(hits.length > 0 && hits.length <= 4);
  assert.equal(hits[0].page, 'settings');
  assert.match(`${hits[0].title} ${hits[0].youDo}`, /theme/i);
  assert.match(hits[0].link, /\?guide=1&step=\d+$/);
  assert.deepEqual(findSteps('zzzz qqqq', GUIDE_LIST, 'home'), [], 'nothing matches: no sources, nothing invented');
});

test('ambient nudge: stopping items only, oldest first, one at a time, not after dismiss', () => {
  const it = (key: string, stops: boolean, at: string | null) => ({ key, stops, at });
  const xs = [it('a', false, '2026-11-27T01:00:00Z'), it('b', true, '2026-11-27T03:00:00Z'), it('c', true, '2026-11-27T02:00:00Z')];
  assert.equal(nudgeFor(xs, [])?.key, 'c');
  assert.equal(nudgeFor(xs, ['c'])?.key, 'b');
  assert.equal(nudgeFor(xs, ['b', 'c']), null, 'a "when you have time" item never nudges');
});

// ---- ⌘/ ask on the server: a stub local model, no real AI
const srv = testServer(3925);
let stub: Stub, seen = '';
before(async () => {
  stub = await openAiStub({ ps: [{ name: 'stub-model', size_vram: 1e9 }], reply: (b) => { seen = b; return b.includes('BREAK') ? '' : 'Open Settings › Appearance and pick a theme card (step 1).'; } });
  await srv.start({ LOCAL_BRAIN_PROVIDER: 'ollama-macbook', LOCAL_BRAIN_MODEL: 'stub-model' });
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: stub.origin })).status, 200);
});
after(async () => { await srv.stop(); stub.close(); });

test('⌘/ ask: a local model answers from the guide steps, and says which ones', async () => {
  const r = await call(srv.base, 'POST', '/api/v1/helper/ask', { q: 'How do I change the theme?', page: 'settings' });
  assert.equal(r.status, 200, r.text);
  assert.match(r.body.answer, /Appearance/);
  assert.match(r.body.model, /stub-model/);
  assert.equal(r.body.local, true);
  assert.ok(r.body.sources.length > 0 && r.body.sources[0].page === 'settings');
  assert.ok(seen.includes(r.body.sources[0].title), 'the model saw the steps it cites');
  assert.match(seen, /only from the guide steps/i);
  const none = await call(srv.base, 'POST', '/api/v1/helper/ask', { q: 'zzzz qqqq', page: 'home' });
  assert.equal(none.body.answer, null, 'no matching step: no model call, nothing invented');
  assert.match(none.body.note, /guides don't cover/);
  assert.equal((await call(srv.base, 'POST', '/api/v1/helper/ask', { q: '' })).status, 400);
  assert.equal((await call(srv.base, 'POST', '/api/v1/helper/ask', { q: 'x'.repeat(501) })).status, 400);
});

// Walkthrough 16 Dec: the Chats guide still said "Workspace" after the rail was renamed. A page's guide is named
// like its rail button, so a rename can't leave the guide behind.
test('every guide is named like its page in the side rail', async () => {
  const { NAV } = await import('../web/src/studio2/nav.ts');
  const off = GUIDE_LIST.flatMap((g) => { const n = NAV.find((x) => x.to === g.path); return n && n.label !== g.label ? [`${g.path}: guide "${g.label}", rail "${n.label}"`] : []; });
  assert.deepEqual(off, []);
  // …and the Chats start screen (no top bar) carries its own ? Guide button.
  assert.match(fs.readFileSync(path.join(WEB, 'studio2', 'pages', 'ws', 'Start.tsx'), 'utf8'), /g\.open\('guide'\)/);
});
