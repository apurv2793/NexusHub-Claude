import type { Express, Request, Response } from '../http.ts';
import { cardState, circle, GOAL_MAX, passable, PLAN_MAX, type PlanCard } from '../../shared/projectPlan.ts';
import { toTrash } from '../trash.ts';
import { uid } from '../util.ts';
import { MODE_WORDS, SESSION_MAX, type PlanMode } from '../../shared/planSession.ts';
import { kick } from '../services/runner.ts';
import { addMerge, addSession, Bad, changePlan, inHistory, insideProblem, mode, newPlanningChat, slots, str, workspaceChats, workspaceProjects } from './workspace.ts';

// Project extras step 2 (owner-approved design 30 Nov, §5, 6): a project's planned threads. Starting one is the first
// question of its chat (routes/workspace.ts); Finished and Reopen are the owner's press. Nothing here calls a model.
export function registerProjectPlanRoutes(app: Express) {
  const P = '/api/v1/workspace/projects/:id/plan';
  const route = (fn: (req: Request, b: Record<string, unknown>) => unknown, status = 200) => (req: Request, res: Response) => {
    try { res.status(status).json(fn(req, (req.body ?? {}) as Record<string, unknown>)); } catch (e) {
      if (e instanceof Bad) return void res.status(e.status).json({ error: e.message });
      console.error('[plan]', e);
      res.status(500).json({ error: 'Internal server error' });
    }
  };
  const cardOf = (plan: PlanCard[], id: string) => { const c = plan.find((x) => x.id === id); if (!c) throw new Bad('No such planned thread.', 404); return c; };
  const needsOf = (v: unknown, plan: PlanCard[], id: string) => {
    if (v === undefined) return [];
    if (!Array.isArray(v) || !v.every((x) => plan.some((c) => c.id === x))) throw new Bad('What a thread needs is picked from this plan.');
    const needs = [...new Set(v as string[])];
    if (circle(plan, id, needs)) throw new Bad('That would go round in a circle: a thread can\'t need itself, or one that needs it.');
    return needs;
  };
  const modeOf = (v: unknown) => (v === null || v === undefined ? null : mode(v));
  const words = (v: unknown, what: string, max: number) => str(v, what, max) || str('', what, max), nameOf = (v: unknown) => words(v, 'A name', 80), goalOf = (v: unknown) => words(v, 'A goal', GOAL_MAX);

  app.post(P, route((req, b) => ({ project: changePlan(req.params.id, (plan, p, chats) => {
    if (plan.length >= PLAN_MAX) throw new Bad(`A plan has at most ${PLAN_MAX} threads.`, 409);
    const team = slots(b.team ?? [], 0, 8), id = uid('card');
    insideProblem(p, team);
    let from: PlanCard['from'] = null;
    if (b.from !== undefined && b.from !== null) {
      const f = b.from as Record<string, unknown>, c = chats.find((x) => x.id === f.chatId && x.projectId === p.id), a = c?.entries[Number(f.n)]?.answers[Number(f.i)];
      if (!c || a?.state !== 'done' || !a.text) throw new Bad('That answer is not in this project.', 404);
      from = { chatId: c.id, n: Number(f.n), i: Number(f.i) };
    }
    const card: PlanCard = { id, name: nameOf(b.name), goal: goalOf(b.goal), mode: modeOf(b.mode), team, needs: needsOf(b.needs, plan, id), from, chatId: null, startedAt: null, finishedAt: null, createdAt: new Date().toISOString() };
    inHistory(p, `planned thread added, ${card.name}`);
    return [...plan, card];
  }) }), 201));

  app.patch(`${P}/:card`, route((req, b) => ({ project: changePlan(req.params.id, (plan, p) => {
    const c = cardOf(plan, req.params.card), next = { ...c };
    if (b.needs !== undefined) {
      if (c.chatId) throw new Bad('What a started thread needs can no longer change.', 409);
      next.needs = needsOf(b.needs, plan, c.id);
    }
    if (b.name !== undefined) next.name = nameOf(b.name);
    if (b.goal !== undefined) next.goal = goalOf(b.goal);
    if (b.mode !== undefined) next.mode = modeOf(b.mode);
    if (b.team !== undefined) { next.team = slots(b.team, 0, 8); insideProblem(p, next.team); }
    return plan.map((x) => (x.id === c.id ? next : x));
  }) })));

  app.put(`${P}/order`, route((req, b) => ({ project: changePlan(req.params.id, (plan) => {
    const ids = Array.isArray(b.ids) ? b.ids : [];
    if (ids.length !== plan.length || !plan.every((c) => ids.includes(c.id))) throw new Bad('The plan changed since you looked. Look again.', 409);
    return ids.map((id) => cardOf(plan, id));
  }) })));

  app.post(`${P}/:card/finished`, route((req, b) => ({ project: changePlan(req.params.id, (plan, p) => {
    const c = cardOf(plan, req.params.card), state = cardState(c, plan);
    if (b.on !== true && b.on !== false) throw new Bad('Finished or reopened?');
    if (b.on ? state !== 'running' : state !== 'finished') throw new Bad(b.on ? 'Only a thread that is running can be finished.' : 'Only a finished thread can be reopened.', 409);
    inHistory(p, `planned thread ${b.on ? 'finished' : 'reopened'}, ${c.name}`);
    return plan.map((x) => (x.id === c.id ? { ...x, finishedAt: b.on ? new Date().toISOString() : null } : x));
  }) })));

  // Drop: a copy goes to the Trash. Cards that needed it lose that need, once the owner confirmed exactly those.
  app.post(`${P}/:card/drop`, route((req, b) => ({ project: changePlan(req.params.id, (plan, p) => {
    const c = cardOf(plan, req.params.card), need = plan.filter((x) => x.needs.includes(c.id)), ok = Array.isArray(b.confirm) ? b.confirm : [];
    if (need.length !== ok.length || !need.every((x) => ok.includes(x.id))) throw new Bad(`These need it: ${need.map((x) => x.name).join(', ') || 'none now'}. Confirm to drop it and take that need away.`, 409);
    toTrash('planned-thread', c.id, { project: p.name, ...c });
    inHistory(p, `planned thread dropped, ${c.name}`);
    return plan.filter((x) => x.id !== c.id).map((x) => (x.needs.includes(c.id) ? { ...x, needs: x.needs.filter((n) => n !== c.id) } : x));
  }) })));

  // Step 3 (§7): thread 0. Local AIs answer at once; Claude and the AIs the owner drives wait for them, as in any chat.
  app.post(`${P}/session`, route((req, b) => {
    const modes = (Object.keys(MODE_WORDS) as PlanMode[]).filter((m) => Array.isArray(b.modes) && b.modes.includes(m));
    if (!modes.length) throw new Bad('Say which run types this project can use.');
    if (b.left !== undefined && (!Array.isArray(b.left) || b.left.length > 8)) throw new Bad('Left-out AIs are given by name.');
    const c = newPlanningChat(req.params.id, slots(b.team, 1, 8), ((b.left ?? []) as unknown[]).map((x) => str(x, 'A name', 80)), modes);
    kick(c.id, 0);
    return { chat: c };
  }, 201));
  app.post('/api/v1/workspace/chats/:id/merge', route((req, b) => {
    const c = addMerge(req.params.id, b.local ? slots([b.local], 1, 1)[0] : null);
    kick(c.id, c.entries.length - 1);
    return { chat: c };
  }, 201));
  // Add to project: exactly the cards the owner kept. A need is a card of the plan, or "new:<k>", the k-th of these.
  app.post(`${P}/add`, route((req, b) => addSession(req.params.id, str(b.chatId, 'The session', 80), (plan, p, pl) => {
    const xs = (Array.isArray(b.cards) ? b.cards : []) as Array<Record<string, unknown>>;
    if (!xs.length || xs.length > SESSION_MAX) throw new Bad(`Add 1 to ${SESSION_MAX} threads.`);
    const ids = xs.map((x) => {
      if (x.change === undefined || x.change === null) return uid('card');
      const c = plan.find((y) => y.id === x.change && pl.base.some((z) => z.id === y.id));
      if (!c) throw new Bad('A thread this would change is no longer in the plan. Drop that change.', 409);
      if (c.chatId) throw new Bad(`"${c.name}" has started since, so it stays as it is. Drop that change.`, 409);
      return c.id;
    });
    if (new Set(ids).size !== ids.length) throw new Bad('The same thread is changed twice.');
    const made = xs.map((x, k): PlanCard => {
      const was = plan.find((c) => c.id === ids[k]), team = x.team === undefined ? was?.team ?? [] : slots(x.team, 0, 8);
      insideProblem(p, team);
      const needs = (Array.isArray(x.needs) ? x.needs : []).map((n) => { const m = /^new:(\d+)$/.exec(String(n)); return m ? ids[Number(m[1])] : String(n); });
      return { ...(was ?? { id: ids[k], from: null, chatId: null, startedAt: null, finishedAt: null, createdAt: new Date().toISOString() }), name: nameOf(x.name), goal: goalOf(x.goal), mode: modeOf(x.mode), team, needs: [...new Set(needs)] };
    });
    const fresh = made.filter((c) => !plan.some((x) => x.id === c.id)), next = [...plan.map((c) => made.find((x) => x.id === c.id) ?? c), ...fresh];
    if (next.length > PLAN_MAX) throw new Bad(`A plan has at most ${PLAN_MAX} threads.`, 409);
    for (const c of made) {
      if (!c.needs.every((n) => next.some((x) => x.id === n))) throw new Bad(`"${c.name}" needs a thread that is not in the plan.`);
      if (circle(next, c.id, c.needs)) throw new Bad(`"${c.name}" would go round in a circle: it needs itself in the end.`);
    }
    return { plan: next, names: fresh.map((c) => c.name), changed: made.filter((c) => !fresh.includes(c)).map((c) => c.name) };
  })));

  // What the card can be given before it starts, word for word.
  app.get(`${P}/:card/passing`, route((req) => {
    const p = workspaceProjects().find((x) => x.id === req.params.id);
    if (!p) throw new Bad('No such project.', 404);
    return passable(p.plan ?? [], cardOf(p.plan ?? [], req.params.card), workspaceChats(), p.id);
  }));
}
