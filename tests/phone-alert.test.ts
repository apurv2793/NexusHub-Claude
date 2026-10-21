import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backupNotice, nextOutage, OUTAGE_ALERT_AFTER_MS } from '../server/services/phoneAlert.ts';

// 19 Oct: the Mac lost 419c for 8.5 h and nobody knew. One notice after 15 min down, one when back; quiet hours delay.
const T0 = Date.parse('2026-10-19T10:05:00Z');
const quiet = { fromHour: 23, toHour: 7 };

test('phone alert: one notice after 15 min down, none before, one when back', () => {
  let s = { downSince: null as number | null, alerted: false };
  let r = nextOutage(s, false, T0, quiet, 14); s = r.state;
  assert.equal(r.message, null, 'not at the first miss');
  r = nextOutage(s, false, T0 + OUTAGE_ALERT_AFTER_MS - 1000, quiet, 14); s = r.state;
  assert.equal(r.message, null, 'not before 15 min');
  r = nextOutage(s, false, T0 + OUTAGE_ALERT_AFTER_MS, quiet, 14); s = r.state;
  assert.match(r.message!, /unreachable from the Mac since 14:05 UAE/);
  r = nextOutage(s, false, T0 + 2 * OUTAGE_ALERT_AFTER_MS, quiet, 14); s = r.state;
  assert.equal(r.message, null, 'only once per outage');
  r = nextOutage(s, true, T0 + 60 * 60_000, quiet, 15); s = r.state;
  assert.match(r.message!, /back \(down 60 min, since 14:05 UAE\)/);
  assert.deepEqual(s, { downSince: null, alerted: false });
});

test('phone alert: a blip under 15 min sends nothing; quiet hours delay the notice until morning', () => {
  let r = nextOutage({ downSince: T0, alerted: false }, true, T0 + 5 * 60_000, quiet, 14);
  assert.equal(r.message, null, 'short blip: no "back" message either');
  r = nextOutage({ downSince: T0, alerted: false }, false, T0 + 20 * 60_000, quiet, 2);
  assert.equal(r.message, null, 'quiet hours');
  r = nextOutage(r.state, false, T0 + 6 * 60 * 60_000, quiet, 7);
  assert.ok(r.message, 'sent once quiet hours end');
});

test('backup alert (21 Oct: the 04:00 backup failed silently): once a day after 08:00, with the reason', () => {
  const ok = '2026-10-21 07:58:11 backed up to /Volumes/X/2026-10-21 (17.7 MB, integrity ok); kept 6 days\n';
  const failed = '2026-10-20 04:00:03 backed up to /Volumes/X/2026-10-20 (16.0 MB, integrity ok); kept 5 days\nsqlite3.OperationalError: database or disk is full\n';
  assert.equal(backupNotice(ok, '2026-10-21', 9, null), null, 'today succeeded');
  assert.equal(backupNotice(failed, '2026-10-21', 7, null), null, 'not before 08:00');
  assert.match(backupNotice(failed, '2026-10-21', 8, null)!, /2026-10-21 has not succeeded.*disk is full/);
  assert.equal(backupNotice(failed, '2026-10-21', 9, '2026-10-21'), null, 'once a day');
  assert.match(backupNotice('', '2026-10-21', 9, null)!, /no backup log/);
});
