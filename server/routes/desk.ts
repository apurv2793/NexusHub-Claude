import type { Express, Request, Response } from '../http.ts';
import { state } from '../state.ts';
import { collect, createTask, deskLanes, DeskError, findTask, markAbandoned, markHandedOff, present, readResult } from '../services/desk.ts';

// -------------------------------------------------------------
// Hand-off desk (docs/TOKEN-PLAN-DESK.md), all admin:
//   GET  /api/v1/desk/lanes                    lanes and their models (config/desk-lanes.json)
//   GET  /api/v1/desk/tasks[?lane=]            tasks, newest first (a task whose RESULT.md appeared becomes done)
//   POST /api/v1/desk/tasks                    { title, prompt, model?, lane?, filePaths?, files?, createdBy? }
//   GET  /api/v1/desk/tasks/:id
//   POST /api/v1/desk/tasks/:id/handed-off     the owner says they started it in their own terminal
//   POST /api/v1/desk/tasks/:id/abandon        the folder is kept
//   GET  /api/v1/desk/tasks/:id/result         RESULT.md as it is on disk now (size-limited)
// Nothing here calls a model, starts a tool, or batches: every action is one task, by a person.
// -------------------------------------------------------------

function fail(res: Response, e: unknown) {
  if (e instanceof DeskError) return void res.status(e.status).json({ error: e.message });
  console.error('[desk]', e);
  res.status(500).json({ error: 'Internal server error' });
}

export function registerDeskRoutes(app: Express) {
  app.get('/api/v1/desk/lanes', (_req: Request, res: Response) => {
    try {
      res.json({ lanes: deskLanes() });
    } catch (e) {
      fail(res, e);
    }
  });

  app.get('/api/v1/desk/tasks', (req: Request, res: Response) => {
    const lane = typeof req.query.lane === 'string' ? req.query.lane : null;
    try {
      const tasks = state.deskTasks
        .filter((t) => !lane || t.lane === lane)
        .map(collect)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(present);
      res.json({ tasks });
    } catch (e) {
      fail(res, e);
    }
  });

  app.post('/api/v1/desk/tasks', (req: Request, res: Response) => {
    try {
      res.status(201).json({ task: present(createTask(req.body)) });
    } catch (e) {
      fail(res, e);
    }
  });

  app.get('/api/v1/desk/tasks/:id', (req: Request, res: Response) => {
    try {
      res.json({ task: present(collect(findTask(req.params.id))) });
    } catch (e) {
      fail(res, e);
    }
  });

  app.post('/api/v1/desk/tasks/:id/handed-off', (req: Request, res: Response) => {
    try {
      res.json({ task: present(markHandedOff(findTask(req.params.id))) });
    } catch (e) {
      fail(res, e);
    }
  });

  app.post('/api/v1/desk/tasks/:id/abandon', (req: Request, res: Response) => {
    try {
      res.json({ task: present(markAbandoned(findTask(req.params.id))) });
    } catch (e) {
      fail(res, e);
    }
  });

  app.get('/api/v1/desk/tasks/:id/result', (req: Request, res: Response) => {
    try {
      const t = collect(findTask(req.params.id));
      const result = t.status === 'abandoned' ? t.result : readResult(t) ?? t.result;
      if (!result) return void res.status(404).json({ error: 'No RESULT.md yet' });
      res.json({ result });
    } catch (e) {
      fail(res, e);
    }
  });
}
