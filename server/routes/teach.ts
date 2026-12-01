import type { Express, Request, Response } from '../http.ts';
import { PRODUCT_LIST, pausedWords } from '../../shared/products.ts';
import { deployments, modelRegistry } from '../modelRegistry.ts';
import { overrule } from '../exams/runner.ts';
import { addExample, examplesOf, GATE_FROM, ratedExamFor, REASONS, removeExample, setLesson, skip } from '../services/ratedExamples.ts';
import { isModel, isRecipe, ratedResult } from '../services/ratedGate.ts';
import { lessonSet, lessonTexts, recipeFor } from '../services/recipeExec.ts';
import { productFor, recordDecision } from '../services/productHistory.ts';
import { productSettings } from '../services/productSettings.ts';
import { isPaused } from '../services/productState.ts';
import { state } from '../state.ts';

// Ratings that teach both ways (owner, 30 Nov): examples from rated answers, their exam's two scores, lessons, overrules.
const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
export function registerTeachRoutes(app: Express) {
  const product = (req: Request, res: Response, write: boolean) => {
    const p = PRODUCT_LIST.find((x) => x.id === req.params.id);
    if (!p) return void res.status(404).json({ error: `No product "${req.params.id}"` });
    if (write && isPaused(p.id)) return void res.status(409).json({ error: pausedWords(p.name) });
    return p;
  };
  app.post('/api/v1/products/:id/gallery/answer/:aid/teach', (req: Request, res: Response) => {
    const p = product(req, res, true); if (!p) return;
    const b = req.body ?? {}, aid = String(req.params.aid);
    if (b.skip === true) { const no = skip(p.id, aid); return void (no ? res.status(404).json({ error: no }) : res.json({ taught: 'skipped' })); }
    if (b.kind !== 'good' && b.kind !== 'avoid') return void res.status(400).json({ error: 'A good example, or a mistake to avoid.' });
    const reasons: unknown[] = Array.isArray(b.reasons) ? b.reasons : [];
    if (!reasons.every((r): r is string => typeof r === 'string' && r in REASONS)) return void res.status(400).json({ error: `What was wrong is one of: ${Object.keys(REASONS).join(', ')}.` });
    const e = addExample(p.id, aid, { kind: b.kind, reasons: [...new Set(reasons as string[])], note: line(b.note, 300), lesson: line(b.lesson, 240) });
    if (typeof e === 'string') return void res.status(e.startsWith('No kept') ? 404 : e.startsWith('Say') ? 400 : 409).json({ error: e });
    res.status(201).json({ taught: e.kind, example: { id: e.id, useCase: e.useCase } });
  });
  app.delete('/api/v1/products/:id/examples/:eid', (req: Request, res: Response) => {
    const p = product(req, res, true); if (!p) return;
    if (!removeExample(p.id, String(req.params.eid))) return void res.status(404).json({ error: 'No such example.' });
    res.json({ removed: req.params.eid, note: 'A copy is in the Trash.' });
  });
  app.patch('/api/v1/products/:id/examples/:eid', (req: Request, res: Response) => {
    const p = product(req, res, true); if (!p) return;
    const b = req.body ?? {}, e = setLesson(p.id, String(req.params.eid), { ...(typeof b.lesson === 'string' ? { lesson: line(b.lesson, 240) } : {}), ...(typeof b.lessonOn === 'boolean' ? { lessonOn: b.lessonOn } : {}) });
    if (!e) return void res.status(404).json({ error: 'No such mistake to avoid.' });
    res.json({ lesson: e.lesson ?? null, lessonOn: e.lessonOn ?? false });
  });
  // What the ratings teach: per use case its examples, its exam and how the current model and the product's recipes do.
  app.get('/api/v1/products/:id/teach', (req: Request, res: Response) => {
    const p = product(req, res, false); if (!p) return;
    const all = examplesOf(p.id), keys = [...new Set(all.map((e) => e.useCase))];
    res.json({ gateFrom: GATE_FROM, reasons: REASONS, useCases: keys.map((key) => {
      const def = ratedExamFor(key), main = deployments()[key]?.primary ?? null;
      return { key, exam: def ? { useCase: def.useCase, n: def.cases!.length } : null,
        examples: all.filter((e) => e.useCase === key).map((e) => ({ id: e.id, kind: e.kind, used: e.used, at: e.at, by: e.by, question: e.prompt.slice(0, 600), answer: e.answer.slice(0, 6000), reasons: e.reasons ?? [], note: e.note ?? null, lesson: e.lesson ?? null, lessonOn: e.lessonOn ?? false })),
        main: main ? { ...main, label: modelRegistry().models[main.model]?.label ?? main.model, result: ratedResult(key, isModel(main)) } : null,
        recipes: productSettings(p.id).recipes.flatMap((id) => { const r = recipeFor(id); return typeof r === 'string' ? [] : [{ id, title: r.title, label: r.label, result: ratedResult(key, isRecipe(id, `${r.title} · ${r.label}`, lessonSet(lessonTexts(id, key)))) }]; }),
        runs: def ? state.examRuns.filter((r) => r.useCase === def.useCase).slice(0, 6).map((r) => ({ id: r.id, label: r.label, status: r.status, done: r.cases.length, total: r.total, error: r.error ?? null, at: r.finishedAt ?? r.startedAt ?? r.queuedAt })) : [] };
    }) });
  });
  app.post('/api/v1/exams/runs/:id/cases/:cid/overrule', (req: Request, res: Response) => {
    if (typeof req.body?.ok !== 'boolean') return void res.status(400).json({ error: 'Send { ok: true } or { ok: false }.' });
    const r = overrule(String(req.params.id), String(req.params.cid), req.body.ok);
    if (typeof r === 'string') return void res.status(r.startsWith('No such') ? 404 : 409).json({ error: r });
    recordDecision(productFor(r.useCase), `Exam verdict overruled on ${r.label}: ${req.body.ok ? 'counts as right' : 'counts as wrong'}`);
    res.json({ run: { id: r.id, summary: r.summary } });
  });
}
