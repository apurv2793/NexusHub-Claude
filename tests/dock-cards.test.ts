import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerName, checkCard, deskInput, DEFAULT_CARDS, dockCols, fill, pointerLine, startLine } from '../shared/dock.ts';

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

// Phase 2 (owner, 5 Dec, spec §4.1): how each card remembers a chat, and what goes into in.md.
test('memory: Qwen and Claude resume their own sessions (and keep the note); Kimi and Antigravity use the note', () => {
  const m = Object.fromEntries(DEFAULT_CARDS.map((c) => [c.id, c.memory]));
  assert.deepEqual(m, { qwen: 'both', agy: 'note', kimi: 'note', 'claude-code': 'both' });
  const [q, a, k, c] = DEFAULT_CARDS;
  assert.equal(fill(q.sessionStart!, 'qwen', 'qwen', 'S1'), `qwen --session-id S1 -i "${pointerLine('qwen')}"`);
  assert.equal(fill(q.resume!, 'qwen', 'qwen', 'S1'), `qwen --resume S1 -i "${pointerLine('qwen')}"`);
  assert.equal(fill(c.sessionStart!, 'claude', 'claude-code', 'S2'), `claude --session-id S2 "${pointerLine('claude-code')}"`);
  assert.equal(fill(c.resume!, 'claude', 'claude-code', 'S2'), `claude --resume S2 "${pointerLine('claude-code')}"`);
  assert.equal(q.quit, '/quit');
  assert.equal(c.quit, '/exit');
  assert.equal(a.quit, undefined, 'Antigravity: no quit until the owner has checked it');
  assert.equal(k.quit, undefined, 'Kimi: no quit until checked');
});

test('memory fields are checked too', () => {
  const ok = { id: 'gemini-cli', name: 'Gemini CLI', color: '#9b8cff', bin: 'gemini', start: '{bin} -i "{line}"' };
  assert.equal(checkCard({ ...ok, memory: 'note' }), null);
  assert.match(checkCard({ ...ok, memory: 'magic' }) ?? '', /memory/);
  assert.match(checkCard({ ...ok, memory: 'both' }) ?? '', /resume/, 'resume needs its two commands');
  const r = { ...ok, memory: 'both', sessionStart: '{bin} --session-id {session} -i "{line}"', resume: '{bin} --resume {session} -i "{line}"' };
  assert.equal(checkCard(r), null);
  assert.match(checkCard({ ...r, resume: '{bin} --resume -i "{line}"' }) ?? '', /\{session\}/);
  assert.match(checkCard({ ...r, sessionStart: '{bin} --session-id {session} -i "{line}" && rm x' }) ?? '', /not allowed/);
  assert.equal(checkCard({ ...r, quit: '/exit' }), null);
  assert.match(checkCard({ ...r, quit: 'exit; rm -rf ~' }) ?? '', /quit/);
});

test('in.md: the question alone when there is nothing else; otherwise memory, knowledge, then this turn', () => {
  assert.equal(deskInput('', [], 'Q?'), 'Q?');
  const t = deskInput('## 01-positions\nWeekly.', [{ title: 'Code (CodeGraph)', text: 'fn a()' }], 'Q?');
  assert.ok(t.indexOf('# Your memory of this chat') < t.indexOf('Weekly.'));
  assert.ok(t.indexOf('Weekly.') < t.indexOf('# Code (CodeGraph)'));
  assert.ok(t.indexOf('fn a()') < t.indexOf('# This turn'));
  assert.ok(t.trimEnd().endsWith('Q?'));
});
