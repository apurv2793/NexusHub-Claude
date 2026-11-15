import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { testServer, TOKEN } from './helpers.ts';

// Content services foundation (owner 25 Oct; CineForge E2 + E3): uploads, async jobs, files out, licence gate.
// A stand-in engine (NEXUSHUB_CONTENT_FAKE=1) "renders" a labelled file so the flow is checked offline.
const srv = testServer(3986);
const SVC = 'nexushub.content_video';
let key = '';
let otherKey = '';

const admin = (p: string, body: unknown) => fetch(`${srv.base}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(body) }).then((r) => r.json());
const call = (method: string, p: string, k: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(`${srv.base}${p}`, { method, headers: { 'x-api-key': k, ...(body !== undefined && !(body instanceof Uint8Array) ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body instanceof Uint8Array ? new Blob([body as BlobPart]) : body !== undefined ? JSON.stringify(body) : undefined });
const submit = (input: Record<string, unknown>, options: Record<string, unknown> = {}, k = key) => call('POST', `/v1/services/${SVC}`, k, { input, options });
async function until(url: string, done: (b: any) => boolean, k = key) {
  let b: any;
  for (let i = 0; i < 100; i++) {
    b = await (await call('GET', url, k)).json();
    if (done(b)) return b;
    await new Promise((r) => setTimeout(r, 30));
  }
  return b;
}

before(async () => {
  await srv.start({ NEXUSHUB_CONTENT_FAKE: '1' });
  key = (await admin(`/api/v1/services/${SVC}/keys`, { caller: 'cineforge' })).apiKey;
  otherKey = (await admin(`/api/v1/services/${SVC}/keys`, { caller: 'someone-else' })).apiKey;
});
after(() => srv.stop());

test('uploads: raw bytes, content-addressed, scoped to the caller, type and key checked', async () => {
  const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);
  assert.equal((await call('POST', '/v1/files', '', png, { 'Content-Type': 'image/png' })).status, 401);
  assert.equal((await call('POST', '/v1/files', key, png, { 'Content-Type': 'application/x-sh' })).status, 415);
  const a = await (await call('POST', '/v1/files', key, png, { 'Content-Type': 'image/png' })).json();
  assert.equal(a.sha256, crypto.createHash('sha256').update(png).digest('hex'));
  assert.equal(a.bytes, 8);
  const again = await (await call('POST', '/v1/files', key, png, { 'Content-Type': 'image/png' })).json();
  assert.equal(again.fileId, a.fileId, 'same bytes → same fileId');
  assert.equal((await call('GET', `/v1/files/${a.fileId}`, key)).status, 200);
  assert.equal((await call('GET', `/v1/files/${a.fileId}`, otherKey)).status, 404, 'another caller cannot see it');
  assert.equal((await submit({ prompt: 'x', refFileIds: [a.fileId] }, {}, otherKey)).status, 400, 'nor use it as a reference');
});

test('jobs: 202 queued → done, result file streamed with its sha256, same callerRef = same job', async () => {
  const r = await submit({ prompt: 'a harbour at sunrise' }, { callerRef: 'cf:shot-1', purpose: 'draft' });
  assert.equal(r.status, 202);
  const job = await r.json();
  assert.match(job.statusUrl, new RegExp(`^/v1/services/${SVC}/jobs/cjob`));
  const done = await until(job.statusUrl, (b) => b.status === 'done');
  assert.equal(done.status, 'done');
  assert.equal(done.queuePosition, null);
  const f = done.result.files[0];
  const bytes = Buffer.from(await (await call('GET', `${job.statusUrl}/files/${f.name}`, key)).arrayBuffer());
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), f.sha256);
  assert.equal(done.result.provenance.simulated, true, 'the stand-in engine says so');
  const dup = await submit({ prompt: 'a harbour at sunrise' }, { callerRef: 'cf:shot-1' });
  assert.equal(dup.status, 200);
  assert.equal((await dup.json()).jobId, job.jobId);
  assert.equal((await call('GET', job.statusUrl, otherKey)).status, 404, 'other callers cannot read it');
  assert.equal((await call('GET', `/v1/services/${SVC}/jobs/cjob-nope`, key)).status, 404);
});

test('licence gate and input checks: publish refuses the draft-only engine (MiniMax H3)', async () => {
  const r = await submit({ prompt: 'x' }, { purpose: 'publish', engine: 'h3' });
  assert.equal(r.status, 400);
  const msg = (await r.json()).error.message;
  assert.match(msg, /draft-only/);
  assert.match(msg, /LTX-2\.5/, 'points to the current engine (owner 27 Oct)');
  assert.doesNotMatch(msg, /kandinsky/i, 'not a removed one');
  assert.equal((await submit({}, {})).status, 400, 'prompt required');
  assert.equal((await submit({ prompt: 'x' }, { purpose: 'final' })).status, 400, 'purpose draft|publish');
});

test('waiting for a window, cancel, and engine failure are all reported honestly', async () => {
  const w = await (await submit({ prompt: 'WAIT' }, { callerRef: 'cf:wait' })).json();
  const waiting = await until(w.statusUrl, (b) => b.status === 'waiting_window');
  assert.deepEqual([waiting.status, waiting.window.reason, waiting.queuePosition], ['waiting_window', 'test window closed', 1]);
  const c = await (await call('POST', `${w.statusUrl}/cancel`, key)).json();
  assert.equal(c.status, 'cancelled');
  const f = await (await submit({ prompt: 'FAIL' }, { callerRef: 'cf:fail' })).json();
  const failed = await until(f.statusUrl, (b) => b.status === 'failed');
  assert.deepEqual([failed.status, failed.error.message], ['failed', 'fake engine failure']);
  const e = await (await submit({ prompt: 'EMPTY' }, { callerRef: 'cf:empty' })).json();
  const empty = await until(e.statusUrl, (b) => b.status === 'failed' || b.status === 'done');
  assert.deepEqual([empty.status, empty.error?.type], ['failed', 'empty_result'], 'an engine that returns no file is not "done"');
});

// Study 2 (15 Nov): an engine's file name went straight into the result path, so "../" could write outside the job folder.
test('result files: an engine\'s file name is cut to a plain name; ".." or an empty name fails the job', async () => {
  const content = path.join(path.dirname(srv.db), 'content');
  const j = await (await submit({ prompt: 'x', fakeName: '../../escape.mp4' }, { callerRef: 'cf:name-1' })).json();
  const done = await until(j.statusUrl, (b) => b.status === 'done' || b.status === 'failed');
  assert.equal(done.status, 'done');
  assert.equal(done.result.files[0].name, 'escape.mp4');
  assert.ok(fs.existsSync(path.join(content, 'results', j.jobId, 'escape.mp4')), 'written inside the job folder');
  assert.ok(!fs.existsSync(path.join(content, 'escape.mp4')), 'never outside it');
  assert.equal((await call('GET', `${j.statusUrl}/files/escape.mp4`, key)).status, 200);
  for (const [n, fakeName] of ['..', '', 'clips/..', '/'].entries()) {
    const b = await (await submit({ prompt: 'x', fakeName }, { callerRef: `cf:name-bad-${n}` })).json();
    const bad = await until(b.statusUrl, (x) => x.status === 'done' || x.status === 'failed');
    assert.deepEqual([bad.status, bad.error?.type], ['failed', 'bad_result_name'], JSON.stringify(fakeName));
  }
});
