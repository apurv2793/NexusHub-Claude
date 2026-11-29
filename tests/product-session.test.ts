import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, sleep, testServer } from './helpers.ts';

// Product extras step 9 (owner-approved design 29 Nov, §5 T3): open a product's own session in its folder with Claude Code
// started (a stand-in here). The owner types; NexusHub never does, keeps nothing of it, and hands over none of its settings.
const srv = testServer(3955);
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nx-sess-'))), claude = path.join(dir, 'claude-stand-in'), home = path.join(dir, "Cine Forge's"), runs = path.join(dir, 'runs');
fs.mkdirSync(home); fs.mkdirSync(path.join(dir, 'YUGA')); fs.mkdirSync(path.join(dir, '.ssh')); fs.writeFileSync(path.join(dir, 'file'), 'x'); fs.symlinkSync(path.join(dir, 'YUGA'), path.join(dir, 'link'));
fs.writeFileSync(claude, `#!/bin/sh
echo "STARTED in $(pwd) args[$*]"; env | grep -E '^(NEXUSHUB_|CLAUDECODE|MY_API_KEY|X_TOKEN)' && echo LEAKED; echo READY
trap '' HUP; echo $$ > ${JSON.stringify(path.join(dir, 'pid'))}
while :; do if read -r l; then echo "GOT:$l"; else sleep 1; fi; done
`, { mode: 0o755 });
before(() => srv.start({ NEXUSHUB_CLAUDE_BIN: claude, NEXUSHUB_CLI_HOME: dir, NEXUSHUB_CLI_TASKS_DIR: path.join(dir, 'tasks'), NEXUSHUB_RUNS_DIR: runs, NEXUSHUB_TERMINAL_SHELL: '/bin/sh', CLAUDECODE: '1', MY_API_KEY: 'k', X_TOKEN: 't' }));
after(async () => { for (const p of ['cineforge']) { const s = (await call(srv.base, 'GET', `/api/v1/products/${p}/session`)).body.session; if (s) await call(srv.base, 'POST', `/api/v1/cli/terminals/${s.id}/close`, {}); } await srv.stop(); });
const P = '/api/v1/products/cineforge';
const sess = async () => (await call(srv.base, 'GET', `${P}/session`)).body;
async function screen(id: string, until: RegExp) {
  const ctl = new AbortController(), r = await fetch(`${srv.base}/api/v1/cli/terminals/${id}/stream`, { headers: { Authorization: 'Bearer test-admin-token' }, signal: ctl.signal });
  const rd = r.body!.getReader(), dec = new TextDecoder(); let raw = '', out = '';
  const stop = setTimeout(() => ctl.abort(), 8000);
  try { for (;;) { const { value, done } = await rd.read(); if (done) break; raw += dec.decode(value); out = [...raw.matchAll(/^data: (\S+)$/gm)].map((m) => Buffer.from(m[1], 'base64').toString()).join(''); if (until.test(out)) break; } } catch { /* timed out */ } finally { clearTimeout(stop); ctl.abort(); }
  return out;
}

test('the folder: the product\'s own, checked as it is on disk', async () => {
  assert.deepEqual([(await sess()).folder, (await sess()).session], [null, null]);
  assert.equal((await call(srv.base, 'POST', `${P}/session`, {})).status, 409, 'no folder yet');
  const bad: Array<[unknown, RegExp]> = [['', /full path/], ['relative/x', /full path/], [path.join(dir, 'nope'), /no such folder/i], [path.join(dir, 'file'), /a file/], ['/', /whole home or disk/], ['~', /whole home or disk/], [path.dirname(os.homedir()), /whole home or disk/],
    [process.cwd(), /NexusHub itself/], [path.join(process.cwd(), 'server'), /NexusHub itself/], [path.join(dir, 'YUGA'), /YUGA/], [path.join(dir, 'link'), /YUGA/], [path.join(dir, '.ssh'), /settings or keys/], [7, /full path/]];
  for (const [folder, why] of bad) { const r = await call(srv.base, 'PUT', `${P}/folder`, { folder }); assert.equal(r.status, 400, String(folder)); assert.match(r.body.error, why, String(folder)); }
  const ok = await call(srv.base, 'PUT', `${P}/folder`, { folder: home });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.body.command, `cd '${home.replace(/'/g, `'\\''`)}' && claude`);
  assert.equal((await call(srv.base, 'PUT', '/api/v1/products/greyspace/folder', { folder: home })).status, 409, 'paused');
  assert.equal((await call(srv.base, 'POST', '/api/v1/products/greyspace/session', {})).status, 409, 'paused');
  assert.equal((await fetch(`${srv.base}${P}/session`, { headers: { Authorization: 'Bearer test-admin-token', 'x-forwarded-for': '10.0.0.9' } })).status, 403, 'this Mac only');
  assert.ok((await call(srv.base, 'GET', `${P}/history`)).body.decisions.some((d: { what: string }) => d.what === `Product folder: ${home}`));
});

test('Open: Claude Code starts in the folder; only the owner types; nothing of NexusHub\'s goes in', async () => {
  const r = await call(srv.base, 'POST', `${P}/session`, {});
  assert.equal(r.status, 201, r.text);
  const id = r.body.session.id, T = `/api/v1/cli/terminals/${id}`, first = await screen(id, /READY/);
  assert.ok(first.includes(`STARTED in ${home} args[]`), first);
  assert.equal(/LEAKED|NEXUSHUB_|MY_API_KEY|X_TOKEN|CLAUDECODE/.test(first), false, first);
  assert.equal((await call(srv.base, 'POST', `${P}/session`, {})).body.session.id, id, 'one session per product');
  assert.equal((await call(srv.base, 'GET', '/api/v1/system/health')).body.busy.productSessions, 1, 'a deploy waits while it is in use');
  assert.equal((await call(srv.base, 'POST', `${T}/type`, { text: 'NOT-ME' })).status, 403);
  const turn = await call(srv.base, 'POST', `${T}/turn`, { label: 'r1', prompt: 'NOT-ME' });
  assert.equal(turn.status, 400);
  assert.match(turn.body.error, /never types/);
  assert.equal((await call(srv.base, 'GET', `${T}/answer?label=r1`)).status, 404);
  await call(srv.base, 'POST', `${T}/keys`, { data: 'MY-KEYS\r' });
  const then = await screen(id, /GOT:MY-KEYS/);
  assert.match(then, /GOT:MY-KEYS/, 'the owner\'s own keys go through');
  assert.equal(then.includes('NOT-ME'), false);
  assert.deepEqual(fs.readdirSync(home), [], 'NexusHub writes nothing in the product\'s folder');
  const kept = (root: string): string[] => (fs.existsSync(root) ? (fs.readdirSync(root, { recursive: true }) as string[]).map((f) => path.join(root, f)).filter((f) => fs.statSync(f).isFile() && fs.readFileSync(f).includes('MY-KEYS')) : []);
  assert.deepEqual([...kept(path.dirname(srv.db)), ...kept(runs), ...kept(path.join(dir, 'tasks'))], [], 'and keeps none of it');
});

test('the notes waiting for the session are beside it; End closes it', async () => {
  const q = (await call(srv.base, 'POST', `${P}/requests`, { what: 'Fix the exporter' })).body.request;
  assert.deepEqual((await sess()).notes, []);
  await call(srv.base, 'POST', `${P}/requests/${q.id}/accept`, { route: 'session' });
  const n = (await sess()).notes;
  assert.deepEqual(n.map((x: { what: string; given: string | null }) => [x.what, x.given]), [['Fix the exporter', null]]);
  assert.match(n[0].note, /^Request for CineForge/);
  const id = (await sess()).session.id;
  assert.equal((await screen(id, /GOT:MY-KEYS/)).includes('Fix the exporter'), false, 'never typed in for you');
  await call(srv.base, 'PUT', `${P}/requests/${q.id}/route`, {});
  assert.ok((await sess()).notes[0].given);
  await call(srv.base, 'POST', `${P}/requests/${q.id}/done`);
  assert.deepEqual((await sess()).notes, []);
  await call(srv.base, 'POST', `/api/v1/cli/terminals/${id}/close`, {});
  for (let i = 0; i < 100 && (await sess()).session; i++) await sleep(100);
  assert.equal((await sess()).session, null);
  const pid = Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8'));
  assert.throws(() => process.kill(pid, 0), 'it is really gone, though it ignores the hang-up');
  assert.equal((await call(srv.base, 'GET', '/api/v1/system/health')).body.busy.productSessions, 0);
});

test('a folder that changed on disk since it was set is refused', async () => {
  fs.rmdirSync(home); fs.symlinkSync(path.join(dir, 'YUGA'), home);
  const r = await call(srv.base, 'POST', `${P}/session`, {});
  assert.equal(r.status, 409);
  assert.match(r.body.error, /changed on disk/);
});

test('a chat terminal still can\'t be Claude, and still types', async () => {
  const c = (await call(srv.base, 'POST', '/api/v1/workspace/chats', { title: 'q', mode: 'single', slots: [{ role: 'AI', key: 'cloud:alibaba', label: 'Qwen', kind: 'cloud' }] })).body.chat;
  assert.equal((await call(srv.base, 'POST', '/api/v1/cli/terminals', { chatId: c.id, tool: 'claude' })).status, 400);
  const t = (await call(srv.base, 'POST', '/api/v1/cli/terminals', { chatId: c.id, tool: 'qwen' })).body.terminal;
  assert.equal((await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/type`, { text: 'hello' })).status, 200);
  await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/close`, {});
});
