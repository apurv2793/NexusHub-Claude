import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILT_IN } from '../shared/builtinRecipes.ts';
import type { Recipe } from '../shared/engine.ts';
import { dryRun, readBack, sentenceOf } from '../shared/recipeWords.ts';

// Chat redesign phase 8 (parts 17–19): block cards read as one sentence, the recipe reads back in plain words, and the
// ⟲ test run catches broken hand-offs and loops that cannot end early.
const names = { qwen: 'Qwen', agy: 'Antigravity' };
const R = (blocks: Recipe['blocks']): Recipe => ({ id: 't', name: 'Code review', version: 1, blocks });

test('a block card is one plain sentence with its parts', () => {
  assert.equal(sentenceOf({ id: 'fix', kind: 'ask', title: 'Fix', who: ['qwen'], sees: ['question', 'file:bug.md'], task: 'Write the fix' }, names), 'Qwen, seeing the question and the file bug.md, will write the fix');
  const r = R([{ id: 'fix', kind: 'ask', title: 'Fix' }, { id: 'ok', kind: 'check', title: 'Good?', rule: 'owner', back: 'fix', max: 3, task: 'Is the fix good?' }]);
  assert.equal(sentenceOf(r.blocks[1], names, r), 'You decide: Is the fix good? If not, back to "Fix" (at most 3 rounds).');
  assert.match(sentenceOf({ id: 'v', kind: 'verdict', title: 'V', by: 'vote' }), /never their own/);
  assert.match(sentenceOf({ id: 't', kind: 'tally', title: 'T', drafts: { threshold: 3, min: 2, max: 3 } }), /3\+ points drafts \(2–3 drafters\)/);
});

test('read-back is written from the blocks, with the extras', () => {
  const r: Recipe = { ...R([{ id: 'fix', kind: 'ask', title: 'Fix', who: ['qwen'], task: 'Write the fix', words: 300 }, { id: 'review', kind: 'ask', title: 'Review', who: ['agy'], sees: ['last'], task: 'Review the fix', ending: 'APPROVED or CHANGES' }]), fields: [{ name: 'repo', label: 'Which repo' }] };
  assert.equal(readBack(r, names), 'Code review (asks you first: Which repo):\n1. Fix: Qwen, seeing the question, will write the fix (under 300 words).\n2. Review: Antigravity, seeing the step before, will review the fix (end with "APPROVED or CHANGES").');
});

test('test run: every built-in reaches the end with no problems', () => {
  for (const r of BUILT_IN) { const t = dryRun(r); assert.deepEqual(t.problems, [], r.id); assert.ok(t.ok && t.trail.length > 0, r.id); }
});

test('test run catches a loop that cannot end early, a first step with nothing handed on, drafters with no tally', () => {
  const loop = dryRun(R([{ id: 'a', kind: 'askMany', title: 'Argue' }, { id: 'c', kind: 'check', title: 'Agreed?', rule: 'ready', back: 'a', max: 2 }]));
  assert.equal(loop.ok, false);
  assert.ok(loop.problems.some((p) => /never asks for it/.test(p)));
  assert.ok(loop.problems.some((p) => /ran to its round limit/.test(p)));
  assert.ok(dryRun(R([{ id: 'a', kind: 'ask', title: 'First', sees: ['last'] }])).problems.some((p) => /no step before it/.test(p)));
  assert.ok(dryRun(R([{ id: 'd', kind: 'askMany', title: 'Drafts', who: ['drafters'] }])).problems.some((p) => /no Tally before it/.test(p)));
  assert.match(dryRun(R([{ id: 'a', kind: 'ask', title: 'A' }, { id: 'c', kind: 'check', title: 'C', rule: 'owner', back: 'a' }])).problems[0], /round limit/);
});
