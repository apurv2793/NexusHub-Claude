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

test('W7: Studio is the app at /, the old Control Room at /legacy, old /studio links redirect', () => {
  const main = read('web/src/main.tsx');
  assert.match(main, /path="\/legacy\/\*" element={<LegacyApp \/>}/);
  assert.match(main, /path="\/studio\/\*" element={<OldStudioLink \/>}/);
  // Studio v2 at /, v1 kept at /classic under its own basename until UAT signs v2 off (owner, 19 Nov).
  assert.match(main, /path="\*" element={V1 \? <StudioApp \/> : <StudioV2App \/>}/);
  assert.match(main, /basename={V1 \? '\/classic' : undefined}/);
  assert.match(main, /lazy\(\(\) => import\('\.\/studio2\/StudioV2App\.tsx'\)\)/);
  // D2: both apps are separate downloads, and the page has a light loading screen and the right title from the start.
  assert.match(main, /lazy\(\(\) => import\('\.\/studio\/StudioApp\.tsx'\)\)/);
  assert.match(main, /lazy\(\(\) => import\('\.\/LegacyApp\.tsx'\)\)/);
  const html = read('web/index.html');
  assert.match(html, /<html lang="en" class="studio">/);
  assert.match(html, /<title>NexusHub · Today<\/title>/);
  assert.match(html, /class="nx-boot"/);
  // Walkthrough 7 Dec: Studio v2 names each page in the browser tab (it said "NexusHub · Today" everywhere), the rail
  // calls the chats page Chats, and the chat list no longer waits for the machine checks (it showed "no chats yet").
  assert.match(read('web/src/studio2/StudioV2App.tsx'), /document\.title = n \? `\$\{n\.label\} · NexusHub`/);
  assert.match(read('web/src/studio2/nav.ts'), /to: '\/chats', [^\n]*label: 'Chats'/);
  const wsPage = read('web/src/studio2/pages/Workspace.tsx');
  assert.match(wsPage, /const listed = ws\.list\(\)\.then/);
  assert.doesNotMatch(wsPage, /allSettled\(\[ws\.list\(\)/);
  assert.match(wsPage, /'loading your chats…'/);
  // No Studio link still points at the old /studio address.
  const studioDir = 'web/src/studio';
  const files = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : [path.join(d, e.name)]));
  const stale = files(studioDir).filter((f) => /(to=|navigate\()\{?["'`]\/studio/.test(read(f)));
  assert.deepEqual(stale, []);
});

test('UI kit: no Tailwind v4-only syntax (this project builds with Tailwind v3)', () => {
  // The shadcn components were generated for v4; v3 silently ignores these
  // classes, which broke the sidebar layout until they were converted.
  const dir = 'web/src/components/ui';
  const hits = fs.readdirSync(dir).flatMap((f) => {
    const src = read(path.join(dir, f));
    return [/[a-z]-\(--[a-z0-9-]+\)/, /--spacing\(/, /\bin-data-\[/, /\boutline-hidden\b/]
      .filter((re) => re.test(src))
      .map((re) => `${f}: ${re}`);
  });
  assert.deepEqual(hits, []);
});

test('Run views catch up when the live stream connects (fast runs never stick on "running")', () => {
  // The server sends initial_state on connect; without listening to it, a
  // debate that ends before the stream opens stays "running" until the slow poll.
  for (const f of ['web/src/studio/pages/RunDetail.tsx', 'web/src/views/Run.tsx']) {
    assert.match(read(f), /'initial_state'/, f);
  }
});

test('Studio explains why a debate failed', () => {
  assert.match(read('web/src/studio/pages/RunDetail.tsx'), /wf\.status === 'failed' && <WhyItStopped/);
});

test('Studio: Models page is routed', () => {
  assert.match(read('web/src/studio/StudioApp.tsx'), /path="models" element={<Models \/>}/);
});

test('Studio: Services page is routed and in the menu', () => {
  const app = read('web/src/studio/StudioApp.tsx');
  assert.match(app, /path="services" element={<Services \/>}/);
  assert.match(app, /to: '\/services'/);
});

test('N12 cap: debate turns leave room for reasoning models (Ornith needed up to 7,740 tokens)', async () => {
  const { OLLAMA_TURN_MAX_TOKENS } = await import('../server/engine/executor.ts');
  assert.ok(OLLAMA_TURN_MAX_TOKENS >= 2 * 7740, `cap ${OLLAMA_TURN_MAX_TOKENS} would cut Ornith's reasoning off before it answers`);
});
