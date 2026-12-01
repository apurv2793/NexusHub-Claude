import express from 'express';
import type { Express, NextFunction, Request, Response } from '../http.ts';
import { FILE_MAX_BYTES, STARTING } from '../../shared/projectFiles.ts';
import { pausedWords, productOf } from '../../shared/products.ts';
import { recordDecision } from '../services/productHistory.ts';
import { isPaused } from '../services/productState.ts';
import { addFile, checkAttached, decideSummary, draftSummary, filesFor, FilesError, listDir, makeable, pickFolder, readText, rootOf, saveAnswer } from '../services/projectFiles.ts';
import { loopbackOnly } from './cli.ts';
import { setProjectFolder, workspaceChat, workspaceProjects } from './workspace.ts';

// Project extras step 1 (owner-approved design 30 Nov, §2, 3, 4, 8): the project's files, on this Mac only. There is no
// route that changes, moves or deletes a file.
export function registerProjectFileRoutes(app: Express) {
  const P = '/api/v1/workspace/projects/:id';
  type Proj = ReturnType<typeof workspaceProjects>[number];
  const files = (write: boolean, fn: (p: Proj, req: Request) => unknown) => async (req: Request, res: Response, next: NextFunction) => {
    if (!loopbackOnly(req, res)) return;
    try {
      const p = workspaceProjects().find((x) => x.id === req.params.id);
      if (!p) throw new FilesError('No such project.', 404);
      if (write && p.product && isPaused(p.product)) throw new FilesError(pausedWords(productOf(p.product)?.name ?? p.product), 409);
      res.json(await fn(p, req));
    } catch (e) {
      if (e instanceof FilesError) return void res.status(e.status).json({ error: e.message });
      next(e);
    }
  };
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  const history = (p: Proj, what: string) => recordDecision(productOf(p.product)?.id ?? null, `Project ${p.name}: ${what}`);

  // Is this a good folder for a project? `make` = NexusHub can make it (only its last part is missing).
  app.post('/api/v1/workspace/project-folder', (req: Request, res: Response) => {
    if (!loopbackOnly(req, res)) return;
    const f = pickFolder(req.body?.folder, req.body?.make === true);
    res.json(typeof f === 'string' ? { folder: null, problem: f, make: makeable(req.body?.folder) } : { folder: f.folder, problem: null, make: null });
  });
  app.put(`${P}/folder`, files(true, (p, req) => {
    const f = pickFolder(req.body?.folder, req.body?.make === true);
    if (typeof f === 'string') throw new FilesError(f);
    setProjectFolder(p.id, f.folder);
    return { folder: f.folder };
  }));
  app.get(`${P}/files`, files(false, (p, req) => {
    const r = rootOf(p);
    if (typeof r === 'string') return { folder: p.folder, problem: r, make: makeable(p.folder), rows: [], list: null };
    return { folder: r.root, problem: null, make: null, rows: listDir(p, text(req.query.dir)), list: filesFor(p) };
  }));
  app.get(`${P}/files/text`, files(false, async (p, req) => ({ text: await readText(p, text(req.query.path)) })));
  app.post(`${P}/files`, express.raw({ type: () => true, limit: FILE_MAX_BYTES + 1 }), files(true, (p, req) => {
    const name = addFile(p, req.query.name, Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0));
    history(p, `starting file added, ${name}`);
    return { name, path: `${STARTING}/${name}` };
  }));
  app.post(`${P}/files/summary`, files(true, async (p, req) => ({ summary: await draftSummary(p, text(req.body?.name)) })));
  app.put(`${P}/files/summary`, files(true, async (p, req) => {
    const act = req.body?.act;
    if (act !== 'keep' && act !== 'bin') throw new FilesError('Keep or bin.');
    return { summary: await decideSummary(p, text(req.body?.name), act, req.body?.text, req.body?.sha) };
  }));
  app.post(`${P}/files/check`, files(false, async (p, req) => ({ files: await checkAttached(p, req.body?.files) })));
  // An answer of one of the project's chats, as a new file in `answers/`.
  app.post(`${P}/files/answer`, files(true, (p, req) => {
    const c = workspaceChat(text(req.body?.chatId)), e = c?.projectId === p.id ? c.entries[Number(req.body?.n)] : undefined, a = e?.answers[Number(req.body?.i)];
    if (!c || !e || !a?.text || a.state !== 'done') throw new FilesError('That answer is not in this project.', 404);
    return { path: saveAnswer(p, e.q, `# ${e.q}\n\n${a.text}\n\n---\nAnswer by ${a.label} (${a.role}), chat "${c.title}", saved ${new Date().toISOString().slice(0, 10)}.\n`) };
  }));
}
