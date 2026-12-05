import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILT_IN } from '../shared/builtinRecipes.ts';
import { type Action, begin, checkRecipe, type Ctx, onAnswer, onOwner, type Recipe, type RunState } from '../shared/engine.ts';

// Chat redesign phase 3 (spec §3): every block on its own, the Sees rules, loops with a cap, the three kinds of Check,
// and the built-in recipes as chains — all with scripted answers, no AI, no server.
const ctx = (ais = ['qwen', 'agy', 'kimi'], extra: Partial<Ctx> = {}): Ctx => ({ question: 'Should NexusHub ship weekly?', ais, names: { qwen: 'Qwen', agy: 'Antigravity', kimi: 'Kimi', 'claude-code': 'Claude' }, ...extra });
const turns = (a: Action[]) => a.filter((x): x is Extract<Action, { do: 'turn' }> => x.do === 'turn');
const r = (blocks: Recipe['blocks'], id = 't'): Recipe => ({ id, name: id, version: 1, blocks });
/** Answer every open turn of the current step; `say(ai, label)` scripts the text. */
function answerAll(s: RunState, acts: Action[], say: (ai: string, label: string) => string) {
  let out = { state: s, actions: [] as Action[] };
  for (const t of turns(acts)) out = onAnswer(out.state, t.label, t.ai, say(t.ai, t.label));
  return out;
}

test('Ask: one AI (the first unless named), the question only', () => {
  const { state, actions } = begin(r([{ id: 'a', kind: 'ask', title: 'Answer' }]), ctx());
  assert.deepEqual(turns(actions).map((t) => [t.ai, t.label]), [['qwen', '01-a']]);
  assert.match(turns(actions)[0].input, /# Question\n\nShould NexusHub ship weekly\?/);
  const done = onAnswer(state, '01-a', 'qwen', 'Yes.');
  assert.equal(done.state.status, 'done');
  assert.deepEqual(done.actions, [{ do: 'done' }]);
});

test('Ask many → Round: the round sees the OTHERS\' latest answers, never its own', () => {
  const rec = r([{ id: 'open', kind: 'askMany', title: 'Openings' }, { id: 'reb', kind: 'round', title: 'Rebuttals', sees: ['others-last'] }]);
  const a = begin(rec, ctx());
  assert.deepEqual(turns(a.actions).map((t) => t.ai), ['qwen', 'agy', 'kimi']);
  const b = answerAll(a.state, a.actions, (ai) => `${ai.toUpperCase()}-OPENING`);
  const t = turns(b.actions);
  assert.deepEqual(t.map((x) => x.label), ['02-reb', '02-reb', '02-reb']);
  const q = t.find((x) => x.ai === 'qwen')!.input;
  assert.match(q, /## Antigravity\n\nAGY-OPENING/);
  assert.match(q, /## Kimi\n\nKIMI-OPENING/);
  assert.doesNotMatch(q, /QWEN-OPENING/, 'its own answer is not handed back to it');
});

test('Sees: question only / last step / all answers / a step by id / a file — exactly that', () => {
  const rec = r([
    { id: 's1', kind: 'ask', title: 'One', who: ['qwen'] },
    { id: 's2', kind: 'ask', title: 'Two', who: ['agy'], sees: ['last'] },
    { id: 's3', kind: 'ask', title: 'Three', who: ['kimi'], sees: ['question'] },
    { id: 's4', kind: 'ask', title: 'Four', who: ['qwen'], sees: ['all', 'file:spec.md'] },
    { id: 's5', kind: 'ask', title: 'Five', who: ['agy'], sees: ['step:s1', 'file:missing.md'] },
  ]);
  let o = begin(rec, ctx(undefined, { files: { 'spec.md': 'SPEC TEXT' } }));
  const inputs: Record<string, string> = {};
  for (const n of [1, 2, 3, 4, 5]) { const t = turns(o.actions)[0]; inputs[t.label] = t.input; o = onAnswer(o.state, t.label, t.ai, `ANSWER-${n}`); }
  assert.doesNotMatch(inputs['01-s1'], /ANSWER-/);
  assert.match(inputs['02-s2'], /ANSWER-1/);
  assert.doesNotMatch(inputs['03-s3'], /ANSWER-/, 'question only');
  assert.match(inputs['04-s4'], /ANSWER-1[\s\S]*ANSWER-2[\s\S]*ANSWER-3[\s\S]*# File spec\.md\n\nSPEC TEXT/);
  assert.match(inputs['05-s5'], /ANSWER-1/);
  assert.doesNotMatch(inputs['05-s5'], /ANSWER-[234]/);
  assert.match(inputs['05-s5'], /\(This file was not brought in\.\)/);
});

test('extras: word limit and required ending are in the task', () => {
  const o = begin(r([{ id: 'a', kind: 'askMany', title: 'Stand', words: 150, ending: 'ready' }]), ctx());
  const i = turns(o.actions)[0].input;
  assert.match(i, /Keep it under 150 words\./);
  assert.match(i, /I accept: <AI> – <point>[\s\S]*READY or NOT YET/);
});

test('Check by all AIs: all READY → on; NOT YET → back with a new round; cap reached → on with a note', () => {
  const rec = r([
    { id: 'pos', kind: 'askMany', title: 'Positions' },
    { id: 'fight', kind: 'round', title: 'Standoff', sees: ['others-last'], ending: 'ready' },
    { id: 'cease', kind: 'check', title: 'Ceasefire?', rule: 'ready', back: 'fight', max: 3 },
    { id: 'end', kind: 'ask', title: 'Wrap up', who: ['qwen'] },
  ]);
  let o = begin(rec, ctx());
  o = answerAll(o.state, o.actions, () => 'pos');
  assert.equal(turns(o.actions)[0].label, '02-fight');
  o = answerAll(o.state, o.actions, (ai) => (ai === 'kimi' ? 'x\nNOT YET – gap' : 'x\nREADY – fine'));
  assert.equal(turns(o.actions)[0].label, '02-fight-r2', 'Kimi not ready: round 2');
  assert.match(o.state.steps.find((s) => s.key === '03-cease')!.outcome!, /not ready: Kimi — back to Standoff, round 2/);
  o = answerAll(o.state, o.actions, () => 'NOT YET – no');
  assert.equal(turns(o.actions)[0].label, '02-fight-r3');
  o = answerAll(o.state, o.actions, () => 'NOT YET – still no');
  assert.deepEqual(turns(o.actions).map((t) => t.label), ['04-end'], 'cap of 3 reached: on to the next step');
  assert.match(o.state.steps.find((s) => s.key === '03-cease-r3')!.outcome!, /round limit \(3\) reached/);
  // all ready at round 1 goes straight on
  let p = begin(rec, ctx());
  p = answerAll(p.state, p.actions, () => 'pos');
  p = answerAll(p.state, p.actions, () => 'READY - yes');
  assert.deepEqual(turns(p.actions).map((t) => t.label), ['04-end']);
});

test('Check by one AI (YES / NO) and by the owner; a loop with no limit is refused', () => {
  const rec = r([
    { id: 'draft', kind: 'ask', title: 'Draft', who: ['qwen'] },
    { id: 'ok', kind: 'check', title: 'Good enough?', rule: 'ai', judge: 'agy', back: 'draft', max: 2 },
    { id: 'me', kind: 'check', title: 'Owner happy?', rule: 'owner', back: 'draft', max: 4 },
  ]);
  let o = begin(rec, ctx());
  o = onAnswer(o.state, '01-draft', 'qwen', 'v1');
  assert.deepEqual(turns(o.actions).map((t) => [t.ai, t.label]), [['agy', '02-ok']]);
  assert.match(turns(o.actions)[0].input, /YES or NO/);
  o = onAnswer(o.state, '02-ok', 'agy', 'Missing tests.\nNO');
  assert.deepEqual(turns(o.actions).map((t) => t.label), ['01-draft-r2']);
  o = onAnswer(o.state, '01-draft-r2', 'qwen', 'v2');
  o = onAnswer(o.state, '02-ok-r2', 'agy', 'YES');
  assert.equal(o.state.status, 'owner');
  assert.equal(o.state.waiting?.what, 'check');
  o = onOwner(o.state, { act: 'no' });
  assert.equal(turns(o.actions)[0].label, '01-draft-r3', 'owner said no: back again');
  assert.match(checkRecipe(r([{ id: 'a', kind: 'ask', title: 'A' }, { id: 'c', kind: 'check', title: 'C', rule: 'owner', back: 'a' }])) ?? '', /round limit/);
  assert.match(checkRecipe(r([{ id: 'a', kind: 'ask', title: 'A' }, { id: 'c', kind: 'check', title: 'C', rule: 'owner', back: 'zzz', max: 2 }])) ?? '', /earlier step/);
});

test('Pause: waits for the owner; the note reaches the next step only', () => {
  const rec = r([{ id: 'a', kind: 'ask', title: 'A' }, { id: 'p', kind: 'pause', title: 'Your note' }, { id: 'b', kind: 'ask', title: 'B' }, { id: 'c', kind: 'ask', title: 'C' }]);
  let o = begin(rec, ctx());
  o = onAnswer(o.state, '01-a', 'qwen', 'x');
  assert.equal(o.state.waiting?.what, 'pause');
  o = onOwner(o.state, { act: 'continue', note: 'Focus on cost.' });
  assert.match(turns(o.actions)[0].input, /# Note from the owner\n\nFocus on cost\./);
  o = onAnswer(o.state, '03-b', 'qwen', 'y');
  assert.doesNotMatch(turns(o.actions)[0].input, /Focus on cost/);
});

test('pause between steps (setting): every step waits for Continue, with an optional note', () => {
  let o = begin(BUILT_IN.find((x) => x.id === 'debate')!, ctx(['qwen', 'agy'], { pauseBetween: true }));
  o = answerAll(o.state, o.actions, () => 'open');
  assert.equal(o.state.waiting?.what, 'continue');
  assert.equal(turns(o.actions).length, 0);
  o = onOwner(o.state, { act: 'continue', note: 'Be brief.' });
  assert.ok(turns(o.actions).every((t) => /Be brief\./.test(t.input)));
});

test('Tally: counts points accepted by the others; drafters by threshold, min and max', () => {
  const rec = r([
    { id: 'fight', kind: 'askMany', title: 'Standoff', ending: 'ready' },
    { id: 'count', kind: 'tally', title: 'Tally', of: 'fight', drafts: { threshold: 3, min: 2, max: 3 } },
    { id: 'draft', kind: 'askMany', title: 'Drafts', who: ['drafters'], sees: ['all'] },
  ]);
  let o = begin(rec, ctx(['qwen', 'agy', 'kimi', 'claude-code']));
  o = answerAll(o.state, o.actions, (ai) => ({ qwen: 'I accept: Antigravity – A1\nI accept: Kimi – K1', agy: 'I accept: Qwen – Q1', kimi: 'I accept: Antigravity – A2\nI accept: Antigravity – A3', 'claude-code': 'I accept: Antigravity – A1' }[ai]!));
  assert.deepEqual(o.state.tally?.count, { qwen: 1, agy: 3, kimi: 1, 'claude-code': 0 });
  assert.deepEqual(o.state.drafters, ['agy', 'qwen'], 'only Antigravity reaches 3, so the top 2 draft');
  assert.deepEqual(turns(o.actions).map((t) => t.ai), ['agy', 'qwen']);
  const file = o.actions.find((a) => a.do === 'file');
  assert.equal(file?.do === 'file' && file.path, 'treaty/tally.json');
});

test('Verdict: by the owner (verdict.md), by a judge (pre-picked, owner confirms), by vote (never one\'s own; tie → owner)', () => {
  let o = begin(BUILT_IN.find((x) => x.id === 'duel')!, ctx(['qwen', 'agy']));
  o = answerAll(o.state, o.actions, () => 'mine');
  assert.equal(o.state.waiting?.what, 'verdict');
  o = onOwner(o.state, { act: 'pick', pick: 'agy', note: 'Clearer.' });
  assert.equal(o.state.status, 'done');
  assert.ok(o.actions.some((a) => a.do === 'file' && a.path === 'verdict.md' && /Antigravity[\s\S]*Clearer/.test(a.text)));

  let j = begin(r([{ id: 'a', kind: 'askMany', title: 'A' }, { id: 'v', kind: 'verdict', title: 'Judge', by: 'judge', judge: 'kimi' }]), ctx(['qwen', 'agy']));
  j = answerAll(j.state, j.actions, () => 'x');
  assert.deepEqual(turns(j.actions).map((t) => t.ai), ['kimi']);
  j = onAnswer(j.state, '02-v', 'kimi', 'Both fine; Antigravity wins.');
  assert.equal(j.state.waiting?.picked, 'agy');

  const vote = r([{ id: 'd', kind: 'askMany', title: 'Drafts', who: ['drafters'] }, { id: 'v', kind: 'verdict', title: 'Vote', by: 'vote' }]);
  let v = begin(vote, ctx(['qwen', 'agy', 'kimi']));
  v.state.drafters = ['qwen', 'agy']; // as a tally would set them
  v = begin({ ...vote, blocks: [{ id: 'c', kind: 'tally', title: 'T', of: 'none', drafts: { threshold: 9, min: 2, max: 3 } }, ...vote.blocks] }, ctx(['qwen', 'agy', 'kimi']));
  v = answerAll(v.state, v.actions, (ai) => `draft by ${ai}`);
  assert.deepEqual(Object.keys(v.state.drafts ?? {}), ['qwen', 'agy']);
  assert.match(turns(v.actions)[0].input, /## Draft A \(by Qwen\)[\s\S]*## Draft B \(by Antigravity\)[\s\S]*VOTE: <draft letter>/);
  v = answerAll(v.state, v.actions, (ai) => ({ qwen: 'VOTE: A', agy: 'VOTE: A', kimi: 'VOTE: B' }[ai]!));
  assert.equal(v.state.waiting?.what, 'tie', "Qwen's vote for its own draft does not count: A 1, B 1");
  v = onOwner(v.state, { act: 'pick', pick: 'agy' });
  assert.equal(v.state.winner, 'agy');
});

test('built-in recipes run end to end with scripted answers', () => {
  for (const rec of BUILT_IN) {
    assert.equal(checkRecipe(rec), null, rec.id);
    let o = begin(rec, ctx(rec.id === 'single' ? ['qwen'] : rec.id === 'ask-all' ? ['qwen', 'agy', 'kimi', 'claude-code'] : ['qwen', 'agy']));
    for (let guard = 0; o.state.status !== 'done' && guard < 20; guard++) {
      if (o.state.status === 'owner') o = onOwner(o.state, { act: 'pick', pick: o.state.waiting!.options![0] });
      else o = answerAll(o.state, o.actions, (ai, label) => `${ai} on ${label}`);
    }
    assert.equal(o.state.status, 'done', rec.id);
  }
});

test('"Draft treaty now": the owner jumps ahead; late answers of the abandoned step are ignored', () => {
  const rec = r([{ id: 'fight', kind: 'askMany', title: 'Standoff' }, { id: 'draft', kind: 'ask', title: 'Draft', who: ['agy'] }]);
  let o = begin(rec, ctx());
  o = onOwner(o.state, { act: 'jump', to: 'draft' });
  assert.deepEqual(turns(o.actions).map((t) => t.label), ['02-draft']);
  assert.deepEqual(onAnswer(o.state, '01-fight', 'qwen', 'late').actions, []);
});
