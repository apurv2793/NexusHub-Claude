import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, sleep, testServer } from './helpers.ts';

// Token Plan desk (docs/TOKEN-PLAN-DESK.md): NexusHub prepares a task folder, hands the owner a command to run by
// hand in Qwen Code, and collects RESULT.md. It never calls the Token Plan, never starts qwen, never reads
// ~/.qwen/settings.json. The task folder sits under a path with spaces, as the real one does ("Claude only").

const ROOT = path.resolve(import.meta.dirname, '..');
const srv = testServer(3983);
const BASE = srv.base;
const DESK = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nx-desk-')), 'Claude only', "owner's desk");
const qwenDir = `${srv.db}.qwen`;
const env = { NEXUSHUB_DESK_DIR: DESK };

before(async () => {
  fs.mkdirSync(qwenDir, { recursive: true });
  fs.mkdirSync(DESK, { recursive: true });
  fs.writeFileSync(path.join(qwenDir, 'settings.json'), '{"providers":{"token-plan":{"apiKey":"sk-not-real"}}}');
  await srv.start(env);
});
after(async () => {
  await srv.stop();
});

const b64 = (s: string) => Buffer.from(s).toString('base64');

test('create → command (paths with spaces quoted) → RESULT.md appears → task done with the result', async () => {
  const lanes = (await call(BASE, 'GET', '/api/v1/desk/lanes')).body.lanes;
  assert.ok(lanes['token-plan'].models.includes('deepseek-v4-pro'));

  const attach = path.join(path.dirname(DESK), 'brief.md');
  fs.writeFileSync(attach, 'the brief');
  const created = await call(BASE, 'POST', '/api/v1/desk/tasks', {
    title: 'Second opinion on the cache plan',
    prompt: "Review the plan. Use $HOME and `backticks` and it's fine.",
    model: 'deepseek-v4-pro',
    filePaths: [attach],
    files: [{ name: 'notes.txt', contentBase64: b64('some notes') }],
    createdBy: { kind: 'service', name: 'debate', ref: 'wf-1' },
  });
  assert.equal(created.status, 201, created.text);
  const t = created.body.task;
  assert.equal(t.status, 'ready');
  assert.equal(t.lane, 'token-plan');
  assert.deepEqual(t.createdBy, { kind: 'service', name: 'debate', ref: 'wf-1' });
  assert.equal(t.folder, path.join(DESK, 'token-plan', t.id));
  assert.equal(fs.readFileSync(path.join(t.folder, 'brief.md'), 'utf8'), 'the brief');
  assert.equal(fs.readFileSync(path.join(t.folder, 'notes.txt'), 'utf8'), 'some notes');
  const taskMd = fs.readFileSync(path.join(t.folder, 'TASK.md'), 'utf8');
  assert.equal(taskMd, t.taskText);
  assert.ok(taskMd.includes('Review the plan.'));
  assert.ok(taskMd.includes(`Save your final answer to RESULT.md in this folder:\n${path.join(t.folder, 'RESULT.md')}`));
  assert.ok(taskMd.includes('- brief.md') && taskMd.includes('- notes.txt'));

  const quoted = `'${t.folder.replace(/'/g, `'\\''`)}'`;
  assert.equal(t.command, `cd ${quoted} && qwen -m token-plan/deepseek-v4-pro -i "$(cat TASK.md)"`);

  // Run the command exactly as the owner would, with a stand-in `qwen` that only records what it got.
  // PATH holds only the stand-in and the system folders, so the real qwen can never be reached.
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-fake-qwen-'));
  const out = path.join(bin, 'args.json');
  fs.writeFileSync(path.join(bin, 'qwen'), `#!/usr/bin/env node\nrequire('fs').writeFileSync(${JSON.stringify(out)}, JSON.stringify({ cwd: process.cwd(), args: process.argv.slice(2) }));\n`, { mode: 0o755 });
  const shell = fs.existsSync('/bin/zsh') ? '/bin/zsh' : '/bin/sh';
  execFileSync(shell, ['-c', t.command], { env: { PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: bin } });
  const got = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(fs.realpathSync(got.cwd), fs.realpathSync(t.folder));
  assert.deepEqual(got.args, ['-m', 'token-plan/deepseek-v4-pro', '-i', taskMd.trimEnd()]);

  assert.equal((await call(BASE, 'GET', `/api/v1/desk/tasks/${t.id}/result`)).status, 404);
  const handed = (await call(BASE, 'POST', `/api/v1/desk/tasks/${t.id}/handed-off`)).body.task;
  assert.equal(handed.status, 'handed_off');
  assert.ok(handed.handedOffAt);

  fs.writeFileSync(path.join(t.folder, 'RESULT.md'), '# Answer\n\nShip it.\n');
  const done = (await call(BASE, 'GET', `/api/v1/desk/tasks/${t.id}`)).body.task;
  assert.equal(done.status, 'done');
  assert.ok(done.doneAt);
  assert.equal(done.result.text, '# Answer\n\nShip it.\n');
  assert.equal(done.result.truncated, false);
  assert.equal((await call(BASE, 'GET', `/api/v1/desk/tasks/${t.id}/result`)).body.result.text, '# Answer\n\nShip it.\n');
  assert.equal((await call(BASE, 'POST', `/api/v1/desk/tasks/${t.id}/abandon`)).status, 409);
  assert.equal((await call(BASE, 'POST', `/api/v1/desk/tasks/${t.id}/handed-off`)).status, 409);

  // Persisted like every other collection: still there after a restart.
  await sleep(700);
  await srv.stop();
  await srv.start(env);
  const again = (await call(BASE, 'GET', '/api/v1/desk/tasks')).body.tasks.find((x: any) => x.id === t.id);
  assert.equal(again.status, 'done');
  assert.equal(again.result.text, '# Answer\n\nShip it.\n');
});

test('defaults, size limit, abandoned stays abandoned, symlinked RESULT.md is not followed', async () => {
  const mk = async (title: string) => (await call(BASE, 'POST', '/api/v1/desk/tasks', { title, prompt: 'p' })).body.task;
  const big = await mk('big');
  assert.equal(big.model, 'qwen3.8-max');
  assert.deepEqual(big.createdBy, { kind: 'owner' });
  fs.writeFileSync(path.join(big.folder, 'RESULT.md'), 'x'.repeat(300 * 1024));
  const bigDone = (await call(BASE, 'GET', `/api/v1/desk/tasks/${big.id}`)).body.task;
  assert.equal(bigDone.status, 'done');
  assert.equal(bigDone.result.truncated, true);
  assert.equal(bigDone.result.bytes, 300 * 1024);
  assert.equal(bigDone.result.text.length, 256 * 1024);

  const gone = await mk('gone');
  assert.equal((await call(BASE, 'POST', `/api/v1/desk/tasks/${gone.id}/abandon`)).body.task.status, 'abandoned');
  fs.writeFileSync(path.join(gone.folder, 'RESULT.md'), 'late');
  assert.equal((await call(BASE, 'GET', `/api/v1/desk/tasks/${gone.id}`)).body.task.status, 'abandoned');
  assert.ok(fs.existsSync(path.join(gone.folder, 'TASK.md')), 'abandoning keeps the folder');

  const link = await mk('link');
  fs.symlinkSync(path.join(qwenDir, 'settings.json'), path.join(link.folder, 'RESULT.md'));
  const still = (await call(BASE, 'GET', `/api/v1/desk/tasks/${link.id}`)).body.task;
  assert.equal(still.status, 'ready');
  assert.equal(still.result, null);
});

test('refusals: unknown model or lane, missing prompt, reserved names, files from the Qwen Code folder', async () => {
  const post = (body: object) => call(BASE, 'POST', '/api/v1/desk/tasks', { title: 't', prompt: 'p', ...body });
  assert.equal((await post({ model: 'qwen-plus' })).status, 400);
  assert.equal((await post({ lane: 'nope' })).status, 400);
  assert.equal((await post({ prompt: '  ' })).status, 400);
  assert.equal((await post({ files: [{ name: 'RESULT.md', contentBase64: b64('x') }] })).status, 400);
  assert.equal((await post({ files: [{ name: '.env', contentBase64: b64('x') }] })).status, 400);
  assert.equal((await post({ filePaths: ['relative.txt'] })).status, 400);
  const settings = await post({ filePaths: [path.join(qwenDir, 'settings.json')] });
  assert.equal(settings.status, 400);
  assert.match(settings.body.error, /settings or keys/);
  const before = (await call(BASE, 'GET', '/api/v1/desk/tasks')).body.tasks.length;
  assert.equal((await post({ files: [{ name: 'a.txt', contentBase64: b64('1') }, { name: 'A.txt', contentBase64: b64('2') }] })).status, 400);
  assert.equal((await call(BASE, 'GET', '/api/v1/desk/tasks')).body.tasks.length, before, 'a refused task leaves nothing behind');
});

test('the usage panel can ask for the whole month', async () => {
  const u = await call(BASE, 'GET', '/api/v1/usage/qwen-code?days=31');
  assert.equal(u.status, 200);
  assert.equal(u.body.monthlyCredits, 25000);
  assert.equal((await call(BASE, 'GET', '/api/v1/usage/qwen-code?days=0')).status, 400);
});

// The terms rule, checked in the code itself: interactive use only, never from a backend.
function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : sourceFiles(p);
    return /\.(ts|tsx|js|mjs)$/.test(e.name) ? [p] : [];
  });
}
const code = (file: string) => fs.readFileSync(file, 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');

test('no server code calls an Alibaba URL (the Model Studio trial is removed, owner 20 Nov), and none reads Qwen Code settings', () => {
  const files = [...sourceFiles(path.join(ROOT, 'server')), ...sourceFiles(path.join(ROOT, 'shared'))];
  const alibaba = files.filter((f) => /aliyuncs\.com|dashscope|alibabacloud\.com/i.test(code(f))).map((f) => path.relative(ROOT, f));
  assert.deepEqual(alibaba, [], 'no server code names an Alibaba host');
  for (const f of files) {
    const c = code(f);
    // The one exception (Run console B, owner 2 Dec): seatTools.ts WRITES a project settings file in NexusHub's own seat folder.
    if (path.relative(ROOT, f) === path.join('server', 'services', 'seatTools.ts')) { assert.doesNotMatch(c, /readFile|homedir|\.qwen['"`]\s*,\s*['"`]oauth|oauth_creds|~\//, 'seatTools.ts only writes in the seat folder'); continue; }
    assert.doesNotMatch(c, /settings\.json|oauth_creds/, `${path.relative(ROOT, f)} must not open Qwen Code's settings or keys`);
    assert.doesNotMatch(c, /(spawn|execFile|execFileSync|exec|execSync|fork)\s*\(\s*['"`][^'"`]*\bqwen\b/, `${path.relative(ROOT, f)} must not start qwen`);
    assert.doesNotMatch(c, /(spawn|execFile|execFileSync|exec|execSync|fork)\s*\(\s*['"`][^'"`]*\bagy\b/, `${path.relative(ROOT, f)} must not start agy (Antigravity is driven by the owner, 23 Nov)`);
  }
  for (const f of ['server/services/desk.ts', 'server/routes/desk.ts', 'web/src/studio/pages/TokenPlanDesk.tsx']) {
    const c = code(path.join(ROOT, f));
    assert.doesNotMatch(c, /child_process|\bspawn\(|\bexec(File)?(Sync)?\(|from ['"](node:)?https?['"]|undici|net\.ts|aliyuncs|dashscope/i, `${f} must not run tools or call out`);
    if (f.startsWith('server/')) assert.doesNotMatch(c, /\bfetch\(/, `${f} must not call any URL`);
  }
});
