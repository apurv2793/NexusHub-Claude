import type { DebateRound, Workflow } from '../../shared/types.ts';
import * as converge from './converge.ts';

/**
 * Protocol drivers — each debate protocol gets genuinely distinct round
 * structure, prompt framing, context shaping, and termination logic.
 */

export interface ProtocolDriver {
  /** Round title shown in UI/logs. */
  roundTitle(roundNum: number, maxRounds: number): string;
  /** Focus topic injected into agent prompts for this round. */
  focusTopic(roundNum: number, maxRounds: number): string;
  /** Extra protocol-specific instruction appended to agent system prompts. */
  promptModifier(roundNum: number): string;
  /** If true, agents see anonymized peer context (Delphi). */
  anonymizeContext: boolean;
  /** Protocol-specific early termination beyond score>=threshold. */
  shouldTerminateEarly(workflow: Workflow, scoreHistory: number[]): boolean;
  /** Human-readable explanation of the protocol's flow (for UI/API docs). */
  description: string;

  // ---- Optional hooks (used by structured protocols such as converge) ----
  /** What the agent sees instead of peer turns: '' = nothing, null = default context. */
  contextFor?(workflow: Workflow, roundNum: number): string | null;
  /** Replaces the default essay-style output rules for this round. */
  formatRules?(roundNum: number): string;
  /** Whether agents may raise QUESTIONS_FOR_OPERATOR this round (default: yes). */
  allowsQuestions?(roundNum: number): boolean;
  /** Runs after every round's turns, before scoring. */
  afterRound?(workflow: Workflow, round: DebateRound, signal?: AbortSignal): Promise<void>;
  /** Compact digest for the referee, instead of the default turn digest. */
  scoringDigest?(workflow: Workflow, round: DebateRound): string;
  /** Protocol-owned round score (e.g. from per-agent referee checks); null = default scoring. */
  roundScore?(workflow: Workflow, round: DebateRound): { score: number; confidence: number; source: 'laya' } | null;
  /** Protocol-owned stop rule; replaces the score-threshold rule when present. */
  stopDecision?(workflow: Workflow): { stop: boolean; consensus: boolean; reason: string };
}

const dialectic: ProtocolDriver = {
  description: 'Open theses → structured counter-arguments → synthesis. All contributors speak each round; consensus scored after every round.',
  anonymizeContext: false,
  roundTitle: (r, max) =>
    r === 1 ? 'Round 1: Opening Theses & Position Mapping'
    : r === max ? `Round ${r}: Synthesis & Final Alignment`
    : `Round ${r}: Counter-Arguments & Concession Testing`,
  focusTopic: (r, max) =>
    r === 1 ? 'State your position on the task with core technical assertions and anticipated objections'
    : r === max ? 'Converge: state final position, remaining concessions, and conditions for agreement'
    : 'Respond to the strongest opposing arguments; concede where refuted, harden where attacked',
  promptModifier: (r) =>
    r === 1
      ? 'This is the OPENING round: lead with your thesis and your strongest evidence.'
      : 'This is a RESPONSE round: quote or paraphrase the specific prior claims you engage with.',
  shouldTerminateEarly: () => false,
};

const redTeaming: ProtocolDriver = {
  description: 'One round of proposals, then adversarial attack rounds hunting failure modes, then hardening. Terminates early when a full attack round surfaces nothing new.',
  anonymizeContext: false,
  roundTitle: (r, max) =>
    r === 1 ? 'Round 1: Proposal & Attack Surface Definition'
    : r === max ? `Round ${r}: Final Hardening & Residual Risk Register`
    : `Round ${r}: Adversarial Attack Pass`,
  focusTopic: (r, max) =>
    r === 1 ? 'Present the design/plan and name its own weakest assumptions'
    : r === max ? 'State the hardened final design and the residual risks you accept'
    : 'Attack: find concrete failure modes, abuse cases, and hidden coupling in the current proposal; defenders respond with mitigations',
  promptModifier: (r) =>
    r === 1
      ? 'Present the strongest version of the proposal AND volunteer its two weakest assumptions.'
      : r === 2
        ? 'You are red-teaming: your job is to BREAK the proposal — concrete failure scenarios, not vague concerns.'
        : 'Defend or patch: address each attack from the previous round with a specific mitigation, or concede the vulnerability.',
  shouldTerminateEarly: (workflow, scores) => {
    // Stop early if the last attack round produced no new flagged (suspect) turns
    // and consensus is already high.
    const last = workflow.rounds[workflow.rounds.length - 1];
    if (!last || last.roundNumber < 2) return false;
    const newSuspect = last.turns.filter((t) => t.argumentNode?.quality?.flag === 'suspect').length;
    const lastScore = scores[scores.length - 1] ?? 0;
    return newSuspect === 0 && lastScore >= 75;
  },
};

const taskDecomposition: ProtocolDriver = {
  description: 'Round 1 decomposes the task into atomic workstreams; later rounds resolve ownership, sequencing, and interface contracts until the plan stabilizes.',
  anonymizeContext: false,
  roundTitle: (r, max) =>
    r === 1 ? 'Round 1: Task Decomposition & Boundary Mapping'
    : r === max ? `Round ${r}: Final Plan Ratification`
    : `Round ${r}: Ownership, Sequencing & Interface Contracts`,
  focusTopic: (r, max) =>
    r === 1 ? 'Propose an atomic decomposition of the task: sub-tasks, boundaries, dependencies'
    : r === max ? 'Ratify the final workstream plan: owners, order, acceptance criteria per item'
    : 'Resolve conflicts in the decomposition: overlapping scopes, missing items, dependency ordering',
  promptModifier: (r) =>
    r === 1
      ? 'Output a numbered list of atomic workstreams, each with a one-line definition of done.'
      : 'Reference workstream numbers from round 1 when arguing; propose merges/splits explicitly.',
  shouldTerminateEarly: () => false,
};

const delphi: ProtocolDriver = {
  description: 'Anonymous multi-round estimation: contributors never see peer identities, a facilitator summary mediates between rounds. Terminates when the consensus score stabilizes (delta < 5 between rounds).',
  anonymizeContext: true,
  roundTitle: (r, max) =>
    r === 1 ? 'Round 1: Independent Anonymous Positions'
    : r === max ? `Round ${r}: Final Anonymous Estimate`
    : `Round ${r}: Anonymous Re-estimation After Facilitator Summary`,
  focusTopic: (r, max) =>
    r === 1 ? 'Give your independent position without influence from peers'
    : 'Reconsider your position given the anonymized group summary; move only if the arguments merit it',
  promptModifier: (r) =>
    r === 1
      ? 'You will not see other participants this round. State your independent, self-contained position.'
      : 'You see an ANONYMIZED summary of peer positions (no names). Judge arguments purely on merit; explicitly state whether you hold or revise your prior position and why.',
  shouldTerminateEarly: (workflow, scores) => {
    if (scores.length < 2) return false;
    const delta = Math.abs(scores[scores.length - 1] - scores[scores.length - 2]);
    return scores.length >= 2 && delta < 5 && scores[scores.length - 1] >= 60;
  },
};

const convergeDriver: ProtocolDriver = {
  description: 'Draft & ratify: independent proposals, then ONE shared draft that agents review with short structured votes until every agent signs off. Server-enforced anti-loop rules: repeat objections become recorded dissent, and the debate stops when the draft stops changing or sign-off stops improving.',
  anonymizeContext: true,
  roundTitle: (r) => (r === 1 ? 'Round 1: Independent Proposals' : `Round ${r}: Review & Sign-off`),
  focusTopic: (r) =>
    r === 1
      ? 'Propose your answer independently, ending with the fixed POSITION block'
      : 'Review the shared draft: vote, score your readiness to sign it, and give a verdict on every point and open issue',
  promptModifier: () => '',
  shouldTerminateEarly: () => false,
  contextFor: (workflow, r) => converge.contextFor(workflow, r),
  formatRules: (r) => (r === 1 ? converge.PROPOSAL_FORMAT : converge.REVIEW_FORMAT),
  allowsQuestions: (r) => r === 1,
  afterRound: async (workflow, round, signal) => {
    if (workflow.dryRun) return; // practice runs never call the coordinator
    if (round.roundNumber > 1) {
      round.draftVersion = workflow.draft?.version;
      round.ratification = converge.tally(round.turns, workflow.consensusThreshold);
      await converge.refereeCheck(workflow, round, round.ratification);
      round.pointSupport = (workflow.draft?.points ?? [])
        .filter((p) => p.support !== undefined)
        .map((p) => ({ id: p.id, text: p.text, support: p.support! }));
    }
    // No point drafting again once the panel has ratified the current draft. Nor after a review round that ends the
    // debate (the round limit, or sign-off stopped improving): a redraft nobody reviews would replace the points the
    // panel and the referee just checked, and drop their "unconfirmed" caveats (study 2, 15 Nov). The answer stays
    // the draft the panel voted on.
    const ends = round.roundNumber > 1 && (round.roundNumber >= workflow.maxRounds || converge.stagnation(workflow) !== null);
    if (!round.ratification?.ratified && !ends) await converge.coordinate(workflow, round, signal);
  },
  scoringDigest: (workflow, round) => converge.scoringDigest(workflow, round),
  roundScore: (_workflow, round) => converge.refereeRoundScore(round),
  stopDecision: (workflow) => converge.stopDecision(workflow),
};

export const PROTOCOLS: Record<string, ProtocolDriver> = {
  dialectic,
  red_teaming: redTeaming,
  task_decomposition: taskDecomposition,
  delphi,
  converge: convergeDriver,
};

export function getProtocolDriver(protocol: string): ProtocolDriver {
  return PROTOCOLS[protocol] ?? dialectic;
}
