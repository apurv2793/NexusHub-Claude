import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';
import { compareVersions, trackRuns, versionStats, versionsOf } from '../shared/trackRecord.ts';

// Phase 6c (RC-3): a recipe's track record from the chats that ran it: stats per version, the run list, two versions
// side by side. Unmeasured numbers stay "—"; nothing is guessed.
const at = (d: number) => `2026-11-2${d}T10:00:00.000Z`;
const ans = (role: string, text: string, extra: Record<string, unknown> = {}) => ({ role, label: 'Stub', state: 'done', text, ms: 1000, tokens: 500, tokensIn: 500, ...extra });
const chat = (id: string, label: string, d: number, entries: any[], recipeId = 'recipe-a') => ({ id, title: `run ${id}`, mode: 'recipe', rounds: 1, slots: [{ label: 'Stub' }], judge: null,
  recipe: { id: recipeId, title: 'Review', label }, projectId: null, movedAt: null, createdAt: at(d), updatedAt: at(d), entries });
const chats = [
  chat('c1', 'v1 · published', 1, [{ q: 'Q1', at: at(1), rating: 4, answers: [ans('Draft', 'd'), ans('Review', 'ok\nScore: 70'), ans('Review', 'better\nScore: 90')] }]),
  chat('c2', 'v1 · published', 2, [{ q: 'Q2', at: at(2), rating: 2, answers: [ans('Draft', 'd'), ans('Review', 'Score: 60', { tokens: null, tokensIn: null })] }]),
  chat('c3', 'v2 · published', 3, [{ q: 'Q3', at: at(3), rating: null, answers: [ans('Draft', 'd', { error: 'stopped by you · a late answer is ignored', state: 'error' }), ans('Review', 'no score here')] }]),
  chat('c4', 'v1.2 draft (test run)', 4, [{ q: 'Q4', at: at(4), rating: 5, answers: [ans('Draft', 'd')] }]),
  chat('x1', 'v1 · published', 5, [{ q: 'other', at: at(5), answers: [] }], 'recipe-b'),
];

test('runs carry their version, the last "Score: N" and whether it was a test run', () => {
  const runs = trackRuns(chats, 'recipe-a');
  assert.deepEqual(runs.map((r) => [r.chatId, r.version, r.test, r.score]), [['c4', 'v1.2 draft', true, null], ['c3', 'v2 · published', false, null], ['c2', 'v1 · published', false, 60], ['c1', 'v1 · published', false, 90]]);
  assert.deepEqual(versionsOf(runs), ['v1 · published', 'v1.2 draft', 'v2 · published']);
});

test('stats per version: ★ average of rated runs, score average, tokens only from fully measured runs, flags counted', () => {
  const runs = trackRuns(chats, 'recipe-a');
  const v1 = versionStats(runs.filter((r) => r.version === 'v1 · published'));
  assert.equal(v1.runs, 2);
  assert.equal(v1.stars, 3);
  assert.equal(v1.rated, 2);
  assert.equal(v1.score, 75);
  assert.equal(v1.tokens, 3000, 'c1 only: c2 has a turn without a count');
  assert.equal(v1.measured, 1);
  const v2 = versionStats(runs.filter((r) => r.version === 'v2 · published'));
  assert.equal(v2.stars, null);
  assert.equal(v2.score, null);
  assert.equal(v2.flags['stopped turn'], 1);
  const rows = compareVersions(v1, v2);
  assert.equal(rows.find((r) => r.label === 'Your rating')?.better, undefined, 'v2 has no rating: no winner shaded');
  assert.match(rows.find((r) => r.label === 'Tokens per run')?.a ?? '', /1 of 2 runs measured/);
  assert.equal(compareVersions(v1, versionStats(runs.filter((r) => r.test))).find((r) => r.label === 'Your rating')?.better, 'b');
});

// ---- server
const srv = testServer(3917);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-track-'));
const wsFile = path.join(dir, 'workspace.json');
fs.writeFileSync(wsFile, JSON.stringify({ projects: [], undo: null, chats }));
before(async () => { await srv.start({ NEXUSHUB_RUNS_DIR: path.join(dir, 'runs'), NEXUSHUB_WORKSPACE_FILE: wsFile }); });
after(async () => { await srv.stop(); });

test('the track record of one recipe lists only its own runs', async () => {
  const r = await call(srv.base, 'GET', '/api/v1/workspace/recipes/recipe-a/track');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.runs.map((x: any) => x.chatId), ['c4', 'c3', 'c2', 'c1']);
  assert.deepEqual((await call(srv.base, 'GET', '/api/v1/workspace/recipes/nope/track')).body.runs, []);
});
