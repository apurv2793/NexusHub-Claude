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
  { id: 'ask-all', name: 'Ask all', version: 1, builtIn: true, blurb: 'Everyone answers the same question.', blocks: [
    { id: 'answers', kind: 'askMany', title: 'Answers' },
  ] },
];
