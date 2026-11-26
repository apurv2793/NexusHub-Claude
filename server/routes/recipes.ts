import fs from 'node:fs';
import { TRASH_DIR } from '../trash.ts';
import path from 'node:path';
import type { Express, Request, Response } from '../http.ts';
import { state } from '../state.ts';
import { uid } from '../util.ts';
import { deployments, isCloudProvider, modelRegistry } from '../modelRegistry.ts';
import type { WorkflowTemplate } from '../../shared/types.ts';
import { answerLayout, BLANKS, checkRecipe, hasPrompt, tidy, unknownBlanks, versionLabel, type Link, type Recipe, type RecipeAi, type RecipeBody, type Stage } from '../../shared/recipes.ts';
import { ownerStage } from '../../shared/recipeRun.ts';
import { localBrain, localComplete, stripThinking } from '../services/brain.ts';
import { enqueue } from '../services/machineQueue.ts';
import { quietUntil } from './machines.ts';

// Studio v2 › Recipe studio (spec 2026-11-18 "Recipe studio", owner 19 Nov). A recipe is a template's `recipe` part,
// so the old debate panels keep working untouched. ✓ Check gates Publish; a ★ rating is needed too; the "⚠ needs
// re-check" badge compares the AIs now with the AIs at the last clean check. Retire copies to the Trash, never deletes.
const yuga = (id: string, lock?: string[]) => /koinon/i.test(id) || !!lock?.some((u) => u.startsWith('yuga.'));
const SUBS: RecipeAi[] = [
  { key: 'cloud:claude', label: '☁ Claude', kind: 'subscription', status: 'live', fp: 'claude' },
  { key: 'cloud:alibaba', label: '☁ Alibaba (paste)', kind: 'subscription', status: 'live', paste: true, fp: 'alibaba' },
  { key: 'cloud:gemini', label: '☁ Gemini', kind: 'subscription', status: 'live', fp: 'gemini' },
  { key: 'cloud:kimi', label: '☁ Kimi', kind: 'off', status: 'off', fp: 'kimi' },
  { key: 'you', label: 'You (judge)', kind: 'you', status: 'live', fp: 'you' },
];

/** Every AI a stage can name: the register's chat models (never YUGA, never embeddings or Laya) plus subscriptions. */
export function recipeAis(): RecipeAi[] {
  const deps = Object.values(deployments());
  const provOf = (m: string) => deps.flatMap((d) => [d.primary, ...(d.fallbacks ?? []), ...(d.candidates ?? [])]).find((t) => t?.model === m)?.provider;
  const local = Object.entries(modelRegistry().models)
    .filter(([id, m]) => !yuga(id, m.roleLock) && m.status !== 'utility' && !/^laya|embed/i.test(id))
    .map(([id, m]): RecipeAi => {
      const pid = provOf(id), p = state.providers.find((x) => x.id === pid);
      const cloud = p ? isCloudProvider(p as any) : /alibaba|kimi|gemini/.test(pid ?? '');
      return { key: id, label: `${cloud ? '☁' : '⌂'} ${m.label ?? id}`, kind: cloud ? 'paid' : 'local', status: m.status ?? 'live', fp: JSON.stringify([m.status, m.roleLock, pid]) };
    });
  return [...local, ...SUBS];
}

/** An old template (debate panel) read as a recipe: one stage per seat, in order, linked "hands on". */
function derive(t: WorkflowTemplate): Recipe {
  const stages: Stage[] = t.agents.map((a, i) => {
    const model = (a.deployment && deployments()[a.deployment]?.primary?.model) || a.modelId;
    const ai = /kimi/.test(a.providerId) ? 'cloud:kimi' : model;
    const node = t.nodes.find((n) => n.name === a.name);
    return { id: `s${i + 1}`, kind: 'ai', name: a.name, ai, role: a.role, gets: node?.inputDescription ?? (i ? 'stage before' : 'your question'), handsOn: node?.outputDescription ?? '', tools: null, timeLimitMin: Math.round((a.timeoutMs ?? 600_000) / 60_000), x: 0, y: 0 };
  });
  const links = stages.slice(1).map((s, i) => ({ from: stages[i].id, to: s.id, kind: 'hands on' }));
  const old = !t.tags?.includes('AI Synthesized');
  return { title: t.title, stages: tidy(stages, links), links, chatView: { turn: '', view: '', result: '', terminal: '' }, status: old ? 'published' : 'draft', published: old ? t.version ?? 1 : 0, draft: old ? 0 : 1, versions: [], tests: [] };
}
const recipeOf = (t: WorkflowTemplate) => t.recipe ?? derive(t);
const fpNow = (ais: RecipeAi[], r: RecipeBody) => Object.fromEntries(r.stages.filter((s) => s.ai).map((s) => [s.ai, ais.find((a) => a.key === s.ai)?.fp ?? 'gone']));
const needsRecheck = (r: Recipe, ais: RecipeAi[]) => !!r.checked && Object.entries(fpNow(ais, r)).some(([k, v]) => r.checked!.fp[k] !== v);
const clean = (r: RecipeBody, ais: RecipeAi[]) => !checkRecipe(r, ais).some((l) => l.s === 'n');

/** An arrow's own fields; a condition is "score ≥ / < N" (0–100) and "sees" is full / summary / none (phase 6a). */
function arrow(l: any): Link {
  const w = l?.when, n = Number(w?.n);
  return { from: String(l?.from ?? ''), to: String(l?.to ?? ''), kind: String(l?.kind ?? ''), ...(l?.maxRounds !== undefined ? { maxRounds: Number(l.maxRounds) } : {}),
    ...((w?.score === '>=' || w?.score === '<') && Number.isInteger(n) && n >= 0 && n <= 100 ? { when: { score: w.score, n } } : {}),
    ...(['full', 'summary', 'none'].includes(l?.sees) ? { sees: l.sees } : {}) };
}
/** Only the recipe's own fields from a request body; a loop without max rounds is refused (it could run forever). */
function body(b: any, prev: RecipeBody): RecipeBody | string {
  const r: RecipeBody = {
    title: typeof b?.title === 'string' ? b.title.slice(0, 120) : prev.title,
    stages: Array.isArray(b?.stages) ? b.stages.slice(0, 40).map((s: Stage) => (typeof s?.prompt === 'string' ? { ...s, prompt: s.prompt.slice(0, 4000) } : s)) : prev.stages,
    links: Array.isArray(b?.links) ? b.links.slice(0, 120).map(arrow) : prev.links,
    chatView: b?.chatView && typeof b.chatView === 'object' ? { turn: String(b.chatView.turn ?? ''), view: String(b.chatView.view ?? ''), result: String(b.chatView.result ?? ''), terminal: String(b.chatView.terminal ?? '') } : prev.chatView,
  };
  if (r.links.some((l) => l.kind === 'send back' && !(Number(l.maxRounds) >= 1))) return 'A loop needs max rounds before it can be saved, so a run can never loop forever.';
  return r;
}

// Phase 6a (RC-4): what a chat needs to run a recipe. The published version by default; the draft for a test run.
const SLOT_LABEL: Record<string, string> = { 'cloud:claude': 'Claude', 'cloud:alibaba': 'Qwen', 'cloud:gemini': 'Antigravity', 'cloud:kimi': 'Kimi' };
export function recipeForRun(id: string, draft: boolean): { id: string; title: string; label: string; body: RecipeBody } | string {
  const t = state.templates.find((x) => x.id === id && !x.recipe?.retiredAt);
  if (!t) return 'No such recipe.';
  const r = recipeOf(t), now: RecipeBody = { title: r.title, stages: r.stages, links: r.links, chatView: r.chatView };
  if (draft) return { id, title: r.title, label: `${versionLabel(r)} (test run)`, body: now };
  if (!r.published) return 'This recipe has no published version yet: test-run the draft, rate it and publish it first.';
  const label = `v${r.published} · published`, body = r.draft === 0 ? now : [...r.versions].reverse().find((v) => v.label === label)?.body;
  return body ? { id, title: body.title, label, body } : 'The published version of this recipe could not be found.';
}
/** A stage's seat when the recipe runs straight away (⚡ Run now): its AI the way a chat names it. */
export function stageSlot(s: Stage): { role: string; key: string; label: string; kind: 'cloud' | 'local' | 'you' } | string {
  const role = (s.name || s.role || 'Stage').slice(0, 30);
  if (ownerStage(s)) return { role, key: 'you', label: 'You', kind: 'you' };
  if (SLOT_LABEL[s.ai]) return { role, key: s.ai, label: SLOT_LABEL[s.ai], kind: 'cloud' };
  const ai = recipeAis().find((a) => a.key === s.ai);
  if (!ai || ai.kind !== 'local') return `Stage "${s.name}" uses ${ai?.label ?? (s.ai || 'no AI')}, which a chat can't run (local models and the subscription tools only).`;
  const prov = Object.values(deployments()).flatMap((d) => [d.primary, ...(d.fallbacks ?? []), ...(d.candidates ?? [])]).find((x) => x?.model === s.ai)?.provider;
  if (!prov) return `Stage "${s.name}" uses ${ai.label}, which no machine serves right now.`;
  return { role, key: `local:${prov}/${s.ai}`, label: ai.label.replace(/^[⌂☁]\s*/, ''), kind: 'local' };
}

/** Phase 6b (RC-1): what the local model is asked when you press "Draft it for me". Only the stage, never product data. */
function draftAsk(r: RecipeBody, s: Stage): string {
  const layout = answerLayout(r, s).trim();
  return [`You write the prompt for one stage of a recipe (a chain of AI steps) in NexusHub.`,
    `Recipe: ${r.title}. Stages in order: ${r.stages.filter(hasPrompt).map((x) => x.name || x.kind).join(' → ')}.`,
    `This stage: "${s.name}". Role: ${s.role || '—'}. It gets: ${s.gets || '—'}. It hands on: ${s.handsOn || '—'}.${s.rule ? ` Its rule: ${s.rule}.` : ''}`,
    `Write the prompt this stage's AI will receive. Where NexusHub should put text, use these blanks and no others:`,
    ...Object.entries(BLANKS).map(([k, v]) => `{${k}}: ${v}`),
    layout ? `NexusHub adds these lines itself, so leave them out: ${layout.replace(/\n/g, ' ')}` : 'NexusHub adds any answer layout itself, so leave it out.',
    'Keep it under 150 words, plain and direct. Reply with the prompt only.'].join('\n');
}

export function registerRecipeRoutes(app: Express) {
  // "Draft it for me": the local model drafts one stage's prompt from what is on screen. Nothing is saved; you read it
  // in the editor and keep, change or undo it. It waits its turn in the machine's line like any local turn.
  app.post('/api/v1/recipes/draft-prompt', async (req: Request, res: Response) => {
    const r = body(req.body?.recipe, { title: '', stages: [], links: [], chatView: { turn: '', view: '', result: '', terminal: '' } });
    if (typeof r === 'string') return void res.status(400).json({ error: r });
    const s = r.stages.find((x) => x.id === req.body?.stage);
    if (!s || !hasPrompt(s)) return void res.status(400).json({ error: 'Pick a stage that sends a prompt (not a note or a tool step).' });
    let brain: ReturnType<typeof localBrain>;
    try { brain = localBrain(); } catch (e) { return void res.status(503).json({ error: `No local model to draft with: ${e instanceof Error ? e.message : e}` }); }
    const quiet = quietUntil(brain.provider.id);
    if (quiet) return void res.status(409).json({ error: `${brain.provider.name ?? brain.provider.id} is in quiet hours until ${new Date(quiet).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' })} UAE: write it yourself or try then.` });
    let text = '', err = '';
    await enqueue({ chatId: 'recipe-draft', n: 0, i: 0, label: `${r.title} · draft the ${s.name} prompt`, provider: brain.provider, model: brain.model, run: async () => {
      try { text = await localComplete(brain.provider, brain.model, '', draftAsk(r, s), { timeoutMs: 120_000, maxTokens: 500, think: false }); } catch (e) { err = e instanceof Error ? e.message : String(e); }
    } });
    // Reasoning models may still think aloud: a closed <think> block goes, and so does one the word limit cut off.
    const prompt = stripThinking(text).replace(/<think>[\s\S]*$/i, '').trim().replace(/^```\w*\n?|\n?```$/g, '').trim().slice(0, 4000);
    if (!prompt) return void res.status(502).json({ error: `The local model gave no draft${err ? `: ${err}` : ''}.` });
    res.json({ prompt, by: brain.model, unknown: unknownBlanks(prompt) });
  });


  app.get('/api/v1/recipes', (_req: Request, res: Response) => {
    const ais = recipeAis();
    const recipes = state.templates.filter((t) => !t.recipe?.retiredAt).map((t) => { const r = recipeOf(t); return { id: t.id, title: r.title, label: versionLabel(r), status: r.status, builtIn: !!t.isBuiltIn, needsRecheck: needsRecheck(r, ais) }; });
    res.json({ recipes, ais });
  });

  app.get('/api/v1/recipes/:id', (req: Request, res: Response) => {
    const t = state.templates.find((x) => x.id === req.params.id);
    if (!t) return void res.status(404).json({ error: 'No such recipe.' });
    const runs = state.workflows.filter((w) => w.templateId === t.id).slice(0, 30).map((w) => ({ id: w.id, at: w.createdAt, status: w.status, rating: w.ownerRating?.value ?? null }));
    res.json({ recipe: { id: t.id, builtIn: !!t.isBuiltIn, ...recipeOf(t) }, runs });
  });

  // New recipe (blank, or a copy of another one). Saved as draft v0.1.
  app.post('/api/v1/recipes', (req: Request, res: Response) => {
    const src = req.body?.copyOf ? state.templates.find((x) => x.id === req.body.copyOf) : undefined;
    if (req.body?.copyOf && !src) return void res.status(404).json({ error: 'No such recipe to copy.' });
    const base: RecipeBody = src ? { ...recipeOf(src), title: `${recipeOf(src).title} (copy)` } : { title: 'New recipe', stages: [], links: [], chatView: { turn: '', view: '', result: '', terminal: '' } };
    const r = body(src ? {} : req.body, base);
    if (typeof r === 'string') return void res.status(400).json({ error: r });
    const recipe: Recipe = { ...r, status: 'draft', published: 0, draft: 1, versions: [{ label: 'v0.1 draft', at: new Date().toISOString(), body: r }], tests: [] };
    const t: WorkflowTemplate = {
      id: uid('recipe'), title: r.title, category: 'custom', description: 'Recipe made in the Recipe studio', detailedOverview: '', protocol: 'dialectic',
      defaultRounds: 3, consensusThreshold: 80, agents: [], nodes: [], edges: [], exampleFlow: { title: '', sampleScenario: '', sampleSteps: [] },
      tags: ['Recipe'], createdAt: new Date().toISOString(), isBuiltIn: false, recipe,
    };
    state.templates.unshift(t);
    res.status(201).json({ recipe: { id: t.id, builtIn: false, ...recipe } });
  });

  // Save draft: a new draft version; old versions (and old runs) keep theirs.
  app.put('/api/v1/recipes/:id', (req: Request, res: Response) => {
    const t = state.templates.find((x) => x.id === req.params.id);
    if (!t) return void res.status(404).json({ error: 'No such recipe.' });
    const prev = recipeOf(t), r = body(req.body, prev);
    if (typeof r === 'string') return void res.status(400).json({ error: r });
    const next: Recipe = { ...prev, ...r, status: prev.status, draft: prev.draft + 1 };
    next.versions = [...prev.versions, { label: versionLabel(next), at: new Date().toISOString(), body: r }].slice(-50);
    t.recipe = next;
    res.json({ recipe: { id: t.id, builtIn: !!t.isBuiltIn, ...next } });
  });

  // ✓ Check: of what is on screen (unsaved is fine). Nothing is stored.
  app.post('/api/v1/recipes/check', (req: Request, res: Response) => {
    const r = body(req.body, { title: '', stages: [], links: [], chatView: { turn: '', view: '', result: '', terminal: '' } });
    if (typeof r === 'string') return void res.json({ lines: [{ s: 'n', t: r }] });
    res.json({ lines: checkRecipe(r, recipeAis()) });
  });

  // ★ Good / ↩ Send back, on the saved draft. A ★ after a clean check also clears "needs re-check".
  app.post('/api/v1/recipes/:id/rating', (req: Request, res: Response) => {
    const t = state.templates.find((x) => x.id === req.params.id);
    if (!t) return void res.status(404).json({ error: 'No such recipe.' });
    const rating = req.body?.rating;
    if (rating !== 'good' && rating !== 'sendback') return void res.status(400).json({ error: 'rating must be "good" or "sendback"' });
    const r = { ...recipeOf(t) }, ais = recipeAis(), at = new Date().toISOString();
    r.tests = [...r.tests, { at, label: versionLabel(r), rating, ...(req.body?.note ? { note: String(req.body.note).slice(0, 1000) } : {}) }].slice(-50);
    if (rating === 'good' && r.checked && clean(r, ais)) r.checked = { at, fp: fpNow(ais, r) };
    t.recipe = r;
    res.json({ recipe: { id: t.id, builtIn: !!t.isBuiltIn, ...r } });
  });

  // Publish: only a saved draft with nothing ✗ in Check and a ★ on this draft.
  app.post('/api/v1/recipes/:id/publish', (req: Request, res: Response) => {
    const t = state.templates.find((x) => x.id === req.params.id);
    if (!t) return void res.status(404).json({ error: 'No such recipe.' });
    const r = { ...recipeOf(t) }, ais = recipeAis();
    if (r.draft === 0) return void res.status(409).json({ error: 'Nothing new to publish: save a draft first.' });
    if (!clean(r, ais)) return void res.status(409).json({ error: 'Check still has ✗ lines to fix.' });
    if (r.tests.at(-1)?.label !== versionLabel(r) || r.tests.at(-1)?.rating !== 'good') return void res.status(409).json({ error: 'Rate a test run of this draft ★ first.' });
    const at = new Date().toISOString();
    Object.assign(r, { status: 'published', published: r.published + 1, draft: 0, checked: { at, fp: fpNow(ais, r) } });
    r.versions = [...r.versions, { label: versionLabel(r), at, body: { title: r.title, stages: r.stages, links: r.links, chatView: r.chatView } }].slice(-50);
    t.recipe = r;
    t.title = r.title;
    res.json({ recipe: { id: t.id, builtIn: !!t.isBuiltIn, ...r } });
  });

  // Retire: a copy goes to the Trash and the recipe leaves the list. Nothing is deleted.
  app.post('/api/v1/recipes/:id/retire', (req: Request, res: Response) => {
    const t = state.templates.find((x) => x.id === req.params.id);
    if (!t) return void res.status(404).json({ error: 'No such recipe.' });
    if (t.isBuiltIn) return void res.status(403).json({ error: 'Built-in recipes stay; copy one to change it.' });
    const r = { ...recipeOf(t), retiredAt: new Date().toISOString() };
    fs.mkdirSync(TRASH_DIR(), { recursive: true });
    fs.writeFileSync(path.join(TRASH_DIR(), `recipe-${t.id}-${Date.now()}.json`), JSON.stringify({ ...t, recipe: r }, null, 1));
    t.recipe = r;
    res.json({ ok: true });
  });
}
