import type { Guide } from '../types';

// Copied from docs/superpowers/specs/mockups/recipe-studio-guide.html (owner: good draft, 19 Nov).
export const recipesGuide: Guide = {
  page: 'recipes',
  areas: ['Recipe list', 'Start', 'Stages', 'Check & test', 'Publish', 'Canvas'],
  steps: [
    { area: 0, title: 'Open Recipes', youDo: 'Click **⧉** in the side rail.', youSee: 'Your recipes on the left; the open one in the middle.', target: 'r-recipes', test: 'Recipes opens; each recipe shows its version.' },
    { area: 0, title: 'New recipe', youDo: 'Click **＋ New** next to the RECIPES title.', youSee: '"How do you want to build it? Pick one." Describe, Stages or Canvas.', target: 'new', test: '＋ New is always next to the title.' },
    { area: 1, title: 'Pick one way', youDo: 'Click **✦ Describe it**. (Stages or Canvas work too; this guide follows Describe.)', youSee: 'A box to say what you want in plain words.', target: 'st-describe', test: 'Only one way is picked; the chips on top can switch views later.' },
    { area: 1, title: 'Draft with Claude', youDo: 'Type what you want, then click **Draft recipe with Claude**.', youSee: 'Claude drafts the stages, AIs and tools, then opens them in ▤ Stages.', target: 'draft-go', test: 'The draft uses only live models and your subscriptions; never YUGA, never a paid API.' },
    { area: 2, title: 'Adjust a stage', youDo: 'Click a stage to grow it.', youSee: 'Its AI, role, what it gets, what it hands on, tools and time limit.', target: 'stage-3', test: 'Every field can be changed; changes stay in the draft.' },
    { area: 2, title: 'Chat view', youDo: 'Click **✱ Chat view** and fill its 4 fields.', youSee: 'How a run will look in chat. Claude suggests where the terminal goes.', target: 'chatview', test: 'Publish stays locked until Chat view is filled.' },
    { area: 2, title: 'Save draft', youDo: 'Click **Save draft**.', youSee: 'Saved as a draft version. Not in the New chat list yet.', target: 'save', test: 'A draft never shows in New chat → Recipe.' },
    { area: 3, title: 'Check', youDo: 'Click **✓ Check**.', youSee: 'A checklist: structure, guardrails, AIs, memory. ✗ must be fixed; ⚠ is for you to know.', target: 'check', test: 'Every ✗ has a "fix ▸"; guardrail lines are always there.' },
    { area: 3, title: 'Fix', youDo: 'Click **fix ▸** on a ✗ line.', youSee: 'It jumps to that spot. Fix it; Check runs again by itself.', target: 'fix', test: 'After the fix, that line turns ✓.' },
    { area: 3, title: 'Test run', youDo: 'Click **▶ Test run**.', youSee: 'It runs in a sandbox, stage by stage, on a sample question.', target: 'test', test: 'Sandbox: no product data, paper money only, nothing published.' },
    { area: 3, title: 'Paste step', youDo: 'At Stage 3, copy the prompt into the inline terminal, then paste the answer back.', youSee: 'The run waits for you, then carries on.', target: 'paste-terminal', test: 'The run pauses (doesn\'t fail) while waiting for a paste.' },
    { area: 3, title: 'Judge', youDo: 'At Decide, click **★ Good: keep**.', youSee: '★ unlocks Publish. "Send back" would return you to a stage with your note.', target: 'rate', test: 'Publish stays locked until a test run is rated ★.' },
    { area: 4, title: 'Publish', youDo: 'Click **Publish**.', youSee: 'A summary: name, version, where it shows, which products, old runs.', target: 'pub', test: 'The summary matches the recipe.' },
    { area: 4, title: 'Confirm', youDo: 'Click **Confirm publish**.', youSee: 'v1 shows in New chat → Recipe. Old runs keep their version.', target: 'publish-go', test: 'v1 appears in New chat → Recipe within a minute.' },
    { area: 4, title: 'Stays healthy', youDo: 'Nothing to do: NexusHub watches. When a model or tool a recipe uses changes, it flags it.', youSee: '"⚠ needs re-check" on that recipe. Run Check and Test again before its next use.', target: 'badge', test: 'Change a model in Models; the badge appears on recipes that use it.' },
    { area: 0, title: 'More on a recipe', youDo: 'Click **⋯** on a recipe.', youSee: 'Run history, Copy as a new recipe, Retire (to Trash).', target: 'rmore', test: 'Retire moves it to Trash; nothing is deleted.' },
    { area: 5, title: 'Open Canvas', youDo: 'Click **◇ Canvas** on top.', youSee: 'The same recipe as blocks and arrows.', target: 'm-canvas', test: 'Stages and Canvas always show the same recipe.' },
    { area: 5, title: 'Add a step', youDo: 'Drag **✦ AI step** from the palette onto the canvas.', youSee: 'A new block with a red dot: "pick an AI".', target: 'pal-ai', test: 'A new block can\'t be published until its red dot is cleared.' },
    { area: 5, title: 'Connect', youDo: 'Drag from a block\'s bottom dot to the next block, then say what the arrow means.', youSee: 'hands on · challenges · agrees in part · merges.', target: 'pop', test: 'Every arrow has a meaning.' },
    { area: 5, title: 'Loop with a limit', youDo: 'Drag a "yes" exit back up and set **max rounds**.', youSee: 'A pink send-back arrow labelled "max 2 rounds".', target: 'pop', test: 'A loop without max rounds can\'t be saved; after the last round it goes on anyway.' },
    { area: 5, title: 'Edit a block', youDo: 'Click a block.', youSee: 'The right panel: its AI, role, gets, hands on, tools, time limit.', target: 'n-c', test: 'Edits in the panel show at once on the block.' },
    { area: 5, title: 'Red dot fix', youDo: 'Click a red dot.', youSee: 'Why it is red (here: no tools set) and a one-click fix.', target: 'dot', test: 'Every red dot has a reason and a fix.' },
    { area: 5, title: 'Preview path', youDo: 'Click **▶ Preview path**.', youSee: 'Numbers show the order a run will take. No AI is called.', target: 'tb-prev', test: 'Preview never calls an AI (no usage spent).' },
    { area: 5, title: 'Ask Claude', youDo: 'Click **✦ Ask Claude** and say a change.', youSee: 'Claude\'s change shows highlighted; you Keep or Undo.', target: 'tb-ask', test: 'Undo puts the recipe back exactly as it was.' },
  ],
};
