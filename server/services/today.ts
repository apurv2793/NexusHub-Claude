// The Today page (UI audit 15 Nov 2026, redesign item 2; D4, H1, H3): what each machine is doing now, what needs
// the owner, and the latest results. Pure: every input is passed in, so tests can build any situation.
// Words for the screen are chosen in the web app (studio/lib/words.ts); this returns facts and names only.
import type { ModelProvider, Workflow } from '../../shared/types.ts';
import type { ExamRun } from '../exams/runner.ts';
import type { ServiceCard } from '../modelRegistry.ts';
import type { TimingRow } from './liveMetrics.ts';
import type { ActiveCall } from './activeWork.ts';
import { headlineFor } from '../exams/headline.ts';

/** Coding tools reach NexusHub through these two services ("doorways"). */
export const DOORWAYS = new Set(['claude.assist', 'local.chat']);
const DAY = 86_400_000;
const FAILED_WINDOW = 7 * DAY;
const RECENT_WINDOW = 7 * DAY;
const PER_KIND = 10;

export interface TodayInput {
  now: number;
  workflows: Workflow[];
  examRuns: ExamRun[];
  providers: Array<Pick<ModelProvider, 'id' | 'name' | 'type' | 'status' | 'enabled' | 'apiKeyFile'> & { hasApiKey?: boolean }>;
  services: Record<string, ServiceCard>;
  serviceKeys: Array<{ service: string }>;
  models: Record<string, { label?: string; status?: string }>;
  exams: Array<{ useCase: string; title: string; kind: string; cases?: number }>;
  /** Timing-log rows from the last 24 hours. */
  timings: TimingRow[];
  activeCalls: ActiveCall[];
  /** The machine (provider id) a debate seat runs on now; null when nothing can serve it. */
  seatProvider: (agent: Workflow['agents'][number]) => string | null;
}

export interface Work {
  kind: 'service' | 'doorway' | 'debate' | 'exam';
  id: string;
  title: string;
  /** Service id (service, doorway) or exam use case. */
  ref?: string;
  model?: string | null;
  modelLabel?: string | null;
  startedAt?: string | null;
  progress?: { done: number; total: number; unit: 'case' | 'round' };
  waiting?: boolean;
  viaService?: boolean;
}

export type NeedItem =
  | { kind: 'debate_question'; key: string; at: string; workflowId: string; title: string; questions: number }
  | { kind: 'exam_stopped'; key: string; at: string | null; runId: string; useCase: string; examTitle: string; target: ExamRun['target']; modelLabel: string | null; status: string; done: number; total: number; error: string | null }
  | { kind: 'candidate_ready'; key: string; at: string | null; model: string; modelLabel: string; exams: number }
  | { kind: 'failed_debate'; key: string; at: string; workflowId: string; title: string; error: string | null; viaService: boolean }
  | { kind: 'provider_off'; key: string; at: null; providerId: string; name: string; hasKey: boolean; keyFile: string | null }
  | { kind: 'missing_key'; key: string; at: null; serviceId: string; label: string };

export type RecentItem =
  | { kind: 'exam'; key: string; at: string; runId: string; useCase: string; examTitle: string; model: string | null; modelLabel: string | null; targetLabel: string; metric: string; value: number | null; cases: number; errors: number }
  | { kind: 'debate'; key: string; at: string; workflowId: string; title: string; status: string; verdict: string | null; score: number | null; scoringSource: string | null; viaService: boolean; dryRun: boolean }
  | { kind: 'service_failures'; key: string; at: string; service: string; label: string; calls: number; failed: number; byOutcome: Record<string, number> };

const modelLabelOf = (input: TodayInput, model?: string | null) => (model ? input.models[model]?.label ?? model : null);
const examOf = (input: TodayInput, useCase: string) => input.exams.find((e) => e.useCase === useCase);
const isServiceRun = (w: Workflow) => w.id.startsWith('wf-exec-');
const lastError = (w: Workflow) => [...(w.logs ?? [])].reverse().find((l) => l.level === 'error')?.message ?? null;

/** Work running or waiting now, by machine (provider id). Work on anything else (Laya, the simulator) is `elsewhere`. */
export function workNow(input: TodayInput, machineIds: string[]): { byMachine: Record<string, Work[]>; elsewhere: Work[] } {
  const byMachine: Record<string, Work[]> = Object.fromEntries(machineIds.map((id) => [id, []]));
  const elsewhere: Work[] = [];
  const put = (provider: string | null | undefined, w: Work) => (provider && byMachine[provider] ? byMachine[provider].push(w) : elsewhere.push(w));

  for (const c of input.activeCalls) {
    put(c.provider, {
      kind: DOORWAYS.has(c.service) ? 'doorway' : 'service', id: c.id, ref: c.service,
      title: input.services[c.service]?.label ?? c.service, model: c.model, modelLabel: modelLabelOf(input, c.model), startedAt: c.startedAt,
    });
  }
  for (const w of input.workflows) {
    if (w.status !== 'running') continue;
    const work: Work = {
      kind: 'debate', id: w.id, title: w.title, startedAt: w.updatedAt, viaService: isServiceRun(w),
      progress: { done: Math.max(0, w.currentRound - 1), total: w.maxRounds, unit: 'round' },
    };
    const on = [...new Set(w.agents.map((a) => input.seatProvider(a)).filter((p): p is string => !!p && !!byMachine[p]))];
    if (on.length === 0) elsewhere.push(work);
    for (const p of on) byMachine[p].push(work);
  }
  for (const r of input.examRuns) {
    if (r.status !== 'running' && r.status !== 'queued') continue;
    const model = r.target.kind === 'model' ? r.target.model : null;
    put(r.target.kind === 'model' ? r.target.provider : null, {
      kind: 'exam', id: r.id, ref: r.useCase, title: examOf(input, r.useCase)?.title ?? r.useCase,
      model, modelLabel: model ? modelLabelOf(input, model) : r.label, startedAt: r.startedAt ?? r.queuedAt,
      progress: { done: r.cases.length, total: r.total, unit: 'case' }, waiting: r.status === 'queued',
    });
  }
  return { byMachine, elsewhere };
}

/** Decisions NexusHub knows are waiting for the owner, each backed by a record. Newest first within each kind. */
export function needsYou(input: TodayInput): NeedItem[] {
  const out: NeedItem[] = [];
  const recent = (iso: string | undefined | null, window: number) => !!iso && input.now - Date.parse(iso) <= window;

  // Debates paused on the agents' questions.
  for (const w of input.workflows) {
    if (w.status !== 'awaiting_input') continue;
    out.push({ kind: 'debate_question', key: `q:${w.id}`, at: w.updatedAt, workflowId: w.id, title: w.title, questions: w.clarifications?.find((c) => !c.answer)?.questions.length ?? 0 });
  }

  // Exams that stopped part-way or failed, with no newer run of the same exam on the same model.
  const stopped = input.examRuns
    .filter((r) => (r.status === 'stopped' || r.status === 'failed') && !r.reviewedAt && recent(r.finishedAt ?? r.startedAt ?? r.queuedAt, FAILED_WINDOW))
    .filter((r) => !input.examRuns.some((n) => n !== r && n.useCase === r.useCase && n.label === r.label && n.queuedAt > r.queuedAt));
  for (const r of stopped.slice(0, PER_KIND)) {
    out.push({
      kind: 'exam_stopped', key: `exam:${r.id}`, at: r.finishedAt ?? r.startedAt ?? r.queuedAt, runId: r.id, useCase: r.useCase,
      examTitle: examOf(input, r.useCase)?.title ?? r.useCase, target: r.target, modelLabel: r.target.kind === 'model' ? modelLabelOf(input, r.target.model) : r.label,
      status: r.status, done: r.cases.length, total: r.total, error: r.error ?? null,
    });
  }

  // Candidate models that have sat at least one exam: the owner decides whether to use them.
  for (const [id, m] of Object.entries(input.models)) {
    if (m.status !== 'candidate') continue;
    const done = input.examRuns.filter((r) => r.status === 'done' && r.target.kind === 'model' && r.target.model === id);
    if (!done.length) continue;
    const at = done.map((r) => r.finishedAt ?? r.queuedAt).sort().at(-1) ?? null;
    out.push({ kind: 'candidate_ready', key: `cand:${id}`, at, model: id, modelLabel: m.label ?? id, exams: new Set(done.map((r) => r.useCase)).size });
  }

  // Failed debates (and Think Tank calls) from the last week the owner hasn't looked at yet.
  const failed = input.workflows
    .filter((w) => w.status === 'failed' && !w.reviewedAt && recent(w.updatedAt, FAILED_WINDOW))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const w of failed.slice(0, PER_KIND)) {
    out.push({ kind: 'failed_debate', key: `fail:${w.id}`, at: w.updatedAt, workflowId: w.id, title: w.title, error: lastError(w), viaService: isServiceRun(w) });
  }

  // Providers set up but switched off (e.g. the Alibaba trial). Kimi in local-only mode is off on purpose: not listed.
  for (const p of input.providers) {
    if (p.enabled !== false || p.type === 'simulation') continue;
    out.push({ kind: 'provider_off', key: `prov:${p.id}`, at: null, providerId: p.id, name: p.name, hasKey: !!p.hasApiKey, keyFile: p.apiKeyFile ?? null });
  }

  // Live services nobody can call yet: model and check services need a caller key (workflow services use their API key).
  for (const [id, c] of Object.entries(input.services)) {
    if (c.stage !== 'live' || (c.kind !== 'model' && c.kind !== 'check')) continue;
    if (input.serviceKeys.some((k) => k.service === id)) continue;
    out.push({ kind: 'missing_key', key: `key:${id}`, at: null, serviceId: id, label: c.label });
  }
  return out;
}

/** The latest exams, debates and service failures, newest first. */
export function recentResults(input: TodayInput, limit = 12): RecentItem[] {
  const since = input.now - RECENT_WINDOW;
  const out: RecentItem[] = [];
  for (const r of input.examRuns) {
    if (r.status !== 'done' || !r.finishedAt || Date.parse(r.finishedAt) < since) continue;
    const exam = examOf(input, r.useCase);
    const h = headlineFor(exam?.kind, r.summary as Record<string, any> | null);
    const model = r.target.kind === 'model' ? r.target.model : null;
    out.push({
      kind: 'exam', key: `exam:${r.id}`, at: r.finishedAt, runId: r.id, useCase: r.useCase, examTitle: exam?.title ?? r.useCase,
      model, modelLabel: model ? modelLabelOf(input, model) : null, targetLabel: r.label, metric: h.name, value: h.value,
      cases: r.total, errors: r.cases.filter((c) => c?.error).length,
    });
  }
  for (const w of input.workflows) {
    if ((w.status !== 'completed' && w.status !== 'failed') || Date.parse(w.updatedAt) < since) continue;
    const rep = w.consensusReport;
    out.push({
      kind: 'debate', key: `wf:${w.id}`, at: w.updatedAt, workflowId: w.id, title: w.title, status: w.status,
      verdict: rep?.status ?? null, score: rep?.finalScore ?? null, scoringSource: rep?.scoringSource ?? null, viaService: isServiceRun(w), dryRun: !!w.dryRun,
    });
  }
  const bySvc = new Map<string, TimingRow[]>();
  for (const t of input.timings) bySvc.set(t.service, [...(bySvc.get(t.service) ?? []), t]);
  for (const [service, rows] of bySvc) {
    const bad = rows.filter((r) => r.outcome !== 'ok');
    if (!bad.length) continue;
    const byOutcome: Record<string, number> = {};
    for (const r of bad) byOutcome[r.outcome] = (byOutcome[r.outcome] ?? 0) + 1;
    out.push({
      kind: 'service_failures', key: `svc:${service}`, at: bad.map((r) => r.at).sort().at(-1)!, service,
      label: input.services[service]?.label ?? service, calls: rows.length, failed: bad.length, byOutcome,
    });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}
