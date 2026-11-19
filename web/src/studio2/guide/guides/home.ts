import type { Guide } from '../types';

// Draft (19 Nov), built from the Home page's real controls (pages/Home.tsx); each target is a data-guide there.
export const homeGuide: Guide = {
  page: 'home',
  areas: ['Status strip', 'Needs you', 'Day dial', 'Living Core', 'Ops column'],
  steps: [
    { area: 0, title: 'Read the status strip', youDo: 'Look at the strip across the top. Hover it to pause it.', youSee: 'It moves right → left: overall health, what needs you, what is running (with progress), the last results, failures and what comes next. The clock sits beside it.', target: 'ticker', test: 'Every item matches the panels below; a finished job moves from running to done within 15 s.' },
    { area: 1, title: 'Open the Inbox', youDo: 'Click **N need you ▾** at the top right (or press **I**). Hovering it shows the action table.', youSee: 'The Inbox drawer slides in from the right with everything that waits for you.', target: 'inbox', test: 'The count on the badge equals the rows in the drawer.' },
    { area: 1, title: 'Close the Inbox', youDo: 'Click **esc** (or press Esc).', youSee: 'The drawer closes.', target: 'dr-close', test: 'Esc and I both work.' },
    { area: 1, title: 'Mark an exam as seen', youDo: 'In **Needs you**, click **Seen** on a stopped exam.', youSee: 'A note says it was seen and the row leaves the list; the exam keeps the time you saw it.', target: 'n-seen', test: 'After a reload the row stays gone.' },
    { area: 2, title: 'Read the day dial', youDo: 'Look at the dial on the left. Hover an arc or a row in the list under it.', youSee: 'Inner ring AM, outer ring PM; thick = planned, thin = unplanned; the white hand is now. The tooltip says what, who, when and the result.', target: 'dial', test: 'Hovering an arc lights up its row in the list, and the other way round.' },
    { area: 2, title: 'Filter by status', youDo: 'Click **done** in the count row under the dial.', youSee: 'Only done items stay bright on the dial and in the list. Click it again to show all.', target: 'lane-done', test: 'Each count equals the arcs of that colour.' },
    { area: 2, title: 'Go to yesterday', youDo: 'Click **◀** next to Activity (or scroll on the dial).', youSee: 'Yesterday: what ran, what failed and what waited for you.', target: 'day-prev', test: 'Nothing on yesterday is "coming up".' },
    { area: 2, title: 'Back to today', youDo: 'Click **▶**. Click it again for tomorrow.', youSee: 'Today again, with the now hand; tomorrow shows planned items only.', target: 'day-next', test: 'Tomorrow has no unplanned items.' },
    { area: 3, title: 'Read the Living Core', youDo: 'Look at the core in the middle. Hover a branch; click one to open that tool or machine.', youSee: 'Cloud tools on top, your machines and their loaded models below. ▶ running · ‖ idle · ⧗ waiting · ○ off · ✕ failed. The centre counts what is busy.', target: 'core', test: 'Labels never overlap; every loaded model has a branch.' },
    { area: 4, title: 'Check memory', youDo: 'Look at **Memory** on the right. Hover a gauge.', youSee: 'Free memory on the Mac and 419c, with the 24 GB floor tick on 419c (red below it). Not measured = "—".', target: 'memory', test: '419c free = its memory minus the loaded models, same as on Machines.' },
    { area: 4, title: 'Check usage and health', youDo: 'Look at **Plan usage today** and **Health**.', youSee: 'Calls and asks today against limits ("—" where a limit is not known), then the health chips: Mac awake, 419c, tunnel, gate and backup.', target: 'health', test: 'A chip turns red with ✗ when its check fails.' },
    { area: 1, title: 'Open a work item', youDo: 'In **Needs you**, click **Models ↗**.', youSee: 'The Models page opens, where exams and candidates are handled.', target: 'n-go', test: 'Opens Models; nothing is changed by the click.' },
  ],
};
