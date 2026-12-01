import type { Guide } from './types.ts';

// Phase 12 (FG-2, 27 Nov): rewritten from Settings as it is now (web/src/studio2/pages/Settings.tsx, SettingsMore.tsx,
// Memory.tsx, Archive.tsx). Sections open from the list on the left (data-guide s-<index in SEC>). Each target is a
// data-guide on that page; the journey test walks the steps in order.
export const settingsGuide: Guide = {
  page: 'settings',
  label: 'Settings',
  path: '/settings',
  areas: ['Rules & terms', 'Appearance', 'Your defaults & memory', 'Alerts & keys', 'Trash, guides & log'],
  steps: [
    { area: 0, title: 'Open Settings', youDo: 'Click **Settings** in the side rail (you are there now).', youSee: 'The section list on the left. 🔒 Guardrails is open first.', target: 'r-settings', test: 'Settings opens on Guardrails.' },
    { area: 0, title: 'Look at a guardrail', youDo: 'Click the first guardrail line.', youSee: 'Where it is enforced, the test that proves it, and that it changes only on your word in chat, through a PR.', target: 'gr-1', act: 'click', test: 'No guardrail has a switch here.' },
    { area: 0, title: 'Open 📜 Terms', youDo: 'Click **📜 Terms** in the list.', youSee: 'One card per tool: what NexusHub does with it, why it is allowed, and the date it was checked.', target: 's-12', act: 'click', test: 'Every card shows a "checked" date.' },
    { area: 0, title: 'Read a terms card', youDo: 'Look for a card with a yellow edge.', youSee: '"⚑ still to confirm" marks a point that is not settled yet.', target: 'terms', test: 'The cards match docs/TERMS-NOTES.md.' },
    { area: 1, title: 'Open 🎨 Appearance', youDo: 'Click **🎨 Appearance** in the list.', youSee: 'Rows for search, panels and more, then the 🎨 Theme cards.', target: 's-9', act: 'click', test: 'The theme in use has a bright edge and says "in use".' },
    { area: 1, title: 'Change the theme', youDo: 'Click a theme card: **Holo**, **Studio**, **Daylight** or **Paper**.', youSee: 'The whole app changes colour at once. Your own themes show as cards too.', target: 'themes', test: 'Tool colours (Claude, Qwen, Antigravity, Kimi) stay the same in every theme.' },
    { area: 1, title: 'Open Customise…', youDo: 'Click **Customise…** under the cards.', youSee: 'Start from, Colour shift, Contrast and Name. The page you are on is the live preview.', target: 'th-custom', act: 'click', test: 'Cancel puts the theme back as it was.' },
    { area: 1, title: 'Check readability', youDo: 'Move **Colour shift** or **Contrast** and watch the Readability line.', youSee: '✓ or ✗ with the text contrast (needs 4.5) and dim text (needs 3).', target: 'th-editor', test: '**Save and use** works only while Readability shows ✓.' },
    { area: 1, title: 'Search box', youDo: 'Click **Turn on** (or **Turn off**) next to Search.', youSee: 'When on, a 🔎 search box sits over the section list. Type a word; click a result to jump there.', target: 'ap-srch', test: 'The change is in the 🕘 Change log, with ↶ Undo.' },
    { area: 2, title: 'Open ⚙ Your defaults', youDo: 'Click **⚙ Your defaults** in the list.', youSee: 'Defaults grouped by where they apply: Chats, Recipes, Projects, Lessons, Home.', target: 's-13', act: 'click', test: 'They apply to new chats, recipes and projects only.' },
    { area: 2, title: 'Change a default', youDo: 'Pick another choice in a drop-down.', youSee: 'The row shows **CHANGED** and a **Reset** button. **Reset all to recommended** shows at the top.', target: 'defaults', test: 'Each list marks one choice "(recommended)".' },
    { area: 2, title: 'Standing rules', youDo: 'Look at the greyed rows at the bottom.', youSee: 'Your standing rules, each with 🔒 and "change only by telling Claude in a session".', target: 'df-rules', test: 'Standing rules have no drop-down here.' },
    { area: 2, title: 'Open 🧠 Memory', youDo: 'Click **🧠 Memory**, then the **Drafts**, **Library** or **Check again** tab.', youSee: 'Lessons a local model drafted from your rated chats. You **✓ Keep**, edit or **Bin** each one.', target: 's-11', act: 'click', test: 'Only lessons with "add to prompts" on go into prompts.' },
    { area: 3, title: 'Open 🔔 Notifications', youDo: 'Click **🔔 Notifications** in the list.', youSee: 'What goes to the Inbox, what goes to your phone, and the phone channel (its address is hidden).', target: 's-4', act: 'click', test: '"When you have time" items never go to your phone.' },
    { area: 3, title: 'Alerts when a run stops', youDo: 'Click **Turn on** (or **Turn off**) next to "Stopping a run → your phone".', youSee: 'When on, your phone gets one alert per stopped item while it is fresh, also in quiet hours.', target: 'nt-stop', test: 'The change shows in the 🕘 Change log.' },
    { area: 3, title: 'Open 🔑 Keys', youDo: 'Click **🔑 Keys** in the list.', youSee: 'Which key files exist, if they can be read, and when they last changed. **How to replace** shows the steps.', target: 's-2', act: 'click', test: 'No key value is ever shown, and a key older than 90 days shows ⚠ old.' },
    { area: 4, title: 'Open 🗑 Trash & backups', youDo: 'Click **🗑 Trash & backups** in the list.', youSee: 'What is in the Trash, the last backup time, and 🗄 Archived runs.', target: 's-7', act: 'click', test: 'Nothing is ever hard-deleted.' },
    { area: 4, title: 'Archived runs', youDo: 'Look at 🗄 Archived runs. Click **Open** on one.', youSee: 'Runs not used for a while, packed small. An offer to archive more, with **Not now (ask in a week)**.', target: 'archive', test: 'Archiving packs only after you confirm; archived runs open back on click.' },
    { area: 4, title: 'Open ❓ Guides', youDo: 'Click **❓ Guides** in the list.', youSee: 'Every page\'s guide, with how many steps it has. You can open one from here and walk it again.', target: 's-8', act: 'click', test: 'Every page in the side rail has a guide here.' },
    { area: 4, title: 'Open the 🕘 Change log', youDo: 'Click **🕘 Change log** at the top right.', youSee: 'Every change made in Settings: what, when, by you, with **↶ Undo**.', target: 'log', act: 'click', test: 'Undo adds a new entry; nothing is erased from the log.' },
  ],
  threads: [
    { from: 'th-custom', to: 'themes', say: 'Customise starts from the theme in use; save it and it joins the cards.' },
    { from: 'defaults', to: 'df-rules', say: 'Defaults you change here; standing rules only by telling Claude.' },
    { from: 's-11', to: 's-13', say: 'Whether new lessons go into prompts is set in Your defaults.' },
    { from: 'archive', to: 's-13', say: 'How long a run waits before it is offered for archive is set in Your defaults.' },
    { from: 'nt-stop', to: 'log', say: 'Turning stopping alerts on or off is logged, with Undo.' },
  ],
};
