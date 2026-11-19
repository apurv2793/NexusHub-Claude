import type { Guide } from '../types';

// Copied from docs/superpowers/specs/mockups/models-guide.html (owner: good draft, 19 Nov).
export const modelsGuide: Guide = {
  page: 'models',
  areas: ['Wall', 'Model detail', 'Use-case map', 'Alerts', 'Candidates', 'Locked'],
  steps: [
    { area: 0, title: 'Open Models', youDo: 'Click **◈** in the side rail.', youSee: 'The Wall: cloud tools on top, your local models in the middle, candidates, utility, retired and 🔒 YUGA at the bottom.', target: 'r-models', test: 'Wall opens; every live model shows where it runs.' },
    { area: 0, title: 'Open a model', youDo: 'Click the **Ornith 1.5** tile.', youSee: 'It grows: what it serves (main and backup), exam scores, speed and its buttons.', target: 't-ornith', test: 'Main / backup lists match the use-case map.' },
    { area: 1, title: 'Check a score', youDo: 'Click **(source)** next to Exam scores.', youSee: 'A note on which exam, when, on which machine and who scored it. Not measured yet = "—".', target: 'src', test: 'No number appears without a source; unmeasured shows "—".' },
    { area: 1, title: 'Try in a chat', youDo: 'Click **💬 Try in a chat**.', youSee: 'A side chat opens, fixed to Ornith. Each answer says which model and machine answered.', target: 'a-chat', test: 'Answers come from Ornith (shown under each reply); nothing lands in a project.' },
    { area: 1, title: 'Run exams', youDo: 'Click **▶ Run exams**.', youSee: 'A panel lists the use cases Ornith serves, main ones ticked.', target: 'a-exam', test: 'The list matches what the model serves.' },
    { area: 1, title: 'Start exams', youDo: 'Click **▶ Start exams**.', youSee: 'Exams run one by one on 419c. Results appear with their source; "—" until each finishes.', target: 'ex-start', test: 'Refuses to start in quiet hours or if 419c would drop below 24 GB free.' },
    { area: 1, title: 'Compare', youDo: 'Click **⇄ Compare**.', youSee: 'Two models side by side: where, jobs, scores, speed, memory.', target: 'a-cmp', test: 'Every cell is measured or "—"; the ▾ list never offers YUGA.' },
    { area: 2, title: 'Open the map', youDo: 'Click **⊞ Use-case map** at the top.', youSee: 'Every job (use case) and which model is its main and backup.', target: 'v-map', test: 'Matches the live registry.' },
    { area: 2, title: 'Change who serves', youDo: 'Click the **Qwen3.8** cell on the manifold.quant_reasoning row.', youSee: 'A Confirm box shows main and backup, now and after.', target: 'cell', test: 'Nothing changes before you confirm.' },
    { area: 2, title: 'Confirm', youDo: 'Click **Confirm**.', youSee: 'The row updates and a note offers ↶ Undo. The change log keeps it.', target: 'c-ok', test: 'New calls go to Qwen3.8; ↶ Undo puts it back.' },
    { area: 3, title: 'Backup takeover', youDo: 'A yellow bar appears when a main model stops answering. Click **See which**.', youSee: 'The map marks the jobs whose main is down and which backup is serving now.', target: 'al-see', test: 'The bar appears within a minute of an outage, and the phone alert at 15 min.' },
    { area: 3, title: 'Back to the Wall', youDo: 'Click **▦ Wall**.', youSee: 'The Wall again.', target: 'v-wall', test: 'The affected jobs are marked and the yellow bar stays until the model is back.' },
    { area: 4, title: 'Download a candidate', youDo: 'Click the **Kolibri-1 78B** candidate tile.', youSee: 'A box asks before anything downloads: size, where it goes, and the memory check.', target: 'kolibri', test: 'Nothing downloads without this box.' },
    { area: 4, title: 'Give your OK', youDo: 'Click **Yes, download**.', youSee: 'It downloads to 419c; the tile then shows its steps to go live.', target: 'dl-ok', test: 'Cancel leaves nothing behind.' },
    { area: 4, title: 'Promote with gates', youDo: 'After its exams, click **Promote as backup…**.', youSee: 'A Confirm box to pick the jobs it backs up. It becomes main only if it beats the main, with your OK again.', target: 'g-ok', test: 'The button stays off until the exams have run.' },
    { area: 1, title: 'Retire a model', youDo: 'Open **Gemma 4** and click **Retire…**.', youSee: 'A Confirm box says which jobs lose a backup and what takes over.', target: 'a-retire', test: 'Retire refuses when a job would be left with no model at all.' },
    { area: 1, title: 'Cancel is safe', youDo: 'Click **Cancel**.', youSee: 'Nothing changes.', target: 'r-cancel', test: 'After Cancel, Gemma still serves the same jobs.' },
    { area: 5, title: 'YUGA is locked', youDo: 'Click the **🔒 YUGA** tile.', youSee: 'A locked note: guardrail, no buttons. YUGA never appears in Try, Compare, exams or the map.', target: 'yuga', test: 'No way anywhere on this page to touch the YUGA models.' },
  ],
};
