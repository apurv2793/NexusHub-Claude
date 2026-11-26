import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { readScores, scoredRounds, sheetFor } from '../shared/judging.ts';
import { call, openAiStub, sleep, testServer, type Stub } from './helpers.ts';

// Phase 5b (EC-4, owner 24 Nov): Standard / Thorough judging on one 4×25 sheet, round scores as judge-seat turns,
// a written verdict in the run folder, and the owner's ★ run rating.
const srv = testServer(3910);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-judge-'));
const runs = path.join(dir, 'runs');
const W = '/api/v1/workspace';
let stub: Stub;
let verdictText = 'Winner: For\nFor: answers 20, evidence 18, reasoning 19, other side 17\nAgainst: answers 15, evidence 14, reasoning 16, other side 18\nWhy: For had the numbers.';
const local = (role: string) => ({ role, key: 'local:ollama-macbook/stub-model', label: `Stub ${role}`, kind: 'local' });

before(async () => {
  stub = await openAiStub({
    ps: [{ name: 'stub-model', size_vram: 1e9 }],
    reply: (b) => (b.includes('you are the judge · score') ? 'For: 71\nAgainst: 66\nWhy: For ahead on evidence.' : b.includes('you are the judge]') ? verdictText : b.includes('[Debate · Against') ? 'AGAINST answer' : 'FOR answer'),
  });
  await srv.start({ NEXUSHUB_RUNS_DIR: runs, NEXUSHUB_WORKSPACE_FILE: path.join(dir, 'workspace.json') });
  assert.equal((await call(srv.base, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: stub.origin })).status, 200);
});
after(async () => { await srv.stop(); stub.close(); });

const chatOf = async (id: string) => (await call(srv.base, 'GET', `${W}/chats/${id}`)).body.chat;
async function until(id: string, ok: (c: any) => boolean, ms = 15_000) {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(120)) { const c = await chatOf(id); if (ok(c)) return c; }
  throw new Error(`not reached: ${JSON.stringify((await chatOf(id)).entries[0].answers.map((a: any) => [a.round, a.role, a.state]))}`);
}
async function debate(extra: Record<string, unknown> = {}, run = true) {
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: 'judge', mode: 'debate', rounds: 3, review: 'auto', slots: [local('For'), local('Against')], judge: local('Judge'), ...extra })).body.chat;
  await call(srv.base, 'POST', `${W}/chats/${c.id}/entries`, { q: 'Ship weekly?' });
  if (run) await call(srv.base, 'POST', `${W}/chats/${c.id}/run`, { n: 0 });
  return c.id as string;
}
const allDone = (c: any) => c.entries[0].answers.every((a: any) => a.state === 'done');
const plan = (c: any) => c.entries[0].answers.map((a: any) => `${a.role}${a.round}`).join(' ');

test('the sheet reader: criteria, totals, winner; anything off the sheet is not scored', () => {
  const v = readScores(verdictText, ['For', 'Against'], true);
  assert.equal(v?.winner, 'For');
  assert.deepEqual(v?.sides.For, { total: 74, parts: [20, 18, 19, 17] });
  assert.equal(v?.sides.Against.total, 63);
  assert.equal(v?.why, 'For had the numbers.');
  assert.equal(readScores('For: 71\nAgainst: 66\nWhy: x', ['For', 'Against'], false)?.sides.Against.total, 66);
  assert.equal(readScores('**Winner:** Draw\n**For:** 50\n**Against:** 50', ['For', 'Against'], true)?.winner, 'Draw');
  assert.equal(readScores('For: 71\nWhy: x', ['For', 'Against'], false), null, 'a side missing');
  assert.equal(readScores('For: answers 30, evidence 1, reasoning 1, other side 1\nAgainst: 50', ['For', 'Against'], false), null, 'a criterion over 25');
  assert.equal(readScores('For: 71\nAgainst: 66', ['For', 'Against'], true), null, 'a verdict without a winner');
  assert.equal(readScores('For wins, clearly.', ['For', 'Against'], true), null);
  assert.deepEqual(scoredRounds('standard', 3), [2]);
  assert.deepEqual(scoredRounds('thorough', 3), [1, 2]);
  assert.deepEqual(scoredRounds('standard', 2), []);
  assert.match(sheetFor('standard', ['For', 'Against'], false), /For: N\n/);
  assert.match(sheetFor('thorough', ['For', 'Against'], false), /For: answers N, evidence N/);
});

test('Standard: one round score after round 2; prompts carry the sheet; speakers never see a score', async () => {
  const id = await debate();
  assert.equal(plan(await chatOf(id)), 'For1 Against1 For2 Against2 Score2 For3 Against3 Judge3');
  const from = stub.bodies.length;
  await until(id, allDone);
  const sent = stub.bodies.slice(from);
  assert.ok(sent.some((b) => b.includes('score round 2 of 3') && b.includes('For: N')), 'score prompt with the short sheet');
  assert.ok(sent.some((b) => b.includes('you are the judge]') && b.includes('Winner: For or Against or Draw')), 'verdict prompt with the full sheet');
  assert.ok(sent.filter((b) => b.includes('[Debate · For') || b.includes('[Debate · Against')).every((b) => !b.includes('For ahead on evidence')), 'no score quoted to a speaker');
  const v = fs.readFileSync(path.join(runs, id, 'q01', 'verdict.md'), 'utf8');
  assert.match(v, /Winner: For/);
  assert.match(v, /For 74 · Against 63/);
  assert.match(v, /Round 2: For 71 · Against 66/);
  assert.match(v, /Standard/);
  assert.ok((await call(srv.base, 'GET', `${W}/chats/${id}/files`)).body.files.some((f: any) => f.name === 'Question 1 · verdict'));
});

test('Thorough scores rounds 1 and 2; switching level mid-run re-plans only the turns not yet started', async () => {
  assert.equal(plan(await chatOf(await debate({ judging: 'thorough' }, false))), 'For1 Against1 Score1 For2 Against2 Score2 For3 Against3 Judge3');
  const id = await debate({}, false);
  assert.equal((await call(srv.base, 'PATCH', `${W}/chats/${id}`, { judging: 'loud' })).status, 400);
  const c = (await call(srv.base, 'PATCH', `${W}/chats/${id}`, { judging: 'thorough' })).body.chat;
  assert.equal(c.judging, 'thorough');
  assert.equal(plan(c), 'For1 Against1 Score1 For2 Against2 Score2 For3 Against3 Judge3');
  assert.equal(plan((await call(srv.base, 'PATCH', `${W}/chats/${id}`, { judging: 'standard' })).body.chat), 'For1 Against1 For2 Against2 Score2 For3 Against3 Judge3');
});

test('a judge reply off the sheet is flagged in the report, never scored', async () => {
  verdictText = 'For wins, I think.';
  const id = await debate({ rounds: 1 });
  await until(id, allDone);
  const v = fs.readFileSync(path.join(runs, id, 'q01', 'verdict.md'), 'utf8');
  assert.match(v, /did not fit the scoring sheet/);
  assert.match(v, /For wins, I think\./);
  assert.doesNotMatch(v, /Winner:/);
});

test('the owner rates a question 1–5 ★; it lands in run.json', async () => {
  const id = await debate({}, false);
  assert.equal((await call(srv.base, 'PUT', `${W}/chats/${id}/entries/0/rating`, { rating: 6 })).status, 400);
  assert.equal((await call(srv.base, 'PUT', `${W}/chats/${id}/entries/0/rating`, { rating: 4 })).body.chat.entries[0].rating, 4);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(runs, id, 'run.json'), 'utf8')).ratings, [4]);
  assert.equal((await call(srv.base, 'PUT', `${W}/chats/${id}/entries/0/rating`, { rating: null })).body.chat.entries[0].rating, null);
});
