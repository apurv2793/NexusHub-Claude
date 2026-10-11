// The Citadel's debate director: pure rules that turn a debate record into what the world shows.
// Honesty contract (docs/CITADEL-PLAN.md §5): nothing here invents a number. Every value shown is
// read from the record, or is null and rendered as "—".
import type { CAgent, CitadelData, CRound, CTurn, CWorkflow, Vote } from './types.ts';
import { hsh, RUN, srcOf, VERDICT, VOTE_WORD } from './vocab.ts';

/** How a turn looks in the duel. Chosen from the agent's REAL sign-off vote that round; no vote = neutral. */
export type Effect = 'strike' | 'glance' | 'parry' | 'neutral';

const EFFECT_OF: Record<Vote, Effect> = { endorse: 'strike', amend: 'glance', object: 'parry', none: 'neutral' };

export function voteOf(round: CRound | undefined, agentId: string): { vote: Vote; score: number | null } | null {
  const v = round?.ratification?.votes?.find((x) => x.agentId === agentId);
  return v ? { vote: v.vote, score: typeof v.score === 'number' ? v.score : null } : null;
}

export function turnEffect(round: CRound, turn: CTurn): Effect {
  const v = voteOf(round, turn.agentId);
  return v ? EFFECT_OF[v.vote] : 'neutral';
}

/** One effect per turn, per round, in order. */
export function planEffects(d: CWorkflow): Effect[][] {
  return (d.rounds || []).map((r) => (r.turns || []).map((t) => turnEffect(r, t)));
}

/** Measured agreement of a round, or null when nobody measured it (practice run, referee down). */
export function roundAgreement(r: CRound | undefined): number | null {
  if (!r || r.roundConsensusScore == null) return null;
  return srcOf(r.scoringSource).measured ? r.roundConsensusScore : null;
}

export function finalAgreement(d: CWorkflow): number | null {
  const cr = d.consensusReport;
  if (!cr || cr.finalScore == null) return null;
  return srcOf(cr.scoringSource).measured ? cr.finalScore : null;
}

/**
 * Team bar ("disagreement · team HP") after a round: 100 − the round's measured agreement.
 * An unmeasured round leaves the bar where it was (`prev`, which starts as null = "not measured yet").
 */
export function teamBarAfterRound(prev: number | null, r: CRound | undefined): number | null {
  const a = roundAgreement(r);
  return a == null ? prev : 100 - a;
}

export function teamBarAtVerdict(prev: number | null, d: CWorkflow): number | null {
  const a = finalAgreement(d);
  return a == null ? prev : 100 - a;
}

/** Each agent's own sign-off score (0–100) in a round; null when it gave none. Drives hero bars. */
export function heroScores(r: CRound | undefined, agents: CAgent[]): Record<string, number | null> {
  return Object.fromEntries(agents.map((a) => [a.id, voteOf(r, a.id)?.score ?? null]));
}

export interface TeamBarVM {
  /** Label, e.g. "37 / 100" or "— not measured yet". */
  discord: string;
  /** Bar width (0% when unmeasured: an empty bar, never a made-up full one). */
  discordPct: string;
  agree: string;
}

export function teamBarVM(discord: number | null): TeamBarVM {
  if (discord == null) return { discord: '— not measured yet', discordPct: '0%', agree: '—' };
  const d = Math.max(0, Math.min(100, Math.round(discord)));
  return { discord: `${d} / 100`, discordPct: `${d}%`, agree: `${100 - d}%` };
}

/** "Laguna · Knight · ran on poolside/laguna-s-2.1" — the model that really answered, never just the seat name. */
export function speakerLine(heroName: string, className: string, turn: CTurn, agent?: CAgent): string {
  const model = turn.modelId || agent?.modelId || 'unknown model';
  return `${heroName} · ${className} · ran on ${model}`;
}

/** What the speaker says in the dialogue box: the argument's title + first key assertion, trimmed. */
export function dialogueText(turn: CTurn, heroName: string): string {
  let text = (turn.argumentNode?.title || turn.content || '').trim();
  const ka = turn.argumentNode?.keyAssertions;
  if (ka && ka[0]) text += ' — ' + ka[0];
  text = text.replace(new RegExp('^\\s*' + heroName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*[:—-]\\s*', 'i'), '');
  return text.length > 240 ? text.slice(0, 238) + '…' : text;
}

export function roundLine(d: CWorkflow, ri: number, ti: number): string {
  const r = d.rounds[ri];
  return r ? `ROUND ${r.roundNumber}/${d.rounds.length} · TURN ${ti + 1}/${r.turns.length}` : '';
}

export function roundNarration(r: CRound): string {
  const a = roundAgreement(r);
  return `Round ${r.roundNumber}: ${a == null ? 'agreement not measured' : `${a}% agreement`} (${srcOf(r.scoringSource).short}).`;
}

export interface VerdictVM { word: string; color: string; score: string; src: string; status?: string }

export function verdictVM(d: CWorkflow): VerdictVM {
  const cr = d.consensusReport || {};
  const v = (cr.status && VERDICT[cr.status]) || { word: RUN[d.status] || 'Finished', color: 'var(--tx2)' };
  const a = finalAgreement(d);
  return { word: v.word, color: v.color, score: a == null ? '—' : `${a}%`, src: srcOf(cr.scoringSource).short, status: cr.status };
}

export function voteChips(r: CRound | undefined): Array<{ agentId: string; text: string }> {
  return (r?.ratification?.votes || []).map((x) => ({
    agentId: x.agentId,
    text: `${x.agentName} ${VOTE_WORD[x.vote] || x.vote}${x.score == null ? '' : ` · ${x.score}`}`,
  }));
}

/** Hero classes (looks only). Coordinating roles get the mage; the rest a fixed, name-seeded order, unique per party. */
export const CLASS_ORDER = ['knight', 'skwarrior', 'barbarian', 'rogue', 'skrogue', 'ranger', 'skminion', 'skmage'] as const;
export type ClassKey = (typeof CLASS_ORDER)[number] | 'mage';

export function assignClasses(agents: CAgent[]): ClassKey[] {
  const used = new Set<ClassKey>();
  return agents.map((a) => {
    let c: ClassKey | null = /orchestrat|validator|arbiter|coordinat|referee|judge/i.test(`${a.role || ''} ${a.name}`)
      ? (used.has('mage') ? 'skmage' : 'mage')
      : null;
    if (!c) {
      const start = Math.floor(hsh(a.name) * CLASS_ORDER.length);
      for (let k = 0; k < CLASS_ORDER.length; k++) {
        const o = CLASS_ORDER[(start + k) % CLASS_ORDER.length];
        if (!used.has(o)) { c = o; break; }
      }
    }
    const pick: ClassKey = c ?? 'knight';
    used.add(pick);
    return pick;
  });
}

/** One plain sentence about the realm, from measured values only. */
export function statusSentence(D: Pick<CitadelData, 'providers'>): string {
  const pr = D.providers.filter((p) => p.enabled !== false);
  const off = pr.filter((p) => p.status === 'offline');
  if (!pr.length) return 'No model servers are set up yet.';
  if (!off.length) return 'Every model server is up.';
  const names = off.map((p) => p.name.split(' (')[0].split(' — ')[0]).join(' and ');
  return `${pr.length - off.length} of ${pr.length} model servers are up; ${names} ${off.length > 1 ? 'are' : 'is'} offline.`;
}

/** Clarification the agents raised after a round, still unanswered in this replay. */
export function pendingClarification(d: CWorkflow, roundNumber: number, answered: Record<string, boolean>) {
  return (d.clarifications || []).find((c) => c.roundNumber === roundNumber && !answered[c.id]) ?? null;
}
