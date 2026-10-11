import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assignClasses, heroScores, planEffects, roundAgreement, speakerLine, statusSentence, teamBarAfterRound,
  teamBarAtVerdict, teamBarVM, verdictVM,
} from '../web/src/citadel/shared/director.ts';
import type { CRound, CWorkflow } from '../web/src/citadel/shared/types.ts';

// The Citadel's honesty rules (docs/CITADEL-PLAN.md §5): the world never shows a number it did not read.

const round = (n: number, score: number | null, source: CRound['scoringSource'], votes: Array<[string, 'endorse' | 'amend' | 'object' | 'none', number | null]>): CRound => ({
  roundNumber: n,
  title: `Round ${n}`,
  roundConsensusScore: score,
  scoringSource: source,
  turns: votes.map(([agentId], i) => ({ id: `t${n}${i}`, agentId, agentName: agentId, modelId: `${agentId}-model`, content: 'x' })),
  ratification: { votes: votes.map(([agentId, vote, s]) => ({ agentId, agentName: agentId, vote, score: s })) },
});

const debate = (rounds: CRound[], final: { status: 'reached' | 'partial' | 'impasse'; finalScore: number | null; scoringSource: CRound['scoringSource'] }): CWorkflow => ({
  id: 'wf-1', title: 'Q', status: 'completed', agents: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], rounds, consensusReport: final,
});

test('effects come only from real votes: endorse=strike, amend=glance, object=parry, none/no vote=neutral', () => {
  const r = round(1, 70, 'laya', [['a', 'endorse', 80], ['b', 'object', 20]]);
  r.turns.push({ id: 'x', agentId: 'c', agentName: 'C' }); // no vote recorded
  const d = debate([r, round(2, null, 'unavailable', [['a', 'amend', 60], ['b', 'none', null]])], { status: 'partial', finalScore: 55, scoringSource: 'laya' });
  assert.deepEqual(planEffects(d), [['strike', 'parry', 'neutral'], ['glance', 'neutral']]);
});

test('team bar: starts unmeasured, moves only on measured rounds, holds on unmeasured ones', () => {
  let bar = null as number | null;
  assert.deepEqual(teamBarVM(bar), { discord: '— not measured yet', discordPct: '0%', agree: '—' });
  bar = teamBarAfterRound(bar, round(1, null, 'unavailable', []));
  assert.equal(bar, null, 'an unmeasured first round must not invent a value');
  bar = teamBarAfterRound(bar, round(2, 63, 'laya', []));
  assert.equal(bar, 37);
  bar = teamBarAfterRound(bar, round(3, 90, 'dry_run', []));
  assert.equal(bar, 37, 'a practice-run score is not a measurement: the bar holds');
  assert.deepEqual(teamBarVM(bar), { discord: '37 / 100', discordPct: '37%', agree: '63%' });
});

test('verdict: measured final score sets the bar; unmeasured shows "—"', () => {
  const measured = debate([], { status: 'reached', finalScore: 83, scoringSource: 'laya' });
  assert.equal(teamBarAtVerdict(40, measured), 17);
  assert.deepEqual(verdictVM(measured), { word: 'Agreement reached', color: 'var(--gn)', score: '83%', src: 'Laya referee', status: 'reached' });
  const practice = debate([], { status: 'reached', finalScore: 90, scoringSource: 'dry_run' });
  assert.equal(teamBarAtVerdict(40, practice), 40);
  assert.equal(verdictVM(practice).score, '—');
  assert.equal(roundAgreement(round(1, 75, 'judge_llm', [])), 75);
});

test('hero bars = each agent’s own sign-off score, null when it gave none', () => {
  const r = round(1, 70, 'laya', [['a', 'endorse', 85], ['b', 'none', null]]);
  assert.deepEqual(heroScores(r, [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }]), { a: 85, b: null, c: null });
});

test('speaker line names the model that really answered (the Kimi seat case)', () => {
  const line = speakerLine('Kimi', 'Mage', { id: 't', agentId: 'k', agentName: 'Kimi', modelId: 'qwen3.8:27b' }, { id: 'k', name: 'Kimi', modelId: 'kimi-for-coding' });
  assert.equal(line, 'Kimi · Mage · ran on qwen3.8:27b');
});

test('classes are looks only: deterministic, unique per party, coordinators get the mage', () => {
  const agents = [{ id: '1', name: 'Laguna' }, { id: '2', name: 'Ornith' }, { id: '3', name: 'Qwen', role: 'Coordinator' }, { id: '4', name: 'Kimi' }];
  const a = assignClasses(agents);
  assert.deepEqual(a, assignClasses(agents));
  assert.equal(new Set(a).size, 4);
  assert.equal(a[2], 'mage');
});

test('status sentence is built from provider states only', () => {
  assert.equal(statusSentence({ providers: [{ id: 'x', name: 'A', status: 'online' }] }), 'Every model server is up.');
  assert.equal(
    statusSentence({ providers: [{ id: 'x', name: 'A', status: 'online' }, { id: 'y', name: 'Kolibri (vLLM)', status: 'offline' }, { id: 'z', name: 'Off', status: 'offline', enabled: false }] }),
    '1 of 2 model servers are up; Kolibri is offline.',
  );
});
