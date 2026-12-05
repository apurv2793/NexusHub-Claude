import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerName, checkCard, deskInput, DEFAULT_CARDS, dockCols, fill, pointerLine } from '../shared/dock.ts';

test('default cards: Qwen, Antigravity, Kimi, Claude Code, all valid', () => {
  assert.deepEqual(DEFAULT_CARDS.map((c) => c.id), ['qwen', 'agy', 'kimi', 'claude-code']);
  for (const c of DEFAULT_CARDS) assert.equal(checkCard(c), null, c.id);
});

test('the lines NexusHub types: per chat, never a line end, the answer file named', () => {
  assert.equal(answerName('qwen', 'chat-1'), 'qwen.chat-1.answer.md');
  assert.equal(pointerLine('agy', 'chat-1'), 'Read in.chat-1.md in this folder and follow it. Save your full answer, and nothing else, to agy.chat-1.answer.md in this folder.');
  const [q, a, k, c] = DEFAULT_CARDS;
  assert.equal(fill(q.start, 'qwen', 'qwen', 'c1'), `qwen -i "${pointerLine('qwen', 'c1')}"`);
  assert.equal(fill(a.start, 'agy', 'agy', 'c1'), `agy --mode=accept-edits -i "${pointerLine('agy', 'c1')}"`);
  assert.equal(fill(k.start, 'kimi', 'kimi', 'c1'), 'kimi', 'Kimi: start command only; the pointer goes once it runs');
  assert.equal(fill(c.start, 'claude', 'claude-code', 'c1'), `claude "${pointerLine('claude-code', 'c1')}"`);
  for (const x of DEFAULT_CARDS) assert.doesNotMatch(fill(x.start, x.bin, x.id, 'c1'), /[\r\n]/);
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

// Window per chat (owner, 5 Dec): Qwen and Claude start the chat's window with the chat's own session and resume it
// when the window is reopened after a restart; Antigravity and Kimi get the memory note instead.
test('sessions: Qwen and Claude keep their own per chat; Antigravity and Kimi have none', () => {
  const [q, a, k, c] = DEFAULT_CARDS;
  assert.equal(fill(q.sessionStart!, 'qwen', 'qwen', 'c1', 'S1'), `qwen --session-id S1 -i "${pointerLine('qwen', 'c1')}"`);
  assert.equal(fill(q.resume!, 'qwen', 'qwen', 'c1', 'S1'), `qwen --resume S1 -i "${pointerLine('qwen', 'c1')}"`);
  assert.equal(fill(c.sessionStart!, 'claude', 'claude-code', 'c1', 'S2'), `claude --session-id S2 "${pointerLine('claude-code', 'c1')}"`);
  assert.equal(fill(c.resume!, 'claude', 'claude-code', 'c1', 'S2'), `claude --resume S2 "${pointerLine('claude-code', 'c1')}"`);
  assert.deepEqual([a.resume, k.resume], [undefined, undefined]);
});

test('session fields are checked too', () => {
  const ok = { id: 'gemini-cli', name: 'Gemini CLI', color: '#9b8cff', bin: 'gemini', start: '{bin} -i "{line}"' };
  const r = { ...ok, sessionStart: '{bin} --session-id {session} -i "{line}"', resume: '{bin} --resume {session} -i "{line}"' };
  assert.equal(checkCard(r), null);
  assert.match(checkCard({ ...ok, sessionStart: r.sessionStart }) ?? '', /both/, 'a session start needs its resume');
  assert.match(checkCard({ ...r, resume: '{bin} --resume -i "{line}"' }) ?? '', /\{session\}/);
  assert.match(checkCard({ ...r, sessionStart: '{bin} --session-id {session} -i "{line}" && rm x' }) ?? '', /not allowed/);
  assert.equal(checkCard({ ...ok, memory: 'both', quit: '/exit' }), null, 'old saved cards (memory, quit) still load');
});

test('in.md: the question alone when there is nothing else; otherwise memory, knowledge, then this turn', () => {
  assert.equal(deskInput('', [], 'Q?'), 'Q?');
  const t = deskInput('## 01-positions\nWeekly.', [{ title: 'Code (CodeGraph)', text: 'fn a()' }], 'Q?');
  assert.ok(t.indexOf('# Your memory of this chat') < t.indexOf('Weekly.'));
  assert.ok(t.indexOf('Weekly.') < t.indexOf('# Code (CodeGraph)'));
  assert.ok(t.indexOf('fn a()') < t.indexOf('# This turn'));
  assert.ok(t.trimEnd().endsWith('Q?'));
});
