import type { Express, Request, Response } from '../http.ts';
import { state } from '../state.ts';
import { assertModelAllowed, isCloudProvider, isYugaModel } from '../modelRegistry.ts';
import { localComplete } from '../services/brain.ts';
import { cancel, enqueue, whyWait } from '../services/machineQueue.ts';

const WAIT_MS = () => Number(process.env.NEXUSHUB_TRY_WAIT_MS) || 5 * 60_000;
let tries = 0;

// Models › 💬 Try in a chat (Studio v2 spec, Models features, owner 19 Nov): one question to one local model.
// Local providers only (never cloud), and role-locked models (YUGA) are refused before any call. The question takes its
// turn in the machine's line like a chat turn: refused at once in quiet hours, a reserved window, or when loading the
// model would break the 24 GB memory floor (the line checks again before it runs).
export function registerModelsTryRoutes(app: Express) {
  app.post('/api/v1/models/try', async (req: Request, res: Response) => {
    const { provider: pid, model, message } = (req.body ?? {}) as { provider?: unknown; model?: unknown; message?: unknown };
    if (typeof pid !== 'string' || typeof model !== 'string' || !model) return void res.status(400).json({ error: 'Send { provider, model, message }.' });
    if (typeof message !== 'string' || !message.trim() || message.length > 4000) return void res.status(400).json({ error: 'The message must be 1–4000 characters.' });
    const provider = state.providers.find((p) => p.id === pid);
    if (!provider) return void res.status(404).json({ error: 'No such provider.' });
    if (isCloudProvider(provider)) return void res.status(400).json({ error: 'Try in a chat is for local models only.' });
    if (isYugaModel(model)) return void res.status(400).json({ error: 'YUGA models are never touched.' });
    try {
      assertModelAllowed(model, 'local.chat');
    } catch (e) {
      return void res.status(400).json({ error: e instanceof Error ? e.message : String(e) });
    }
    const wait = await whyWait(provider, model);
    if (wait) return void res.status(409).json({ error: `Not sent: ${wait.reason}.` });
    const meta: { loadMs?: number; tokens?: number } = {};
    let answer = '', err = '', ms = 0;
    const n = ++tries;
    const job = enqueue({ chatId: 'models-try', n, i: -1, label: `Try ${model}`, provider, model, run: async () => {
      const t0 = Date.now();
      try { answer = await localComplete(provider, model, '', message, { timeoutMs: 120_000, maxTokens: 800, meta }); } catch (e) { err = e instanceof Error ? e.message : String(e); }
      ms = Date.now() - t0;
    } });
    const ran = await Promise.race([job.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), WAIT_MS()).unref())]);
    if (!ran && cancel('models-try', n, -1)) return void res.status(503).json({ error: `Not sent: ${provider.name} is busy with other turns. Try again later.` });
    if (!ran) await job; // it started just now: let it finish
    if (err || !answer) return void res.status(502).json({ error: `${provider.name} did not answer: ${err || 'empty answer'}` });
    res.json({ answer, model, provider: provider.id, machine: provider.name, ms, tokens: meta.tokens ?? null });
  });
}
