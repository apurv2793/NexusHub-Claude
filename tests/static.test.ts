import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

// Source-level guards: cheap checks that a fixed problem does not creep back.

const read = (p: string) => fs.readFileSync(p, 'utf8');
const serverFiles = (dir = 'server'): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? serverFiles(path.join(dir, e.name)) : e.name.endsWith('.ts') ? [path.join(dir, e.name)] : [],
  );

test('C2: no invented numbers — Math.random is not used anywhere in server code', () => {
  const hits = serverFiles().flatMap((f) =>
    read(f).split('\n').filter((l) => l.includes('Math.random(') && !l.trim().startsWith('*') && !l.trim().startsWith('//')).map((l) => `${f}: ${l.trim()}`),
  );
  assert.deepEqual(hits, []);
});

test('S3: no gateway key literals in server code', () => {
  const hits = serverFiles().filter((f) => f !== path.join('server', 'index.ts') && /nx_live_[A-Za-z0-9]{12,}/.test(read(f)));
  assert.deepEqual(hits, []); // index.ts holds the revocation list of the two leaked keys
});

test('O1: the dead root server.ts monolith is gone', () => {
  assert.equal(fs.existsSync('server.ts'), false);
});

test('O7: server code does not import from the legacy UI folder', () => {
  const hits = serverFiles().filter((f) => /from '[^']*\/src\//.test(read(f)));
  assert.deepEqual(hits, []);
});

test('C6: Build view reads the stats field the server actually writes', () => {
  assert.ok(!/stats\??\.avgConsensus\b(?!Score)/.test(read('web/src/views/Build.tsx')));
});

test('C3: Run view subscribes to named SSE events', () => {
  const src = read('web/src/views/Run.tsx');
  assert.ok(src.includes("addEventListener(type"));
  assert.ok(!src.includes('es.onmessage'));
});

test('O2: production serves the Control Room build', () => {
  assert.match(read('server/index.ts'), /path\.resolve\(ROOT_DIR, 'web', 'dist'\)/);
  assert.match(JSON.parse(read('package.json')).scripts.build, /--prefix web/);
});
