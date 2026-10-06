// Plain-language vocabulary for Studio (design doc §1, principle 3).
// One place, so every screen says the same thing for the same state.

export type Tone = 'neutral' | 'live' | 'attention' | 'good' | 'bad';

export const runState: Record<string, { label: string; tone: Tone }> = {
  pending: { label: 'Not started', tone: 'neutral' },
  running: { label: 'Debating', tone: 'live' },
  awaiting_input: { label: 'Needs your answer', tone: 'attention' },
  paused: { label: 'Paused', tone: 'neutral' },
  completed: { label: 'Finished', tone: 'good' },
  failed: { label: 'Failed', tone: 'bad' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

export const verdict: Record<string, { label: string; tone: Tone }> = {
  reached: { label: 'Agreement reached', tone: 'good' },
  partial: { label: 'Partial agreement', tone: 'attention' },
  impasse: { label: 'No agreement', tone: 'bad' },
};

export const providerState: Record<string, { label: string; tone: Tone }> = {
  online: { label: 'Online', tone: 'good' },
  degraded: { label: 'Struggling', tone: 'attention' },
  offline: { label: 'Offline', tone: 'bad' },
  untested: { label: 'Not checked yet', tone: 'neutral' },
};

export const nodeState: Record<string, { label: string; tone: Tone }> = {
  connected: { label: 'Reachable', tone: 'good' },
  idle: { label: 'Not checked yet', tone: 'neutral' },
  offline: { label: 'Unreachable', tone: 'bad' },
};

export const apiState: Record<string, { label: string; tone: Tone }> = {
  active: { label: 'Live', tone: 'good' },
  paused: { label: 'Paused', tone: 'neutral' },
  deprecated: { label: 'Retired', tone: 'neutral' },
};

/** Who produced a score — shown next to every score (honesty principle). */
export const scoreSource: Record<string, { short: string; long: string; measured: boolean }> = {
  laya: { short: 'Laya referee', long: 'Measured by the Laya referee (calibrated).', measured: true },
  judge_llm: { short: 'Judge model', long: 'Estimated by a judge model because the Laya referee was unreachable.', measured: true },
  unavailable: { short: 'Not measured', long: 'Not measured: the referee and the judge model were both unreachable.', measured: false },
  dry_run: { short: 'Practice run', long: 'Practice run on the simulator — agreement is intentionally not measured.', measured: false },
};

export function sourceOf(key?: string) {
  return scoreSource[key ?? ''] ?? { short: 'Unknown source', long: 'The server did not say who produced this score.', measured: false };
}

export function ago(iso?: string | null): string {
  if (!iso) return '—';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

export function duration(ms?: number | null): string {
  if (ms == null) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
