import type { Recipe } from './engine.ts';

// Chat redesign phase 3 (spec §3.2): the built-in recipes as block chains. Standoff → Treaty is added in phase 7.
export const BUILT_IN: Recipe[] = [
  { id: 'single', name: 'Single', version: 1, builtIn: true, blurb: 'One AI answers.', blocks: [
    { id: 'answer', kind: 'ask', title: 'Answer' },
  ] },
  { id: 'duel', name: 'Duel', version: 1, builtIn: true, blurb: 'Two AIs answer the same question; you pick.', blocks: [
    { id: 'answers', kind: 'askMany', title: 'Answers' },
    { id: 'verdict', kind: 'verdict', title: 'Verdict', by: 'owner' },
  ] },
  { id: 'debate', name: 'Debate', version: 1, builtIn: true, blurb: 'Openings, rebuttals, then your verdict.', fields: [{ name: 'sides', label: 'What each side argues' }], blocks: [
    { id: 'openings', kind: 'askMany', title: 'Openings', task: 'Make your opening case.' },
    { id: 'rebuttals', kind: 'round', title: 'Rebuttals', sees: ['others-last'], task: "Rebut the other side's opening. Keep what is right in it." },
    { id: 'verdict', kind: 'verdict', title: 'Verdict', by: 'owner' },
  ] },
  { id: 'standoff', name: 'Standoff → Treaty', version: 1, builtIn: true, blurb: 'The AIs argue until all are ready, then agree one treaty.', blocks: [
    { id: 'positions', kind: 'askMany', title: 'Positions', task: 'State your own stance on the question: what you would do and why. Be specific.' },
    { id: 'standoff', kind: 'round', title: 'Standoff', sees: ['others-last'], ending: 'ready', task: "Attack the weak points in the others' latest answers and defend your own. Accept the points that are right." },
    { id: 'ceasefire', kind: 'check', title: 'Ceasefire?', rule: 'ready', of: 'standoff', back: 'standoff', max: 5 },
    { id: 'tally', kind: 'tally', title: 'Tally', of: 'standoff', drafts: { threshold: 3, min: 2, max: 3 } },
    { id: 'drafts', kind: 'askMany', title: 'Drafts', who: ['drafters'], sees: ['all', 'tally'], task: 'Draft the treaty: one agreed answer to the question. Keep every accepted point listed above, or drop it with one line: "DROPPED: <point> – <reason>".' },
    { id: 'vote', kind: 'verdict', title: 'Vote', by: 'vote', task: 'Read the drafts and vote for the one that best settles the question.' },
    { id: 'amend', kind: 'askMany', title: 'Amendments', who: ['others'], task: 'Propose exactly one amendment to the winning draft: one line "AMENDMENT: <change>", then one line why.' },
    { id: 'reply', kind: 'ask', title: 'Drafter replies', who: ['drafter'], sees: ['last'], task: 'For each amendment write one line "ACCEPT <AI>: <reason>" or "REJECT <AI>: <reason>". Then give the full treaty with the accepted amendments in it.' },
    { id: 'sign', kind: 'check', title: 'Sign', rule: 'sign', back: 'standoff', max: 5, task: 'Read the treaty and sign it.' },
    { id: 'fix', kind: 'ask', title: 'Fix pass', who: ['drafter'], sees: ['objections'], when: 'objections', task: 'Address each objection in one fix pass. Give the full final treaty.' },
    { id: 'accept', kind: 'verdict', title: 'Your decision', by: 'accept' },
  ] },
  { id: 'ask-all', name: 'Ask all', version: 1, builtIn: true, blurb: 'Everyone answers the same question.', blocks: [
    { id: 'answers', kind: 'askMany', title: 'Answers' },
  ] },
];
