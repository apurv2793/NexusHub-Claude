// Phase 12 (FG-2, owner 26 Nov): guides are data. The same steps feed "? Guide (list)", the "✦ Show me" ghost
// walkthrough, the ⌘/ helper's sources and the journey test (tests/guides.test.ts offline; Settings › Guides ›
// "Check every guide" on the real page). `target` is a data-guide value on the page.
export interface GuideStep {
  area: number;
  title: string;
  youDo: string;
  youSee: string;
  target: string;
  /** What passing looks like (the POC check the owner marks). */
  test: string;
  /** The page address this step happens on, when it is not the guide's own (e.g. '/chats/new'). */
  path?: string;
  /** Journey test: 'click' presses the target after finding it (opens/closes/navigates only, never a run, send,
   *  delete or save); 'look' (default) only finds it. The ghost never clicks either way. */
  act?: 'click' | 'look';
  /** Plain words for what the page must hold for this step to show (e.g. 'a chat with a waiting turn'). A step
   *  with `needs` whose target is missing is reported "needs …", not failed. */
  needs?: string;
}
/** A Synapse thread: links two related parts of a page with a one-line narration. */
export interface Thread { from: string; to: string; say: string }
export interface Guide { page: string; label: string; path: string; areas: string[]; steps: GuideStep[]; threads: Thread[] }
