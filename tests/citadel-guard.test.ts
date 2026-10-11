import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

// Plan §3 guard (a): every API call the Citadel makes must exist on the server. Reads the Citadel's
// source for '/…' API paths and the server's route table, then matches them (":param" = any segment).

const walk = (dir: string, ext: RegExp): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name), ext) : ext.test(e.name) ? [path.join(dir, e.name)] : [],
  );

function serverRoutes(): Array<{ method: string; re: RegExp; raw: string }> {
  const out: Array<{ method: string; re: RegExp; raw: string }> = [];
  for (const f of walk('server', /\.ts$/)) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/app\.(get|post|put|delete|patch)\(\s*'(\/api\/v1[^']*)'/g)) {
      const pattern = m[2].replace(/^\/api\/v1/, '').replace(/:[A-Za-z]+/g, '[^/]+');
      out.push({ method: m[1].toUpperCase(), re: new RegExp('^' + pattern + '$'), raw: m[2] });
    }
  }
  return out;
}

/** API paths the Citadel source uses: string literals and template literals starting with a known prefix. */
function citadelPaths(): string[] {
  const prefixes = /^\/(system|providers|workflows|templates|orchestrator|tailscale|fleet|published-apis|services|auth|advisor|exams|model-register|model-platform|catalog|training|calendar|deployments)\b/;
  const found = new Set<string>();
  for (const f of walk(path.join('web', 'src', 'citadel'), /\.(ts|tsx|js)$/)) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/['`](\/[a-z][a-z0-9/_${}.\-()?=&:]*)['`]/gi)) {
      const p = m[1].split('?')[0].replace(/\$\{[^}]*\}/g, 'X').replace(/\/$/, '');
      if (prefixes.test(p) && !p.includes('/citadel/')) found.add(p);
    }
  }
  return [...found].sort();
}

test('citadel: every API path it calls exists on the server', () => {
  const routes = serverRoutes();
  const paths = citadelPaths();
  assert.ok(paths.length >= 15, `expected the Citadel to use many endpoints, found ${paths.length}`);
  const missing = paths.filter((p) => !routes.some((r) => r.re.test(p)));
  assert.deepEqual(missing, [], `Citadel calls endpoints the server does not have: ${missing.join(', ')}`);
});

test('citadel: no CDN at run time (models are vendored; fonts only from Google Fonts)', () => {
  const offenders = walk(path.join('web', 'src', 'citadel'), /\.(ts|tsx|js|css)$/)
    .filter((f) => /esm\.sh|cdn\.jsdelivr|unpkg\.com/.test(fs.readFileSync(f, 'utf8')));
  assert.deepEqual(offenders, []);
});

test('citadel: Studio and the Control Room stay mounted (fallback, owner decision D6)', () => {
  const main = fs.readFileSync(path.join('web', 'src', 'main.tsx'), 'utf8');
  assert.match(main, /path="\/studio\/\*"/);
  assert.match(main, /path="\/citadel\/\*"/);
  assert.match(main, /path="\*" element={<App \/>}/);
});
