import type { ServiceCall } from './retention.ts';
import { uid } from '../util.ts';

// Shadow answers (owner, 25 Nov 2026): a candidate answers the same real request after the caller already has the
// main model's answer. Checked the same way and kept in their own collection (state.shadowCalls), so they are never in
// service statistics, the Gallery, feedback or a training export. One at a time; it starts only when nothing live runs
// and stops (nothing kept but the skip) when live work or a deploy's drain arrives. Manifold is never shadowed.
export type ShadowCheck = NonNullable<ServiceCall['check']>;
export type ShadowTarget = { provider: string; model: string; stage: string; think?: boolean | string; modeTag?: string };
/** `skipped`: not asked, or stopped, because live work was running. `error`: not measured (machine or checker problem). */
export type ShadowCall = ServiceCall & { shadowOf: string; skipped?: 'busy'; error?: string };
export type ShadowJob = {
  serviceId: string; deploymentKey: string; useCase?: string; primaryId: string; primaryOutput: string; system: string; prompt: string;
  retainDays: number; json: boolean; temperature: number | null; targets: ShadowTarget[];
};
export type ShadowDeps = {
  complete: (t: ShadowTarget, signal: AbortSignal) => Promise<string>;
  save: (c: ShadowCall) => void;
  /** Live work running now (the shadow's own call never counts). */
  busy: () => number;
  /** The service's own check; without one the answer is kept but never counts as measured. */
  check?: (text: string, signal: AbortSignal) => Promise<ShadowCheck>;
  pollMs?: number;
};

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);
/** The model itself gave no usable answer (a real failure); anything else is the machine's problem (not measured). */
const modelFailed = (e: unknown) => e instanceof Error && (e.name === 'TimeoutError' || /empty completion|whole answer budget/.test(e.message));

let running = 0; // ponytail: one global shadow slot; per-machine slots if shadows ever queue up
export const shadowsRunning = () => running;

export async function runShadow(job: ShadowJob, d: ShadowDeps): Promise<{ ran: number; skipped?: string; primaryCheck?: ShadowCheck }> {
  if ([job.serviceId, job.deploymentKey, job.useCase].some((x) => x?.startsWith('manifold.'))) return { ran: 0, skipped: 'manifold' };
  const targets = job.targets.filter((t) => t.stage === 'shadow');
  if (!targets.length) return { ran: 0 };
  const row = (t: ShadowTarget, x: Pick<ShadowCall, 'output' | 'latencyMs'> & Partial<ShadowCall>): ShadowCall => {
    const at = new Date();
    return {
      id: uid('shd'), shadowOf: job.primaryId, service: job.serviceId, caller: 'shadow', callerRef: null,
      at: at.toISOString(), expiresAt: new Date(at.getTime() + job.retainDays * 86_400_000).toISOString(),
      model: t.model, provider: t.provider, usedFallback: false, input: { system: job.system, prompt: job.prompt },
      options: { json: job.json, temperature: job.temperature, think: t.think ?? null }, ...x,
    };
  };
  const skip = (list: ShadowTarget[]) => list.forEach((t) => d.save(row(t, { skipped: 'busy', input: { system: '', prompt: '' }, output: '', latencyMs: 0 })));
  if (running || d.busy() > 0) {
    skip(targets);
    return { ran: 0, skipped: 'busy' };
  }
  running = 1;
  const stop = new AbortController(), signal = stop.signal;
  const watch = setInterval(() => { if (d.busy() > 0) stop.abort(); }, d.pollMs ?? 250);
  let primaryCheck: ShadowCheck | undefined, ran = 0;
  try {
    primaryCheck = await d.check?.(job.primaryOutput, signal).catch(() => undefined); // a checker problem = not measured
    for (const t of targets) {
      if (signal.aborted) break;
      const started = Date.now();
      let output = '', error: string | undefined, check: ShadowCheck | undefined;
      try { output = await d.complete(t, signal); } catch (e) {
        error = msg(e);
        if (modelFailed(e)) check = { pass: false, compiles: null, rulesBroken: [] };
      }
      const latencyMs = Date.now() - started; // the model's own time, not the check's
      if (output && !signal.aborted) {
        try { check = await d.check?.(output, signal); } catch (e) { error = `check did not run: ${msg(e)}`; }
      }
      if (signal.aborted) break;
      d.save(row(t, { output, latencyMs, ...(check ? { check } : {}), ...(error ? { error } : {}) }));
      ran++;
    }
    if (!signal.aborted) return { ran, primaryCheck };
    skip(targets.slice(ran));
    return { ran, skipped: 'busy', ...(ran ? { primaryCheck } : {}) };
  } finally {
    clearInterval(watch);
    running = 0;
  }
}
