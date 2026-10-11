import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { report, SCREEN_ONLY } from '../scripts/citadel-coverage.ts';
import { BUILDINGS } from '../web/src/citadel/shared/buildings.ts';

// Functionality mapping check (owner 2026-10-11): nothing the older screens could do is lost in the Citadel.

function serverRoutes() {
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.ts') ? [path.join(d, e.name)] : []);
  return walk('server').flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(/app\.(get|post|put|delete|patch)\(\s*'(\/api\/v1[^']*)'/g)]
    .map((m) => ({ method: m[1].toUpperCase(), path: m[2].replace(/^\/api\/v1/, '') })));
}

test('coverage: every server call the older screens make has a home in a building', () => {
  const { rows, uncovered } = report();
  assert.ok(rows.length >= 50, `expected the older screens to use ~55 calls, found ${rows.length}`);
  assert.deepEqual(uncovered.map((r) => `${r.path} (${r.from})`), []);
});

test('coverage: every building endpoint exists on the server (method and path)', () => {
  const { missingOnServer } = report(serverRoutes());
  assert.deepEqual(missingOnServer.map(({ b, e }) => `${b.id}: ${e}`), []);
});

test('coverage: screen-only features point at real buildings', () => {
  for (const f of SCREEN_ONLY) assert.ok(BUILDINGS.some((b) => b.id === f.home), f.feature);
});

test('layout: every building has a neighbourhood, and buildings are at least 3 tiles apart', () => {
  const hd = (a: [number, number], b: [number, number]) => (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[0] + a[1] - b[0] - b[1])) / 2;
  const spots = BUILDINGS.flatMap((b) => b.hex.map((h) => ({ id: b.id, h })));
  for (const b of BUILDINGS) assert.ok(b.district, b.id);
  const close = spots.flatMap((a, i) => spots.slice(i + 1).filter((c) => c.id !== a.id && hd(a.h, c.h) < 3).map((c) => `${a.id}${JSON.stringify(a.h)}–${c.id}${JSON.stringify(c.h)}`));
  assert.deepEqual(close, []);
});
