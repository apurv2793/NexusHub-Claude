import type { Guide } from '../types';

// Draft (19 Nov), on the real controls of the Workspace: New chat, an answered chat, Move, the project home, New project.
export const workspaceGuide: Guide = {
  page: 'workspace',
  areas: ['Side rail', 'New chat', 'A chat', 'Moving', 'Project home', 'New project'],
  steps: [
    { area: 0, title: 'Open the Workspace', youDo: 'Click **✦** in the side rail.', youSee: 'The tree on the left (✎ Chats, ▦ Projects, ◆ Products) and the New chat launcher.', target: 'r-workspace', test: 'Chats show the last 5 with "See more"; Products never list YUGA.' },
    { area: 1, title: 'Add a second AI', youDo: 'Click another **⌂ local model** block in the bottom row.', youSee: 'It fills with its colour and shows its role (A or B). Greyed blocks say why they cannot run.', target: 'lc-ai', test: 'Kimi says "off · switch on per chat"; YUGA models never appear.' },
    { area: 1, title: 'Add a CLI AI', youDo: 'Click the **Claude** block at the top.', youSee: 'It fills orange. Below the blocks: "Models: Claude [opus ▾]" and "CLI prompts: ✎ I review each one first · ⚡ Send automatically".', target: 'lc-claude', test: 'The model menu lists what Claude\'s own CLI offers (opus, sonnet, haiku); Gemini and Kimi list what their CLIs report; Qwen lists the Token Plan models.' },
    { area: 1, title: 'Review before sending', youDo: 'Look at **CLI prompts** and leave **✎ I review each one first** on.', youSee: 'In the chat each CLI turn stops at its prompt: ✎ Edit, then ▶ Send. ⚡ Send automatically asks for a Ready check first.', target: 'lc-review', test: 'Nothing goes to a CLI until you press ▶ Send (or pass the Ready check).' },
    { area: 1, title: 'Take Claude out again', youDo: 'Click the **Claude** block again.', youSee: 'It goes back to dark; two local models stay picked.', target: 'lc-claude', test: 'The model menu disappears with it.' },
    { area: 1, title: 'Change the run type', youDo: 'Click the **white block** in the middle.', youSee: 'The run types; the ones that do not fit the number of AIs are greyed with the reason.', target: 'lc-type', test: 'Duel needs exactly 2, Ask all 3–5.' },
    { area: 1, title: 'Duel', youDo: 'Click **⇆ Duel**.', youSee: 'The white block says Duel; the "You\'ll run" line below shows who answers and whether the machine is answering.', target: 'tm-duel', test: 'The "You\'ll run" line shows measured machine state and "—" for tokens.' },
    { area: 1, title: 'Skip to ask', youDo: 'Click **Skip to ask**.', youSee: 'Step 3 grows in the step rail (steps 1 and 2 shrink to a one-line summary): the question box. The chat will be standalone (no project).', target: 'lc-skip', test: '"Skip to ask" works from any step.' },
    { area: 1, title: 'Start', youDo: 'Type a question, then click **Start duel ➜**.', youSee: 'The chat opens as two Lanes, first under ✎ Chats; each local model answers into its lane.', target: 'lc-start', test: 'The answer says which machine answered and how long it took (measured).' },
    { area: 2, title: 'Keep an answer', youDo: 'Click **☆ Keep** under the first answer.', youSee: 'It turns ★ kept; the run strip on the right counts it.', target: 'ch-keep', test: 'After a reload the answer is still ★ kept.' },
    { area: 2, title: 'Rename', youDo: 'Click **✎ Rename** at the top.', youSee: 'The title becomes a box; Enter saves it and the side rail updates.', target: 'ch-rename', test: 'The new title shows in the side rail.' },
    { area: 3, title: 'Move to…', youDo: 'Click **↗ Move to…**.', youSee: 'One dialog: New project, Existing project or Product, with "what you\'ll get". A pink "will land here" line appears in the side rail.', target: 'ch-move', test: 'Product moves stay off until you tick that the rules apply.' },
    { area: 3, title: 'Make it a project', youDo: 'Click **Create project and move**.', youSee: 'A green "Moved" note with ↶ Undo (10 min). The chat is task 1 of the new project, tagged "moved" in the side rail.', target: 'mv-go', test: 'Nothing is deleted; Undo puts the chat back under ✎ Chats.' },
    { area: 4, title: 'Open the project', youDo: 'Click the new project (tagged **moved**) in the side rail.', youSee: 'Its home: five blocks (Progress, Threads, History, Workspace, Toolbelt & rules). Threads is open.', target: 'tr-fresh', test: 'The moved chat is listed as a thread.' },
    { area: 4, title: 'History', youDo: 'Click the **History** block.', youSee: 'It grows: every run and ★ kept answer, newest first, each linked back to its thread.', target: 'pj-b2', test: 'The project\'s creation and the moved-in chat are both listed.' },
    { area: 4, title: 'Back to threads', youDo: 'Click the **Threads** block.', youSee: 'It grows again: each thread with its state, and ＋ New thread.', target: 'pj-b1', test: 'A thread waiting for your paste shows ⧗.' },
    { area: 4, title: 'New thread', youDo: 'Click **＋ New thread**.', youSee: 'The New chat launcher, filled in from the project (team, run type, brief).', target: 'pj-newthread', test: 'Starting it adds a thread to this project, not to ✎ Chats.' },
    { area: 5, title: 'New project', youDo: 'Click **+ New project** at the top of the side rail.', youSee: 'The setup board: 1 Brief → 2 Team → 3 Toolbelt → 4 Space & rules → 5 Start. The current block grows.', target: 'ws-newproj', test: 'Create stays refused until name, goal and folder are filled.' },
  ],
};
