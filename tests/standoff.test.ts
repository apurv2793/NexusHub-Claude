import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILT_IN } from '../shared/builtinRecipes.ts';
import { type Action, begin, type Ctx, onAnswer, onOwner, type Recipe, type RunState } from '../shared/engine.ts';

// Chat redesign phase 7 (spec §3.2): Standoff → Treaty, every branch, with answers scripted per test.
const SO = BUILT_IN.find((r) => r.id === 'standoff')!;
const names = { qwen: 'Qwen', agy: 'Antigravity', kimi: 'Kimi', 'claude-code': 'Claude' };
const ctx = (ais = ['qwen', 'agy', 'kimi']): Ctx => ({ question: 'How should NexusHub ship?', ais, names });
type Out = { state: RunState; actions: Action[] };
const turns = (a: Action[]) => a.filter((x): x is Extract<Action, { do: 'turn' }> => x.do === 'turn');
const files = (a: Action[]) => Object.fromEntries(a.filter((x): x is Extract<Action, { do: 'file' }> => x.do === 'file').map((f) => [f.path, f.text]));
function answerAll(o: Out, say: (ai: string, label: string, input: string) => string): Out {
  let out: Out = { state: o.state, actions: [] };
  const all: Action[] = [];
  for (const t of turns(o.actions)) { out = onAnswer(out.state, t.label, t.ai, say(t.ai, t.label, t.input)); all.push(...out.actions); }
  return { state: out.state, actions: all };
}
const step = (o: Out) => turns(o.actions)[0]?.label.replace(/^\d+-/, '').replace(/-r\d+$/, '') ?? o.state.waiting?.what;
/** Standoff answers: each accepts the given points of the others and says READY / NOT YET. */
const fight = (accept: Record<string, string[]>, ready: (ai: string) => boolean) => (ai: string) => `My case.\n${(accept[ai] ?? []).map((p) => `I accept: ${p}`).join('\n')}\n${ready(ai) ? 'READY – agreed' : 'NOT YET – gaps'}`;
const ALL3 = { qwen: ['Antigravity – A1', 'Antigravity – A2', 'Antigravity – A3', 'Kimi – K1'], agy: ['Qwen – Q1', 'Qwen – Q2', 'Qwen – Q3', 'Kimi – K1'], kimi: ['Qwen – Q1', 'Antigravity – A1'] };
const sign = (map: Record<string, string>) => (ai: string) => `Fine.\nSIGN: ${map[ai] ?? 'yes'}`;

/** Positions → standoff (all READY at once) → tally → drafts. */
function toDrafts(ais = ['qwen', 'agy', 'kimi'], accept: Record<string, string[]> = ALL3): Out {
  let o: Out = begin(SO, ctx(ais));
  assert.deepEqual(turns(o.actions).map((t) => t.label), ais.map(() => '01-positions'));
  o = answerAll(o, (ai) => `${ai} stance`);
  assert.equal(step(o), 'standoff');
  assert.match(turns(o.actions)[0].input, /I accept: <AI> – <point>[\s\S]*READY or NOT YET/);
  return answerAll(o, fight(accept, () => true));
}

test('all READY in round 1: tally (own points never count), drafters at ≥3, drafts with "n of m kept"', () => {
  let o = toDrafts();
  assert.deepEqual(o.state.tally?.count, { qwen: 3, agy: 3, kimi: 1 });
  assert.deepEqual(o.state.drafters, ['qwen', 'agy']);
  assert.ok(files(o.actions)['treaty/tally.json']);
  assert.deepEqual(turns(o.actions).map((t) => [t.ai, t.label]), [['qwen', '05-drafts'], ['agy', '05-drafts']]);
  assert.match(turns(o.actions)[0].input, /# Accepted points[\s\S]*- Q1 \(Qwen's point, accepted by Antigravity, Kimi\)[\s\S]*DROPPED: <point> – <reason>/);
  o = answerAll(o, (ai) => (ai === 'qwen' ? 'Treaty Q.\nDROPPED: K1 – out of scope' : 'Treaty A.'));
  assert.deepEqual(o.state.kept, { qwen: { kept: 6, of: 7 }, agy: { kept: 7, of: 7 } });
  assert.match(o.state.steps.find((s) => s.key === '05-drafts')!.outcome!, /Qwen: 6 of 7 points kept · Antigravity: 7 of 7/);
  assert.ok(files(o.actions)['treaty/drafts/qwen.md']);
  assert.equal(step(o), 'vote');
});

test('not ready → round 2; the cap (5) is reached → drafts anyway; "Draft treaty now" jumps to the tally', () => {
  let o: Out = begin(SO, ctx());
  o = answerAll(o, () => 'stance');
  o = answerAll(o, fight(ALL3, (ai) => ai !== 'kimi'));
  assert.equal(turns(o.actions)[0].label, '02-standoff-r2');
  for (let r = 2; r <= 5; r++) o = answerAll(o, fight({}, () => false));
  assert.equal(step(o), 'drafts', 'round 5 was the last');
  assert.match(o.state.steps.find((s) => s.key === '03-ceasefire-r5')!.outcome!, /round limit \(5\) reached/);
  let j: Out = begin(SO, ctx());
  j = answerAll(j, () => 'stance');
  j = onOwner(j.state, { act: 'jump', to: 'tally' });
  assert.equal(step(j), 'drafts', 'the open standoff round is left; drafting starts');
  assert.deepEqual(onAnswer(j.state, '02-standoff', 'qwen', 'late').actions, [], 'late answers of the left round are ignored');
});

test('drafters: only one reaches the threshold → top 2; four reach it → at most 3', () => {
  const one = toDrafts(['qwen', 'agy', 'kimi'], { qwen: ['Antigravity – A1', 'Antigravity – A2', 'Antigravity – A3'], agy: ['Qwen – Q1'], kimi: [] });
  assert.deepEqual(one.state.drafters, ['agy', 'qwen']);
  const four = ['qwen', 'agy', 'kimi', 'claude-code'];
  const many: Record<string, string[]> = { qwen: ['Antigravity – a', 'Kimi – k', 'Claude – c'], agy: ['Qwen – q', 'Kimi – k2', 'Claude – c2'], kimi: ['Qwen – q2', 'Antigravity – a2', 'Claude – c3'], 'claude-code': ['Qwen – q3', 'Antigravity – a3', 'Kimi – k3'] };
  const f = toDrafts(four, many);
  assert.deepEqual(f.state.tally?.count, { qwen: 3, agy: 3, kimi: 3, 'claude-code': 3 });
  assert.equal(f.state.drafters?.length, 3);
});

/** Through drafts and the vote (Qwen's draft A wins 2–0 unless `votes` says otherwise). */
function toVote(votes: Record<string, string> = { qwen: 'B', agy: 'A', kimi: 'A' }): Out {
  let o = toDrafts();
  o = answerAll(o, (ai) => `Treaty by ${ai}.`);
  assert.match(turns(o.actions)[0].input, /## Draft A \(by Qwen\)[\s\S]*## Draft B \(by Antigravity\)[\s\S]*VOTE: <draft letter>/);
  return answerAll(o, (ai) => `Because.\nVOTE: ${votes[ai]}`);
}

test('vote: never for one\'s own draft; a tie goes to the owner', () => {
  const won = toVote();
  assert.equal(won.state.winner, 'qwen');
  assert.ok(files(won.actions)['treaty/votes.json']);
  const tie = toVote({ qwen: 'A', agy: 'A', kimi: 'B' }); // Qwen's own vote is void: A 1 (agy), B 1 (kimi)
  assert.equal(tie.state.waiting?.what, 'tie');
  assert.match(files(tie.actions)['treaty/votes.json'], /"qwen": null/);
  const picked = onOwner(tie.state, { act: 'pick', pick: 'agy' });
  assert.equal(picked.state.winner, 'agy');
  assert.equal(step(picked), 'amend');
});

/** Vote → amendments (the others) → the drafter accepts / rejects with reasons → signatures. */
function toSign(): Out {
  let o = toVote();
  assert.deepEqual(turns(o.actions).map((t) => [t.ai, t.label]), [['agy', '07-amend'], ['kimi', '07-amend']], 'the others amend; not the drafter');
  assert.match(turns(o.actions)[0].input, /## Draft A \(by Qwen\)\n\nTreaty by qwen\./);
  o = answerAll(o, (ai) => `AMENDMENT: change from ${ai}\nWhy: clarity`);
  assert.ok(files(o.actions)['treaty/amendments.md']);
  assert.deepEqual(turns(o.actions).map((t) => [t.ai, t.label]), [['qwen', '08-reply']]);
  assert.match(turns(o.actions)[0].input, /AMENDMENT: change from agy[\s\S]*AMENDMENT: change from kimi/);
  o = answerAll(o, () => 'ACCEPT Antigravity: clearer\nREJECT Kimi: out of scope\n\nFINAL TREATY v2');
  assert.match(o.state.steps.find((s) => s.key === '08-reply')!.outcome!, /1 accepted · 1 rejected/);
  assert.match(files(o.actions)['treaty/amendments.md'], /## Antigravity\n\nAMENDMENT: change from agy[\s\S]*## Kimi\n\nAMENDMENT: change from kimi[\s\S]*## Qwen replies\n\nACCEPT Antigravity/, 'the amendments and the replies, together');
  assert.equal(o.state.final?.includes('FINAL TREATY v2'), true);
  assert.match(turns(o.actions)[0].input, /FINAL TREATY v2[\s\S]*SIGN: yes/);
  return o;
}

test('sign: all yes → straight to the owner; the owner accepts as it is → final.md', () => {
  let o = toSign();
  o = answerAll(o, sign({}));
  assert.equal(o.state.waiting?.what, 'accept', 'no objections: the fix pass is skipped');
  assert.ok(o.state.log.some((l) => /Fix pass: no objections, skipped/.test(l)));
  const done = onOwner(o.state, { act: 'pick', pick: 'accept' });
  assert.equal(done.state.status, 'done');
  assert.match(files(done.actions)['final.md'], /# Treaty \(drafted by Qwen\)[\s\S]*FINAL TREATY v2/);
});

test('one objection → one fix pass by the drafter → the owner edits before accepting; objections attached', () => {
  let o = toSign();
  o = answerAll(o, sign({ kimi: 'yes with objection — the budget is vague' }));
  assert.deepEqual(turns(o.actions).map((t) => [t.ai, t.label]), [['qwen', '10-fix']]);
  assert.match(turns(o.actions)[0].input, /# Objections\n\n- Kimi: the budget is vague/);
  o = answerAll(o, () => 'FIXED TREATY');
  assert.ok(files(o.actions)['treaty/fix-pass.md']);
  assert.equal(o.state.waiting?.what, 'accept', 'straight to the owner after the fix pass');
  const done = onOwner(o.state, { act: 'pick', pick: 'accept', note: 'OWNER-EDITED TREATY' });
  const f = files(done.actions)['final.md'];
  assert.match(f, /OWNER-EDITED TREATY[\s\S]*Edited by the owner[\s\S]*## Objections\n\n- Kimi: the budget is vague/);
});

test('two or more "no" → back to the standoff (a new round), and the treaty is drafted again', () => {
  let o = toSign();
  o = answerAll(o, sign({ agy: 'no', kimi: 'no' }));
  assert.equal(turns(o.actions)[0].label, '02-standoff-r2', 'back to the standoff');
  assert.ok(files(o.actions)['treaty/signatures.json']);
  o = answerAll(o, fight(ALL3, () => true));
  assert.equal(step(o), 'drafts');
  assert.equal(turns(o.actions)[0].label, '05-drafts-r2');
  assert.equal(o.state.winner, undefined, 'the old winner is cleared');
});

test('a missing SIGN line counts as no; a vote with no valid votes goes to the owner', () => {
  let o = toSign();
  o = answerAll(o, (ai) => (ai === 'qwen' ? 'SIGN: yes' : 'I like it.'));
  assert.equal(turns(o.actions)[0].label, '02-standoff-r2');
  const v = toVote({ qwen: 'A', agy: 'B', kimi: 'Z' }); // all void: own drafts and a non-draft
  assert.equal(v.state.waiting?.what, 'tie');
});
