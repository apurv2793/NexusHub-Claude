import type { Guide } from '../types';

// Copied from docs/superpowers/specs/mockups/machines-guide.html (owner: good draft, 19 Nov).
export const machinesGuide: Guide = {
  page: 'machines',
  areas: ['Cards', 'Load / unload', 'Schedule', 'Live console', 'Machine tools', 'Alerts'],
  steps: [
    { area: 0, title: 'Open Machines', youDo: 'Click **▦** in the side rail.', youSee: 'One card per machine on top, both machines\' 24-hour schedules below, the live console on the right.', target: 'r-machines', test: 'Page opens; both machines show memory, schedule and live numbers ("—" until measured).' },
    { area: 1, title: 'Load / unload', youDo: 'On the 419c card, click **Load / unload…**.', youSee: 'What is loaded now, what can be loaded, and what can\'t because it would break the 24 GB floor.', target: 'ld-e', test: 'Memory bar matches what is really loaded; the floor is always shown.' },
    { area: 1, title: 'Unload a model', youDo: 'Click **Unload** next to Gemma 4 31B.', youSee: 'A Confirm box says which jobs lose their backup while it is out.', target: 'ul-gemma', test: 'A model that would break the floor can\'t be loaded (button off, with the reason).' },
    { area: 1, title: 'Confirm', youDo: 'Click **Unload** in the box.', youSee: 'Gemma leaves the memory bar; free memory grows.', target: 'c-ok', test: 'Running calls finish first; the bar updates within a minute.' },
    { area: 4, title: 'Why slow?', youDo: 'Click **Why slow?** on the 419c card.', youSee: 'Plain-words reasons from live numbers: queue, model swaps, free memory, what is running.', target: 'why-e', test: 'Every reason shows a measured number or "—".' },
    { area: 2, title: 'Book a window', youDo: 'Click **📅 Book a window**.', youSee: 'A form: machine, time, job, and three checks.', target: 'book', test: 'The form opens with today\'s free slots in mind.' },
    { area: 2, title: 'A clash is caught', youDo: 'You picked 05:00–08:00, inside quiet hours. Click **Next free slot ▸**.', youSee: 'It moves to 15:00–18:00 and all three checks turn ✓.', target: 'bk-next', test: 'Quiet hours, the floor and other bookings each block a bad pick, with the reason.' },
    { area: 2, title: 'Confirm the booking', youDo: 'Click **Confirm booking**.', youSee: 'The booking appears on the 419c schedule.', target: 'bk-ok', test: 'Nothing is booked until you confirm; the booking shows on both views.' },
    { area: 3, title: 'Switch the console', youDo: 'Click **Mac** at the top of the live console.', youSee: 'The Mac\'s live numbers.', target: 'lc-m', test: 'Numbers are live from the call log; "—" when there were no calls.' },
    { area: 4, title: 'Machine tools', youDo: 'On the 419c card, click **⋯**.', youSee: 'Ping, Refresh, Speed test, Free GPU memory.', target: 'more-e', test: 'The menu has only these four; nothing installs or restarts anything.' },
    { area: 4, title: 'Ping', youDo: 'Click **Ping**.', youSee: 'It answers with a time in ms, or says it didn\'t answer.', target: 'ping', test: 'Ping, Refresh and Speed test each show a result or "—".' },
    { area: 4, title: 'Free GPU memory', youDo: 'Click **Free GPU memory…**.', youSee: 'A Confirm box: what it unloads and what it never touches.', target: 'purge', test: 'YUGA standby memory is never touched.' },
    { area: 4, title: 'Cancel or confirm', youDo: 'Click **Free memory**.', youSee: 'All NexusHub models unload; the next call reloads its model.', target: 'c-ok2', test: 'The memory bar empties to "free" except the floor and YUGA.' },
    { area: 0, title: 'Temperature and power', youDo: 'Click **(source)** next to the 419c temperature.', youSee: 'Where the numbers come from: tools already built into 419c.', target: 'temp', test: '419c shows GPU °C and W; the Mac shows "—".' },
    { area: 3, title: 'CI runner and backup', youDo: 'Look at **CI runner** and **Last backup** in the console.', youSee: 'Whether the test runner on 419c is idle, busy or down, and when the last backup ran.', target: 'ci', test: 'Matches the runner\'s real state; last backup time matches the backup log.' },
    { area: 5, title: 'A machine goes down', youDo: 'An alert appears in the console. Click it.', youSee: 'What stopped, since when, which jobs moved to backups, and when your phone hears about it.', target: 'al-open', test: 'The alert shows within a minute; the phone alert comes at 15 min, and again when it\'s back.' },
    { area: 5, title: 'Ping again', youDo: 'Click **Ping again**.', youSee: 'It answers, or still doesn\'t. Nothing is restarted or installed on 419c from here.', target: 'ping2', test: 'When 419c is back, jobs return to their main models by themselves.' },
  ],
};
