import type { Guide } from './types.ts';

// Phase 12 (FG-2): rewritten for the Machines page as it is now (pages/Machines.tsx): the 24 GB memory floor, each
// machine's line of chat turns (waiting, parked), machine tools, the schedule and the live console.
export const machinesGuide: Guide = {
  page: 'machines',
  label: 'Machines',
  path: '/machines',
  areas: ['Cards', 'Load / unload', 'Machine tools', 'Schedule', 'Live console', 'Planner'],
  steps: [
    { area: 0, title: 'Open Machines', youDo: 'Click **Machines** in the side rail.', youSee: 'One card each for 419c and the Mac on top, today\'s schedule for both below, and the live console on the right.', target: 'r-machines', test: 'Both cards show memory, schedule and live numbers; "—" until measured.' },
    { area: 0, title: 'Read the memory bar', youDo: 'Look at **MEMORY NOW** on the 419c card.', youSee: 'The loaded models, then free space, then a striped **24 GB floor** that is always kept free. The line under it gives the numbers.', target: 'mem-e', needs: 'the fleet report from 419c', test: 'If a loaded model does not report its size, free reads "—" instead of a guess.' },
    { area: 0, title: 'The machine\'s line', youDo: 'Look under the buttons on the card for **Chat turns**.', youSee: 'Which chat turn runs now, how many wait in line, and if the next one is parked, why. **Which chat?** opens that chat; **Move to front** moves a turn up.', target: 'line-e', test: 'One turn runs at a time per machine; with nothing waiting it says "none running or waiting".' },
    { area: 1, title: 'Open the models panel of a machine', youDo: 'On the 419c card, click **Load / unload…**.', youSee: 'A panel: what is loaded now and what can be loaded on this machine.', target: 'ld-e', act: 'click', test: 'The list matches the memory bar on the card.' },
    { area: 1, title: 'Unload a model', youDo: 'Click **Unload** next to a loaded model.', youSee: 'A box says its jobs move to their next model until it is back, and running calls finish first. Press **Unload** in the box only if you mean it.', target: 'ul-gemma', needs: 'a model loaded by Ollama on 419c', test: 'Loading is refused if free memory would drop under the 24 GB floor, with the reason. YUGA memory is never touched.' },
    { area: 2, title: 'Why slow?', youDo: 'On the 419c card, click **Why slow?**.', youSee: 'Live numbers in plain words: what is running, model swaps, the busiest model\'s median response, free memory above the floor, and the most likely cause.', target: 'why-e', act: 'click', test: 'Every number is measured or "—"; with nothing unusual it says nothing stands out.' },
    { area: 2, title: 'Open machine tools', youDo: 'On the 419c card, click **⋯** at the top right.', youSee: 'A short menu: Ping, Refresh, Speed test and Free GPU memory….', target: 'more-e', act: 'click', test: 'Only these four; nothing installs or restarts anything.' },
    { area: 2, title: 'Ping', youDo: 'Click **Ping**.', youSee: 'A note says how many milliseconds 419c took to answer, or that it did not answer.', target: 'ping', needs: 'the ⋯ menu open', test: 'Ping, Refresh and Speed test each show a result or a plain reason.' },
    { area: 2, title: 'Free GPU memory', youDo: 'Click **Free GPU memory…** in the same menu.', youSee: 'A box: it unloads every model NexusHub loaded there; the next call reloads its model. Press **Free memory** only if you mean it.', target: 'purge', needs: 'the ⋯ menu open', test: 'YUGA standby memory is never touched.' },
    { area: 0, title: 'Temperature and power', youDo: 'Click **(source)** next to GPU and power on the 419c card.', youSee: 'Where these numbers will come from: tools already built into 419c, read every minute.', target: 'temp', act: 'click', test: 'Until reading them is built, they show "—".' },
    { area: 3, title: 'Book a window', youDo: 'Click **📅 Book a window** under the schedule.', youSee: 'A form: machine, day, time and job, with checks below for quiet hours, the floor and other bookings.', target: 'book', act: 'click', test: 'The form starts at a time that is not in the past.' },
    { area: 3, title: 'A clash is caught', youDo: 'Pick a time inside quiet hours. Click **Next free slot ▸**.', youSee: 'The time moves to the next free slot and the checks turn ✓.', target: 'bk-next', needs: 'a picked time that fails a check', test: 'Each failed check says why, in plain words.' },
    { area: 3, title: 'Confirm the booking', youDo: 'When every check is ✓, click **Confirm booking**.', youSee: 'The booking appears on the schedule in yellow.', target: 'bk-ok', needs: 'a picked time that passes every check', test: 'Nothing is booked until you confirm.' },
    { area: 4, title: 'Switch the console', youDo: 'Click **Mac** at the top of the live console.', youSee: 'The Mac\'s calls, median response and model swaps. Running now, errors, CI runner and last backup cover all machines.', target: 'lc-m', act: 'click', test: 'Numbers come from the call log; "—" when there were no calls.' },
    { area: 4, title: 'A machine goes down', youDo: 'When a red alert shows under **ALERTS**, click it.', youSee: 'What stopped, how many jobs moved to backups, and when your phone hears. **Ping again** checks it; nothing is restarted from here.', target: 'al-open', act: 'click', needs: 'a machine not answering (SIT: pretend 419c is down)', test: 'The alert goes away by itself when the machine answers again.' },
    { area: 5, title: 'Open the Planner', youDo: 'Click **Planner** next to Machines at the top.', youSee: "Tomorrow's plan: a timeline per machine with quiet hours and bookings shaded, and each job as a block.", target: 'pl-tab', act: 'click', test: 'The address changes to /machines/planner.' },
    { area: 5, title: 'Approve the plan', youDo: 'Read the plan table, then **✓ Approve the plan** (or **✓ OK** on one job).', youSee: 'Approved patterns run by themselves from then on; new or changed jobs wait for your OK; learning jobs are measured for 3 runs before they get a fixed window.', target: 'pl-approve', path: '/machines/planner', test: 'Nothing new starts without your OK; live product calls and open chats are never planned.' },
    { area: 5, title: 'Add a job', youDo: 'Click **＋ Add a job**.', youSee: 'An exam (on a model or a recipe) or a recipe run, once or every day/week at a time, optionally after another job and needed by a time.', target: 'pl-add', path: '/machines/planner', test: 'A job you add starts as new and waits for your OK; ▶ Run now puts it in the next free gap today.' },
  ],
  threads: [
    { from: 'mem-e', to: 'ld-e', say: 'The memory bar shows what Load / unload can still fit above the 24 GB floor.' },
    { from: 'line-e', to: 'why-e', say: 'A long line of chat turns is one reason the machine feels slow.' },
    { from: 'book', to: 'lc-e', say: 'A booked window shows on the schedule; the console shows what runs now.' },
    { from: 'al-open', to: 'more-e', say: 'When a machine goes down, Ping from the ⋯ menu checks it again.' },
  ],
};
