// Plain words for states, shared by both worlds and the HUD (same meaning as studio/lib/words.ts).
import type { ScoringSource, Vote } from './types.ts';

export const RUN: Record<string, string> = {
  pending: 'Not started', running: 'Debating', awaiting_input: 'Needs your answer', paused: 'Paused',
  completed: 'Finished', failed: 'Failed', cancelled: 'Cancelled',
};

export const VERDICT: Record<string, { word: string; color: string }> = {
  reached: { word: 'Agreement reached', color: 'var(--gn)' },
  partial: { word: 'Partial agreement', color: 'var(--am)' },
  impasse: { word: 'No agreement', color: 'var(--fail)' },
};

const SOURCES: Record<ScoringSource, { short: string; measured: boolean }> = {
  laya: { short: 'Laya referee', measured: true },
  judge_llm: { short: 'Judge model', measured: true },
  unavailable: { short: 'Not measured', measured: false },
  dry_run: { short: 'Practice run', measured: false },
};

/** Who measured a score, and whether it counts as a measurement at all. */
export function srcOf(k?: string): { short: string; measured: boolean } {
  return (k && SOURCES[k as ScoringSource]) || { short: 'Unknown source', measured: false };
}

export const VOTE_WORD: Record<Vote, string> = { endorse: 'signs', amend: 'signs with changes', object: 'objects', none: 'no vote' };

/** Deterministic 0..1 from a string (FNV-1a). Used only for looks (class choice), never for data. */
export function hsh(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}
