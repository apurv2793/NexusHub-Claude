import type { Express, Request, Response } from '../http.ts';
import { readDefaults } from '../services/defaults.ts';
import { allLessons } from '../services/memory.ts';
import { archiveChat, lastAsked, markAsked, openArchive, readIndex } from '../services/archive.ts';
import { returnChat, takeChat, workspaceChats, workspaceProjects } from './workspace.ts';
import { archiveSkip, offerDue, SKIP_WORDS } from '../../shared/archive.ts';

// Phase 7b (PJ-4): the weekly offer, Confirm → pack, the archive list, and Open (unpack).
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const lessonChats = () => new Set(allLessons().map((l) => l.src.split('/')[0]));

export function offer() {
  const days = readDefaults().archiveAfterDays, lc = lessonChats(), projects = workspaceProjects();
  const skipped = { star: 0, lesson: 0, busy: 0 }, ready: Array<{ chatId: string; title: string; project: string; updatedAt: string }> = [];
  for (const c of workspaceChats()) {
    const why = archiveSkip(c, lc, days);
    if (why === null) ready.push({ chatId: c.id, title: c.title, project: projects.find((p) => p.id === c.projectId)?.name ?? 'No project', updatedAt: c.updatedAt });
    else if (why !== 'new') skipped[why]++;
  }
  return { days, ready, skipped, lastAskedAt: lastAsked() };
}

export function registerArchiveRoutes(app: Express) {
  app.get('/api/v1/archive', (_req: Request, res: Response) => {
    const items = readIndex();
    res.json({ items, bytesBefore: items.reduce((t, x) => t + x.bytesBefore, 0), bytesAfter: items.reduce((t, x) => t + x.bytesAfter, 0) });
  });
  app.get('/api/v1/archive/offer', (_req: Request, res: Response) => { const o = offer(); res.json({ ...o, due: o.ready.length > 0 && offerDue(o.lastAskedAt) }); });
  app.post('/api/v1/archive/offer/later', (_req: Request, res: Response) => { markAsked(); res.json({ ok: true }); });

  // Confirm: only runs that are on the offer right now are packed; a ★ run, a run behind a lesson or a busy one never is.
  app.post('/api/v1/archive', (req: Request, res: Response) => {
    const ids = Array.isArray(req.body?.chatIds) ? (req.body.chatIds as unknown[]).map(String).slice(0, 500) : [];
    if (!ids.length) return void res.status(400).json({ error: 'Pick at least one run to archive.' });
    const days = readDefaults().archiveAfterDays, lc = lessonChats(), chats = workspaceChats();
    const archived: Array<{ chatId: string; bytesBefore: number; bytesAfter: number }> = [], refused: Array<{ chatId: string; error: string }> = [];
    for (const id of ids) {
      const c = chats.find((x) => x.id === id), why = c ? archiveSkip(c, lc, days) : null;
      if (!c) { refused.push({ chatId: id, error: 'No such chat.' }); continue; }
      if (why) { refused.push({ chatId: id, error: why === 'new' ? `used in the last ${days} days` : `kept out: ${SKIP_WORDS[why]}` }); continue; }
      try {
        const d = takeChat(id, (chat, p) => archiveChat(chat, p));
        if (!d) { refused.push({ chatId: id, error: 'No such chat.' }); continue; }
        d.finish(); // the run folder goes only once the archive read back identical and the chat left the live index
        archived.push({ chatId: id, bytesBefore: d.item.bytesBefore, bytesAfter: d.item.bytesAfter });
      } catch (e) { refused.push({ chatId: id, error: msg(e) }); }
    }
    markAsked();
    res.json({ archived, refused });
  });

  // Open: unpack into the run folder, put the chat back, move the archive file to the Trash.
  app.post('/api/v1/archive/:chatId/open', (req: Request, res: Response) => {
    try {
      const o = openArchive(req.params.chatId);
      if (!o) return void res.status(404).json({ error: 'No such archived run.' });
      returnChat(o.chat as Parameters<typeof returnChat>[0]);
      o.done();
      res.json({ chatId: req.params.chatId });
    } catch (e) { res.status((e as { status?: number }).status ?? 500).json({ error: msg(e) }); }
  });
}
