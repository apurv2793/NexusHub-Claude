import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accepts, readyOf, signOf, stepKey, tally, voteOf } from '../shared/blocks.ts';

// Chat redesign phase 3 (spec §3): the structured lines NexusHub reads from answers. Lenient about formatting
// (bold, bullets, case, dashes), strict about meaning: the LAST ready line counts, own points never count.
test('READY / NOT YET: the last such line wins, with its reason', () => {
  assert.deepEqual(readyOf('My case…\n\nREADY — we agree on weekly releases.'), { ready: true, why: 'we agree on weekly releases.' });
  assert.deepEqual(readyOf('**NOT YET**: the rollback plan is missing'), { ready: false, why: 'the rollback plan is missing' });
  assert.deepEqual(readyOf('I said READY earlier but\n- not yet - one gap left'), { ready: false, why: 'one gap left' });
  assert.equal(readyOf('No ending at all.'), null);
  assert.equal(readyOf('Already ready to go, but'), null, 'a word in a sentence is not an ending');
});

test('"I accept" lines: who and which point; the AI names are matched to the dock ids', () => {
  const t = 'Points.\nI accept: Qwen – weekly releases are safer\n* I accept: claude-code - keep a rollback plan\nI accept: Nobody – x\nI accept Kimi: no colon form';
  assert.deepEqual(accepts(t, { qwen: 'Qwen', 'claude-code': 'Claude', kimi: 'Kimi' }), [
    { of: 'qwen', point: 'weekly releases are safer' },
    { of: 'claude-code', point: 'keep a rollback plan' },
  ]);
});

test('tally: points accepted by the OTHERS only, each point once per accepter', () => {
  const names = { qwen: 'Qwen', agy: 'Antigravity', kimi: 'Kimi' };
  const t = tally({
    qwen: 'I accept: Antigravity – A1\nI accept: Qwen – my own point never counts\nI accept: Antigravity – A1',
    agy: 'I accept: Qwen – Q1\nI accept: Qwen – Q2\nI accept: Kimi – K1',
    kimi: 'I accept: Qwen – Q1\nI accept: Antigravity – A2',
  }, names);
  assert.deepEqual(t.count, { qwen: 2, agy: 2, kimi: 1 }, 'qwen: Q1 + Q2 (Q1 twice counts once as a point), agy: A1 + A2, kimi: K1');
  assert.deepEqual(t.points.qwen.map((p) => p.point).sort(), ['Q1', 'Q2']);
  assert.deepEqual(t.points.qwen.find((p) => p.point === 'Q1')?.by.sort(), ['agy', 'kimi']);
});

test('vote and sign lines', () => {
  assert.equal(voteOf('Reasons…\nVOTE: draft B', ['A', 'B', 'C']), 'B');
  assert.equal(voteOf('vote: c', ['A', 'B', 'C']), 'C');
  assert.equal(voteOf('VOTE: D', ['A', 'B']), null);
  assert.deepEqual(signOf('SIGN: yes'), { sign: 'yes', objection: '' });
  assert.deepEqual(signOf('SIGN: yes with objection — the budget line is vague'), { sign: 'objection', objection: 'the budget line is vague' });
  assert.deepEqual(signOf('**SIGN: no**'), { sign: 'no', objection: '' });
  assert.equal(signOf('I sign it'), null);
});

test('step keys: two digits, the block id, a round suffix inside loops', () => {
  assert.equal(stepKey(0, 'positions'), '01-positions');
  assert.equal(stepKey(1, 'standoff', 1), '02-standoff');
  assert.equal(stepKey(1, 'standoff', 3), '02-standoff-r3');
});
