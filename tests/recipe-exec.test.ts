import assert from 'node:assert/strict';
import { test } from 'node:test';
import { finalText, runUnattended, stagePrompt, unattendedProblems, type AskStage } from '../shared/recipeExec.ts';
import type { RecipeBody, Stage } from '../shared/recipes.ts';

// Product extras step 2 (design §2.1): a recipe runs with nobody watching — for a product's call or an exam — walking
// the same stages, decisions and loops as a recipe chat. Fake AIs only.
const st = (id: string, x: Partial<Stage> = {}): Stage => ({ id, kind: 'ai', name: id, ai: 'qwen3.8:27b', role: id, gets: '', handsOn: '', tools: [], timeLimitMin: 10, x: 0, y: 0, ...x });
const body = (stages: Stage[], links: RecipeBody['links']): RecipeBody => ({ title: 'R', stages, links, chatView: { turn: '', view: '', result: '', terminal: '' } });
const fake = (answers: Record<string, string[]>, seen: Array<[string, string]> = []): AskStage => async (ai, prompt) => {
  const who = Object.keys(answers).find((k) => prompt.includes(`[Recipe · ${k}`))!;
  seen.push([who, prompt]);
  return { text: answers[who].shift() ?? 'done', by: ai };
};

test('a straight line: each stage sees the one before; the last one is the answer', async () => {
  const b = body([st('Draft'), st('Polish')], [{ from: 'Draft', to: 'Polish', kind: 'hands on' }]);
  const seen: Array<[string, string]> = [];
  const r = await runUnattended(b, 'Write a tagline', 60_000, fake({ Draft: ['rough tagline'], Polish: ['final tagline'] }, seen));
  assert.equal(r.text, 'final tagline');
  assert.deepEqual(r.stages.map((s) => s.stage), ['Draft', 'Polish']);
  assert.match(seen[0][1], /Write a tagline/);
  assert.match(seen[1][1], /The Draft stage wrote:\nrough tagline/);
});

test('a decision follows its yes/no arrow', async () => {
  const b = body([st('Check', { kind: 'decision', rule: 'Is it safe?' }), st('Ship'), st('Fix')],
    [{ from: 'Check', to: 'Ship', kind: 'yes' }, { from: 'Check', to: 'Fix', kind: 'no' }]);
  const r = await runUnattended(b, 'q', 60_000, fake({ Check: ['no, it leaks'], Ship: ['shipped'], Fix: ['fixed it'] }));
  assert.equal(r.text, 'fixed it');
});

test('a send-back loop runs at most its rounds, then moves on', async () => {
  const b = body([st('Write'), st('Review'), st('Done')], [
    { from: 'Write', to: 'Review', kind: 'hands on' },
    { from: 'Review', to: 'Write', kind: 'send back', maxRounds: 1, when: { score: '<', n: 80 } },
    { from: 'Review', to: 'Done', kind: 'hands on', when: { score: '>=', n: 80 } },
  ]);
  const r = await runUnattended(b, 'q', 60_000, fake({ Write: ['v1', 'v2'], Review: ['weak. Score: 40', 'good. Score: 90'], Done: ['the answer'] }));
  assert.deepEqual(r.stages.map((s) => s.stage), ['Write', 'Review', 'Write', 'Review', 'Done']);
  assert.equal(r.text, 'the answer');
});

test('it never waits: a missing score, a failing stage or the time limit stops it with the reason', async () => {
  const scored = body([st('A'), st('B')], [{ from: 'A', to: 'B', kind: 'hands on', when: { score: '>=', n: 50 } }]);
  await assert.rejects(runUnattended(scored, 'q', 60_000, fake({ A: ['no score here'], B: [] })), /no "Score: N" line/);
  const one = body([st('A')], []);
  await assert.rejects(runUnattended(one, 'q', 60_000, async () => { throw new Error('model down'); }), /A failed: model down/);
  let t = 0;
  const slow: AskStage = async () => { t += 70_000; return { text: 'x', by: 'm' }; };
  const two = body([st('A'), st('B')], [{ from: 'A', to: 'B', kind: 'hands on' }]);
  await assert.rejects(runUnattended(two, 'q', 60_000, slow, () => t), /ran past its 60 s limit/);
});

test('what can run unattended: no You or tool stages, no hand-driven tools; Claude only where data may leave', () => {
  const ok = body([st('A'), st('B', { ai: 'cloud:claude' })], []);
  assert.deepEqual(unattendedProblems(ok, true), []);
  assert.match(unattendedProblems(ok, false).join(), /B uses Claude, but this product's data stays inside NexusHub/);
  const bad = body([st('Me', { kind: 'you', ai: 'you' }), st('Q', { ai: 'cloud:alibaba' }), st('T', { kind: 'tool' })], []);
  const p = unattendedProblems(bad, true).join(' | ');
  assert.match(p, /Me is your own turn/);
  assert.match(p, /Q uses alibaba, which you drive by hand/);
  assert.match(p, /tool stage/);
});

test('the final answer is the stage that hands nothing on', () => {
  const b = body([st('A'), st('B')], [{ from: 'A', to: 'B', kind: 'hands on' }]);
  assert.equal(finalText(b, [{ stage: 'A', state: 'done', text: 'a', from: null, via: null }, { stage: 'B', state: 'done', text: 'b', from: 0, via: 0 }]), 'b');
  assert.match(stagePrompt(b, [{ stage: 'A', state: 'pending', text: null, from: null, via: null }], 0, 'hello?'), /Question: hello\?/);
});
