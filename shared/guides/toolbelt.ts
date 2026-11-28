import type { Guide } from './types.ts';

// Phase 12 (FG-2): the Toolbelt Library as it is now (pages/Toolbelt.tsx). Nothing here has a backend yet, so the
// screens show the agreed plan and say "not built yet" where results will appear.
export const toolbeltGuide: Guide = {
  page: 'toolbelt',
  label: 'Toolbelt',
  path: '/toolbelt',
  areas: ['Library', 'Inbox', 'Scouting', 'Creator Lab'],
  steps: [
    { area: 0, title: 'Where the Toolbelt sits', youDo: 'Look at the **SETTINGS** list on the left.', youSee: 'The Toolbelt Library is one of the settings pages. **Models**, **Machines**, **Rules** and **Keys** are one click away.', target: 'tl-models', test: 'Each name in the list opens its own page; Toolbelt Library is marked as the one you are on.' },
    { area: 0, title: 'The guards', youDo: 'On **Library**, read the card **Guards that never switch off**.', youSee: 'Scouts and the Lab work only in a sealed test area (the sandbox), and nothing new joins without your OK.', target: 'tb-guards', test: 'The counts above the card read "—" until the Library list is built; nothing is made up.' },
    { area: 1, title: 'Open the Inbox', youDo: 'Click **Inbox** in the bar at the top.', youSee: 'Where new finds and Lab creations will wait for you. For now it says nothing has arrived.', target: 'tb-inbox', act: 'click', test: 'The address changes to the Inbox; no cards are invented.' },
    { area: 1, title: 'Your four choices', youDo: 'Look at **✓ Approve**, **✕ Decline**, **⏸ Later** and **⚗ To Lab**.', youSee: 'What each choice will do. The buttons are greyed out and marked "not built yet".', target: 'ib-approve', path: '/toolbelt/inbox', test: 'Pressing a greyed button does nothing.' },
    { area: 2, title: 'Open Scouting', youDo: 'Click **Scouting** in the bar at the top.', youSee: 'The agreed plan for who looks for new tools, how often, and where.', target: 'tb-scout', act: 'click', test: 'The address changes to Scouting.' },
    { area: 2, title: 'The scout schedule', youDo: 'Read the table: Claude and Gemini weekly, Alibaba monthly, Kimi off, the local model after each run.', youSee: 'Every scout says "not running yet" and NEXT reads "—". Kimi is greyed out because it is off.', target: 'tb-scouts', path: '/toolbelt/scout', test: 'No scout shows a result or a time it never had.' },
    { area: 2, title: 'Trusted sources', youDo: 'Look at **TRUSTED SOURCES PER PROVIDER** and **＋ add source** under it.', youSee: 'Green = trusted (normal checks), yellow = known (extra checks). Adding a source is greyed out for now.', target: 'add-source', path: '/toolbelt/scout', test: 'Adding a source will always need your OK.' },
    { area: 3, title: 'Open the Creator Lab', youDo: 'Click **Creator Lab** in the bar at the top.', youSee: 'The board where new skills and tools will be built: Idea, Build, Test, Review, Ready for you.', target: 'tb-lab', act: 'click', test: 'Every column says "nothing yet".' },
    { area: 3, title: 'Who does what', youDo: 'Read **Who does what in an experiment** and the greyed **＋ New experiment**.', youSee: 'Claude builds, Gemini reviews, Alibaba gives a second opinion, local models run the tests. The Lab keeps the 24 GB floor and quiet hours.', target: 'lab-roles', path: '/toolbelt/lab', test: 'The terminal says no lab sandbox exists yet; nothing runs.' },
  ],
  threads: [
    { from: 'tb-scout', to: 'tb-inbox', say: 'What the scouts find lands in the Inbox for your decision.' },
    { from: 'ib-approve', to: 'tb-lab', say: '"To Lab" sends a find to the Creator Lab to adapt it first.' },
    { from: 'tb-guards', to: 'lab-roles', say: 'The same guards hold in the Lab: sandbox only, your OK before anything joins.' },
  ],
};
