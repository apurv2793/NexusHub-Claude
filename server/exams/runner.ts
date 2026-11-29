import fs from 'fs';
import path from 'path';
import { ROOT_DIR } from '../config.ts';
import { state } from '../state.ts';
import { localComplete as complete } from '../services/brain.ts';
import { layaHead, layaYesNo } from '../services/layaReferee.ts';
import { activeWindow, assertLocalOnly, assertModelAllowed, hasMode, loadSchema, modelRegistry, withMode } from '../modelRegistry.ts';
import { dispatchApiRequest, findApiBySlug } from '../services/apiGateway.ts';
import { uid } from '../util.ts';
import { compileGreyspace } from '../greyspace/compile.ts';
import { checkAshbound, type AshCase } from './ashbound.ts';
import { playCheck } from '../greyspace/playcheck.ts';
import { liveCallsInFlight } from '../routes/services.ts';
import { lessonSet, pinnedAnswer, pinRecipe, recipeFor, type Pinned } from '../services/recipeExec.ts';
import { ratedExams, setOf } from '../services/ratedExamples.ts';
import { judgeAnswer, pickJudge, summariseRated, type Judge } from './rated.ts';
import { parseYesNo, pickLabel, scoreChecker, scoreHeartbeat, scoreRecipe, summariseHeartbeat, scoreStrategy, scoreSupervisor, scoreUnity, summariseChecker, summariseConverge, summariseLabels, summariseRecipe, summariseStrategy, summariseSupervisor, summariseUnity, summariseYesNo, type CaseResult } from './scoring.ts';

// Exam board (docs/TRAINING-PLAN.md §4): fixed cases per use case, scored the same way for
// every model, one run at a time in the background (bulk work). 419c is never used
// a reserved window on its machine (registry hosts.reservedWindows; none on 419c since the owner relaxed
// the old 02:00–05:00 rule on 2026-10-08): a run that reaches one stops and says so.

export type ExamTarget =
  | { kind: 'model'; provider: string; model: string; modeTag?: string; think?: string }
  | { kind: 'laya' }
  | { kind: 'laya-head' }
  | { kind: 'service' }
  /** Product extras step 2: a published recipe sits the exam, so it can answer the use case only if it scores as well. */
  | { kind: 'recipe'; recipeId: string; title?: string };

export interface ExamDef {
  useCase: string;
  title: string;
  kind: 'strategy-format' | 'recipe-format' | 'yes-no' | 'converge' | 'code-static' | 'code-ts' | 'manifold-supervisor' | 'label' | 'checker' | 'heartbeat' | 'rated';
  /** rated: the use case it is about (its own id is "rated.<use case>"). */
  of?: string;
  /** code-ts (Ashbound): regex rules every answer under src/engine/ must keep. */
  engineRules?: Array<{ id?: string; re: string; msg: string }>;
  /** code-static: the house rules sent as the system prompt. */
  system?: string;
  about: string;
  /** Phase 9 (PR-3 B): why this exam no longer matches its product. Shown with its old scores; never run again. */
  stale?: string;
  /** timeoutSeconds: the live service's deadline, so the exam waits as long as a real caller does (default 300). */
  options?: { json?: boolean; temperature?: number; schemaFile?: string; maxTokens?: number; timeoutSeconds?: number };
  question?: string;
  rowsFile?: string;
  cases?: Array<Record<string, any>>;
}

export interface ExamRun {
  id: string;
  useCase: string;
  target: ExamTarget;
  label: string;
  status: 'queued' | 'running' | 'done' | 'stopped' | 'failed';
  queuedAt: string;
  startedAt?: string;
  finishedAt?: string;
  total: number;
  cases: any[];
  summary: Record<string, unknown> | null;
  error?: string | null;
  /** rated: which examples it was measured on, and the local model that judged it. */
  set?: string;
  judge?: Judge;
  /** A recipe's run: which lessons it carried, from the first case to the last. */
  lessons?: string;
  /** Today page: the owner has seen this stopped or failed run, so it leaves "Needs you". */
  reviewedAt?: string;
}

const EXAMS_DIR = path.join(ROOT_DIR, 'exams');
const KEEP_RUNS = 200;

export function loadExams(): ExamDef[] {
  const fixed: ExamDef[] = fs.existsSync(EXAMS_DIR) ? fs.readdirSync(EXAMS_DIR).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(fs.readFileSync(path.join(EXAMS_DIR, f), 'utf8'))) : [];
  return [...fixed, ...ratedExams()];
}

export function examCases(def: ExamDef): Array<Record<string, any>> {
  if (def.kind !== 'yes-no') return def.cases ?? [];
  const file = path.join(ROOT_DIR, def.rowsFile ?? '');
  if (!def.rowsFile || !fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l, i) => {
    const r = JSON.parse(l);
    const tags: string[] = r.tags ?? [];
    return { id: `r${i + 1}`, state: r.state, expected: Boolean(Object.values(r.expected ?? {})[0]), stratum: tags.find((t) => t.startsWith('intent:')) ?? (tags.includes('real') ? 'real' : 'other') };
  });
}

export function targetLabel(t: ExamTarget): string {
  if (t.kind === 'model') return `${t.model} @ ${t.provider}${t.modeTag ? ` · mode ${t.modeTag}` : ''}${t.think ? ` · thinking ${t.think}` : ''}`;
  if (t.kind === 'laya') return 'laya-english@7b928d82 (stock referee)';
  if (t.kind === 'laya-head') return 'Laya head (newest passed version)';
  if (t.kind === 'recipe') return `⛓ ${t.title ?? t.recipeId}`;
  return 'Think Tank service';
}

const ALLOWED: Record<ExamDef['kind'], ExamTarget['kind'][]> = {
  'strategy-format': ['model', 'recipe'],
  'recipe-format': ['model', 'recipe'],
  'yes-no': ['model', 'laya', 'laya-head'],
  converge: ['service'],
  'code-static': ['model', 'recipe'],
  'code-ts': ['model', 'recipe'],
  'manifold-supervisor': ['model', 'recipe'],
  label: ['model', 'recipe'],
  checker: ['model'],
  heartbeat: ['model'],
  rated: ['model', 'recipe'],
};

/** Validate and queue a run. Throws with a plain message when the run can't be valid. */
export function enqueueExam(useCase: string, target: ExamTarget): ExamRun {
  const def = loadExams().find((e) => e.useCase === useCase);
  if (!def) throw new Error(`No exam for "${useCase}".`);
  if (def.stale) throw new Error(`The ${def.title} exam is stale, so it is not run: ${def.stale}`);
  if (!ALLOWED[def.kind].includes(target?.kind)) throw new Error(`A ${def.kind} exam can't run against a "${target?.kind}" target (allowed: ${ALLOWED[def.kind].join(', ')}).`);
  if (target.kind === 'model') {
    const provider = state.providers.find((p) => p.id === target.provider);
    if (!provider) throw new Error(`Unknown provider "${target.provider}".`);
    assertModelAllowed(target.model, def.of ?? useCase); // role locks: koinon can't sit an exam for another job
    assertLocalOnly(def.of ?? useCase, provider); // W6: a manifold.* exam never runs on a cloud provider (each call checks again)
    if (modelRegistry().models[target.model]?.status === 'retired') throw new Error(`${target.model} is retired from NexusHub use.`);
    if (target.modeTag !== undefined && !hasMode(target.model, target.modeTag)) throw new Error(`"${target.modeTag}" is not one of ${target.model}'s prompt modes (models.modes in config/model-registry.json).`);
    const levels = (modelRegistry().models[target.model] ?? modelRegistry().models[target.model.replace(/:latest$/, '')])?.thinkLevels ?? [];
    if (target.think !== undefined && !levels.includes(target.think)) throw new Error(`"${target.think}" is not one of ${target.model}'s thinking levels (${levels.join(', ') || 'none'}).`);
  }
  if (target.kind === 'recipe') {
    const r = recipeFor(target.recipeId);
    if (typeof r === 'string') throw new Error(r);
    target.title = `${r.title} · ${r.label}`; // the version it sat the exam with
  }
  const cases = examCases(def);
  if (!cases.length) throw new Error(`Exam "${useCase}" has no cases on this machine (${def.rowsFile ?? 'cases'} missing).`);
  const forced = def.options?.schemaFile ? ' · format forced' : '';
  const run: ExamRun = { id: uid('exam'), useCase, target, label: targetLabel(target) + forced, status: 'queued', queuedAt: new Date().toISOString(), total: cases.length, cases: [], summary: null, ...(def.kind === 'rated' ? { set: setOf(def) } : {}) };
  state.examRuns.unshift(run);
  state.examRuns.splice(KEEP_RUNS);
  const lane = laneOf(target);
  (queues.get(lane) ?? queues.set(lane, []).get(lane)!).push(run.id);
  void drain(lane);
  return run;
}

// One lane per model server: runs on different machines/servers go in parallel; runs on the
// same server go one at a time (they'd only compete for the same memory and GPU).
const queues = new Map<string, string[]>();
const draining = new Set<string>();
const laneOf = (t: ExamTarget) => (t.kind === 'model' ? t.provider : t.kind);

// Runs interrupted by a restart can't resume half-way: mark them, honestly.
for (const r of state.examRuns) {
  if (r.status === 'running' || r.status === 'queued') {
    r.status = 'stopped';
    r.error = 'NexusHub restarted during this run.';
  }
}

// Re-score finished runs with the current scorers' summaries (e.g. errors no longer counted as wrong).
setImmediate(() => {
  for (const r of state.examRuns) {
    const def = loadExams().find((e) => e.useCase === r.useCase);
    if (def && r.cases.length) r.summary = summarise(def, r.cases);
  }
});

/** Exams running now: a deploy waits for them too (20 Oct: a deploy's restart cut an exam off at 4 of 12). */
export function examsInFlight(): number {
  return state.examRuns.filter((r) => r.status === 'running').length;
}

async function drain(lane: string) {
  if (draining.has(lane)) return;
  draining.add(lane);
  const q = queues.get(lane)!;
  try {
    while (q.length) {
      const run = state.examRuns.find((r) => r.id === q[0]);
      q.shift();
      if (run) await execute(run);
    }
  } finally {
    draining.delete(lane);
  }
}

function summarise(def: ExamDef, cases: any[]) {
  if (def.kind === 'strategy-format') return summariseStrategy(cases);
  if (def.kind === 'recipe-format') return summariseRecipe(cases);
  if (def.kind === 'yes-no') return summariseYesNo(cases);
  if (def.kind === 'code-static' || def.kind === 'code-ts') return summariseUnity(cases);
  if (def.kind === 'manifold-supervisor') return summariseSupervisor(cases);
  if (def.kind === 'label') return summariseLabels(cases);
  if (def.kind === 'checker') return summariseChecker(cases);
  if (def.kind === 'heartbeat') return summariseHeartbeat(cases);
  if (def.kind === 'rated') return summariseRated(cases);
  return summariseConverge(cases);
}

function inYugaWindow(target: ExamTarget): boolean {
  if (target.kind !== 'model') return false;
  const host = modelRegistry().hosts?.[target.provider];
  if (host?.windowOverride && Date.now() < Date.parse(host.windowOverride.until)) return false; // owner's one-off override
  return !!host && !!activeWindow(host);
}

async function execute(run: ExamRun) {
  const def = loadExams().find((e) => e.useCase === run.useCase);
  run.status = 'running';
  run.startedAt = new Date().toISOString();
  if (!def) { run.status = 'stopped'; run.error = 'Its examples were removed before it started.'; run.finishedAt = new Date().toISOString(); return; }
  try {
    let pinned: Pinned | undefined;
    if (run.target.kind === 'recipe') {
      const p = pinRecipe(run.target.recipeId, def.of ?? def.useCase);
      if (typeof p === 'string') throw new Error(p);
      pinned = p;
      run.target.title = `${p.title} · ${p.label}`; // the version it really sits it with
      run.label = targetLabel(run.target) + (def.options?.schemaFile ? ' · format forced' : '');
      run.lessons = lessonSet(p.lessons);
    }
    if (def.kind === 'rated') {
      const j = await pickJudge(def, run.target, pinned?.body);
      if (typeof j === 'string') throw new Error(j);
      run.judge = j;
      run.set = setOf(def); // the examples as they are when it starts
      run.total = examCases(def).length;
    }
    for (const c of examCases(def)) {
      if (inYugaWindow(run.target)) {
        run.status = 'stopped';
        run.error = `Stopped at ${run.cases.length}/${run.total}: the machine is in a reserved window.`;
        break;
      }
      // Live first: a case only starts when no live service call is running (it then waits at most one case).
      while (liveCallsInFlight() > 0) await new Promise((r) => setTimeout(r, 250));
      run.cases.push(await runCase(def, run.target, c, run.judge, pinned));
      run.summary = summarise(def, run.cases);
    }
    if (run.status === 'running') run.status = 'done';
    if (run.cases.length && run.cases.every((c) => c.error)) {
      run.status = 'failed';
      run.error = `Every case failed to reach the model (first error: ${run.cases[0].error}). Not a score.`;
    }
  } catch (e) {
    run.status = 'failed';
    run.error = e instanceof Error ? e.message : String(e);
  }
  run.summary = summarise(def, run.cases);
  run.finishedAt = new Date().toISOString();
}

async function runCase(def: ExamDef, target: ExamTarget, c: Record<string, any>, judge?: Judge, pinned?: Pinned): Promise<any> {
  const started = Date.now();
  const mode = target.kind === 'model' ? target.modeTag : undefined;
  // Phase 8a (MD-2): a level is sent with every call of the run, as the job would send it.
  const think = target.kind === 'model' ? target.think : undefined;
  // Product extras step 2: a recipe target answers through the recipe (its own stages; json/schema options don't apply).
  const localComplete: typeof complete = (p, m, s, u, o = {}) => (target.kind === 'recipe'
    ? pinnedAnswer(pinned!, s ? `${s}\n\n${u}` : u, o.timeoutMs ?? 300_000, def.of ?? def.useCase)
    : complete(p, m, s, u, think ? { ...o, think } : o));
  const providerOf = () => (target.kind === 'model' ? state.providers.find((p) => p.id === target.provider)! : (null as unknown as Parameters<typeof complete>[0]));
  const modelOf = () => (target.kind === 'model' ? target.model : '');
  if (mode && target.kind === 'model') c = { ...c, prompt: withMode(target.model, mode, c.prompt) }; // the same mode the deployment would send
  // Rated exam (owner, 30 Nov): the question as the product asked it, then the local judge (never the model tested).
  if (def.kind === 'rated' && (target.kind === 'model' || target.kind === 'recipe')) {
    const meta: { loadMs?: number; tokens?: number } = {};
    try {
      const text = await localComplete(providerOf(), modelOf(), c.system ?? '', c.prompt, { useCase: def.of, timeoutMs: 300_000, json: c.json || undefined, meta });
      const answered = Date.now() - started, v = await judgeAnswer(judge!, def.of!, c as Parameters<typeof judgeAnswer>[2], text);
      return { id: c.id, kind: c.kind, ok: v.ok, why: v.why, latencyMs: answered, loadMs: meta.loadMs ?? null, tokens: meta.tokens ?? null, output: text.slice(0, 8000) };
    } catch (e) {
      return { id: c.id, kind: c.kind, ok: false, latencyMs: Date.now() - started, error: e instanceof Error ? e.message : String(e) };
    }
  }
  if ((def.kind === 'strategy-format' || def.kind === 'recipe-format') && (target.kind === 'model' || target.kind === 'recipe')) {
    const provider = providerOf();
    const meta: { loadMs?: number; tokens?: number } = {};
    try {
      const schema = def.options?.schemaFile ? loadSchema(def.options.schemaFile) : undefined;
      const text = await localComplete(provider, modelOf(), c.system, c.prompt, { useCase: def.useCase,
        timeoutMs: (def.options?.timeoutSeconds ?? 300) * 1000, json: def.options?.json, temperature: def.options?.temperature, meta, schema,
      });
      const s = def.kind === 'recipe-format' ? scoreRecipe(text, c.pools, schema) : scoreStrategy(text);
      return { id: c.id, ok: !s.firstFailed, latencyMs: Date.now() - started, loadMs: meta.loadMs ?? null, tokens: meta.tokens ?? null, detail: { ...s }, output: text.slice(0, 8000) } satisfies CaseResult;
    } catch (e) {
      return { id: c.id, ok: false, latencyMs: Date.now() - started, error: e instanceof Error ? e.message : String(e) };
    }
  }
  if (def.kind === 'heartbeat' && target.kind === 'model') {
    // As the live council seat is called: the case's own heartbeat_assess@v1 schema forced, answer capped.
    const provider = state.providers.find((p) => p.id === target.provider)!;
    const meta: { loadMs?: number; tokens?: number } = {};
    try {
      const text = await localComplete(provider, target.model, c.system ?? '', c.prompt, { useCase: def.useCase,
        timeoutMs: 300_000, temperature: def.options?.temperature ?? 0, json: true, maxTokens: def.options?.maxTokens, schema: c.schema, meta });
      const s = scoreHeartbeat(text, c.prompt, c.schema, c.expected);
      return { id: c.id, ok: s.ok, expected: c.expected.status_in, got: s.status, latencyMs: Date.now() - started, loadMs: meta.loadMs ?? null, tokens: meta.tokens ?? null, detail: { problems: s.problems }, output: text.slice(0, 4000) } as any;
    } catch (e) {
      return { id: c.id, ok: false, expected: c.expected?.status_in, got: null, latencyMs: Date.now() - started, error: e instanceof Error ? e.message : String(e) } as any;
    }
  }
  if (def.kind === 'checker' && target.kind === 'model') {
    // Called exactly as the live service does: the checker schema forced, the answer length capped.
    const provider = state.providers.find((p) => p.id === target.provider)!;
    const meta: { loadMs?: number; tokens?: number } = {};
    try {
      const text = await localComplete(provider, target.model, c.system ?? '', c.prompt, { useCase: def.useCase,
        timeoutMs: 300_000, temperature: def.options?.temperature ?? 0, json: true, maxTokens: def.options?.maxTokens,
        schema: def.options?.schemaFile ? loadSchema(def.options.schemaFile) : undefined, meta });
      const s = scoreChecker(text, c.expected);
      return { id: c.id, ok: s.ok, expected: c.expected.verdict, got: s.verdict, latencyMs: Date.now() - started, loadMs: meta.loadMs ?? null, tokens: meta.tokens ?? null, detail: { problems: s.problems }, output: text.slice(0, 4000) };
    } catch (e) {
      return { id: c.id, ok: false, expected: c.expected?.verdict, got: null, latencyMs: Date.now() - started, error: e instanceof Error ? e.message : String(e) };
    }
  }
  if ((def.kind === 'manifold-supervisor' || def.kind === 'label') && (target.kind === 'model' || target.kind === 'recipe')) {
    const provider = providerOf();
    const meta: { loadMs?: number; tokens?: number } = {};
    try {
      const text = await localComplete(provider, modelOf(), c.system ?? '', c.prompt, { useCase: def.useCase, timeoutMs: 300_000, temperature: def.options?.temperature, meta });
      const base = { id: c.id, latencyMs: Date.now() - started, loadMs: meta.loadMs ?? null, tokens: meta.tokens ?? null, output: text.slice(0, 4000) };
      if (def.kind === 'label') {
        const got = pickLabel(text, c.labels);
        return { ...base, expected: c.expected_verdict, got, ok: got === c.expected_verdict };
      }
      const s = scoreSupervisor(text, c as any);
      return { ...base, ok: s.ok, detail: { problems: s.problems } };
    } catch (e) {
      const err = { id: c.id, ok: false, latencyMs: Date.now() - started, error: e instanceof Error ? e.message : String(e) };
      return def.kind === 'label' ? { ...err, expected: c.expected_verdict, got: null } : err;
    }
  }
  // Ashbound engine exam (owner, 24 Nov 2026: the game baseline moved to the Ashbound modular engine).
  if (def.kind === 'code-ts' && (target.kind === 'model' || target.kind === 'recipe')) {
    const provider = providerOf();
    const meta: { loadMs?: number; tokens?: number } = {};
    try {
      const text = await localComplete(provider, modelOf(), def.system ?? '', c.prompt, { useCase: def.useCase, timeoutMs: 600_000, temperature: def.options?.temperature, meta });
      const r = await checkAshbound(text, c as AshCase, def);
      const ok = r.codeBlock && r.rulesClean && r.specComplete && r.compiles !== false && (r.behaviour === null || r.behaviour === 4);
      return { id: c.id, ok, latencyMs: Date.now() - started, loadMs: meta.loadMs ?? null, tokens: meta.tokens ?? null, detail: r, output: text.slice(0, 8000) } satisfies CaseResult;
    } catch (e) {
      return { id: c.id, ok: false, latencyMs: Date.now() - started, error: e instanceof Error ? e.message : String(e) };
    }
  }
  if (def.kind === 'code-static' && (target.kind === 'model' || target.kind === 'recipe')) {
    const provider = providerOf();
    const meta: { loadMs?: number; tokens?: number } = {};
    try {
      // 10 min: a whole C# file from a slow model (Gemma ~6 tokens/s) ran past 5 min (gap GM-1).
      const text = await localComplete(provider, modelOf(), def.system ?? '', c.prompt, { useCase: def.useCase, timeoutMs: 600_000, temperature: def.options?.temperature, meta });
      const { code, ...s } = scoreUnity(text, c);
      // Compile gate: the draft must compile inside the real project (fail = not a pass, whatever else it does).
      const cr = s.codeBlock && c.className ? await compileGreyspace([{ name: `${c.className}.cs`, code }]) : null;
      const compiles = cr?.checked ? cr.ok : null;
      // Behaviour gate: a draft that compiled is played on the gate copy (0–4); 'tests' briefs run the draft's own
      // EditMode tests against the real game code (GS-1, Greyspace B1).
      const play = compiles === true && c.behaviour
        ? await playCheck(path.join(ROOT_DIR, 'exams', 'greyspace.unity_code.json'), c.id, [{ name: `${c.className}.cs`, code }], c.behaviour.mode === 'tests')
        : null;
      const behaviour = play?.checked ? play.score : null;
      return { id: c.id, ok: s.rulesClean && s.specComplete && compiles !== false && (behaviour === null || behaviour === 4), latencyMs: Date.now() - started, loadMs: meta.loadMs ?? null, tokens: meta.tokens ?? null,
        detail: { ...s, compiles, compileErrors: cr?.errors.slice(0, 5) ?? [], behaviour, behaviourSteps: play?.steps ?? [], behaviourNote: play?.reason ?? null }, output: text.slice(0, 8000) } satisfies CaseResult;
    } catch (e) {
      return { id: c.id, ok: false, latencyMs: Date.now() - started, error: e instanceof Error ? e.message : String(e) };
    }
  }
  if (def.kind === 'yes-no') {
    let got: boolean | null = null;
    let error: string | null = null;
    try {
      if (target.kind === 'laya') {
        const r = await layaYesNo(c.state, def.question!);
        got = r ? r.p >= 0.5 : null;
        if (!r) error = 'Laya referee unreachable';
      } else if (target.kind === 'laya-head') {
        const r = await layaHead(def.useCase, c.state);
        got = r?.p != null ? r.p >= 0.5 : null; // p null = shadow candidates only, no promoted head
        if (r?.p == null) error = 'Head server unreachable or no passed head';
      } else if (target.kind === 'model') {
        const provider = state.providers.find((p) => p.id === target.provider)!;
        const text = await localComplete(
          provider, target.model,
          'You judge one reply in a review. Answer with exactly one word: YES or NO.',
          withMode(target.model, mode, `Question: ${def.question}\n\n${c.state}\n\nAnswer YES or NO.`),
          { timeoutMs: 180_000, temperature: 0, useCase: def.useCase },
        );
        got = parseYesNo(text);
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    return { id: c.id, expected: c.expected, got, stratum: c.stratum, ok: got === c.expected, latencyMs: Date.now() - started, error };
  }
  if (def.kind === 'converge') {
    const card = modelRegistry().services?.[def.useCase];
    const api = card?.api ? findApiBySlug(card.api) : undefined;
    if (!api) return { id: c.id, ok: false, error: 'Think Tank service is not set up' };
    try {
      const { done } = dispatchApiRequest(api, { taskTitle: c.question.slice(0, 120), customParameters: { task: c.question, callerRef: `exam:${c.id}` } });
      const req = await done;
      const wf = state.workflows.find((w) => w.id === req.workflowId);
      return {
        id: c.id, ok: req.status === 'completed' && !!wf?.consensusReport?.achieved,
        rounds: wf?.rounds.length ?? null, minutes: req.durationMs ? Math.round(req.durationMs / 6000) / 10 : null,
        latencyMs: req.durationMs ?? null, error: req.status === 'completed' ? null : req.error ?? req.status,
        detail: { requestId: req.id, workflowId: req.workflowId },
      };
    } catch (e) {
      return { id: c.id, ok: false, latencyMs: Date.now() - started, error: e instanceof Error ? e.message : String(e) };
    }
  }
  return { id: c.id, ok: false, error: 'unsupported exam/target' };
}

/** The owner's word over the local judge's, on one case of a rated exam. */
export function overrule(runId: string, caseId: string, ok: boolean): ExamRun | string {
  const r = state.examRuns.find((x) => x.id === runId), c = r?.cases.find((x) => x.id === caseId);
  if (!r || !r.useCase.startsWith('rated.') || !c) return 'No such case in a rated exam.';
  if (r.status === 'running' || r.status === 'queued') return 'This run is still going.';
  if (c.error) return 'That case has no verdict to overrule: it could not be answered or judged.';
  c.judged ??= c.ok;
  c.ok = ok;
  c.overruled = c.ok !== c.judged;
  r.summary = summariseRated(r.cases);
  return r;
}

/** Latest finished run per (use case, target label) — the leaderboard. */
export function leaderboard() {
  const out = new Map<string, ExamRun>();
  for (const r of state.examRuns) {
    if (r.status !== 'done' && r.status !== 'stopped') continue;
    if (!r.cases.length) continue; // a run cancelled before its first case has no result to show
    if (r.cases.every((c) => c.error)) continue; // every case failed to reach the model: an outage, not a score
    const k = `${r.useCase}|${r.label}`;
    if (!out.has(k)) out.set(k, r); // runs are newest-first
  }
  return [...out.values()];
}
