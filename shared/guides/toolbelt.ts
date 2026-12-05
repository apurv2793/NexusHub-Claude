import type { Guide } from './types.ts';

// Phase 12 (FG-2) + Toolbelt step 1 (29 Nov) + scouts step 1 (2 Dec): the Library, Inbox, sources, wishlist and the
// weekly local scout are real; the scouting chat and Deep look (scouts step 2) are real; the Lab says "not built yet".
export const toolbeltGuide: Guide = {
  page: 'toolbelt',
  label: 'Toolbelt',
  path: '/toolbelt',
  areas: ['Library', 'Inbox', 'Scouting', 'Creator Lab'],
  steps: [
    { area: 0, title: 'Where the Toolbelt sits', youDo: 'Look at the **SETTINGS** list on the left.', youSee: 'The Toolbelt Library is one of the settings pages. **Models**, **Machines**, **Rules** and **Keys** are one click away.', target: 'tl-models', test: 'Each name in the list opens its own page; Toolbelt Library is marked as the one you are on.' },
    { area: 0, title: 'The Library list', youDo: 'On **Library**, read the table **NEXUSHUB\'S TOOLBELT**.', youSee: 'One row per add-on you approved: its source tag, health light, permission (**Ask me** / **Auto** / **Off**), which AIs can take it and its key file. Each light is checked right after you approve and daily at 03:00.', target: 'tb-list', test: 'With nothing approved the table says so; no row is made up.' },
    { area: 0, title: 'Health check', youDo: 'Click an add-on row, then **↻ Check now** in the strip under the table.', youSee: 'NexusHub starts it once, asks what it can do, and stops it: green with its number of actions, red with the reason, grey if it has no start command yet. Edit **Starts with** and its key there.', target: 'tb-check', needs: 'an approved add-on', test: 'Nothing starts before you approve; a missing key file is red without starting anything.' },
    { area: 0, title: 'What each AI already has', youDo: 'Read **ALREADY INSTALLED IN EACH AI**.', youSee: 'Claude Code\'s own add-ons by name, read-only. Qwen, Antigravity and Kimi say "not read yet".', target: 'tb-installed', test: 'NexusHub never changes these; only names show.' },
    { area: 0, title: 'The guards', youDo: 'Read the card **Guards that never switch off**.', youSee: 'Nothing new joins without your OK, and new items start as "Ask me".', target: 'tb-guards', test: 'The card is always there.' },
    { area: 1, title: 'Open the Inbox', youDo: 'Click **Inbox** in the bar at the top.', youSee: 'Add-ons waiting for your decision, newest first.', target: 'tb-inbox', act: 'click', test: 'The address changes to the Inbox.' },
    { area: 1, title: 'Add one yourself', youDo: 'Paste a link or a name into **＋ Add one yourself** and press **Read it**.', youSee: 'A card with its checklist: source tag, signed, what it says it reaches, cost, key file.', target: 'tb-add', path: '/toolbelt/inbox', test: 'Nothing is installed or run; fields nobody could tell show "—".' },
    { area: 1, title: 'Your four choices', youDo: 'On a card, look at **✓ Approve**, **✕ Decline**, **⏸ Later** and **⚗ To Lab**.', youSee: 'Approve puts it in the Library as "Ask me". An unknown source asks once more; a paid-per-use one can\'t be approved.', target: 'ib-approve', path: '/toolbelt/inbox', needs: 'an add-on waiting in the Inbox', test: 'Declined add-ons are remembered and never come back.' },
    { area: 2, title: 'Open Scouting', youDo: 'Click **Scouting** in the bar at the top.', youSee: '**THIS WEEK**: when the local scout last ran and runs next (Saturdays 02:00), with **▶ Run now** and what the last run read and found.', target: 'tb-scout', act: 'click', test: 'The address changes to Scouting.' },
    { area: 2, title: 'Your wishlist', youDo: 'Under **YOUR WISHLIST**, type what you want found (e.g. "read PDF files") and press **＋ Add wish**.', youSee: 'The wish is listed. The scout looks for it first; your projects\' goals and your recipes\' missing tools come after.', target: 'sc-wish', path: '/toolbelt/scout', test: 'A wish always gets a card when something fits.' },
    { area: 2, title: 'Who scouts', youDo: 'Read **WHO SCOUTS** and **ALSO FOUND**.', youSee: 'The local scout runs by itself. Finds that fit but missed the best 5 wait under ALSO FOUND with **＋ To Inbox**.', target: 'tb-scouts', path: '/toolbelt/scout', test: 'Nothing is downloaded or run by a scout.' },
    { area: 2, title: 'The scouting chat', youDo: 'Under **☁ Scouting chat**, tick who it asks (Claude, Qwen, Antigravity).', youSee: 'After each run a scouting chat waits on Home. Open it; on each AI\'s turn click **⋯**, copy its prompt, and paste that AI\'s answer back. Each link in an answer gets **＋ To Inbox**.', target: 'sc-chat', path: '/toolbelt/scout', test: 'NexusHub sends nothing to a cloud AI by itself.' },
    { area: 2, title: 'Deep look', youDo: 'Type what you need under **☁ Deep look** and press **Deep look ▸**.', youSee: 'A chat opens with the same AIs and your question; paste each AI\'s answer under ⋯ on its turn.', target: 'sc-deep', path: '/toolbelt/scout', test: 'Projects that stay inside NexusHub are never mentioned.' },
    { area: 2, title: 'Your sources', youDo: 'Read **YOUR SOURCES** and **＋ Add source** under it.', youSee: 'Each source is **Trusted** or **Known**; an add-on from anywhere else is ⚠ unknown. Changing a level re-tags every card at once.', target: 'tb-sources', path: '/toolbelt/scout', test: 'Removing a source puts a copy in the Trash and is logged.' },
    { area: 3, title: 'Open the Creator Lab', youDo: 'Click **Creator Lab** in the bar at the top.', youSee: 'The board where new skills and tools will be built: Idea, Build, Test, Review, Ready for you.', target: 'tb-lab', act: 'click', test: 'Every column says "nothing yet".' },
    { area: 3, title: 'Who does what', youDo: 'Read **Who does what in an experiment** and the greyed **＋ New experiment**.', youSee: 'Claude builds, Gemini reviews, Alibaba gives a second opinion, local models run the tests. The Lab keeps the 24 GB floor and quiet hours.', target: 'lab-roles', path: '/toolbelt/lab', test: 'The terminal says no lab sandbox exists yet; nothing runs.' },
  ],
  threads: [
    { from: 'tb-scout', to: 'tb-inbox', say: 'What the scout finds lands in the Inbox with why it fits; you decide.' },
    { from: 'ib-approve', to: 'tb-lab', say: '"To Lab" sends a find to the Creator Lab to adapt it first.' },
    { from: 'tb-guards', to: 'lab-roles', say: 'The same guards hold in the Lab: sandbox only, your OK before anything joins.' },
  ],
};
