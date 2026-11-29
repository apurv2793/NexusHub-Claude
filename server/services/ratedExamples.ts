import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { deployments, modelRegistry, writeJsonAtomic } from '../modelRegistry.ts';
import { state } from '../state.ts';
import { toTrash } from '../trash.ts';
import { uid } from '../util.ts';
import { PRODUCT_LIST } from '../../shared/products.ts';
import type { ExamDef } from '../exams/runner.ts';
import { answersHidden, ratings } from './productGallery.ts';
import { productFor, recordDecision } from './productHistory.ts';

// Ratings that teach both ways (owner, 30 Nov: "ratings should feed exams … also avoiding the bad ratings as well through
// learning"). A ★4–5 answer can become a good example, a ★1–2 one a mistake to avoid, each only with the owner's OK. They
// make the use case's "rated" exam (two scores: good examples matched, mistakes avoided), and a mistake can carry one
// lesson line for the recipes that answer that use case. Nothing is trained on them. An example is kept until it is removed
// (past the product's data rule: the OK says so), and Manifold has none, as its answers are never shown.
const FILE = () => process.env.NEXUSHUB_RATED_EXAMPLES_FILE || path.join(ROOT_DIR, 'data', 'rated-examples.json');
export const REASONS: Record<string, string> = { facts: 'wrong facts', ignored: 'ignored what was asked', format: 'bad format', long: 'too long', other: 'something else' };
/** From this many examples on, a new model or recipe must not do worse than the current one on either score. */
export const GATE_FROM = 5;
export type Example = { id: string; product: string; useCase: string; kind: 'good' | 'avoid'; answerId: string; system: string; prompt: string; json: boolean; answer: string; by: string; at: string;
  reasons?: string[]; note?: string; lesson?: string; lessonOn?: boolean };
type File = { examples: Example[]; skipped: string[] };
const read = (): File => { try { return { examples: [], skipped: [], ...(JSON.parse(fs.readFileSync(FILE(), 'utf8')) as Partial<File>) }; } catch { return { examples: [], skipped: [] }; } };
const save = (f: File) => writeJsonAtomic(FILE(), { ...f, skipped: f.skipped.slice(-2000) });
/** The use case a service answers (its deployment key). */
export const useCaseOf = (service: string) => modelRegistry().services?.[service]?.deployment ?? service;
const ratedId = (key: string) => `rated.${key}`;

/** Still backed by its rating: rated again to the other side, it is set aside (not used) until the rating fits again. */
const fits = (e: Example, rs = ratings()) => { const n = rs.get(`answer:${e.answerId}`)?.stars ?? 0; return e.kind === 'good' ? n >= 4 : n >= 1 && n <= 2; };
export const examplesOf = (product: string) => { const rs = ratings(); return read().examples.filter((e) => e.product === product).map((e) => ({ ...e, used: fits(e, rs) })); };
export const taught = (answerId: string): 'good' | 'avoid' | 'skipped' | null => { const f = read(); return f.examples.find((e) => e.answerId === answerId)?.kind ?? (f.skipped.includes(answerId) ? 'skipped' : null); };

/** Add it with the owner's OK. A string = why not. */
export function addExample(product: string, answerId: string, x: { kind: 'good' | 'avoid'; reasons?: string[]; note?: string; lesson?: string }): Example | string {
  const c = state.serviceCalls.find((k) => k.id === answerId && productFor(k.service) === product);
  if (!c || answersHidden(product)) return 'No kept answer with that id for this product (it may be past its data rule).';
  const key = useCaseOf(c.service), n = ratings().get(`answer:${answerId}`)?.stars ?? 0, f = read();
  if (!deployments()[key]) return 'This answer’s use case has no model in NexusHub to examine.';
  if (x.kind === 'good' && n < 4) return 'A good example is an answer you rated 4 or 5 stars.';
  if (x.kind === 'avoid' && (n < 1 || n > 2)) return 'A mistake to avoid is an answer you rated 1 or 2 stars.';
  if (f.examples.some((e) => e.answerId === answerId)) return 'This answer is already an example.';
  if (c.input.prompt.length + c.input.system.length > 40_000 || c.output.length > 20_000) return 'This answer is too long to be an exam example (question up to 40 000 characters, answer up to 20 000).';
  if (x.kind === 'avoid' && !x.reasons?.length) return 'Say what was wrong.';
  if (x.kind === 'avoid' && x.reasons!.includes('other') && !x.note) return 'Say in your words what was wrong.';
  const e: Example = { id: uid('ex'), product, useCase: key, kind: x.kind, answerId, system: c.input.system, prompt: c.input.prompt, json: c.options.json, answer: c.output, by: c.recipeLabel ? `⛓ ${c.recipeLabel}` : c.model, at: new Date().toISOString(),
    ...(x.kind === 'avoid' ? { reasons: x.reasons, ...(x.note ? { note: x.note } : {}), ...(x.lesson ? { lesson: x.lesson, lessonOn: true } : {}) } : {}) };
  save({ ...f, examples: [...f.examples, e], skipped: f.skipped.filter((s) => s !== answerId) });
  recordDecision(product, x.kind === 'good' ? `Good example added to ${key}'s exam` : `Mistake to avoid added to ${key}'s exam${x.lesson ? ', with a lesson' : ''}`);
  return e;
}
export function skip(product: string, answerId: string): string | null {
  if (answersHidden(product) || !state.serviceCalls.some((k) => k.id === answerId && productFor(k.service) === product)) return 'No kept answer with that id for this product.';
  const f = read();
  if (!f.skipped.includes(answerId)) save({ ...f, skipped: [...f.skipped, answerId] });
  return null;
}
/** Removed: a copy goes to the Trash, and what models answered to it is blanked in past exam runs. */
export function removeExample(product: string, id: string): boolean {
  const f = read(), e = f.examples.find((x) => x.product === product && x.id === id);
  if (!e) return false;
  toTrash('rated-example', e.id, e);
  save({ ...f, examples: f.examples.filter((x) => x !== e) });
  for (const r of state.examRuns) if (r.useCase === ratedId(e.useCase)) for (const c of r.cases) if (c.id === e.id) { delete c.output; delete c.why; }
  recordDecision(product, `${e.kind === 'good' ? 'Good example' : 'Mistake to avoid'} removed from ${e.useCase}'s exam`);
  return true;
}
export function setLesson(product: string, id: string, p: { lesson?: string; lessonOn?: boolean }): Example | null {
  const f = read(), e = f.examples.find((x) => x.product === product && x.id === id && x.kind === 'avoid');
  if (!e) return null;
  if (p.lesson !== undefined) { if (p.lesson) { e.lesson = p.lesson; e.lessonOn ??= true; } else { delete e.lesson; delete e.lessonOn; } }
  if (p.lessonOn !== undefined && e.lesson) e.lessonOn = p.lessonOn;
  save(f);
  recordDecision(product, `Lesson for ${e.useCase} ${!e.lesson ? 'removed' : p.lesson !== undefined ? 'changed' : e.lessonOn ? 'switched on' : 'switched off'}`);
  return e;
}
/** The lessons a recipe answering this use case carries (newest 8, switched on, still backed by the rating). */
export function useCaseLessons(serviceOrKey: string): Array<{ text: string }> {
  const key = useCaseOf(serviceOrKey), rs = ratings();
  return read().examples.filter((e) => e.useCase === key && e.lesson && e.lessonOn && fits(e, rs)).slice(-8).map((e) => ({ text: e.lesson! }));
}

const said = (e: Example) => [...(e.reasons ?? []).filter((r) => r !== 'other').map((r) => REASONS[r]), ...(e.note ? [e.note] : [])].join('; ');
/** What a run was measured on: a run is comparable only while these examples (and what was wrong with them) are the same. */
export const setOf = (def: Pick<ExamDef, 'cases'>) => crypto.createHash('sha1').update(JSON.stringify((def.cases ?? []).map((c) => [c.id, c.kind, c.fault]))).digest('hex').slice(0, 12);
/** The "rated" exams, one per use case that has examples (loadExams adds them to the fixed ones). */
export function ratedExams(): ExamDef[] {
  const rs = ratings(), by = new Map<string, Example[]>();
  for (const e of read().examples) if (fits(e, rs) && !PRODUCT_LIST.find((p) => p.id === e.product)?.hideAnswers) (by.get(e.useCase) ?? by.set(e.useCase, []).get(e.useCase)!).push(e);
  return [...by].map(([key, es]) => ({ useCase: ratedId(key), of: key, title: `Rated by you: ${key}`, kind: 'rated' as const, about: 'Good examples matched and mistakes avoided, from the answers you rated; judged by a local model that is not the one tested.',
    cases: es.map((e) => ({ id: e.id, kind: e.kind, system: e.system, prompt: e.prompt, json: e.json, reference: e.answer, fault: said(e) })) }));
}
export const ratedExamFor = (key: string) => ratedExams().find((e) => e.of === key) ?? null;
