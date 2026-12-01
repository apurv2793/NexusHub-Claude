import type { Express, Request, Response } from '../http.ts';
import { drafter, drafterOpts, localComplete, stripThinking } from '../services/brain.ts';
import { enqueue } from '../services/machineQueue.ts';
import { quietUntil } from './machines.ts';
import { GUIDE_LIST } from '../../shared/guides/index.ts';
import { findSteps, helperPrompt } from '../../shared/helper.ts';

// Phase 12 (helper F, owner 26 Nov): ⌘/ ask anything. The guide steps that match are the sources; a local model
// (the drafter job, never cloud, design §2 rule 9) words the answer from them only. It waits its turn on its machine
// like any other call. No match, quiet hours or no model: the sources still come back and nothing is invented.
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const WAIT_MS = 90_000;

export function registerHelperRoutes(app: Express) {
  app.post('/api/v1/helper/ask', async (req: Request, res: Response) => {
    const q = typeof req.body?.q === 'string' ? req.body.q.trim() : '', page = typeof req.body?.page === 'string' ? req.body.page : undefined;
    if (!q || q.length > 500) return void res.status(400).json({ error: 'Ask in 1 to 500 characters.' });
    const sources = findSteps(q, GUIDE_LIST, page);
    const out = (answer: string | null, note: string | null, model: string | null) => res.json({ answer, note, model, local: true, sources });
    if (!sources.length) return void out(null, "The guides don't cover this yet. Try other words, or ask Claude in a session.", null);
    let brain: ReturnType<typeof drafter>;
    try { brain = drafter(); } catch (e) { return void out(null, `No local model to answer with (${msg(e)}). The matching guide steps are below.`, null); }
    const label = `${brain.model} on ${brain.provider.name ?? brain.provider.id}`;
    if (quietUntil(brain.provider.id)) return void out(null, `${brain.provider.name ?? brain.provider.id} is in quiet hours. The matching guide steps are below.`, label);
    const { system, user } = helperPrompt(q, sources);
    let text = '', err = '';
    const job = enqueue({ chatId: 'helper', n: 0, i: -1, label: '⌘/ helper', provider: brain.provider, model: brain.model, run: async () => {
      try { text = stripThinking(await localComplete(brain.provider, brain.model, system, user, { timeoutMs: 60_000, ...drafterOpts(brain, 300) })); } catch (e) { err = msg(e); }
    } });
    const done = await Promise.race([job.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), WAIT_MS).unref())]);
    if (!done) return void out(null, 'The local model is busy with other turns. The matching guide steps are below.', label);
    if (err || !text) return void out(null, `The local model did not answer${err ? ` (${err})` : ''}. The matching guide steps are below.`, label);
    out(text.slice(0, 1500), null, label);
  });
}
