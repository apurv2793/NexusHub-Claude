import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILT_IN } from '../shared/builtinRecipes.ts';
import { type Action, begin, continueWith, type Ctx, dropAi, followUp, onAnswer, onOwner, swapAi, withFirstInputs } from '../shared/engine.ts';

// Chat redesign phase 5 (spec §5.2 parts 9, 11; §5.1 part 5): countdown with Hold, follow-ups, swapping an AI,
// and edited previews.
const R = (id: string) => BUILT_IN.find((r) => r.id === id)!;
const ctx = (x: Partial<Ctx> = {}): Ctx => ({ question: 'Ship weekly?', ais: ['qwen', 'agy'], names: { qwen: 'Qwen', agy: 'Antigravity', kimi: 'Kimi' }, ...x });
const turns = (a: Action[]) => a.filter((x): x is Extract<Action, { do: 'turn' }> => x.do === 'turn');

test('countdown: after a step the run waits with auto on; Hold turns it off; Continue goes on with the note', () => {
  let o = begin(R('debate'), ctx({ countdown: 10 }));
  for (const t of turns(o.actions)) o = onAnswer(o.state, t.label, t.ai, 'open');
  assert.deepEqual([o.state.waiting?.what, o.state.waiting?.auto], ['continue', true]);
  assert.match(o.state.waiting!.says, /Next: Rebuttals/);
  o = onOwner(o.state, { act: 'hold' });
  assert.equal(o.state.waiting?.auto, false);
  assert.throws(() => onOwner(o.state, { act: 'hold' }), /Nothing is counting down/);
  o = onOwner(o.state, { act: 'continue', note: 'Shorter please.' });
  assert.ok(turns(o.actions).every((t) => /Shorter please\./.test(t.input)));
  // no countdown before an owner step (the verdict waits anyway)
  for (const t of turns(o.actions)) o = onAnswer(o.state, t.label, t.ai, 'reb');
  assert.equal(o.state.waiting?.what, 'verdict');
});

test('follow-up: one more step that sees everything, to everyone or to one AI; refused while AIs are answering', () => {
  let o = begin(R('single'), ctx({ ais: ['qwen'] }));
  assert.throws(() => followUp(o.state, 'More?', ['qwen']), /Wait until/);
  o = onAnswer(o.state, '01-answer', 'qwen', 'FIRST ANSWER');
  assert.equal(o.state.status, 'done');
  o = followUp(o.state, 'Give one example.', ['qwen']);
  const t = turns(o.actions);
  assert.deepEqual(t.map((x) => [x.ai, x.label]), [['qwen', '02-followup-1']]);
  assert.match(t[0].input, /FIRST ANSWER[\s\S]*# Your task: Follow-up 1\n\nGive one example\./);
  o = onAnswer(o.state, '02-followup-1', 'qwen', 'EXAMPLE');
  o = followUp(o.state, 'Kimi, your view?', ['kimi']);
  assert.deepEqual(turns(o.actions).map((x) => x.ai), ['kimi'], 'a new AI can be asked');
  assert.ok(o.state.ctx.ais.includes('kimi'));
});

test('swap: a free AI takes the busy one\'s unanswered turn (re-written for it) and its later steps', () => {
  let o = begin(R('debate'), ctx());
  o = onAnswer(o.state, '01-openings', 'qwen', 'QWEN OPENING');
  const sw = swapAi(o.state, 'agy', 'kimi', 'Kimi');
  assert.deepEqual(turns(sw.actions).map((t) => [t.ai, t.label]), [['kimi', '01-openings']]);
  assert.deepEqual(sw.state.ctx.ais, ['qwen', 'kimi']);
  o = onAnswer(sw.state, '01-openings', 'agy', 'late agy answer');
  assert.deepEqual(o.actions, [], "the old AI's late answer is not used");
  o = onAnswer(o.state, '01-openings', 'kimi', 'KIMI OPENING');
  assert.deepEqual(turns(o.actions).map((t) => t.ai), ['qwen', 'kimi'], 'Kimi answers the rebuttals too');
  assert.match(turns(o.actions)[0].input, /## Kimi\n\nKIMI OPENING/);
  assert.throws(() => swapAi(o.state, 'qwen', 'kimi'), /already in this chat/);
  assert.throws(() => swapAi(o.state, 'agy', 'claude-code'), /not in this chat/);
});

test('preview edits replace the first turns before anything is sent; empty edits keep NexusHub\'s text', () => {
  const o = withFirstInputs(begin(R('duel'), ctx()), { qwen: 'MY OWN WORDING', agy: '  ' });
  const t = turns(o.actions);
  assert.equal(t[0].input, 'MY OWN WORDING');
  assert.match(t[1].input, /# Question/);
  assert.equal(o.state.steps[0].inputs.qwen, 'MY OWN WORDING');
});

test('brought-in files reach the first step by default, later steps only by name', () => {
  let o = begin(R('debate'), ctx({ files: { 'earlier-chat.md': 'EARLIER RESULTS' } }));
  assert.ok(turns(o.actions).every((t) => /# File earlier-chat\.md\n\nEARLIER RESULTS/.test(t.input)));
  for (const t of turns(o.actions)) o = onAnswer(o.state, t.label, t.ai, 'x');
  assert.ok(turns(o.actions).every((t) => !/EARLIER RESULTS/.test(t.input)));
});

test('earlier answers: summary hands on the local AI\'s summary where there is one, the full text where not', () => {
  let o = begin(R('debate'), ctx({ earlier: 'summary' }));
  for (const t of turns(o.actions)) o = onAnswer(o.state, t.label, t.ai, `${t.ai} LONG OPENING TEXT`);
  // the rebuttals were composed before any summary existed: full text
  assert.match(turns(o.actions)[0].input, /agy LONG OPENING TEXT/);
  o.state.summaries = { '01-openings': { agy: { text: 'Main point: monthly.', by: 'stub' } } };
  const again = begin(R('debate'), ctx({ earlier: 'summary' }));
  let p = again;
  for (const t of turns(p.actions)) p = onAnswer(p.state, t.label, t.ai, `${t.ai} LONG`);
  p.state.summaries = { '01-openings': { agy: { text: 'Main point: monthly.', by: 'stub' } } };
  p = followUp({ ...p.state, status: 'owner' }, 'Sum up.', ['qwen']);
  const input = turns(p.actions)[0].input;
  assert.match(input, /\(summary\) Main point: monthly\./);
  assert.match(input, /qwen LONG/, 'no summary for Qwen yet: its full text');
});

test('drop: an AI leaves; its unanswered turn goes and the step finishes if everyone else answered', () => {
  const three = ctx({ ais: ['qwen', 'agy', 'kimi'] });
  let o = begin(R('standoff'), three);
  o = onAnswer(o.state, '01-positions', 'qwen', 'Q POSITION');
  o = onAnswer(o.state, '01-positions', 'kimi', 'K POSITION');
  const d = dropAi(o.state, 'agy');
  assert.deepEqual(d.state.ctx.ais, ['qwen', 'kimi']);
  assert.deepEqual(turns(d.actions).map((t) => [t.ai, t.label]), [['qwen', '02-standoff'], ['kimi', '02-standoff']], 'the run goes on without it');
  assert.doesNotMatch(turns(d.actions)[0].input, /Antigravity/);
  o = onAnswer(d.state, '01-positions', 'agy', 'late');
  assert.deepEqual(o.actions, [], 'a late answer from the dropped AI is not used');
  assert.throws(() => dropAi(o.state, 'qwen'), /Only two AIs/);
  assert.throws(() => dropAi(o.state, 'agy'), /not in this chat/);
  const w = begin(R('standoff'), three);
  const d2 = dropAi(w.state, 'agy');
  assert.deepEqual([turns(d2.actions).length, d2.state.steps[0].who], [0, ['qwen', 'kimi']], 'others still to answer: the step waits for them only');
});

test('continue here: a finished chat runs on with another (tweaked) recipe in the same run', () => {
  let o = begin(R('single'), ctx({ ais: ['qwen'] }));
  assert.throws(() => continueWith(o.state, R('debate'), ['qwen', 'agy'], {}), /finish first/);
  for (const t of turns(o.actions)) o = onAnswer(o.state, t.label, t.ai, 'FIRST ANSWER');
  assert.equal(o.state.status, 'done');
  const old = o.state.recipe.blocks.length;
  const c = continueWith(o.state, R('standoff'), ['qwen', 'agy', 'kimi'], { kimi: 'Kimi' }, 'Focus on cost');
  const b = c.state.recipe.blocks, first = b[old];
  assert.equal(b.length, old + R('standoff').blocks.length);
  assert.ok(b.slice(old).every((x) => x.id.startsWith('p2-')), 'ids prefixed: no clash with the first recipe');
  assert.ok(b.slice(old).filter((x) => x.back).every((x) => x.back!.startsWith('p2-')), 'loops point inside the new recipe');
  assert.ok(first.sees!.includes('all') && /Owner's note: Focus on cost/.test(first.task!), 'first step sees everything so far, with the note');
  assert.match(c.state.recipe.name, /→ Standoff/);
  assert.deepEqual(turns(c.actions).map((t) => t.ai), ['qwen', 'agy', 'kimi'], 'the new AI list answers');
  assert.match(turns(c.actions)[0].input, /FIRST ANSWER/, 'the first recipe\'s answers are handed on');
  let s = c;
  for (const t of turns(s.actions)) s = onAnswer(s.state, t.label, t.ai, 'x');
  const again = continueWith({ ...s.state, status: 'done' }, R('single'), ['qwen'], {});
  assert.ok(again.state.recipe.blocks.slice(-1)[0].id.startsWith('p3-'), 'a third recipe gets its own prefix');
});
