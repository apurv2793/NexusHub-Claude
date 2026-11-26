import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';

// Phase 5f (ST-4 A): one defaults file; new chats take it; each chat can still choose its own.
const srv = testServer(3914);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-defaults-'));
const file = path.join(dir, 'defaults.json');
before(() => srv.start({ NEXUSHUB_DEFAULTS_FILE: file, NEXUSHUB_RUNS_DIR: path.join(dir, 'runs'), NEXUSHUB_WORKSPACE_FILE: path.join(dir, 'workspace.json') }));
after(() => srv.stop());
const D = '/api/v1/defaults';

test('defaults start as recommended; one can change; bad keys, bad values and standing rules are refused; reset', async () => {
  const g = (await call(srv.base, 'GET', D)).body;
  assert.equal(g.defaults.chatView, 'sentences');
  assert.equal(g.defaults.archiveAfterDays, 180);
  assert.ok(g.rules.includes('Manifold stays inside NexusHub'));
  assert.equal((await call(srv.base, 'PUT', D, { judging: 'thorough' })).body.defaults.judging, 'thorough');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).defaults.judging, 'thorough', 'kept in the file');
  assert.equal((await call(srv.base, 'PUT', D, { judging: 'loud' })).status, 400);
  assert.equal((await call(srv.base, 'PUT', D, { colour: 'red' })).status, 400);
  assert.equal((await call(srv.base, 'PUT', D, { rules: [] })).status, 400);
  assert.equal((await call(srv.base, 'PUT', D, { reset: true })).body.defaults.judging, 'standard');
});

test('a new chat takes the defaults for what it does not send; what it sends wins', async () => {
  await call(srv.base, 'PUT', D, { chatView: 'track', judging: 'thorough', roundReview: 'auto', cliPrompts: 'auto', context: 'summary' });
  const s = (role: string) => ({ role, key: 'cloud:claude', label: 'Claude', kind: 'cloud' });
  const c = (await call(srv.base, 'POST', '/api/v1/workspace/chats', { title: 'd', mode: 'debate', rounds: 2, slots: [s('For'), s('Against')], judge: s('Judge') })).body.chat;
  assert.deepEqual([c.view, c.judging, c.review, c.autoSend, c.context], ['track', 'thorough', 'auto', true, 'summary']);
  const own = (await call(srv.base, 'POST', '/api/v1/workspace/chats', { title: 'o', mode: 'debate', rounds: 2, slots: [s('For'), s('Against')], judge: s('Judge'), view: 'sentences', judging: 'standard', review: 'each', autoSend: false, context: 'full' })).body.chat;
  assert.deepEqual([own.view, own.judging ?? 'standard', own.review ?? 'each', own.autoSend, own.context ?? 'full'], ['sentences', 'standard', 'each', false, 'full']);
  await call(srv.base, 'PUT', D, { reset: true });
});
