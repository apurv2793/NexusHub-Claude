import type { Express, Request, Response } from '../http.ts';
import { randomUUID } from 'node:crypto';
import { addToInbox, InboxError, read, saveToolbelt } from './toolbelt.ts';
import { needs, runScout, scoutRunning } from '../services/scout.ts';
import { nextRun, WISH_LEN, WISH_MAX } from '../../shared/scout.ts';

// Toolbelt scouts step 1 (design 2 Dec 2026, §2, §3, §6): the wishlist, the run (weekly, or ▶ Run now) and the finds
// kept aside. A find kept aside goes to the Inbox only on the owner's press.
export function registerScoutRoutes(app: Express) {
  const S = '/api/v1/toolbelt/scout';
  const fail = (res: Response, e: unknown) => res.status(e instanceof InboxError ? e.status : 400).json({ error: e instanceof Error ? e.message : String(e) });
  app.get(S, (_req: Request, res: Response) => {
    const s = read(), sc = s.scout ?? { lastRunAt: null, seen: [], runs: [], aside: [] };
    res.json({ wishlist: s.wishlist ?? [], needs: needs().filter((n) => n.kind !== 'wish').map(({ kind, label }) => ({ kind, label })), lastRunAt: sc.lastRunAt, nextRunAt: nextRun(new Date()).toISOString(), running: scoutRunning(), runs: sc.runs.slice(-5).reverse(), aside: sc.aside });
  });
  app.post(`${S}/run`, (_req: Request, res: Response) => {
    if (scoutRunning()) return void res.status(409).json({ error: 'The scout is already running.' });
    void runScout().catch(() => undefined);
    res.status(202).json({ started: true });
  });
  app.post(`${S}/wish`, (req: Request, res: Response) => {
    const t = typeof req.body?.text === 'string' ? req.body.text.replace(/\s+/g, ' ').trim() : '', s = read(), list = s.wishlist ?? [];
    if (!t || t.length > WISH_LEN) return void res.status(400).json({ error: `A wish is 1 to ${WISH_LEN} characters.` });
    if (list.length >= WISH_MAX) return void res.status(400).json({ error: `At most ${WISH_MAX} wishes: remove one first.` });
    if (list.some((w) => w.text.toLowerCase() === t.toLowerCase())) return void res.status(409).json({ error: 'That wish is already on your list.' });
    s.wishlist = [...list, { id: `wish-${randomUUID().slice(0, 8)}`, text: t, addedAt: new Date().toISOString() }];
    saveToolbelt(s, `Wish added: ${t}`);
    res.status(201).json({ wishlist: s.wishlist });
  });
  app.delete(`${S}/wish/:id`, (req: Request, res: Response) => {
    const s = read(), w = (s.wishlist ?? []).find((x) => x.id === req.params.id);
    if (!w) return void res.status(404).json({ error: 'No such wish.' });
    s.wishlist = (s.wishlist ?? []).filter((x) => x.id !== w.id);
    saveToolbelt(s, `Wish removed: ${w.text}`);
    res.json({ wishlist: s.wishlist });
  });
  // ＋ To Inbox on a find kept aside: through the same "Read it" checklist as anything else.
  app.post(`${S}/aside/inbox`, async (req: Request, res: Response) => {
    const s = read(), a = (s.scout?.aside ?? []).find((x) => x.key === req.body?.key);
    if (!a) return void res.status(404).json({ error: 'That find is no longer kept aside.' });
    try {
      const addon = await addToInbox(a.from, { by: 'scout', week: a.week, why: a.why, need: needs().find((n) => n.id === a.need)?.label ?? null, score: a.score });
      const t = read();
      if (t.scout) t.scout.aside = t.scout.aside.filter((x) => x.key !== a.key);
      saveToolbelt(t, `Moved to the Inbox from the scout's finds: ${a.name}`);
      res.json({ addon });
    } catch (e) { fail(res, e); }
  });
}
