import type { ServiceCall } from './retention.ts';
import { uid } from '../util.ts';

// Shadow answers (owner, 25 Nov 2026): a candidate answers the same real request after the caller already has the
// main model's answer. Recorded beside it, checked the same way, never returned, never trained on (no feedback, so
// trainingRows never picks it up). One at a time and only while no live call runs, so it never slows live work.
// Manifold is never shadowed.
export type ShadowCheck = { pass: boolean; compiles: boolean | null; rulesBroken: string[] };
export type ShadowJob = {
  serviceId: string; deploymentKey: string; primaryId: string; primaryOutput: string; system: string; prompt: string;
  retainDays: number; candidates: Array<{ provider: string; model: string; stage: string; think?: string }>;
};
export type ShadowDeps = {
  complete: (provider: string, model: string, system: string, prompt: string, think?: string) => Promise<string>;
  save: (c: ServiceCall & { shadowOf: string }) => void;
  busy: () => number;
  cloud: (provider: string) => boolean;
  check?: (text: string) => Promise<ShadowCheck>;
};

const FAILED: ShadowCheck = { pass: false, compiles: null, rulesBroken: [] };
let running = false; // ponytail: one global shadow slot; per-machine slots if shadows ever queue up
/** Requests not shadowed because something else was running (lost samples stay visible). */
export const shadowSkips: Record<string, number> = {};

export async function runShadow(job: ShadowJob, d: ShadowDeps): Promise<{ ran: number; skipped?: string; primaryCheck?: ShadowCheck }> {
  if (job.serviceId.startsWith('manifold.') || job.deploymentKey.startsWith('manifold.')) return { ran: 0, skipped: 'manifold' };
  const targets = job.candidates.filter((c) => c.stage === 'shadow' && !d.cloud(c.provider));
  if (!targets.length) return { ran: 0 };
  if (running || d.busy() > 0) {
    shadowSkips[job.serviceId] = (shadowSkips[job.serviceId] ?? 0) + 1;
    return { ran: 0, skipped: 'busy' };
  }
  running = true;
  try {
    const primaryCheck = d.check ? await d.check(job.primaryOutput).catch(() => FAILED) : undefined;
    for (const t of targets) {
      const started = Date.now();
      const output = await d.complete(t.provider, t.model, job.system, job.prompt, t.think).catch(() => '');
      const check = d.check ? (output ? await d.check(output).catch(() => FAILED) : FAILED) : undefined;
      const at = new Date();
      d.save({
        id: uid('shd'), shadowOf: job.primaryId, service: job.serviceId, caller: 'shadow', callerRef: null,
        at: at.toISOString(), expiresAt: new Date(at.getTime() + job.retainDays * 86_400_000).toISOString(),
        model: t.model, provider: t.provider, usedFallback: false, input: { system: job.system, prompt: job.prompt },
        options: { json: false, temperature: null, think: t.think ?? null }, output, latencyMs: Date.now() - started,
        ...(check ? { check } : {}),
      });
    }
    return { ran: targets.length, primaryCheck };
  } finally {
    running = false;
  }
}
