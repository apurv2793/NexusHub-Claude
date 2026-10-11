/**
 * Functionality mapping check (owner, 2026-10-11): every feature of the older screens (Studio, the Control
 * Room, the archived prototype) must have a home in a Citadel building.
 *
 *  - Server features: every /api/v1 path the older screens call must appear in some building's `endpoints`
 *    (web/src/citadel/shared/buildings.ts), and every building endpoint must exist on the server.
 *  - Screen-only features (no server call: export, charts, snippets, theme…) are listed below with their home.
 *
 *   npx tsx scripts/citadel-coverage.ts > docs/CITADEL-COVERAGE.md     (tests/citadel-coverage.test.ts enforces it)
 */
import fs from 'fs';
import path from 'path';
import { BUILDINGS, DISTRICTS } from '../web/src/citadel/shared/buildings.ts';

const walk = (dir: string, ext: RegExp): string[] =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(path.join(dir, e.name), ext) : ext.test(e.name) ? [path.join(dir, e.name)] : [])
    : [];

const norm = (p: string) => p.replace(/\$\{[^}]*\}/g, ':x').replace(/\/$/, '');
const API = /(workflows|providers|published-apis|templates|orchestrator|system|tailscale|advisor|auth|catalog|exams|fleet|services|model-register|model-platform|training|calendar|deployments)/;

/** Paths an old screen calls, with where it was seen. */
export function oldScreenCalls(): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  const add = (p: string, from: string) => { if (!found.has(p)) found.set(p, new Set()); found.get(p)!.add(from); };
  const sources: Array<[string, string[]]> = [
    ['Studio / Control Room', [path.join('web', 'src', 'lib', 'api.ts'), ...walk(path.join('web', 'src', 'studio'), /\.tsx?$/), ...walk(path.join('web', 'src', 'views'), /\.tsx?$/)]],
    ['Old prototype', walk(path.join('archive', 'legacy-prototype', 'src'), /\.tsx?$/)],
  ];
  for (const [from, files] of sources) {
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      for (const m of src.matchAll(/['`](?:\/api\/v1|\$\{[A-Za-z_.]+\})?(\/[a-z][a-z0-9/_${}.:-]*)['`?]/gi)) {
        const p = norm(m[1].split('?')[0]);
        if (API.test(p.split('/')[1] || '')) add(p, from);
      }
    }
  }
  return found;
}

const toRe = (p: string) => new RegExp('^' + p.replace(/:[A-Za-z]+/g, '[^/]+') + '$');
const sameShape = (a: string, b: string) => toRe(b).test(a.replace(/:x/g, 'X')) || toRe(a.replace(/:x/g, ':p')).test(b.replace(/:[A-Za-z]+/g, 'X'));

/** Which buildings serve a path (any method). */
export function homesOf(p: string) {
  return BUILDINGS.filter((b) => b.endpoints.some((e) => sameShape(p, e.split(' ')[1])));
}

/** Screen-only features (no server call) and their home. Source: docs/UI-MERGE-PLAN.md §1, §1a. */
export const SCREEN_ONLY: Array<{ feature: string; from: string; home: string }> = [
  { feature: 'Analytics charts (agreement and tokens per round and agent)', from: 'Old prototype', home: 'b04' },
  { feature: 'Export report (.md / .json)', from: 'Old prototype', home: 'b04' },
  { feature: 'Copy an argument', from: 'Old prototype', home: 'b04' },
  { feature: 'API examples in curl / Python / JavaScript', from: 'Old prototype + Studio', home: 'b12' },
  { feature: 'Node-graph builder (auto-layout, zoom)', from: 'Old prototype', home: 'b07' },
  { feature: 'Canvas: agents on a board, speaking order', from: 'Control Room', home: 'b07' },
  { feature: 'Run gauge, token count, quality flags', from: 'Control Room', home: 'b02' },
  { feature: 'Top status bar (machines, GPU, models hot)', from: 'Control Room', home: 'b01' },
  { feature: 'Debate filters and search; “Needs you” badge', from: 'Studio', home: 'b03' },
  { feature: 'Practice-run switch when starting a debate', from: 'Studio', home: 'b01' },
  { feature: 'Theme (light / dark)', from: 'Studio', home: 'b20' },
  { feature: 'Hardware monitor overlay', from: 'Old prototype', home: 'b17' },
];

export function report(serverRoutes?: Array<{ method: string; path: string }>) {
  const calls = oldScreenCalls();
  const rows = [...calls.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([p, from]) => ({ path: p, from: [...from].join(' + '), homes: homesOf(p) }));
  const uncovered = rows.filter((r) => !r.homes.length);
  const missingOnServer = serverRoutes
    ? BUILDINGS.flatMap((b) => b.endpoints.map((e) => ({ b, e }))).filter(({ e }) => {
      const [m, p] = e.split(' ');
      return !serverRoutes.some((r) => r.method === m && toRe(r.path).test(p.replace(/:[A-Za-z]+/g, 'X')));
    })
    : [];
  return { rows, uncovered, missingOnServer };
}

if (process.argv[1]?.endsWith('citadel-coverage.ts')) {
  const { rows, uncovered } = report();
  const name = (id: string) => { const b = BUILDINGS.find((x) => x.id === id)!; return `${b.fantasy} · ${b.plain} (${b.id}, ${b.phase})`; };
  const out = [
    '# Citadel functionality mapping check', '',
    'Every feature of the older screens and the Citadel building that carries it. Generated by `npx tsx scripts/citadel-coverage.ts`; `tests/citadel-coverage.test.ts` fails if any feature loses its home.', '',
    `**Result:** ${rows.length} server features used by the older screens, ${rows.length - uncovered.length} mapped, ${uncovered.length} without a home. ${SCREEN_ONLY.length} screen-only features mapped.`, '',
    '## Neighbourhoods', '', '| Quarter | Holds | Used | Buildings |', '|---|---|---|---|',
    ...Object.entries(DISTRICTS).map(([k, d]) => `| ${d.name} | ${d.plain} | ${d.use} | ${BUILDINGS.filter((b) => b.district === k).map((b) => `${b.fantasy} · ${b.plain}`).join(', ')} |`), '',
    '## Server features (from the older screens\' code)', '', '| Call | Used by | Home in the Citadel |', '|---|---|---|',
    ...rows.map((r) => `| \`${r.path}\` | ${r.from} | ${r.homes.length ? r.homes.map((b) => name(b.id)).join('; ') : '**NONE**'} |`), '',
    '## Screen-only features', '', '| Feature | Was in | Home in the Citadel |', '|---|---|---|',
    ...SCREEN_ONLY.map((f) => `| ${f.feature} | ${f.from} | ${name(f.home)} |`), '',
  ];
  process.stdout.write(out.join('\n'));
}
