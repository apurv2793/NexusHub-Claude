import type { MachineCount, MachineState } from '../../../../shared/machines.ts';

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

/**
 * Turn an engine error into a sentence the owner can act on. The raw message
 * is still shown underneath — this only adds the plain-language reading.
 */
export function explainFailure(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('usage limit') || m.includes('quota') || m.includes('billing')) {
    return 'A model provider refused because its plan has run out of usage for now (for Kimi: the monthly quota). Top up or wait for the quota to reset, or use a panel without that agent.';
  }
  if (m.includes('403') || m.includes('401') || m.includes('auth')) {
    return 'A model provider rejected the login. Check that you are still signed in to it (e.g. the Kimi CLI) or that its API key is right.';
  }
  if (m.includes('timeout') || m.includes('timed out') || m.includes('aborted')) {
    return 'A model took too long to answer. The machine may be busy or asleep — check Fleet and try again.';
  }
  if (m.includes('econnrefused') || m.includes('fetch failed') || m.includes('unreachable') || m.includes('enotfound')) {
    return "A model server couldn't be reached. Check that it's running — Fleet shows which one is offline.";
  }
  if (m.includes('unknown providerid')) {
    return 'An agent points at a model provider that no longer exists. Edit the panel to use another provider.';
  }
  return 'The debate stopped because of an error. The technical message is below.';
}

/** Who wrote the final answer — shown on every answer (honesty principle). */
export function writtenBy(method?: string, model?: string): string | null {
  switch (method) {
    case 'kimi_judge': return `Written by Kimi${model ? ` (${model})` : ''} from the full debate.`;
    case 'local_judge': return `Written by ${model ?? 'a local model'} from the full debate.`;
    case 'extraction_fallback': return "Stitched together from the agents' own words — no model was available to write a summary, so treat the lists below with care.";
    default: return null;
  }
}

/** Debate styles in plain words. */
export const protocolName: Record<string, string> = {
  converge: 'Draft & sign-off',
  delphi: 'Independent rounds (Delphi)',
  dialectic: 'Argue it out',
  red_teaming: 'Attack & defend',
  task_decomposition: 'Break it down',
};

export const voteWord: Record<string, string> = { endorse: 'signs', amend: 'signs with changes', object: 'objects', none: 'no vote' };

export function ago(iso?: string | null): string {
  if (!iso) return '—';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return dateUae(iso);
}

// Dates the UAE way, everywhere (UI audit D3): 15 Nov 2026, in UAE time.
const UAE_DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Dubai' });
const UAE_TIME = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Dubai' });

/** "15 Nov 2026" ("—" when there is no date). */
export function dateUae(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : UAE_DATE.format(d);
}

/** "15 Nov 2026, 18:50" (UAE time). */
export function dateTimeUae(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : `${UAE_DATE.format(d)}, ${UAE_TIME.format(d)}`;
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

// ---------------------------------------------------------------- machines (one count everywhere, UI audit H2)


export const machineWord: Record<MachineState, { label: string; tone: Tone }> = {
  online: { label: 'Online', tone: 'good' },
  struggling: { label: 'Struggling', tone: 'attention' },
  down: { label: 'Down', tone: 'bad' },
  not_checked: { label: 'Not checked yet', tone: 'neutral' },
  switched_off: { label: 'Switched off', tone: 'neutral' },
};

/** "3 of 3 machines online" — the one sentence every screen uses. */
export function machinesSentence(c: MachineCount): string {
  const head = `${c.online} of ${c.counted} ${c.counted === 1 ? 'machine' : 'machines'} online`;
  const down = c.down.length ? ` · not answering: ${c.down.map((r) => machineName[r.id] ?? r.name).join(', ')}` : '';
  return head + down;
}

/** Why a machine is switched off, in words. */
export function switchedOffWhy(offBecause?: 'local_only' | 'disabled'): string {
  return offBecause === 'local_only'
    ? 'Switched off on purpose: this NexusHub runs local models only.'
    : 'Switched off in its settings. Not counted as a failure.';
}

/** Everyday names for the three machines (the registry name stays in the tooltip). */
export const machineName: Record<string, string> = {
  'ollama-419c': '419c · big GPU box',
  'ollama-macbook': 'Mac · Ollama',
  'lmstudio-macbook': 'Mac · LM Studio',
};

// ---------------------------------------------------------------- Today page

/** Short exam names for one-line results ("Validator exam · Qwen3.8 27B · 90% right"). */
export const examShort: Record<string, string> = {
  'greyspace.unity_code': 'Greyspace C# exam',
  'manifold.heartbeat_assess': 'Heartbeat exam',
  'manifold.strategy_generation': 'Strategy format exam',
  'manifold.supervisor': 'Supervisor exam',
  'manifold.supervisor_check': 'Checker exam',
  'manifold.validator': 'Validator exam',
  'nexushub.decide': 'Think Tank sign-off exam',
  'nexushub.referee.endorse': 'Referee exam',
};
export const examName = (useCase: string, title?: string) => examShort[useCase] ?? title ?? useCase;

/** What an exam's headline number means, in words ("90% right"). */
export const metricWord: Record<string, string> = {
  accuracy: 'right',
  'balanced accuracy': 'right (balanced across answers)',
  'passes Manifold checks': 'passed the checks',
  'passes heartbeat checks': 'passed the checks',
  'passes checker cases': 'judged right',
  'compiles + passes house rules & spec': 'compiled and followed the rules',
  'signed off': 'signed off',
};

/** Why a service call failed, in words (timing-log outcomes). */
export const failWord: Record<string, string> = {
  unavailable: 'no machine free',
  timeout: 'took too long',
  error: 'error',
  bad_json: 'bad answer format',
  inconsistent: 'answer contradicted itself',
  refused: 'refused (not allowed there)',
  cancelled: 'caller hung up',
};

export const workWord: Record<string, string> = {
  service: 'Service call',
  doorway: 'Coding tool',
  debate: 'Debate',
  exam: 'Exam',
};

/** The two coding tools that reach NexusHub through a service ("doorway"). */
export const doorwayName: Record<string, string> = {
  'claude.assist': 'Claude Code',
  'local.chat': 'Qwen Code',
};

/** Hand-off desk task states (Token Plan desk; Kimi CLI lane later). */
export const deskState: Record<string, { label: string; tone: Tone }> = {
  ready: { label: 'Ready for you to run', tone: 'attention' },
  handed_off: { label: 'Running in your terminal', tone: 'live' },
  done: { label: 'Answer collected', tone: 'good' },
  abandoned: { label: 'Abandoned', tone: 'neutral' },
};
