import type { Express, Request, Response } from '../http.ts';
import { state } from '../state.ts';
import { assertModelAllowed, isCloudProvider } from '../modelRegistry.ts';
import { localComplete } from '../services/brain.ts';

// Models › 💬 Try in a chat (Studio v2 spec, Models features, owner 19 Nov): one question to one local model.
// Local providers only (never cloud), and role-locked models (YUGA) are refused before any call.
export function registerModelsTryRoutes(app: Express) {
  app.post('/api/v1/models/try', async (req: Request, res: Response) => {
    const { provider: pid, model, message } = (req.body ?? {}) as { provider?: unknown; model?: unknown; message?: unknown };
    if (typeof pid !== 'string' || typeof model !== 'string' || !model) return void res.status(400).json({ error: 'Send { provider, model, message }.' });
    if (typeof message !== 'string' || !message.trim() || message.length > 4000) return void res.status(400).json({ error: 'The message must be 1–4000 characters.' });
    const provider = state.providers.find((p) => p.id === pid);
    if (!provider) return void res.status(404).json({ error: 'No such provider.' });
    if (isCloudProvider(provider)) return void res.status(400).json({ error: 'Try in a chat is for local models only.' });
    try {
      assertModelAllowed(model, 'local.chat');
    } catch (e) {
      return void res.status(400).json({ error: e instanceof Error ? e.message : String(e) });
    }
    const t0 = Date.now();
    const meta: { loadMs?: number; tokens?: number } = {};
    try {
      const answer = await localComplete(provider, model, '', message, { timeoutMs: 120_000, maxTokens: 800, meta });
      res.json({ answer, model, provider: provider.id, machine: provider.name, ms: Date.now() - t0, tokens: meta.tokens ?? null });
    } catch (e) {
      res.status(502).json({ error: `${provider.name} did not answer: ${e instanceof Error ? e.message : String(e)}` });
    }
  });
}
