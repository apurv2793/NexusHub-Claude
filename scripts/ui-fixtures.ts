/**
 * Sample data for front-end prototypes (docs/FRONTEND-API.md). Reads every screen's GET endpoints
 * from a running NexusHub and writes them, with secrets removed, to web/prototypes/_fixtures/:
 *   fixtures.json  { "<path>": <response> }  — what window.NX_FIXTURES expects
 *   fixtures.js    window.NX_FIXTURES = {...}; — paste/inline into a Claude Design prototype
 * The folder is gitignored: it holds real debate text. Usage:
 *   npx tsx scripts/ui-fixtures.ts [--base http://127.0.0.1:3200] [--max-debates 12] [--out <dir>]
 * The committed sample set (web/prototypes/_shared/sample/, 4 debates) is made with
 *   npx tsx scripts/ui-fixtures.ts --max-debates 4 --trim --out web/prototypes/_shared/sample
 */
import fs from 'fs';
import path from 'path';

const arg = (name: string, dflt: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : dflt;
};
const BASE = arg('--base', 'http://127.0.0.1:3200');
const MAX_DEBATES = Number(arg('--max-debates', '12'));
const TOKEN = (() => {
  try {
    return fs.readFileSync('.env', 'utf8').match(/^NEXUSHUB_ADMIN_TOKEN=(.*)$/m)?.[1]?.trim() ?? '';
  } catch {
    return '';
  }
})();

// Every GET the screens read (docs/FRONTEND-API.md). Per-debate detail is added below.
const PATHS = [
  '/system/health', '/system/monitor', '/auth/status', '/workflows', '/templates', '/providers', '/published-apis',
  '/advisor/sessions', '/catalog/models', '/services/overview', '/services/keys', '/model-register', '/model-platform',
  '/exams', '/fleet/load', '/tailscale/nodes', '/orchestrator/requests', '/orchestrator/batches',
  '/training/versions', '/training/shadow', '/calendar', '/deployments',
];

const SECRET = /(token|secret|password|apikey|api_key|keyhash|hash)$/i;
/** Drop secret-looking string fields; key prefixes (nx_live_ab…) stay, they are meant to be shown. */
export function scrub(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(scrub);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).filter(([k, x]) => !(SECRET.test(k) && typeof x === 'string')).map(([k, x]) => [k, scrub(x)]));
  }
  if (typeof v === 'string' && /nx_live_[A-Za-z0-9]{12,}/.test(v)) return v.replace(/nx_live_[A-Za-z0-9]{12,}/g, 'nx_live_••••');
  return v;
}

async function get(p: string) {
  const res = await fetch(BASE + '/api/v1' + p, { headers: TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {} });
  if (!res.ok) throw new Error(`${p}: HTTP ${res.status}`);
  return res.json();
}

async function main() {
  const out: Record<string, unknown> = {};
  for (const p of PATHS) {
    try {
      out[p] = scrub(await get(p));
    } catch (e) {
      console.warn('skipped', (e as Error).message);
    }
  }
  const wfs = ((out['/workflows'] as { workflows?: Array<{ id: string; status: string }> })?.workflows ?? [])
    .filter((w) => !w.id.startsWith('wf-exec-')).slice(0, MAX_DEBATES);
  for (const w of wfs) out[`/workflows/${w.id}`] = scrub(await get(`/workflows/${w.id}`));
  if (process.argv.includes('--trim')) {
    // Small committed set: the list holds only the sampled debates; long logs keep their newest 20 rows.
    out['/workflows'] = { workflows: wfs.map((w) => out[`/workflows/${w.id}`] && (out[`/workflows/${w.id}`] as { workflow?: unknown }).workflow) };
    for (const [k, v] of Object.entries(out)) {
      for (const [field, rows] of Object.entries((v ?? {}) as Record<string, unknown>)) {
        if (Array.isArray(rows) && rows.length > 20 && k !== '/workflows') (v as Record<string, unknown>)[field] = rows.slice(0, 20);
      }
    }
  }
  const dir = arg('--out', path.join('web', 'prototypes', '_fixtures'));
  fs.mkdirSync(dir, { recursive: true });
  const json = JSON.stringify(out);
  fs.writeFileSync(path.join(dir, 'fixtures.json'), json);
  fs.writeFileSync(path.join(dir, 'fixtures.js'), `window.NX_FIXTURES = ${json.replace(/</g, '\\u003c')};\n`);
  console.log(`${Object.keys(out).length} endpoints → ${dir}/fixtures.{json,js} (${Math.round(json.length / 1024)} KB)`);
}

if (process.argv[1]?.endsWith('ui-fixtures.ts')) main();
