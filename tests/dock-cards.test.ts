import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerName, checkCard, DEFAULT_CARDS, dockCols, pointerLine, startLine } from '../shared/dock.ts';

test('default cards: Qwen, Antigravity, Kimi, Claude Code, all valid', () => {
  assert.deepEqual(DEFAULT_CARDS.map((c) => c.id), ['qwen', 'agy', 'kimi', 'claude-code']);
  for (const c of DEFAULT_CARDS) assert.equal(checkCard(c), null, c.id);
});

test('the lines NexusHub types: never a line end, the answer file named', () => {
  assert.equal(answerName('qwen'), 'qwen.answer.md');
  assert.equal(pointerLine('agy'), 'Read in.md in this folder and follow it. Save your full answer, and nothing else, to agy.answer.md in this folder.');
  const [q, a, k, c] = DEFAULT_CARDS;
  assert.equal(startLine(q, 'qwen'), `qwen -i "${pointerLine('qwen')}"`);
  assert.equal(startLine(a, 'agy'), `agy --mode=accept-edits -i "${pointerLine('agy')}"`);
  assert.equal(startLine(k, 'kimi'), 'kimi', 'Kimi: start command only; the pointer goes once it runs');
  assert.equal(startLine(c, 'claude'), `claude "${pointerLine('claude-code')}"`);
  for (const x of DEFAULT_CARDS) assert.doesNotMatch(startLine(x, x.bin), /[\r\n]/);
});

test('a card is checked before it is saved', () => {
  const ok = { id: 'gemini-cli', name: 'Gemini CLI', color: '#9b8cff', bin: 'gemini', start: '{bin} -i "{line}"' };
  assert.equal(checkCard(ok), null);
  assert.match(checkCard({ ...ok, id: 'Bad Id' }) ?? '', /id/);
  assert.match(checkCard({ ...ok, start: '{bin} -i' }) ?? '', /\{line\}/);
  assert.equal(checkCard({ ...ok, start: '{bin}', launchOnly: true }), null, 'launch-only tools need no {line}');
  assert.match(checkCard({ ...ok, start: '{bin} -i "{line}"; rm -rf ~' }) ?? '', /not allowed/);
  assert.match(checkCard({ ...ok, start: '{bin} $(whoami) "{line}"' }) ?? '', /not allowed/);
  assert.match(checkCard({ ...ok, bin: 'gem ini' }) ?? '', /program/);
  assert.match(checkCard({ ...ok, color: 'red' }) ?? '', /colour/);
  assert.match(checkCard({ ...ok, settings: 'other' }) ?? '', /settings/);
  assert.match(checkCard(null) ?? '', /card/);
});

test('grid: 1–4 side by side, 5–6 three columns, more than 6 tabs (0)', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 9].map(dockCols), [1, 2, 3, 4, 3, 3, 0, 0]);
});
