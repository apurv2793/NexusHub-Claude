# Game-code shadow (Inkling beside Laguna) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every real game-code request NexusHub serves with Laguna is also answered by Inkling in the background. Both answers go through the same game check, and NexusHub saves the pair, so the owner can decide on promotion from real work, not only exams.

**Architecture:** A small shadow runner (`server/services/shadow.ts`) starts after the caller already has Laguna's answer. It calls each `stage: "shadow"` candidate listed on the deployment and saves the answer as a `ServiceCall` with `shadowOf` pointing at the real call. When the service has a check, both answers are checked. A new `ashbound.engine_code` maker service and an `ashbound.check` service (which reuses the exam's checker) give Ashbound work a route through NexusHub. One read-only summary endpoint feeds the Models page's side-by-side view (MD-1, built in the design-review build, not here).

**Tech Stack:** TypeScript, Express 5, node:test, the existing `localComplete` model call, the existing `checkAshbound` exam checker.

---

## For the owner (plain language)

**Why this is needed.** "Shadow" means Inkling quietly answers the same real requests Laguna answers, and nobody uses Inkling's answers yet. We compare them afterwards.

**The catch we found.** In 7 weeks NexusHub got only **2** Greyspace game-code requests (last on 4 Nov), and Ashbound sends **none**. Today Claude sessions write Ashbound code directly in the game folder. A recorder alone would sit idle, so this plan also adds an Ashbound "write me a draft" service that those sessions can call.

**What stays the same.**
- The caller always gets Laguna's answer, exactly as today, with no extra wait. Inkling runs after the reply is sent.
- No Manifold request is ever shadowed. The code refuses `manifold.*`, on top of your decision.
- Inkling's answers are never used for anything and never go into training files.
- Inkling waits its turn: it starts only when NexusHub has no other request, debate, exam or chat answer running, one at a time, and is stopped (within about a quarter of a second) when one arrives. Work that goes straight to LM Studio, outside NexusHub, isn't seen. (The exam today showed two models running at once slow each other down.)

**Decisions for you** (my recommendation first):

| # | Question | Options |
|---|---|---|
| G-1 | Where do real game-code requests come from? | **A (rec.)** Ashbound Claude sessions ask NexusHub for each engine draft, then check and fix it (one short rule added to the Ashbound repo, in its own PR). · B Only the 2-a-month Greyspace route, which means almost no data. · C A weekly "practice batch" of new briefs answered by both models (exam-like, not real work). |
| G-2 | When is Inkling ready to promote? | **A (rec.)** After at least 20 real requests: Inkling passes the game check at least as often as Laguna and never breaks the engine rules. You then press Promote (MD-1). · B Your call each time, no fixed bar. |
| G-3 | When to build? | The design review says "finalise every page before any build". This is mostly back-end work, plus one small screen-free summary. **A (rec.)** Build now, back-end only. The Models page view comes with the MD-1 build. · B Wait until every page is final. |

**Owner answers (25 Nov 2026):** G-1 = A (Ashbound sessions ask NexusHub for engine drafts; the Ashbound rule is its own PR, owner OK first) · G-2 = A (≥ 20 real requests, pass rate ≥ Laguna's, no engine-rule breaks, then owner presses Promote) · G-3 = A (build now, back-end only, no screens).

**Not in this plan:** sending a thinking level per call (MD-2, signed off today, so the Inkling "medium" test is now unblocked once that is built), any Models page screen, training, and the bigger Ashbound exam.

---

## File map

| File | Change | Responsibility |
|---|---|---|
| `server/services/shadow.ts` | create | Decide whether to shadow, run the candidate, check both answers, save the pair |
| `server/services/retention.ts` | modify `ServiceCall` | add `shadowOf?` and `check?` fields |
| `server/routes/services.ts` | modify `runModel`, `runCheck` dispatch | queue the shadow after replying; add the `ashbound.check` handler |
| `server/exams/ashbound.ts` | modify | export `ashboundSystemPrompt()` and `ashboundEngineRules()` read from the exam file (one source for the instructions) |
| `server/routes/training.ts` | modify | `GET /api/v1/training/shadow-models` summary |
| `config/model-registry.json` | modify | `ashbound.engine_code` use case, deployment (Laguna main, Ornith backup, Inkling shadow) and two service cards |
| `tests/shadow.test.ts` | create | unit tests for the runner (stubbed model call) |
| `tests/services.test.ts` | modify | `ashbound.check` input validation |

---

### Task 1: Saved-call fields

**Files:** Modify `server/services/retention.ts:18-33`

- [ ] **Step 1: Add the fields** to `interface ServiceCall`, after `latencyMs`:

```ts
  /** Shadow answers (owner, 25 Nov 2026): the real call this one shadows. Never returned to a caller, never trained on. */
  shadowOf?: string;
  /** The service's own check on this answer (e.g. ashbound.check): pass, type check, engine rules broken. */
  check?: { pass: boolean; compiles: boolean | null; rulesBroken: string[] };
```

- [ ] **Step 2:** `npm run lint`. Expected: no errors.

### Task 2: One source for the Ashbound instructions

**Files:** Modify `server/exams/ashbound.ts` (append)

- [ ] **Step 1: Append**

```ts
const examFile = () => JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'exams', 'ashbound.engine_code.json'), 'utf8'));
/** The exam's instructions are the live service's instructions too, so exam scores describe live behaviour. */
export const ashboundSystemPrompt = (): string => examFile().system;
export const ashboundEngineRules = (): AshRule[] => examFile().engineRules ?? [];

/** Live check for one engine file: block, engine rules, type check (no brief-specific parts or behaviour). */
export async function checkAshboundFile(text: string, filePath: string) {
  if (!/^src\/[\w./-]+\.tsx?$/.test(filePath) || filePath.includes('..')) throw new Error('path must be a .ts/.tsx file under src/');
  const r = await checkAshbound(text, { id: 'live', kind: 'live', path: filePath, prompt: '' }, { engineRules: ashboundEngineRules() });
  return { pass: r.codeBlock && r.rulesClean && r.compiles !== false, compiles: r.compiles, rulesBroken: r.rulesBroken, compileErrors: r.compileErrors, note: r.behaviourNote };
}
```

- [ ] **Step 2: Test.** Add to `tests/ashbound-exam.test.ts`:

```ts
test('live check: engine rule broken is caught; bad path refused', async () => {
  const { checkAshboundFile } = await import('../server/exams/ashbound.ts');
  const r = await checkAshboundFile("```ts\nexport const x = Math.random();\n```", 'src/engine/x.ts');
  assert.equal(r.pass, false);
  assert.ok(r.rulesBroken.length > 0);
  await assert.rejects(checkAshboundFile('```ts\n```', '../etc/x.ts'));
});
```

- [ ] **Step 3:** `npx tsx --test tests/ashbound-exam.test.ts`. Expected: 7/7 pass.
- [ ] **Step 4:** Commit `feat(ashbound): live file check + shared instructions`.

### Task 3: Shadow runner

**Files:** Create `server/services/shadow.ts`, create `tests/shadow.test.ts`

- [ ] **Step 1: Write the failing tests** (`tests/shadow.test.ts`)

```ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runShadow, type ShadowJob } from '../server/services/shadow.ts';

const job = (over: Partial<ShadowJob> = {}): ShadowJob => ({
  serviceId: 'ashbound.engine_code', deploymentKey: 'ashbound.engine_code', primaryId: 'req-1', primaryOutput: 'P',
  system: 's', prompt: 'p', retainDays: 90, candidates: [{ provider: 'ollama-macbook', model: 'inkling-2-mini:latest', stage: 'shadow' }],
  ...over,
});
const deps = (saved: any[], busy = 0) => ({
  complete: async () => 'S', save: (c: any) => saved.push(c), busy: () => busy, cloud: () => false,
  check: async (t: string) => ({ pass: t === 'S', compiles: true, rulesBroken: [] }),
});

test('shadow: saves the candidate answer linked to the real call, both checked', async () => {
  const saved: any[] = [];
  const out = await runShadow(job(), deps(saved));
  assert.equal(out.ran, 1);
  assert.equal(saved[0].shadowOf, 'req-1');
  assert.equal(saved[0].model, 'inkling-2-mini:latest');
  assert.deepEqual(saved[0].check, { pass: true, compiles: true, rulesBroken: [] });
  assert.equal(out.primaryCheck?.pass, false);
});

test('shadow: never for Manifold, never while live work runs, never on a cloud provider', async () => {
  const saved: any[] = [];
  assert.equal((await runShadow(job({ serviceId: 'manifold.supervisor' }), deps(saved))).skipped, 'manifold');
  assert.equal((await runShadow(job(), deps(saved, 1))).skipped, 'busy');
  assert.equal((await runShadow(job(), { ...deps(saved), cloud: () => true })).ran, 0);
  assert.equal(saved.length, 0);
});

test('shadow: a failing candidate is recorded as a failed shadow, never thrown', async () => {
  const saved: any[] = [];
  const out = await runShadow(job(), { ...deps(saved), complete: async () => { throw new Error('timeout'); } });
  assert.equal(out.ran, 1);
  assert.equal(saved[0].output, '');
  assert.equal(saved[0].check.pass, false);
});
```

- [ ] **Step 2:** `npx tsx --test tests/shadow.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement** `server/services/shadow.ts`

```ts
import type { ServiceCall } from './retention.ts';
import { uid } from '../util.ts';

// Shadow answers (owner, 25 Nov 2026): a candidate answers the same real request after the caller already has the
// main model's answer. Recorded beside it, checked the same way, never returned, never trained on. One at a time and
// only while no live call runs, so it never slows live work. Manifold is never shadowed.
export type ShadowCheck = { pass: boolean; compiles: boolean | null; rulesBroken: string[] };
export type ShadowJob = {
  serviceId: string; deploymentKey: string; primaryId: string; primaryOutput: string; system: string; prompt: string;
  retainDays: number; candidates: Array<{ provider: string; model: string; stage: string }>;
};
export type ShadowDeps = {
  complete: (provider: string, model: string, system: string, prompt: string) => Promise<string>;
  save: (c: ServiceCall & { shadowOf: string }) => void;
  busy: () => number;
  cloud: (provider: string) => boolean;
  check?: (text: string) => Promise<ShadowCheck>;
};

let running = false; // ponytail: one global shadow slot; per-machine slots if shadows ever queue up
export const shadowSkips: Record<string, number> = {};

export async function runShadow(job: ShadowJob, d: ShadowDeps): Promise<{ ran: number; skipped?: string; primaryCheck?: ShadowCheck }> {
  const skip = (why: string) => { shadowSkips[job.serviceId] = (shadowSkips[job.serviceId] ?? 0) + 1; return { ran: 0, skipped: why }; };
  if (job.serviceId.startsWith('manifold.') || job.deploymentKey.startsWith('manifold.')) return { ran: 0, skipped: 'manifold' };
  const targets = job.candidates.filter((c) => c.stage === 'shadow' && !d.cloud(c.provider));
  if (!targets.length) return { ran: 0 };
  if (running || d.busy() > 0) return skip('busy');
  running = true;
  try {
    const primaryCheck = d.check ? await d.check(job.primaryOutput).catch(() => undefined) : undefined;
    for (const t of targets) {
      const started = Date.now();
      const output = await d.complete(t.provider, t.model, job.system, job.prompt).catch(() => '');
      const check = d.check ? await d.check(output).catch(() => ({ pass: false, compiles: null, rulesBroken: [] })) : undefined;
      const at = new Date();
      d.save({
        id: uid('shd'), shadowOf: job.primaryId, service: job.serviceId, caller: 'shadow', callerRef: null,
        at: at.toISOString(), expiresAt: new Date(at.getTime() + job.retainDays * 86_400_000).toISOString(),
        model: t.model, provider: t.provider, usedFallback: false, input: { system: job.system, prompt: job.prompt },
        options: { json: false, temperature: null }, output, latencyMs: Date.now() - started,
        ...(check ? { check: output ? check : { pass: false, compiles: null, rulesBroken: [] } } : {}),
      });
    }
    return { ran: targets.length, primaryCheck };
  } finally {
    running = false;
  }
}
```

- [ ] **Step 4:** `npx tsx --test tests/shadow.test.ts`. Expected: 3/3 pass.
- [ ] **Step 5:** Commit `feat(shadow): runner that records candidate answers beside real calls`.

### Task 4: Wire the runner into model services, add `ashbound.check`

**Files:** Modify `server/routes/services.ts` (`runModel` after `res.json(...)`, dispatch at line ~522)

- [ ] **Step 1: In `runModel`**, right after the `res.json({...})` of a successful call (inside `try`, after the reply is sent), add:

```ts
    // Shadow (owner, 25 Nov 2026): candidates answer the same request after the caller has this answer.
    const cands = deployments()[c.deployment!]?.candidates ?? [];
    if (!pin && !badJson && cands.some((x) => x.stage === 'shadow')) {
      const primary = state.serviceCalls.find((x) => x.id === requestId);
      const filePath = typeof input.path === 'string' ? input.path : null;
      setImmediate(() => void runShadow(
        { serviceId: id, deploymentKey: c.deployment!, primaryId: requestId, primaryOutput: text, system: system || 'You are a helpful assistant.', prompt, retainDays: c.retainDays ?? 30, candidates: cands },
        {
          complete: (prov, model, sys, p) => localComplete(state.providers.find((x) => x.id === prov)!, model, sys, p, { useCase: id, timeoutMs: c.deadlineSeconds * 1000, maxTokens }),
          save: (s) => state.serviceCalls.push(s),
          busy: liveCallsInFlight,
          cloud: (prov) => { const p = state.providers.find((x) => x.id === prov); return !p || isCloudProvider(p); },
          check: c.shadowCheck === 'ashbound.check' && filePath ? (t) => checkAshboundFile(t, filePath) : undefined,
        },
      ).then((r) => { if (primary && r.primaryCheck) primary.check = r.primaryCheck; }));
    }
```

Imports to add: `runShadow` from `../services/shadow.ts`, `checkAshboundFile` from `../exams/ashbound.ts`, `isCloudProvider` from `../modelRegistry.ts`. Add `shadowCheck?: string;` to `ServiceCard` in `server/modelRegistry.ts`. Also: when `system` is empty and the card has `systemFromExam: "ashbound"`, use `ashboundSystemPrompt()`, so callers get the v1.2 instructions by default (add `systemFromExam?: 'ashbound'` to `ServiceCard`).

- [ ] **Step 2: `ashbound.check` handler.** Next to `runCheck`:

```ts
/** ashbound.check: one engine file → block, engine rules, type check inside a throwaway copy of the game. */
async function runAshboundCheck(req: Request, res: Response, id: string) {
  authorise(req, id);
  const { path: filePath, text } = req.body?.input ?? {};
  if (typeof filePath !== 'string' || typeof text !== 'string' || text.length > 200_000) throw new GatewayError(400, 'input must be {path: "src/…/file.ts", text: "<answer with one ```ts block>"} (under 200 KB).');
  const started = Date.now();
  let result;
  try { result = await checkAshboundFile(text, filePath); } catch (e) { throw new GatewayError(400, e instanceof Error ? e.message : String(e)); }
  res.json({ service: id, requestId: uid('req'), status: 'ok', result, confidence: null, provenance: { model: null, provider: null, layer: 'engine rules + game TypeScript', latencyMs: Date.now() - started }, error: null });
}
```

Dispatch: `if (c.kind === 'check') return await (req.params.id === 'ashbound.check' ? runAshboundCheck : runCheck)(req, res, req.params.id);`

- [ ] **Step 3: Test** in `tests/services.test.ts`:

```ts
test('ashbound.check refuses a path outside src/ with a 400 and a reason', async () => {
  const r = await call(BASE, 'POST', '/v1/services/ashbound.check', { input: { path: '../x.ts', text: '```ts\n```' } }, KEY);
  assert.equal(r.status, 400);
  assert.match(JSON.stringify(r.body), /under src\//);
});
```

(Use the file's existing caller-key setup for `KEY`. If `ashbound.check` needs its own key, issue one the same way the file does for `greyspace.check`.)

- [ ] **Step 4:** `npm run lint && npx tsx --test tests/services.test.ts tests/shadow.test.ts`. Expected: all pass.
- [ ] **Step 5:** Commit `feat(services): shadow after reply; ashbound.check`.

### Task 5: Registry: Ashbound service, deployment, shadow candidate

**Files:** Modify `config/model-registry.json` (rewrite with `json.dumps(indent=2, ensure_ascii=False)`, which round-trips the file exactly)

- [ ] **Step 1: Add**
  - `useCases["ashbound.engine_code"]`: `{ "product": "ASHBOUND VAULTS", "description": "Write one engine TypeScript file to a brief (owner, 25 Nov 2026: game baseline is the Ashbound modular engine)" }`
  - `deployments["ashbound.engine_code"]`: primary `lmstudio-macbook / poolside/laguna-s-2.1`, fallbacks `[ollama-419c / ornith-1.5:35b]`, `stage: "live"`, `candidates: [{ provider: "ollama-macbook", model: "inkling-2-mini:latest", stage: "shadow", notes: "Owner 25 Nov 2026: Inkling candidate maker; promote by owner only (bar G-2)." }]`
  - `services["ashbound.engine_code"]`: `{ label: "Ashbound engine draft (maker)", kind: "model", deployment: "ashbound.engine_code", deadlineSeconds: 600, stage: "live", concurrency: 1, retainDays: 90, systemFromExam: "ashbound", shadowCheck: "ashbound.check", dataRule: "Local models only. Calls kept 90 days (brief, code, check) as training material; shadow answers kept beside them, never trained on.", notes: "input {prompt, path}. Flow: ashbound.engine_code → ashbound.check → caller fixes/integrates." }`
  - `services["ashbound.check"]`: `{ label: "Ashbound check (engine rules + type check)", kind: "check", stage: "live", deadlineSeconds: 240, dataRule: "No model. Reads the game, type-checks in a temp copy; the game folder is never written." }`
- [ ] **Step 2:** `npx tsx --test tests/model-lifecycle.test.ts tests/services.test.ts`. Expected: pass.
- [ ] **Step 3:** Commit `feat(registry): ashbound.engine_code + ashbound.check, Inkling in shadow`.

### Task 6: Shadow summary endpoint (feeds MD-1's side-by-side)

**Files:** Modify `server/routes/training.ts`

- [ ] **Step 1: Add**

```ts
/** Shadow answers vs the real ones, per service and model (measured only; "—" in the UI when n = 0). */
export function shadowModelsSummary(calls = state.serviceCalls) {
  const byId = new Map(calls.map((c) => [c.id, c]));
  const out: Record<string, { pairs: number; skipped: number; models: Record<string, { n: number; passed: number; checked: number; medianMs: number | null }> }> = {};
  const lat: Record<string, number[]> = {};
  const bump = (svc: string, c: ServiceCall) => {
    const m = (out[svc].models[c.model] ??= { n: 0, passed: 0, checked: 0, medianMs: null });
    m.n++; if (c.check) { m.checked++; if (c.check.pass) m.passed++; }
    (lat[`${svc}|${c.model}`] ??= []).push(c.latencyMs);
  };
  for (const s of calls.filter((c) => c.shadowOf)) {
    const p = byId.get(s.shadowOf!);
    if (!p) continue;
    out[s.service] ??= { pairs: 0, skipped: shadowSkips[s.service] ?? 0, models: {} };
    out[s.service].pairs++; bump(s.service, p); bump(s.service, s);
  }
  for (const [k, v] of Object.entries(lat)) { const [svc, model] = k.split('|'); v.sort((a, b) => a - b); out[svc].models[model].medianMs = v[Math.floor(v.length / 2)]; }
  return out;
}
```

Route: `app.get('/api/v1/training/shadow-models', (_req, res) => res.json(shadowModelsSummary()));` (admin-guarded like its neighbours). Imports: `shadowSkips` from `../services/shadow.ts`, `ServiceCall` type.

- [ ] **Step 2: Test** (append to `tests/shadow.test.ts`):

```ts
test('summary pairs each shadow with its real call', async () => {
  const { shadowModelsSummary } = await import('../server/routes/training.ts');
  const base = { service: 'ashbound.engine_code', caller: 'x', callerRef: null, at: '', expiresAt: '', provider: 'p', usedFallback: false, input: { system: '', prompt: '' }, options: { json: false, temperature: null }, output: '' };
  const s = shadowModelsSummary([
    { ...base, id: 'r1', model: 'laguna', latencyMs: 10, check: { pass: true, compiles: true, rulesBroken: [] } },
    { ...base, id: 's1', shadowOf: 'r1', model: 'inkling', latencyMs: 30, check: { pass: false, compiles: false, rulesBroken: [] } },
  ] as any);
  assert.equal(s['ashbound.engine_code'].pairs, 1);
  assert.equal(s['ashbound.engine_code'].models.laguna.passed, 1);
  assert.equal(s['ashbound.engine_code'].models.inkling.passed, 0);
});
```

- [ ] **Step 3:** `npx tsx --test tests/shadow.test.ts`. Expected: 4/4 pass.
- [ ] **Step 4:** Commit `feat(training): shadow-models summary`.

### Task 7: Check, then owner gates

- [ ] **Step 1:** `npm run lint && npm test`. Expected: all pass (build `web` first so the UI-fallback test can find the pages).
- [ ] **Step 2: SIT check** (`bash scripts/sit.sh <branch>`, with a separate `SIT_WORKTREE` so the design-review session's test copy isn't moved): send one `ashbound.engine_code` request with `path: "src/engine/xpCurve.ts"`. Expected: an immediate Laguna reply. Within ~1 minute `/api/v1/training/shadow-models` shows 1 pair, with a check result on both answers. Stop the SIT afterwards.
- [ ] **Step 3:** Push the branch to `claude`. Open the PR **only on the owner's word**, and merge or deploy only on the owner's word.
- [ ] **Step 4 (only if G-1 = A, separate PR in Ashbound-Vaults, owner OK first):** add one rule to its CLAUDE.md: "For new or rewritten engine files, ask NexusHub `ashbound.engine_code` for the draft (input `{prompt, path}`), run `ashbound.check`, then fix and integrate. The draft is a starting point, not a commit."

## Self-review notes
- Manifold is refused in two places: the runner (`manifold.` prefix) and the registry (no Manifold deployment lists Inkling).
- Shadow answers never get feedback, because callers only know the real request id. So `trainingRows` (which needs feedback) can't export them.
- Measured numbers only. The summary returns counts. The UI shows "—" when a model has no pairs.
- Known ceiling: one global shadow slot, and busy calls are skipped, not queued. Skips are counted, so lost samples are visible.

---

## Corrections, 1 Dec 2026 (owner: "Yes, fix them")

A recheck of PR 209 found the recorder was not ready. Where the tasks above differ, the code and this list are right.

| Was wrong | Now |
|---|---|
| Checked for other work only once, and only service calls | Watches the whole time, counts every kind of local model work and a deploy's drain, and stops Inkling |
| Not counted as busy | `busy.shadow` in the health report; a deploy waits for it, then its drain stops it |
| "Could not check" counted as a pass | `pass` is null; the pair never counts towards the 20 |
| A broken machine or checker counted as Inkling failing | Recorded as not measured, with the reason. A timeout or an empty answer is still a failure |
| Shadow answers in `service_calls` | Own table `shadow_calls`: not in statistics, the Gallery, feedback or training exports |
| Different settings from the real call | Same temperature, JSON shape, length, time limit and thinking rule. Inkling's level is set: high |
| Saved time included the check | The model's own time only |
| `..` in a path became a false failure | Refused (400) |
| Skips lost at a restart; pairs beside a backup or an older main model counted; thinking levels mixed | Skips are kept; only the current main model's pairs count; each level is its own row |

Known limits: work sent straight to LM Studio or Ollama is not seen; a stopped model stays in memory until Ollama unloads it; requests Laguna itself could not answer are not compared (nothing is kept for them).
