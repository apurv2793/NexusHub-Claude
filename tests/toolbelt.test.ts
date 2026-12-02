import assert from 'node:assert/strict';
import { test } from 'node:test';
import { docUrl, isLink, matchSource, norm, readDraft, slug, START_SOURCES, type AddOn, type Source } from '../shared/toolbelt.ts';

// Toolbelt Library step 1 (owner-approved design 29 Nov, docs/superpowers/specs/2026-11-29-toolbelt-library-design.md).
const src = (match: string, level: 'trusted' | 'known' = 'trusted'): Source => ({ id: match, match, label: match, level, provider: 'x', addedAt: '2026-11-29T00:00:00Z' });

test('addresses compare without https, www, case or a trailing slash', () => {
  assert.equal(norm('https://www.GitHub.com/Brave/'), 'github.com/brave');
  assert.equal(norm('http://x.io/a?b=1#c'), 'x.io/a');
});

test('sources: the longest matching address wins; a different owner never matches', () => {
  const list = [src('github.com/google'), src('github.com/brave', 'known'), src('github.com/brave/brave-search-mcp')];
  assert.equal(matchSource('https://github.com/brave/brave-search-mcp', list)?.match, 'github.com/brave/brave-search-mcp');
  assert.equal(matchSource('https://github.com/brave/other', list)?.level, 'known');
  assert.equal(matchSource('https://github.com/google-research/x', list), null, 'google-research is not google');
  assert.equal(matchSource('sheets-helper', list), null, 'a name with no address is unknown');
});

test('links, names and the description address', () => {
  assert.equal(isLink('https://github.com/acme/sheets-helper'), true);
  assert.equal(isLink('brave search'), false);
  assert.equal(slug('https://github.com/acme/Sheets_Helper/'), 'sheets-helper');
  assert.equal(docUrl('https://github.com/brave/brave-search-mcp'), 'https://raw.githubusercontent.com/brave/brave-search-mcp/HEAD/README.md');
  assert.equal(docUrl('https://example.com/addon'), 'https://example.com/addon');
});

test('the local model draft: only known values are kept, anything else stays "—"', () => {
  assert.deepEqual(readDraft('ok {"kind":"connector","reaches":"internet: search.brave.com","cost":"key"} done'), { kind: 'connector', reaches: 'internet: search.brave.com', cost: 'key', launch: null, keyEnv: null });
  assert.deepEqual(readDraft('{"kind":"robot","reaches":"","cost":"cheap"}'), { kind: null, reaches: null, cost: null, launch: null, keyEnv: null });
  assert.deepEqual(readDraft('not json'), { kind: null, reaches: null, cost: null, launch: null, keyEnv: null });
});

test('starting sources hold only addresses we are sure of, none of them a whole site like github.com', () => {
  assert.ok(START_SOURCES.length >= 5);
  for (const s of START_SOURCES) assert.notEqual(norm(s.match), 'github.com', 'all of GitHub is never trusted');
});

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before } from 'node:test';
import { call, openAiStub, testServer, type Stub } from './helpers.ts';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-toolbelt-'));
const FILE = path.join(TMP, 'toolbelt.json'), KEYS = path.join(TMP, 'keys'), HOME = path.join(TMP, 'home');
// A stub web page per add-on; nothing leaves this machine.
const PAGES: Record<string, string> = {
  '/brave': 'Brave search MCP server. Searches the web at search.brave.com. Needs a free API key.',
  '/sheets': 'sheets-helper: edits your spreadsheet files and runs shell commands.',
  '/premium': 'Premium translate. Charged per request.',
};
let pages: http.Server, PAGE = '', stub: Stub;
const srv = testServer(3941);
before(async () => {
  pages = http.createServer((q, r) => { const t = PAGES[q.url ?? '']; r.writeHead(t ? 200 : 404).end(t ?? 'no'); });
  await new Promise<void>((r) => pages.listen(0, '127.0.0.1', () => r()));
  PAGE = `http://127.0.0.1:${(pages.address() as { port: number }).port}`;
  stub = await openAiStub({ ps: [{ name: 'stub-model', size_vram: 1e9 }], reply: (b) =>
    b.includes('Premium') ? '{"kind":"connector","reaches":"internet: translate service","cost":"paid"}'
    : b.includes('Brave') ? '{"kind":"connector","reaches":"internet: search.brave.com only","cost":"key"}'
    : b.includes('spreadsheet') ? '{"kind":"connector","reaches":"your files · runs commands","cost":"free"}' : '{}' });
  fs.mkdirSync(path.join(HOME, '.claude', 'skills', 'pdf-reader'), { recursive: true });
  fs.writeFileSync(path.join(HOME, '.claude.json'), JSON.stringify({ mcpServers: { github: { command: 'x', env: { GITHUB_TOKEN: 'secret-do-not-leak' } } } }));
  fs.mkdirSync(path.join(HOME, '.claude', 'plugins'), { recursive: true });
  fs.writeFileSync(path.join(HOME, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'superpowers@market': [{ scope: 'user' }] } }));
  await srv.start({ NEXUSHUB_TOOLBELT_FILE: FILE, NEXUSHUB_ADDON_KEYS_DIR: KEYS, NEXUSHUB_CLAUDE_HOME: HOME });
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: stub.origin })).status, 200);
});
after(async () => { await srv.stop(); stub.close(); pages.close(); });

test('the list starts with the starting sources and nothing invented', async () => {
  const r = await call(srv.base, 'GET', '/api/v1/toolbelt');
  assert.equal(r.status, 200, r.text);
  assert.ok(r.body.sources.some((s: Source) => s.match === 'github.com/anthropics' && s.level === 'trusted'));
  assert.deepEqual(r.body.addons, []);
  assert.deepEqual(r.body.counts, { connectors: 0, skills: 0, fix: 0, inbox: 0 });
  assert.equal(fs.existsSync(FILE), false, 'reading never writes');
  const first = r.body.sources[0];
  assert.equal((await call(srv.base, 'GET', '/api/v1/toolbelt')).body.sources[0].id, first.id, 'a starting source keeps its id between reads');
  assert.equal((await call(srv.base, 'PUT', `/api/v1/toolbelt/sources/${first.id}`, { level: 'known' })).status, 200, 'and can be changed before anything was saved');
  assert.equal((await call(srv.base, 'PUT', `/api/v1/toolbelt/sources/${first.id}`, { level: first.level })).status, 200);
});

test('sources: add, change level, remove (to the Trash); a repeated address is refused', async () => {
  const add = await call(srv.base, 'POST', '/api/v1/toolbelt/sources', { match: 'https://github.com/Brave/', label: 'Brave', level: 'known', provider: 'Shared' });
  assert.equal(add.status, 200, add.text);
  assert.equal(add.body.source.match, 'github.com/brave', 'stored in the compared form');
  assert.equal((await call(srv.base, 'POST', '/api/v1/toolbelt/sources', { match: 'github.com/brave', label: 'again', level: 'known', provider: 'Shared' })).status, 409);
  assert.equal((await call(srv.base, 'POST', '/api/v1/toolbelt/sources', { match: 'github.com', label: 'all', level: 'trusted', provider: 'Shared' })).status, 400, 'a whole site is never a source');
  const id = add.body.source.id;
  assert.equal((await call(srv.base, 'PUT', `/api/v1/toolbelt/sources/${id}`, { level: 'trusted' })).body.source.level, 'trusted');
  assert.equal((await call(srv.base, 'PUT', `/api/v1/toolbelt/sources/${id}`, { level: 'known' })).status, 200);
  const tmp = await call(srv.base, 'POST', '/api/v1/toolbelt/sources', { match: 'example.org', label: 'tmp', level: 'known', provider: 'Shared' });
  assert.equal((await call(srv.base, 'DELETE', `/api/v1/toolbelt/sources/${tmp.body.source.id}`)).status, 200);
  const list = (await call(srv.base, 'GET', '/api/v1/toolbelt')).body;
  assert.ok(!list.sources.some((s: Source) => s.match === 'example.org'));
  assert.match(JSON.stringify(list.log), /example\.org/, 'every change is logged');
});

const inbox = (from: string) => call(srv.base, 'POST', '/api/v1/toolbelt/inbox', { from });

test('Inbox: a link is read (nothing installed), the local model fills the checklist, the source sets the tag', async () => {
  // The stub page lives on 127.0.0.1; a source for it makes it "known".
  await call(srv.base, 'POST', '/api/v1/toolbelt/sources', { match: `${PAGE}/brave`, label: 'Brave', level: 'known', provider: 'Shared' });
  const r = await inbox(`${PAGE}/brave`);
  assert.equal(r.status, 200, r.text);
  const a = r.body.addon;
  assert.equal(a.state, 'inbox');
  assert.equal(a.trust, 'known');
  assert.equal(a.kind, 'connector');
  assert.equal(a.reaches, 'internet: search.brave.com only');
  assert.equal(a.cost, 'key');
  assert.equal(a.keyPath, '~/.nexushub/keys/brave');
  assert.equal(a.keyPresent, false);
  assert.equal(a.signed, null, 'not told = "—", never a guess');
  assert.equal(a.health.light, 'grey');
  assert.deepEqual(a.worksWith, { claude: 'yes', qwen: 'unchecked', antigravity: 'unchecked', kimi: 'unchecked' });
  assert.match(a.drafted, /stub-model/);
  assert.equal((await inbox(`${PAGE}/brave/`)).status, 409, 'the same add-on twice is refused');
  assert.equal((await inbox(`${PAGE}/missing`)).status, 502, 'a page that cannot be read adds nothing');
  assert.equal((await call(srv.base, 'GET', '/api/v1/toolbelt')).body.addons.length, 1);
});

test('Inbox: a plain name is kept with every field "—"', async () => {
  const r = await inbox('pdf reader');
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.addon.trust, 'unknown');
  assert.equal(r.body.addon.reaches, null);
  assert.equal(r.body.addon.drafted, null);
});

test('Decide: unknown needs a second yes; paid can never be approved; decline is remembered', async () => {
  const sheets = (await inbox(`${PAGE}/sheets`)).body.addon;
  assert.equal(sheets.trust, 'unknown');
  const first = await call(srv.base, 'POST', `/api/v1/toolbelt/${sheets.id}/decide`, { action: 'approve' });
  assert.equal(first.status, 409);
  assert.match(first.body.error, /Unknown maker/);
  const ok = await call(srv.base, 'POST', `/api/v1/toolbelt/${sheets.id}/decide`, { action: 'approve', confirmUnknown: true });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.body.addon.state, 'library');
  assert.equal(ok.body.addon.permission, 'ask', 'every new add-on starts as Ask me');

  const paid = (await inbox(`${PAGE}/premium`)).body.addon;
  const no = await call(srv.base, 'POST', `/api/v1/toolbelt/${paid.id}/decide`, { action: 'approve', confirmUnknown: true });
  assert.equal(no.status, 400);
  assert.match(no.body.error, /paid per use/i);
  assert.equal((await call(srv.base, 'POST', `/api/v1/toolbelt/${paid.id}/decide`, { action: 'later' })).body.addon.state, 'inbox');
  assert.equal((await call(srv.base, 'POST', `/api/v1/toolbelt/${paid.id}/decide`, { action: 'decline' })).body.addon.state, 'declined');
  const again = await inbox(`${PAGE}/premium`);
  assert.equal(again.status, 409);
  assert.match(again.body.error, /declined/);
});

test('Permission: Ask me / Auto / Off on Library items only; Retire sends a copy to the Trash', async () => {
  const lib = (await call(srv.base, 'GET', '/api/v1/toolbelt')).body.addons.find((a: AddOn) => a.state === 'library');
  assert.equal((await call(srv.base, 'PUT', `/api/v1/toolbelt/${lib.id}/permission`, { permission: 'auto' })).body.addon.permission, 'auto');
  assert.equal((await call(srv.base, 'PUT', `/api/v1/toolbelt/${lib.id}/permission`, { permission: 'always' })).status, 400);
  const waiting = (await call(srv.base, 'GET', '/api/v1/toolbelt')).body.addons.find((a: AddOn) => a.state === 'inbox');
  assert.equal((await call(srv.base, 'PUT', `/api/v1/toolbelt/${waiting.id}/permission`, { permission: 'auto' })).status, 409, 'approve it first');
  assert.equal((await call(srv.base, 'POST', `/api/v1/toolbelt/${lib.id}/retire`)).status, 200);
  const after = (await call(srv.base, 'GET', '/api/v1/toolbelt')).body;
  assert.ok(!after.addons.some((a: AddOn) => a.id === lib.id));
  assert.match(JSON.stringify(after.log), /Retired/);
});

test('keys: no answer ever contains a key file', async () => {
  fs.mkdirSync(KEYS, { recursive: true });
  fs.writeFileSync(path.join(KEYS, 'brave'), 'brave-key-do-not-leak');
  const r = await call(srv.base, 'GET', '/api/v1/toolbelt');
  assert.equal(r.body.addons.find((a: { keyFile: string | null }) => a.keyFile === 'brave').keyPresent, true);
  assert.doesNotMatch(r.text, /do-not-leak/);
});

test('Already installed: names only, from each tool\'s own plugin lists, never its settings', async () => {
  const none = (await call(srv.base, 'GET', '/api/v1/toolbelt/installed')).body;
  assert.deepEqual([none.qwen, none.antigravity, none.kimi], [null, null, null], 'a tool that is not on this Mac');
  const g = path.join(HOME, '.gemini', 'config'), k = path.join(HOME, '.kimi-code', 'plugins'), q = path.join(HOME, '.qwen');
  for (const d of [path.join(g, 'plugins', 'firebase'), path.join(g, 'plugins', 'flutter'), path.join(g, 'plugins', '.cache'), k, path.join(q, 'extensions', 'pdf-ext')]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(g, 'mcp_config.json'), JSON.stringify({ mcpServers: { brave: { env: { BRAVE_API_KEY: 'secret-do-not-leak' } } } }));
  fs.writeFileSync(path.join(k, 'installed.json'), JSON.stringify({ version: 1, plugins: [{ id: 'kimi-datasource', enabled: true }, { id: 'off-one', enabled: false }, { root: '/x' }] }));
  fs.writeFileSync(path.join(q, 'settings.json'), JSON.stringify({ mcpServers: { hidden: { apiKey: 'secret-do-not-leak' } } }));
  const r = await call(srv.base, 'GET', '/api/v1/toolbelt/installed');
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body.claude, ['github', 'pdf-reader', 'superpowers']);
  assert.deepEqual([r.body.antigravity, r.body.kimi, r.body.qwen], [['brave', 'firebase', 'flutter'], ['kimi-datasource'], ['pdf-ext']]);
  assert.match(r.body.notes.qwen, /never opens/);
  assert.doesNotMatch(r.text, /hidden/, "Qwen's settings file is never opened");
  assert.doesNotMatch(r.text, /secret-do-not-leak/);
});

test('Home: Inbox cards show as one "when you have time" item that never stops anything', async () => {
  const r = await call(srv.base, 'GET', '/api/v1/needs');
  const it = r.body.items.find((x: { key: string }) => x.key === 'toolbelt_inbox');
  assert.ok(it, r.text);
  assert.equal(it.stops, false);
  assert.equal(it.link, '/toolbelt/inbox');
  assert.match(it.title, /add-ons? waits? in the Toolbelt Inbox/);
});
