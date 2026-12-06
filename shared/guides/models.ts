import type { Guide } from './types.ts';

// Phase 12 (FG-2): rewritten for the Models page as it is now (pages/Models.tsx): rows per thinking level, the trial
// lane (phase 8b), the Antigravity tile and its families (phase 8c), the use-case (job) map.
export const modelsGuide: Guide = {
  page: 'models',
  label: 'Models',
  path: '/models',
  areas: ['Wall', 'Model detail', 'Trial lane', 'Job map', 'Candidates and locked'],
  steps: [
    { area: 0, title: 'Open Models', youDo: 'Click **Models** in the side rail.', youSee: 'The Wall: cloud tools on top, your local models in the middle, then candidates, utility, retired and 🔒 YUGA at the bottom.', target: 'r-models', test: 'Every live model shows where it runs; YUGA models are not on the Wall.' },
    { area: 0, title: 'The Antigravity tile', youDo: 'Look at the **☁ Antigravity** tile. Hover a family name.', youSee: 'Its models grouped by family: Gemini, Claude and GPT-OSS, with how many of each. The hover lists the models.', target: 'agy-tile', needs: 'Antigravity\'s model list', test: 'A family with no model shows "—", never a made-up count.' },
    { area: 0, title: 'Open a model', youDo: 'Look at the **Ornith 1.5** tile: it opens first. Click another tile to open that one instead.', youSee: 'The open tile is grown: which jobs it is main and backup for, where it runs, exam scores, speed, and its buttons.', target: 't-ornith', needs: 'Ornith 1.5 live on a machine', test: 'Its main and backup lists match its column on the job map.' },
    { area: 1, title: 'Try in a chat', youDo: 'Click **💬 Try in a chat**.', youSee: 'A side chat fixed to this model. Each answer says which model and machine answered, and how long it took.', target: 'a-chat', act: 'click', test: 'Nothing typed here goes into a project.' },
    { area: 1, title: 'Open the exam panel', youDo: 'Click **▶ Run exams**.', youSee: 'A panel lists the jobs this model serves that have an exam. Its main jobs are ticked.', target: 'a-exam', act: 'click', test: 'The list matches what the model serves; "No exam exists yet" if none.' },
    { area: 1, title: 'Start the exams', youDo: 'Click **▶ Start exams** when the ticks are right.', youSee: 'Each ticked exam says "started" or why not. Results appear on the tile with their source; "—" until each finishes.', target: 'ex-start', test: 'A model with thinking levels is tested at the level of its own row.' },
    { area: 1, title: 'Compare two models', youDo: 'Click **⇄ Compare** and pick a second model from the list.', youSee: 'Both side by side: where, jobs, exam scores, speed and size on disk.', target: 'a-cmp', act: 'click', test: 'Every cell is measured or "—"; YUGA models are never offered.' },
    { area: 1, title: 'Retire a model', youDo: 'Click **Retire…**.', youSee: 'A box says how many jobs it is main and backup for. Retire is refused while it is still a main; nothing is ever deleted.', target: 'a-retire', act: 'click', test: 'A retired model moves to Retired and can be brought back.' },
    { area: 1, title: 'Cancel is safe', youDo: 'Click **Cancel**.', youSee: 'The box closes and nothing changes.', target: 'r-cancel', act: 'click', test: 'The model still serves the same jobs.' },
    { area: 2, title: 'One row per thinking level', youDo: 'On the Wall, look at the **Inkling 2 Mini · high** and **· medium** tiles (live since 6 Dec).', youSee: 'A model that can think harder or lighter gets one tile per level. Each level is scored and used on its own.', target: 't-inkling', needs: 'Inkling 2 Mini in the register', test: 'The two levels can have different scores and different jobs.' },
    { area: 2, title: 'Open the trial lane', youDo: 'In **CANDIDATE · TRIAL LANE**, click a model on trial (e.g. **⌂ Kolibri 1 ▸**).', youSee: 'The trial lane opens. If the model is not on a machine yet, a download box asks first instead.', target: 'trial-kolibri-1', act: 'click', needs: 'a model on trial', test: 'Nothing downloads or changes from opening the lane.' },
    { area: 2, title: 'Read the verdicts', youDo: 'Read each row: the job, the model serving it now, its score, and this candidate\'s score.', youSee: 'Under each candidate score, a verdict: scores higher, scores the same, scores lower: blocked, run its exam first, or no exam yet: your call.', target: 'trial', needs: 'the trial lane open', test: 'Scores come from the newest finished exam run; "—" until measured.' },
    { area: 2, title: 'The promote gate', youDo: 'Find a job with **Promote…** beside it, and click it.', youSee: 'A Confirm box: the main now and after, with both scores. **Promote…** is only offered where the candidate does not score lower.', target: 'tp-nexushub.drafter', needs: 'a job the candidate is allowed to take', test: 'No Promote button on rows marked "scores lower: blocked"; the server checks again.' },
    { area: 2, title: 'Confirm a promotion', youDo: 'Click **Confirm** only if you want this model to take the job.', youSee: 'The candidate becomes the main for new calls. The old main becomes its first backup.', target: 'tp-ok', needs: 'Promote… pressed on a job', test: 'Calls already running finish where they are.' },
    { area: 2, title: 'Undo a promotion', youDo: 'Click **↶ Undo** in the note at the bottom.', youSee: 'The old main is back on the job.', target: 'toast-act', needs: 'a promotion just made', test: 'After Undo the job map shows the old main again.' },
    { area: 3, title: 'Open the job map', youDo: 'Click **⊞ Use-case map** at the top.', youSee: 'Every job down the side, every live model across the top: which one is main and which are backups.', target: 'v-map', act: 'click', test: 'It matches the live registry.' },
    { area: 3, title: 'Pick a new main', youDo: 'Click an empty or **backup** cell on a job\'s row.', youSee: 'A box asks: change who serves this job? It shows the main now and after.', target: 'cell', act: 'click', needs: 'a job with a backup', test: 'Nothing changes before you confirm.' },
    { area: 3, title: 'Confirm the change', youDo: 'Click **Confirm** (or **Cancel** to leave it).', youSee: 'The row updates and a note offers **↶ Undo**.', target: 'c-ok', needs: 'the change box open', test: 'Only new calls move; Undo puts the old main back.' },
    { area: 3, title: 'When a main stops answering', youDo: 'A yellow bar appears at the top when a main model stops answering. Click **See which**.', youSee: 'The job map marks the jobs whose main is down, and which backup is serving now.', target: 'al-see', needs: 'a main model not answering (SIT: pretend a main model is down)', test: 'Your phone gets an alert at 15 minutes.' },
    { area: 0, title: 'Back to the Wall', youDo: 'Click **▦ Wall**.', youSee: 'The Wall again.', target: 'v-wall', act: 'click', test: 'The model you opened is still the big tile.' },
    { area: 4, title: 'Steps to go live', youDo: 'Click the **CANDIDATE · TRIAL LANE** box itself (not a name in it).', youSee: 'For the first candidate: its steps to go live (downloaded, exams run, your OK as backup, then main only if it wins). If it is not downloaded, a box asks before anything downloads.', target: 'kolibri', act: 'click', test: 'Nothing downloads on its own; each step needs the one before.' },
    { area: 4, title: 'YUGA is locked', youDo: 'Click the **🔒 YUGA** tile.', youSee: 'A note: locked by a guardrail, no buttons, never offered, never touched.', target: 'yuga', act: 'click', test: 'YUGA never appears in Try, Compare, exams, the trial lane or the job map.' },
  ],
  threads: [
    { from: 't-ornith', to: 'v-map', say: 'A tile\'s main and backup jobs are its column on the job map.' },
    { from: 't-inkling', to: 'trial', say: 'Each thinking level is its own tile, scored on its own; models still on trial wait in the trial lane.' },
    { from: 'tp-ok', to: 'toast-act', say: 'Every promotion comes with an Undo.' },
    { from: 'cell', to: 'c-ok', say: 'Changing who serves a job always asks you to confirm.' },
    { from: 'al-see', to: 'v-map', say: 'When a main goes down, the map shows which backup took over.' },
  ],
};
