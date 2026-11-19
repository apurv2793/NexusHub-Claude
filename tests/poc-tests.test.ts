import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';

// POC testing (owner rule): each "? Guide" step is marked pass / fail with a note; results survive a restart.
const srv = testServer(3980);
before(() => srv.start());
after(() => srv.stop());

test('POC: empty at first', async () => {
  const r = await call(srv.base, 'GET', '/api/v1/poc-tests');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.pages, {});
});

test('POC: a step result is saved with its note and time', async () => {
  const put = await call(srv.base, 'PUT', '/api/v1/poc-tests/models/3', { result: 'fail', note: 'source link missing' });
  assert.equal(put.status, 200);
  const got = (await call(srv.base, 'GET', '/api/v1/poc-tests')).body.pages.models['3'];
  assert.equal(got.result, 'fail');
  assert.equal(got.note, 'source link missing');
  assert.match(got.at, /^\d{4}-\d{2}-\d{2}T/);
});

test('POC: clearing a step removes it', async () => {
  await call(srv.base, 'PUT', '/api/v1/poc-tests/models/4', { result: 'pass' });
  await call(srv.base, 'PUT', '/api/v1/poc-tests/models/4', { result: null });
  assert.equal((await call(srv.base, 'GET', '/api/v1/poc-tests')).body.pages.models['4'], undefined);
});

test('POC: bad input is refused', async () => {
  assert.equal((await call(srv.base, 'PUT', '/api/v1/poc-tests/Models!/1', { result: 'pass' })).status, 400);
  assert.equal((await call(srv.base, 'PUT', '/api/v1/poc-tests/models/0', { result: 'pass' })).status, 400);
  assert.equal((await call(srv.base, 'PUT', '/api/v1/poc-tests/models/1', { result: 'maybe' })).status, 400);
  assert.equal((await call(srv.base, 'PUT', '/api/v1/poc-tests/models/1', { result: 'pass', note: 'x'.repeat(501) })).status, 400);
});

test('POC: results survive a restart', async () => {
  await call(srv.base, 'PUT', '/api/v1/poc-tests/settings/2', { result: 'pass' });
  await srv.stop();
  await srv.start();
  assert.equal((await call(srv.base, 'GET', '/api/v1/poc-tests')).body.pages.settings['2'].result, 'pass');
});
