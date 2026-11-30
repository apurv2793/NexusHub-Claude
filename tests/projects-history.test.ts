import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { compareRows, runRows } from '../shared/history.ts';
import { call, testServer, projectFolder } from './helpers.ts';

// Phase 5e (PJ-1 A, PJ-2 A, PJ-3 A): a project's history rows, comparing two runs, the stays-inside switch, and
// reading one file of a run folder.
const at = (d: number) => `2026-11-${String(d).padStart(2, '0')}T10:00:00.000Z`;
const ans = (x: Record<string, unknown>) => ({ role: 'For', label: 'Claude', state: 'done', text: 'x', ...x });
const verdict = (f: number, g: number) => `Winner: For\nFor: ${f}\nAgainst: ${g}\nWhy: For had the numbers.`;
const debate = (id: string, d: number, extra: Record<string, unknown>, answers: Array<Record<string, unknown>>, rating: number | null) => ({
  id, title: `thread ${id}`, mode: 'debate', rounds: 1, slots: [{ label: 'Claude', model: 'opus' }, { label: 'Qwen' }], judge: { label: 'Laguna' }, ...extra,
  entries: [{ q: 'Ship weekly?', at: at(d), rating, answers }],
});

test('history rows: newest first, flags, partial tokens, verdict; compare shades the better side only when measured', () => {
  const one = debate('a', 23, {}, [ans({ tokens: 400, tokensIn: 600, ms: 4000 }), ans({ role: 'Against', label: 'Qwen', error: 'stopped by you', state: 'error', text: null }), ans({ role: 'Judge', label: 'Laguna', text: verdict(78, 60), tokens: 200, ms: 2000 })], 4);
  const two = debate('b', 25, { mixedLineup: true, judging: 'thorough' }, [ans({ tokens: 300, ms: 3000 }), ans({ role: 'Against', label: 'Qwen', text: 'y', tokens: 100, ms: 1000 }), ans({ role: 'Judge', label: 'Laguna', text: verdict(84, 70), tokens: 100, ms: 1000 })], 5);
  const [b, a] = runRows([one, two] as never);
  assert.equal(b.chatId, 'b', 'newest first');
  assert.deepEqual(a.flags, ['stopped turn']);
  assert.deepEqual(b.flags, ['mixed line-up']);
  assert.equal(a.tokens, 1200);
  assert.equal(a.measured, 2); assert.equal(a.turns, 2);
  assert.deepEqual(a.verdict, { winner: 'For', score: 78 });
  assert.equal(a.final, 'For had the numbers.');
  assert.equal(a.seats, 'Claude opus · Qwen · judge Laguna');
  const rows = Object.fromEntries(compareRows(a, b).map((r) => [r.label, r]));
  assert.equal(rows.Verdict.better, 'b');
  assert.equal(rows['Your rating'].better, 'b');
  assert.equal(rows.Tokens.better, 'b', 'both fully measured: fewer is better');
  assert.equal(rows.Time.better, 'b');
  assert.equal(rows.Judging.b, 'Thorough');
  const partial = runRows([debate('c', 20, {}, [ans({ tokens: 10 }), ans({ role: 'Against', label: 'Qwen', text: 'z' })], null)] as never)[0];
  assert.match(compareRows(partial, b).find((r) => r.label === 'Tokens')?.a ?? '', /1 of 2 turns measured/);
  assert.equal(compareRows(partial, b).find((r) => r.label === 'Tokens')?.better, undefined, 'partly measured: no winner');
});

const srv = testServer(3913);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-proj-'));
const W = '/api/v1/workspace';
before(() => srv.start({ NEXUSHUB_RUNS_DIR: path.join(dir, 'runs'), NEXUSHUB_WORKSPACE_FILE: path.join(dir, 'workspace.json') }));
after(() => srv.stop());
const cloud = { role: 'AI', key: 'cloud:claude', label: 'Claude', kind: 'cloud' };
const local = { role: 'AI', key: 'local:ollama-macbook/stub', label: 'Stub', kind: 'local' };
const proj = (extra: Record<string, unknown>) => call(srv.base, 'POST', `${W}/projects`, { name: 'P', goal: 'G', folder: projectFolder(), ...extra });

test('stays inside: set on a project, refused with cloud in its team or threads; Manifold is locked on', async () => {
  assert.equal((await proj({ staysInside: true, team: [cloud] })).status, 400);
  const p = (await proj({ staysInside: true, team: [local] })).body.project;
  assert.equal(p.staysInside, true);
  assert.equal((await call(srv.base, 'POST', `${W}/chats`, { title: 'c', mode: 'single', slots: [cloud], projectId: p.id })).status, 400, 'a cloud chat is refused');
  const q = (await proj({})).body.project;
  await call(srv.base, 'POST', `${W}/chats`, { title: 'c', mode: 'single', slots: [cloud], projectId: q.id });
  assert.equal((await call(srv.base, 'PATCH', `${W}/projects/${q.id}`, { staysInside: true })).status, 409, 'a thread uses cloud');
  const r = (await proj({})).body.project;
  assert.equal((await call(srv.base, 'PATCH', `${W}/projects/${r.id}`, { staysInside: true })).body.project.staysInside, true);
  assert.equal((await call(srv.base, 'PATCH', `${W}/projects/${r.id}`, { staysInside: false })).body.project.staysInside, false);
  const m = (await proj({ product: 'Manifold' })).body.project;
  assert.equal((await call(srv.base, 'PATCH', `${W}/projects/${m.id}`, { staysInside: false })).status, 400);
});

test('a run-folder file can be read; paths outside the folder are refused', async () => {
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: 'files', mode: 'single', slots: [local] })).body.chat;
  await call(srv.base, 'POST', `${W}/chats/${c.id}/entries`, { q: 'What is in the folder?' });
  const read = (p: string) => call(srv.base, 'GET', `${W}/chats/${c.id}/files/read?path=${encodeURIComponent(p)}`);
  assert.equal((await read('q01/question.md')).body.text, 'What is in the folder?\n');
  assert.equal((await read('../workspace.json')).status, 400);
  assert.equal((await read('/etc/hosts')).status, 400);
  assert.equal((await read('q01/nope.md')).status, 404);
});
