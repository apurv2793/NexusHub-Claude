import type { Guide } from '../types';

// Copied from docs/superpowers/specs/mockups/settings-guide.html (owner: good draft, 19 Nov).
export const settingsGuide: Guide = {
  page: 'settings',
  areas: ['Guardrails', 'Keys & access', 'Switches & log', 'Alerts & schedules', 'Trash & guides', 'Look & search'],
  steps: [
    { area: 0, title: 'Open Settings', youDo: 'Click **⚙** in the side rail.', youSee: 'The section list on the left; 🔒 Guardrails open first.', target: 'r-settings', test: 'Settings opens on Guardrails.' },
    { area: 0, title: 'Look at a guardrail', youDo: 'Click **Paper money only**.', youSee: 'Where it is enforced, the test that proves it, and how it can change: only on your word, through a PR.', target: 'gr-1', test: 'Every guardrail shows where it is enforced and its test; none has a switch.' },
    { area: 1, title: 'Keys', youDo: 'Click **🔑 Keys**.', youSee: 'Which key files exist, if they can be read, when last changed. Values are never shown.', target: 's-2', test: 'No key value appears anywhere, and there is no box to paste one.' },
    { area: 1, title: 'An old key', youDo: 'Click **How to replace** on the key marked ⚠ old.', youSee: 'Steps to replace it yourself, in the file.', target: 'k-how', test: 'A key older than 90 days shows ⚠.' },
    { area: 1, title: 'Access', youDo: 'Click **👤 Access**.', youSee: 'Who is signed in, the admin token (stored scrambled), sessions.', target: 's-6', test: 'The admin token can be changed but never read back.' },
    { area: 2, title: 'Owner switches', youDo: 'Click **🎛 Owner switches**.', youSee: 'Kimi, cloud trials, paid API scope, each with its current setting.', target: 's-5', test: 'The settings shown match how NexusHub really runs.' },
    { area: 2, title: 'Change a switch', youDo: 'Click **Change…** next to Cloud trials.', youSee: 'A Confirm box: now, after, and the guardrails that still apply.', target: 'sw-trials', test: 'Nothing changes before you confirm.' },
    { area: 2, title: 'Confirm', youDo: 'Click **Confirm**.', youSee: 'The switch shows its new setting.', target: 'c-ok', test: 'The change takes effect and is written to the change log.' },
    { area: 2, title: 'Change log', youDo: 'Click **🕘 Change log** at the top.', youSee: 'Every Settings change: what, when, by whom, with ↶ Undo.', target: 'log', test: 'The newest change is at the top.' },
    { area: 2, title: 'Undo', youDo: 'Click **↶ Undo**.', youSee: 'The switch goes back. The log keeps both entries.', target: 'undo', test: 'Undo restores the old setting exactly; nothing is erased from the log.' },
    { area: 3, title: 'Notifications', youDo: 'Click **🔔 Notifications**.', youSee: 'What goes to the Inbox, what goes to your phone, and alert quiet hours.', target: 's-4', test: 'The phone channel shows "set", never its address.' },
    { area: 3, title: 'Alert quiet hours', youDo: 'Click **Change…** next to Alert quiet hours, pick times, Confirm.', youSee: 'A time picker; after Confirm the new hours show here.', target: 'nt-qh', test: 'During quiet hours phone alerts wait; the Inbox gets them at once.' },
    { area: 3, title: 'Schedules', youDo: 'Click **⏱ Schedules**.', youSee: 'Scouts, deep sweep, 419c quiet hours (locked, your rule), booked windows.', target: 's-3', test: 'Same data as the Machines schedule.' },
    { area: 3, title: 'Toolbelt Library', youDo: 'Click **🧰 Toolbelt Library**.', youSee: 'Inbox count, scouts on/off, the Lab, trial spending.', target: 's-1', test: 'Turning scouts off asks Confirm and shows in the change log.' },
    { area: 4, title: 'Trash & backups', youDo: 'Click **🗑 Trash & backups**.', youSee: 'What is in Trash, with Restore, and the last backup time.', target: 's-7', test: 'Everything deleted anywhere in NexusHub shows here.' },
    { area: 4, title: 'Restore', youDo: 'Click **Restore** on the old seed draft.', youSee: 'It goes back where it was.', target: 'tr-restore', test: 'The restored item opens exactly as it was.' },
    { area: 4, title: 'Guides', youDo: 'Click **❓ Guides**.', youSee: 'Every page\'s ? Guide, with its POC pass count. ▶ Replay opens it.', target: 's-8', test: 'Each guide\'s pass count matches what you marked.' },
    { area: 4, title: 'Replay a guide', youDo: 'Click **▶ Replay** on Models.', youSee: 'The Models guide starts at step 1.', target: 'gd-models', test: 'Replay opens on the right page at step 1.' },
    { area: 5, title: 'Appearance', youDo: 'Click **🎨 Appearance**, then **Use Mondrian blocks**.', youSee: 'The panels turn into blocks.', target: 'ap-mon', test: 'The style switch changes every Settings panel and is remembered.' },
    { area: 5, title: 'Search', youDo: 'Click **Turn on** next to Search.', youSee: 'A search box over the section list (also ⌘K anywhere).', target: 'ap-srch', test: 'Search can be turned off again from here.' },
    { area: 5, title: 'Find a setting', youDo: 'Type **quiet**, then click the first result.', youSee: 'It jumps to Schedules › 419c quiet hours.', target: 'sr-1', test: 'Every result opens the right spot.' },
  ],
};
