import type { Guide } from './types.ts';

// Phase 12 (FG-2, 27 Nov): rewritten from the Recipe studio as it is now (web/src/studio2/pages/Recipes.tsx): recipes
// drive chats (stages, branches, loops with a max), the prompt editor with {blanks}, the two run buttons and the track
// record. Each target is a data-guide on that page; the journey test walks the steps in order.
export const recipesGuide: Guide = {
  page: 'recipes',
  label: 'Recipe studio',
  path: '/recipes',
  areas: ['Recipe list', 'Stages', 'Prompts', 'Canvas', 'Check, test & publish', 'Runs & track record'],
  steps: [
    { area: 0, title: 'Open Recipe studio', youDo: 'Click **Recipes** in the side rail.', youSee: 'Your recipes on the left. The first one opens in ▤ Stages, with its version at the bottom.', target: 'r-recipes', act: 'click', test: 'The page opens on a recipe; the bottom bar shows its version.' },
    { area: 0, title: 'Read the recipe list', youDo: 'Look at the small line under each recipe name.', youSee: 'Its version (for example "v1 · published" or "v1.2 draft"). "⚠ needs re-check" means a model it uses changed.', target: 'badge', needs: 'at least one recipe', test: 'Each recipe shows a version or the re-check warning.' },
    { area: 1, title: 'Grow a stage', youDo: 'Click the first stage card.', youSee: 'It grows into an editor: name, AI, role, what it gets, what it hands on, tools, prompt and time limit.', target: 'stage-1', act: 'click', needs: 'a recipe with stages', test: 'Only one stage is grown at a time; ▴ Close shrinks it.' },
    { area: 2, title: 'Write the stage prompt', youDo: 'Type in the **Prompt** box. Click a chip such as **{question}** or **{previous}** to drop in a blank.', youSee: 'The blank goes where your cursor is. NexusHub fills it in when the stage runs.', target: 'stage-prompt', needs: 'a stage that talks to an AI', test: 'A blank NexusHub does not know shows a red ✗ line.' },
    { area: 2, title: 'Let a local model draft it', youDo: 'Click **✦ Draft it for me**.', youSee: 'A local model writes a prompt for this stage. A note says which model drafted it. ↶ undoes it.', target: 'draft-prompt', needs: 'a stage that talks to an AI', test: 'The draft comes from a local model, never a paid one.' },
    { area: 1, title: 'Fill in Chat view', youDo: 'Click the **✱ Chat view** line under the stages.', youSee: 'A side panel with 4 boxes: one turn is, default view, result, terminal. **Use suggestions** fills them.', target: 'chatview', act: 'click', test: 'Publish stays locked until all 4 boxes are filled.' },
    { area: 3, title: 'Open the canvas', youDo: 'Click **◇ Canvas** at the top.', youSee: 'The same recipe as blocks and arrows, with a palette on the left.', target: 'm-canvas', act: 'click', test: 'Stages and Canvas always show the same recipe.' },
    { area: 3, title: 'Add a block', youDo: 'Click or drag **✦ AI step** from the palette. **⇉ Side by side** adds two AI steps and a **⊕ Merge** in one go.', youSee: 'The new block joins after the selected one, linked by an arrow you then name.', target: 'pal-ai', test: 'A new block gets a red dot until its AI and tools are set.' },
    { area: 3, title: 'Open an arrow', youDo: 'Click the words on an arrow between two blocks.', youSee: 'A box: "What does this arrow mean?" Pick hands on, challenges, agrees in part or merges.', target: 'arrow-1', act: 'click', needs: 'a recipe with at least one arrow', test: 'An arrow with no meaning shows in red.' },
    { area: 3, title: 'Branch on a score', youDo: 'In **Goes this way when**, pick **score ≥** or **score <** and type a number.', youSee: 'The arrow is only taken when the earlier stage\'s score passes. That stage is asked to end with "Score: N".', target: 'arrow-when', needs: 'an arrow with a meaning', test: '"always" means the arrow is always taken.' },
    { area: 3, title: 'Loop back with a limit', youDo: 'Click **↺ Loop back**, then check **Max rounds**.', youSee: 'A pink send-back arrow labelled "max 2 rounds". After the last round the run goes on anyway.', target: 'pop', needs: 'an arrow with no loop yet', test: 'A loop without max rounds cannot be saved, so a run can never loop forever.' },
    { area: 3, title: 'Preview the path', youDo: 'Click **▶ Preview path** in the canvas toolbar.', youSee: 'Numbers on the blocks show the order a run takes. Blocks with the same number run at the same time.', target: 'tb-prev', test: 'No AI is called and no usage is spent.' },
    { area: 4, title: 'Open ✓ Check', youDo: 'Click **✓ Check** at the top right.', youSee: 'A checklist: ✓ fine, ✗ must be fixed, ⚠ for you to know. **fix ▸** jumps to the spot.', target: 'check', act: 'click', test: 'The list updates by itself as you edit.' },
    { area: 4, title: 'Open the test view', youDo: 'Click **▶ Test run** at the top.', youSee: 'Each stage in order, a box to try the recipe in a real chat, and the rating buttons.', target: 'test', act: 'click', test: 'The view switches; nothing is started by the click.' },
    { area: 4, title: 'Test it in a real chat', youDo: 'Click **▶ Test-run in a new chat**.', youSee: 'New chat opens with this saved draft. Its turns, loops and your own stages run for real.', target: 'rc-test-chat', needs: 'a saved recipe', test: 'With unsaved changes it says "Save the draft first" instead.' },
    { area: 4, title: 'Rate the test', youDo: 'Back here, click **★ Good: keep**, or type a note and click **↩ Send back with a note**.', youSee: '★ unlocks Publish for this draft. Send back takes you to Stages to change it.', target: 'rate', test: 'The rating is kept with the saved version.' },
    { area: 4, title: 'Publish', youDo: 'Click **Publish**, read the summary, then **Confirm publish**.', youSee: 'Name, version, where it shows, which products. Three checks: saved, nothing to fix, test rated ★.', target: 'pub', test: 'Confirm publish shows 🔒 until all three checks are ✓. Old runs keep their version.' },
    { area: 5, title: 'Run a published recipe', youDo: 'Click **▶ Run with checks**, or **⚡ Run now** to type only the question and click **Go ▸**.', youSee: 'Run with checks opens New chat with the recipe\'s seats to look over. Run now starts the chat straight away.', target: 'rc-run-checks', needs: 'a published recipe', test: 'Both buttons show only on a recipe with a published version.' },
    { area: 5, title: 'Open the track record', youDo: 'Click **📈 Track record** at the top (also in the **⋯** menu).', youSee: 'Every chat that ran this recipe: runs, your rating, AI score, tokens and time per run, flags.', target: 'm-track', act: 'click', test: 'Test runs are marked 🧪; each run shows the version it ran.' },
    { area: 5, title: 'Compare versions', youDo: 'Click a version chip, or **⇄ Compare versions** and pick two chips.', youSee: 'The two versions side by side; the better number is lit green. **▸ Runs** lists the chats; click one to open it.', target: 'track', test: 'With no runs yet, it says how to start one.' },
    { area: 0, title: 'Make a new recipe', youDo: 'Click **＋ New** next to the RECIPES title.', youSee: '"How do you want to build it? Pick one." **✦ Describe it**, **▤ Build stages** or **◇ Draw on canvas**.', target: 'new', act: 'click', test: 'With unsaved changes it warns first; a second click drops them.' },
    { area: 1, title: 'Pick a way to build', youDo: 'Click **✦ Describe it**, type what you want, then **✦ Draft recipe with Claude ▸**.', youSee: 'A new draft recipe opens in ▤ Stages. Today the draft is built by fixed rules; Claude writing it is not built yet.', target: 'st-describe', test: 'All three ways make the same kind of recipe; the chips on top switch views later.' },
  ],
  threads: [
    { from: 'stage-prompt', to: 'prompt-preview', say: 'What you write here, with its blanks filled in, is what the model sees below.' },
    { from: 'm-stages', to: 'm-canvas', say: 'Stages and Canvas are one recipe: a change in one shows in the other.' },
    { from: 'check', to: 'pub', say: 'Publish stays locked until Check has nothing to fix.' },
    { from: 'rate', to: 'pub', say: 'A ★ on the test run is the last key that unlocks Publish.' },
    { from: 'rc-test-chat', to: 'm-track', say: 'Every run, test runs too, lands in the track record with its version.' },
  ],
};
