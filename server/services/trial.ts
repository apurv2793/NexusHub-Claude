import { deployments, isExcluded, isYugaModel, modelRegistry, type DeploymentTarget } from '../modelRegistry.ts';
import { headlineFor } from '../exams/headline.ts';
import { leaderboard, loadExams } from '../exams/runner.ts';
import { isModel, ratedBlock } from './ratedGate.ts';
import { levelOf } from '../../shared/thinkLevels.ts';
import { trialVerdict, type Verdict } from '../../shared/trial.ts';

// Phase 8b (MD-1 A): the trial lane and the promote gate. A job's exam is the one named like the job, else its use
// case's. Scores are the newest finished exam run for that model at that thinking level (no level = its default).
type T = { model: string; think?: string };
const strip = (m: string) => m.replace(/:latest$/, '');
const entryOf = (m: string) => modelRegistry().models[m] ?? modelRegistry().models[strip(m)];
const sameRow = (a: T, b: T) => strip(a.model) === strip(b.model) && levelOf(a, entryOf(a.model)) === levelOf(b, entryOf(b.model));
const pctText = (v: number) => `${Math.round(v * 100)}%`;

export function examForJob(key: string): string | null {
  const ex = loadExams().filter((e) => !e.stale).map((e) => e.useCase), d = deployments()[key]; // phase 9: a stale exam decides nothing
  return ex.includes(key) ? key : d?.useCase && ex.includes(d.useCase) ? d.useCase : null;
}
export function scoreOn(exam: string, t: T): { value: number | null; runId: string } | null {
  const r = leaderboard().find((x) => x.useCase === exam && x.target.kind === 'model' && sameRow(x.target, t));
  if (!r) return null;
  return { value: headlineFor(loadExams().find((e) => e.useCase === exam)?.kind, r.summary).value, runId: r.id };
}

/** Every job a candidate row could take (debate seats and YUGA's jobs left out), beside its current main. */
export function trialJobs(t: T) {
  return Object.entries(deployments())
    .filter(([key, d]) => !key.startsWith('seat.') && !key.startsWith('yuga.') && !(d.primary && isYugaModel(d.primary.model)) && !isExcluded(t.model, key, d.useCase))
    .map(([key, d]) => {
      const exam = examForJob(key), main = d.primary ? (exam ? scoreOn(exam, d.primary) : null) : null, cand = exam ? scoreOn(exam, t) : null;
      const verdict: Verdict = trialVerdict({ current: !!d.primary && sameRow(d.primary, t), exam, main: main?.value ?? null, cand: cand?.value ?? null });
      return { key, useCase: d.useCase ?? key, exam, main: d.primary ? { model: d.primary.model, think: d.primary.think ?? null, label: entryOf(d.primary.model)?.label ?? d.primary.model, value: main?.value ?? null, runId: main?.runId ?? null } : null,
        cand: { value: cand?.value ?? null, runId: cand?.runId ?? null }, verdict };
    });
}

/** Why `t` may not become the main for `key` (null = it may, with the owner's Confirm): it scores lower on the job's exam. */
export function promoteBlock(key: string, t: DeploymentTarget): string | null {
  // Owner, 30 Nov: nor may it do worse on the answers the owner rated (good examples matched, mistakes avoided).
  const rated = ratedBlock(key, `${t.model}${t.think ? ` at "${t.think}"` : ''}`, isModel(t));
  if (rated) return rated;
  const exam = examForJob(key), d = deployments()[key];
  if (!exam || !d?.primary) return null;
  const main = scoreOn(exam, d.primary)?.value ?? null, cand = scoreOn(exam, t)?.value ?? null;
  if (main === null || cand === null || cand >= main) return null;
  return `${t.model}${t.think ? ` at "${t.think}"` : ''} scores lower than the current main on the ${exam} exam (${pctText(cand)} against ${pctText(main)}), so it can't take "${key}".`;
}
