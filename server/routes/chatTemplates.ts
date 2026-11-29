import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from '../http.ts';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';
import { toTrash } from '../trash.ts';
import { cleanTemplate, type ChatTemplate } from '../../shared/chatTemplates.ts';

// New chat's saved templates (28 Nov): one plain JSON file the owner can open. Saving a name that exists replaces it;
// the old one and every deleted one go to the Trash first (nothing is erased).
const FILE = () => process.env.NEXUSHUB_CHAT_TEMPLATES_FILE || path.join(ROOT_DIR, 'data', 'chat-templates.json');
const read = (): ChatTemplate[] => { try { const t = JSON.parse(fs.readFileSync(FILE(), 'utf8')).templates; return Array.isArray(t) ? t : []; } catch { return []; } };
const write = (templates: ChatTemplate[]) => writeJsonAtomic(FILE(), { schema: 1, updatedAt: new Date().toISOString(), templates });

export function registerChatTemplateRoutes(app: Express) {
  const T = '/api/v1/workspace/templates';
  app.get(T, (_req: Request, res: Response) => { res.json({ templates: read() }); });
  app.post(T, (req: Request, res: Response) => {
    const c = cleanTemplate(req.body);
    if (typeof c === 'string') return void res.status(400).json({ error: c });
    const all = read(), old = all.find((t) => t.name.toLowerCase() === c.name.toLowerCase());
    try { if (old) toTrash('chat-template', old.id, old); } catch (e) { return void res.status(500).json({ error: `The old template could not be copied to the Trash, so nothing changed: ${e instanceof Error ? e.message : e}` }); }
    const template: ChatTemplate = { id: crypto.randomUUID(), name: c.name, savedAt: new Date().toISOString(), setup: c.setup };
    const templates = [...all.filter((t) => t !== old), template];
    write(templates);
    res.json({ template, templates });
  });
  app.delete(`${T}/:id`, (req: Request, res: Response) => {
    const all = read(), t = all.find((x) => x.id === req.params.id);
    if (!t) return void res.status(404).json({ error: 'No template with that id.' });
    try { toTrash('chat-template', t.id, t); } catch (e) { return void res.status(500).json({ error: `Could not copy it to the Trash, so it was kept: ${e instanceof Error ? e.message : e}` }); }
    const templates = all.filter((x) => x !== t);
    write(templates);
    res.json({ templates });
  });
}
