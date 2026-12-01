import type { Guide } from './types.ts';

// Phase 12 (FG-2, 27 Nov): rewritten on Home as it is now (web/src/studio2/pages/Home.tsx): the status strip, the
// "⛔ N waiting for you" counter, the Inbox with its chips and two groups, Needs you, the day dial, the Living Core
// and the Ops column. Every target is a data-guide on that page or in its frame.
export const homeGuide: Guide = {
  page: 'home',
  label: 'Home',
  path: '/',
  areas: ['Status strip', 'Inbox', 'Needs you', 'Day dial', 'Living Core', 'Ops column'],
  steps: [
    { area: 0, title: 'Read the status strip', youDo: 'Look at the strip across the top. Hover it to pause it.', youSee: 'It scrolls through overall health, what needs you, what is running (with progress), what finished, what failed and what comes next.', target: 'ticker', test: 'Every item matches the panels below it.' },
    { area: 0, title: 'The waiting counter', youDo: 'Look for **⛔ N waiting for you** at the top right. It shows on every page, only when something is stopping a run.', youSee: 'With one item, a click opens it. With more, a short list opens and each line takes you to its page.', target: 'needs-counter', test: 'The number matches the ⛔ Stopping a run group in the Inbox.', needs: 'something that stops a run' },
    { area: 1, title: 'Open the Inbox', youDo: 'Click **N need you ▾** at the top right (or press **I**). Hovering it first shows a quick table.', youSee: 'The Inbox slides in from the right with everything that waits for you.', target: 'inbox', test: 'The count on the badge equals the rows in the Inbox.', act: 'click' },
    { area: 1, title: 'The Inbox chips', youDo: 'Look at the chips at the top: **All**, **Chats**, **Projects**, **Models**.', youSee: 'Each chip shows how many items it holds, and "⛔ N" when some of them stop a run.', target: 'nd-chips', test: 'The All count equals the number in the Inbox title.' },
    { area: 1, title: 'Stopping a run', youDo: 'Read the **⛔ Stopping a run** group.', youSee: 'Items that hold a run until you act, longest waiting first. Each has its own button (for example **Open ↗**).', target: 'nd-stop', test: 'When nothing waits it says "No run is waiting for you."' },
    { area: 1, title: 'When you have time', youDo: 'Read the **☕ When you have time** group below it.', youSee: 'Things that do not hold anything up: a stopped exam, a model to decide on, lesson drafts, old runs to archive.', target: 'nd-later', test: 'Nothing here pauses a run.' },
    { area: 1, title: 'Mark something seen', youDo: 'Under **☕ When you have time**, click **Seen** on a stopped exam or a failed run.', youSee: 'A short note says it was seen and the row leaves the Inbox and Home.', target: 'dr-seen', test: 'After a reload the row stays gone.', needs: 'a stopped exam or a failed run' },
    { area: 1, title: 'Show only chats', youDo: 'Click the **Chats** chip.', youSee: 'Both groups now list only chat items. Click **All** to see everything again.', target: 'nd-chip-chats', test: 'The rows shown match the Chats count on the chip.', act: 'click' },
    { area: 1, title: 'Close the Inbox', youDo: 'Click **esc** (or press Esc, or I again).', youSee: 'The Inbox closes.', target: 'dr-close', test: 'Esc and I both work.', act: 'click' },
    { area: 2, title: 'Needs you panel', youDo: 'Look at **Needs you** in the right column. Click **N · see all** for the full list.', youSee: 'The three oldest items, each with its buttons. See all opens the same Inbox.', target: 'needs', test: 'It says "Nothing needs you." when the list is empty.' },
    { area: 3, title: 'Read the day dial', youDo: 'Look at the dial on the left. Hover an arc or a row in the list under it.', youSee: 'Inner ring is morning, outer ring afternoon; thick is planned, thin unplanned; the arrow is now. The tooltip says what, who, when and the result.', target: 'dial', test: 'Hovering an arc lights up its row in the list, and the other way round.' },
    { area: 3, title: 'Show only done', youDo: 'Click **done** in the count row under the dial.', youSee: 'Only done items stay bright, on the dial and in the list. Click it again to show all.', target: 'lane-done', test: 'Each count equals the arcs of that colour.', act: 'click' },
    { area: 3, title: 'Go to yesterday', youDo: 'Click **◀** next to Activity (or scroll on the dial).', youSee: 'Yesterday: what ran, what failed and what waited for you.', target: 'day-prev', test: 'Nothing on yesterday is "coming up".', act: 'click' },
    { area: 3, title: 'Back to today', youDo: 'Click **▶**. Click it once more for tomorrow.', youSee: 'Today again, with the arrow for now. Tomorrow shows planned items only.', target: 'day-next', test: 'Tomorrow has no unplanned items.', act: 'click' },
    { area: 4, title: 'Read the Living Core', youDo: 'Look at the core in the middle. Hover a branch; click one to open its page.', youSee: 'Cloud tools on top (Claude, Kimi, Antigravity, Qwen), your machines and their loaded models below. ▶ running · ‖ idle · ⧗ waiting · ○ off · ✕ failed. A tool waiting for your Enter pulses pink.', target: 'core', test: 'Labels never overlap; every loaded model has a branch.' },
    { area: 5, title: 'Check memory', youDo: 'Look at **Memory** on the right. Hover a gauge.', youSee: 'Free memory on the Mac and on 419c, with the 24 GB floor mark on 419c (red below it). Not measured shows "—".', target: 'memory', test: '419c free = its memory minus the loaded models, same as on Machines.' },
    { area: 5, title: 'Usage and health', youDo: 'Look at **Plan usage today** and **Health** below it.', youSee: 'Calls and asks today ("—" where it cannot be measured), then the health chips: Mac awake, 419c, tunnel, gate and backup.', target: 'health', test: 'A chip turns red with ✗ when its check fails.' },
  ],
  threads: [
    { from: 'needs-counter', to: 'nd-stop', say: 'This counter is the same number as the ⛔ Stopping a run group in the Inbox.' },
    { from: 'inbox', to: 'see-all', say: 'The badge and "see all" open the same Inbox and count the same items.' },
    { from: 'lane-done', to: 'dial', say: 'Each count under the dial is the number of arcs of that colour on it.' },
    { from: 'core', to: 'running', say: 'The number in the centre of the core is the count in Running now.' },
    { from: 'memory', to: 'health', say: 'The 419c health chip turns ✗ when 419c free memory drops below the 24 GB floor on its gauge.' },
  ],
};
