import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';
import { nextOutage, OUTAGE_ALERT_AFTER_MS } from '../server/services/phoneAlert.ts';

// Settings finishes (28 Nov): Trash › Restore, alert quiet hours from the page, About › Changes, owner switches.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-settings-finishes-'));
const trash = path.join(dir, 'trash'), arch = path.join(dir, 'archive'), alerts = path.join(dir, 'alerts.json');
process.env.NEXUSHUB_TRASH_DIR = trash; // the in-process moveToTrash below writes to the same temp Trash as the server
const { moveToTrash } = await import('../server/trash.ts');

const srv = testServer(3941);
before(async () => {
  fs.writeFileSync(alerts, JSON.stringify({ ntfyTopicUrl: 'https://ntfy.example/secret-topic', quietHours: { fromHour: 23, toHour: 7 } }));
  await srv.start({ NEXUSHUB_TRASH_DIR: trash, NEXUSHUB_ARCHIVE_DIR: arch, NEXUSHUB_ALERTS_FILE: alerts });
});
after(async () => { await srv.stop(); fs.rmSync(dir, { recursive: true, force: true }); });

test('Trash › Restore: puts a file back where it came from; never overwrites; unknown origin stays', async () => {
  fs.mkdirSync(path.join(arch, 'p1'), { recursive: true });
  const file = path.join(arch, 'p1', 'c1.nxrun.br');
  fs.writeFileSync(file, 'packed');
  const name = path.basename(moveToTrash(file, 'archive'));
  assert.equal(fs.existsSync(file), false, 'moved out');
  let list = (await call(srv.base, 'GET', '/api/v1/settings/trash')).body.items;
  assert.equal(list.find((x: any) => x.name === name).restorable, true);

  // something new is at the old place: refused, nothing overwritten
  fs.writeFileSync(file, 'newer');
  const clash = await call(srv.base, 'POST', '/api/v1/settings/trash/restore', { name });
  assert.equal(clash.status, 409);
  assert.match(clash.body.error, /already there/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'newer');
  fs.rmSync(file);

  const ok = await call(srv.base, 'POST', '/api/v1/settings/trash/restore', { name });
  assert.equal(ok.status, 200);
  assert.equal(fs.readFileSync(file, 'utf8'), 'packed', 'back where it came from');
  assert.equal(fs.existsSync(path.join(trash, name)), false, 'gone from the Trash');

  // an older item: no recorded origin
  fs.writeFileSync(path.join(trash, 'workflow-w1-1.json'), '{}');
  const old = await call(srv.base, 'POST', '/api/v1/settings/trash/restore', { name: 'workflow-w1-1.json' });
  assert.equal(old.status, 409);
  assert.match(old.body.error, /where it came from was not recorded: it stays in the Trash/);
  list = (await call(srv.base, 'GET', '/api/v1/settings/trash')).body.items;
  assert.equal(list.find((x: any) => x.name === 'workflow-w1-1.json').restorable, false);

  // a tampered origin outside NexusHub's data folders, and names that climb out of the Trash, are refused
  fs.writeFileSync(path.join(trash, 'evil.txt'), 'x');
  const origins = JSON.parse(fs.readFileSync(path.join(trash, '.origins.json'), 'utf8'));
  fs.writeFileSync(path.join(trash, '.origins.json'), JSON.stringify({ ...origins, 'evil.txt': path.join(dir, '..', 'evil.txt') }));
  const out = await call(srv.base, 'POST', '/api/v1/settings/trash/restore', { name: 'evil.txt' });
  assert.equal(out.status, 403);
  assert.equal(fs.existsSync(path.join(dir, '..', 'evil.txt')), false);
  for (const bad of ['../alerts.json', '.origins.json', 'nope.json']) assert.ok([400, 404].includes((await call(srv.base, 'POST', '/api/v1/settings/trash/restore', { name: bad })).status), bad);
});

test('Alert quiet hours: HH:MM checked, written to the alerts file (address kept, never shown), logged with undo', async () => {
  let s = (await call(srv.base, 'GET', '/api/v1/settings')).body;
  assert.equal(s.quietHours, '23:00–07:00');
  assert.doesNotMatch(JSON.stringify(s), /secret-topic/);
  for (const bad of [{ from: '25:00', to: '07:00' }, { from: '7:00', to: '08:00' }, { from: '22:00', to: '22:00' }, {}]) {
    const r = await call(srv.base, 'PUT', '/api/v1/settings/alert-quiet-hours', bad);
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.match(r.body.error, /HH:MM|differ/);
  }
  const ok = await call(srv.base, 'PUT', '/api/v1/settings/alert-quiet-hours', { from: '22:30', to: '06:45' });
  assert.equal(ok.status, 200);
  assert.doesNotMatch(JSON.stringify(ok.body), /secret-topic/);
  const file = JSON.parse(fs.readFileSync(alerts, 'utf8'));
  assert.equal(file.ntfyTopicUrl, 'https://ntfy.example/secret-topic', 'the channel is untouched');
  assert.deepEqual(file.quietHours, { fromHour: 22, fromMin: 30, toHour: 6, toMin: 45 });
  s = (await call(srv.base, 'GET', '/api/v1/settings')).body;
  assert.equal(s.quietHours, '22:30–06:45');
  const entry = s.log[0];
  assert.deepEqual([entry.key, entry.from, entry.to], ['notifications.quietHours', '23:00–07:00', '22:30–06:45']);
  assert.equal((await call(srv.base, 'POST', `/api/v1/settings/undo/${entry.index}`)).status, 200);
  assert.deepEqual(JSON.parse(fs.readFileSync(alerts, 'utf8')).quietHours, { fromHour: 23, fromMin: 0, toHour: 7, toMin: 0 });
  assert.equal((await call(srv.base, 'GET', '/api/v1/settings')).body.quietHours, '23:00–07:00');
});

test('quiet hours with minutes: 22:30–06:45 holds the notice at 06:30, sends at 06:45', () => {
  const q = { fromHour: 22, fromMin: 30, toHour: 6, toMin: 45 }, t0 = Date.parse('2026-11-28T00:00:00Z');
  const down = { downSince: t0, alerted: false }, later = t0 + OUTAGE_ALERT_AFTER_MS;
  assert.equal(nextOutage(down, false, later, q, 6.5).message, null);
  assert.ok(nextOutage(down, false, later, q, 6.75).message);
  assert.equal(nextOutage(down, false, later, q, 22.5).message, null);
  assert.ok(nextOutage(down, false, later, q, 22.25).message);
});

test('About › Changes: read from CHANGELOG.md, newest first, read-only', async () => {
  const r = (await call(srv.base, 'GET', '/api/v1/settings/changes')).body;
  assert.equal(r.source, 'CHANGELOG.md');
  assert.equal(r.versions[0].version, '3.0.0');
  assert.equal(r.versions[0].date, '28 Nov 2026');
  assert.ok(r.versions[0].lines.length >= 3);
  assert.equal(r.versions[0].version, JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'package.json'), 'utf8')).version, 'matches package.json');
  assert.equal((await call(srv.base, 'PUT', '/api/v1/settings/changes', { versions: [] })).status, 404, 'no way to write it');
});

test('Owner switches: shown with their real setting; standing rules are refused and log nothing', async () => {
  const before = (await call(srv.base, 'GET', '/api/v1/settings')).body;
  const kimi = before.switches.find((x: any) => x.key === 'switch.kimi');
  assert.ok(kimi.standing, 'Kimi off is a standing rule');
  assert.match(kimi.now, /chat/);
  for (const sw of before.switches.filter((x: any) => x.standing)) {
    const r = await call(srv.base, 'PUT', `/api/v1/settings/${sw.key}`, { value: sw.values.at(-1), confirm: true });
    assert.equal(r.status, 403, sw.key);
    assert.match(r.body.error, /standing rule/);
  }
  assert.equal((await call(srv.base, 'GET', '/api/v1/settings')).body.log.length, before.log.length, 'nothing logged');
});
