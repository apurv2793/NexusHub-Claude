import type { ArgumentTurn, ConvergeDraft, DebateRound, Ratification, RatificationVote, Workflow } from '../../shared/types.ts';
import { brainComplete, brainLabel } from '../services/brain.ts';
import { layaHead, layaYesNo } from '../services/layaReferee.ts';
import { uid } from '../util.ts';

// ---------------------------------------------------------------
// Converge protocol — draft & ratify (docs/CONVERGE-PROTOCOL.md).
//
//   Round 1  every agent proposes independently (fixed POSITION block)
//   then     the coordinator (brain model) merges into ONE numbered draft
//   Round 2+ agents review only the draft (VOTE / SCORE / per-item verdicts)
//   then     the coordinator revises; the server keeps the issue ledger
//
// Anti-loop rules live here and are enforced by code, not by the prompt:
// issue freeze after 2 objections, fixed-point stop, stagnation stop.
// ---------------------------------------------------------------

export const SIGN_OFF_MIN = 70; // every agent must sign at least this
export const STAGNATION_DELTA = 3; // mean must rise at least this much per review round
export const FREEZE_AFTER_OBJECTIONS = 2;
export const REFEREE_CONFIRMS = 0.5; // Laya P(endorses) needed to confirm a sign-off
export const POINT_SUPPORTED = 0.5; // Laya P(accepted) below this sends a point back for revision

const ENDORSE_Q = 'Does the reviewer endorse the draft without a blocking objection?';
const POINT_Q = 'Do all reviewers accept this point without objection?';

/** The lines of a review that give a verdict on point `id` ("P3: AMEND: …"). */
function pointVerdict(text: string, id: string): string | null {
  const line = text.split('\n').find((l) => new RegExp(`^\\s*\\**\\s*${id}\\b\\s*\\**\\s*:`, 'i').test(l));
  return line ? line.trim() : null;
}

/**
 * Laya's independent checks on a review round (docs/CONVERGE-PROTOCOL.md):
 *  1. per agent — does this reply really endorse the draft? (blocks ratification if not)
 *  2. per point — do the reviewers accept it? (low-support points go back to the coordinator)
 * Laya unreachable → nothing is recorded and ratification falls back to the votes alone. A reply Laya can't answer
 * (timeout) is asked once more; if it still has no answer it is left out of the check — counted as "not checked",
 * never as "doesn't endorse" (external audit, 2026-10-14: a timeout used to score 0 and could veto a unanimous round).
 */
export async function refereeCheck(workflow: Workflow, round: DebateRound, rat: Ratification): Promise<void> {
  const draft = workflow.draft;
  if (!draft) return;
  // Same text format the trained head learned from (trainer/foundry_endorse.py).
  const states = round.turns.map((t) => `Shared draft under review: ${draft.summary}\n\nReviewer reply:\n${t.content.slice(0, 1400)}`);
  const [checks, shadow] = await Promise.all([
    Promise.all(states.map((s) => layaYesNo(s, ENDORSE_Q))),
    Promise.all(states.map((s) => layaHead('nexushub.referee.endorse', s))),
  ]);
  if (checks.some((c) => c !== null)) {
    // Laya is up: one more try for the replies it didn't answer.
    await Promise.all(checks.map(async (c, i) => { if (c === null) checks[i] = await layaYesNo(states[i], ENDORSE_Q); }));
  }
  // Shadow: recorded for comparison only — it never touches `ratified`.
  if (shadow.some((s) => s !== null)) {
    rat.refereeShadow = round.turns.map((t, i) => ({
      agentId: t.agentId,
      p: shadow[i]?.p ?? null,
      version: shadow[i]?.version ?? null,
      ...(shadow[i]?.shadow ? { shadow: shadow[i]!.shadow } : {}),
    }));
  }
  if (checks.some((c) => c !== null)) {
    rat.referee = round.turns.flatMap((t, i) => (checks[i] ? [{ agentId: t.agentId, p: checks[i]!.p }] : []));
    rat.refereeConfirmed = rat.referee.filter((r) => r.p >= REFEREE_CONFIRMS).length;
    rat.refereeUnchecked = round.turns.length - rat.referee.length;
    // An agent can't simply claim agreement: the referee must confirm every sign-off it could check.
    if (rat.refereeConfirmed < rat.referee.length) rat.ratified = false;
  }
  const pointStates = draft.points.map((pt) => {
    const verdicts = round.turns.map((t) => `${t.agentName}: ${pointVerdict(t.content, pt.id) ?? '(no verdict)'}`);
    return `Point ${pt.id}: ${pt.text}\n\nReviewer verdicts on this point:\n${verdicts.join('\n')}`;
  });
  const [support, pointShadow] = await Promise.all([
    Promise.all(pointStates.map((s) => layaYesNo(s, POINT_Q))),
    Promise.all(pointStates.map((s) => layaHead('nexushub.referee.point_support', s))),
  ]);
  draft.points.forEach((pt, i) => {
    if (support[i]) pt.support = Math.round(support[i]!.p * 100) / 100;
  });
  // Shadow (owner, 17 Oct): trained point-support candidates, recorded beside the stock check — never decides.
  if (pointShadow.some((s) => s?.shadow?.length)) {
    rat.pointShadow = draft.points.map((pt, i) => ({ pointId: pt.id, live: support[i]?.p ?? null, shadow: pointShadow[i]?.shadow ?? [] }));
  }
}

/** Referee-derived round score: mean P(endorses) across agents, as a percentage. */
export function refereeRoundScore(round: DebateRound): { score: number; confidence: number; source: 'laya' } | null {
  const ref = round.ratification?.referee;
  if (!ref?.length) return null;
  const ps = ref.map((r) => r.p);
  return { score: Math.round((100 * ps.reduce((a, b) => a + b, 0)) / ps.length), confidence: Math.min(...ps), source: 'laya' };
}

export const PROPOSAL_FORMAT = `CONVERGE PROTOCOL — PROPOSAL ROUND (this overrides any other formatting rule).
Answer independently. Write your proposal in plain language (at most 250 words), then end with EXACTLY this block:
POSITION: <your decision in one sentence>
CONFIDENCE: <0-100>
KEY_POINTS:
- <point>
- <point>
- <point>`;

export const REVIEW_FORMAT = `CONVERGE PROTOCOL — REVIEW ROUND (this overrides any other formatting rule).
You are reviewing ONE shared draft written by the coordinator from everyone's input.
Do NOT write an essay and do NOT repeat earlier arguments. Reply ONLY in this format:
VOTE: ENDORSE | AMEND | OBJECT
SCORE: <0-100 — how ready you are to sign this draft as the final answer>
P1: AGREE | AMEND: <exact replacement text> | OBJECT: <reason>
(one line for every point P#)
I1: <your choice> — <one-line reason>   (write OBJECT as your choice if you reject every option)
(one line for every open issue I#)
NEW_ARGUMENT: <a genuinely new consideration, or "none">
Rules: OBJECT only with a reason that is not already in the draft or the ledger. Issues marked "recorded dissent" are closed — do not re-debate them.`;

// ---------------------------------------------------------------
// Parsing (lenient: models drift; anything unparseable is "no vote")
// ---------------------------------------------------------------

/**
 * An issue line whose choice is an objection. The format asks for "I2: <choice> — <reason>", so the choice comes first:
 * "I2: OBJECT — …", "I2: OBJECT: …", "- **I2**: Object — …", "I2 (budget): disagree — …". A reason that only mentions
 * the word ("I2: Option A — no objection") is not one. Before 15 Nov only "I2: OBJECT" right after the colon counted, and
 * the format never offered OBJECT for issues, so issues never froze (study 2).
 */
const ISSUE_OBJECTION = /^[ \t>*_-]*(I\d+)\b[^\n:—–]{0,80}?[ \t]*[:—–-]+[ \t*_"'`]*(?:OBJECT(?:S|ION)?|DISAGREE)\b/gim;

export function parseReview(text: string): { vote: RatificationVote['vote']; score: number | null; objections: string[] } {
  const voteMatch = text.match(/^\s*\**\s*VOTE\s*\**\s*:\s*\**\s*(ENDORSE|AMEND|OBJECT)/im);
  const scoreMatch = text.match(/^\s*\**\s*SCORE\s*\**\s*:\s*\**\s*(\d{1,3})/im);
  const score = scoreMatch ? Math.max(0, Math.min(100, parseInt(scoreMatch[1], 10))) : null;
  const objections = [...text.matchAll(ISSUE_OBJECTION)].map((m) => m[1].toUpperCase());
  return { vote: voteMatch ? (voteMatch[1].toLowerCase() as RatificationVote['vote']) : 'none', score, objections };
}

export function parseProposal(text: string): { position: string | null; confidence: number | null } {
  const pos = text.match(/^\s*\**\s*POSITION\s*\**\s*:\s*\**\s*(.+)$/im);
  const conf = text.match(/^\s*\**\s*CONFIDENCE\s*\**\s*:\s*\**\s*(\d{1,3})/im);
  return {
    position: pos ? pos[1].replace(/\*+$/, '').trim() : null,
    confidence: conf ? Math.max(0, Math.min(100, parseInt(conf[1], 10))) : null,
  };
}

/** Sign-off tally for a review round, from the agents' own replies. */
export function tally(turns: ArgumentTurn[], threshold: number): Ratification {
  const votes: RatificationVote[] = turns.map((t) => {
    const r = parseReview(t.content);
    return { agentId: t.agentId, agentName: t.agentName, vote: r.vote, score: r.score };
  });
  const scored = votes.filter((v) => v.score !== null).map((v) => v.score!) ;
  const mean = scored.length ? Math.round(scored.reduce((a, b) => a + b, 0) / scored.length) : null;
  const min = scored.length ? Math.min(...scored) : null;
  const endorsed = votes.filter((v) => (v.vote === 'endorse' || v.vote === 'amend') && v.score !== null).length;
  const ratified =
    votes.length > 0 &&
    votes.every((v) => (v.vote === 'endorse' || v.vote === 'amend') && v.score !== null && v.score >= SIGN_OFF_MIN) &&
    mean !== null &&
    mean >= threshold;
  return { votes, mean, min, endorsed, of: votes.length, ratified };
}

// ---------------------------------------------------------------
// What agents see
// ---------------------------------------------------------------

export function renderDraft(draft: ConvergeDraft): string {
  const open = draft.issues.filter((i) => i.status === 'open');
  const closed = draft.issues.filter((i) => i.status !== 'open');
  return [
    `SHARED DRAFT v${draft.version} (written by the coordinator from everyone's input)`,
    '',
    `Summary: ${draft.summary}`,
    '',
    draft.answer,
    '',
    'POINTS:',
    ...draft.points.map((p) => `${p.id}: ${p.text}`),
    '',
    open.length ? 'OPEN ISSUES (give your choice for each):' : 'OPEN ISSUES: none',
    ...open.map((i) => `${i.id}: ${i.question}`),
    ...(closed.length
      ? ['', 'CLOSED — do not re-debate:', ...closed.map((i) => `${i.id} (${i.status === 'dissent' ? 'recorded dissent' : 'resolved'}): ${i.question}${i.resolution ? ` → ${i.resolution}` : ''}`)]
      : []),
    ...(draft.assumptions.length ? ['', 'ASSUMPTIONS:', ...draft.assumptions.map((a) => `- ${a}`)] : []),
    ...(draft.nextSteps.length ? ['', 'NEXT STEPS:', ...draft.nextSteps.map((s) => `- ${s}`)] : []),
  ].join('\n');
}

/** Context for an agent's turn: nothing in round 1 (independent), the draft afterwards. */
export function contextFor(workflow: Workflow, roundNum: number): string | null {
  if (roundNum === 1) return '';
  if (!workflow.draft) return null; // coordinator never produced one → fall back to normal context
  return `${renderDraft(workflow.draft)}\n\nReview the draft above for round ${roundNum}, using the exact review format.`;
}

/** Short structured digest the referee can read in full (fits its ~1,900-char window). */
export function scoringDigest(workflow: Workflow, round: DebateRound): string {
  if (round.roundNumber === 1) {
    const lines = round.turns.map((t) => {
      const p = parseProposal(t.content);
      return `${t.agentName}: ${p.position ?? t.content.slice(0, 200)}${p.confidence != null ? ` (confidence ${p.confidence})` : ''}`;
    });
    return `Task: ${workflow.taskDescription}\n\nIndependent positions:\n${lines.join('\n')}`;
  }
  const lines = round.turns.map((t) => {
    const r = parseReview(t.content);
    return `${t.agentName}: ${r.vote.toUpperCase()}${r.score != null ? `, score ${r.score}` : ''}${r.objections.length ? `, objects to ${r.objections.join(', ')}` : ''}`;
  });
  return `Task: ${workflow.taskDescription}\n\nShared draft under review: ${workflow.draft?.summary ?? '(none)'}\n\nPanel votes on the draft:\n${lines.join('\n')}`;
}

// ---------------------------------------------------------------
// Coordinator
// ---------------------------------------------------------------

function normalise(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim();
}

function draftFingerprint(d: Pick<ConvergeDraft, 'answer' | 'points' | 'issues'>): string {
  return normalise([d.answer, ...d.points.map((p) => p.text), ...d.issues.map((i) => `${i.question}|${i.status}`)].join('\n'));
}

function extractJson(text: string): any {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = (fenced?.[1] ?? text).match(/\{[\s\S]*\}/);
  if (!candidate) throw new Error('coordinator returned no JSON');
  return JSON.parse(candidate[0]);
}

/** Referee feedback for the coordinator: points the reviewers did not clearly accept. */
function weakPoints(draft: ConvergeDraft): string {
  const weak = draft.points.filter((p) => p.support !== undefined && p.support < POINT_SUPPORTED);
  if (!weak.length) return '';
  return `\n\nREFEREE CHECK — the independent referee could not confirm that the reviewers accept these points. Tighten them using the reviewers' amendments, or drop them:\n${weak
    .map((p) => `${p.id} (support ${p.support}): ${p.text}`)
    .join('\n')}`;
}

const strArr = (v: any): string[] => (Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean) : []);

/**
 * Merge the round's replies into the next draft. Never throws: on failure the
 * draft is left unchanged (changed=false), which triggers the Stable stop.
 */
export async function coordinate(workflow: Workflow, round: DebateRound, signal?: AbortSignal): Promise<void> {
  const prev = workflow.draft;
  const isFirst = round.roundNumber === 1 || !prev;

  // Server-side issue ledger: count OBJECTs per issue, freeze repeat objections.
  if (prev && !isFirst) {
    for (const t of round.turns) {
      for (const id of parseReview(t.content).objections) {
        const issue = prev.issues.find((i) => i.id === id && i.status === 'open');
        if (issue) issue.objections += 1;
      }
    }
  }

  const replies = round.turns
    .map((t) => `--- ${t.agentName} ---\n${t.content.length > 1500 ? `${t.content.slice(0, 1500)} …` : t.content}`)
    .join('\n\n');
  const ledger = prev
    ? prev.issues.map((i) => `${i.id} [${i.status}, objections so far: ${i.objections}]: ${i.question}`).join('\n')
    : '(none yet)';

  const system = `You are the neutral coordinator of a "converge" debate. You do not argue; you merge.
Produce the next version of ONE shared answer from the panel's replies. Reply with ONLY a JSON object:
{"summary": "<one-sentence verdict>",
 "answer": "<the coordinated answer, plain language, at most 300 words>",
 "points": [{"id": "P1", "text": "..."}],
 "issues": [{"id": "I1", "question": "...", "status": "open|resolved|dissent", "resolution": "<when resolved>"}],
 "nextSteps": ["..."],
 "assumptions": ["..."]}
Rules:
- Keep existing point/issue ids stable; add new ones with the next free number.
- Points: only what the panel substantively agrees on (max 6).
- Apply an AMEND when it does not contradict the majority. Resolve an issue when a majority picks the same option.
- An issue with ${FREEZE_AFTER_OBJECTIONS} or more objections must become "dissent" — record it, never reopen it.
- Questions the operator declined become "assumptions", stated explicitly.
- Do not invent agreement that is not in the replies.`;

  const user = isFirst
    ? `TASK: ${workflow.taskDescription}\n\nINDEPENDENT PROPOSALS (round ${round.roundNumber}):\n${replies}`
    : `TASK: ${workflow.taskDescription}\n\nCURRENT DRAFT:\n${renderDraft(prev!)}\n\nISSUE LEDGER:\n${ledger}\n\nREVIEWS (round ${round.roundNumber}):\n${replies}${weakPoints(prev!)}`;

  try {
    const raw = extractJson(await brainComplete(system, user, { timeoutMs: 180_000, signal }));
    const issues = (Array.isArray(raw.issues) ? raw.issues : []).map((i: any, n: number) => {
      const id = String(i.id || `I${n + 1}`).toUpperCase();
      const before = prev?.issues.find((p) => p.id === id);
      const objections = before?.objections ?? 0;
      let status: ConvergeDraft['issues'][number]['status'] = ['open', 'resolved', 'dissent'].includes(i.status) ? i.status : 'open';
      // Server rule wins: frozen stays frozen; repeat objections freeze.
      if (before?.status === 'dissent' || objections >= FREEZE_AFTER_OBJECTIONS) status = 'dissent';
      return { id, question: String(i.question || before?.question || ''), status, objections, resolution: i.resolution ? String(i.resolution) : before?.resolution };
    });
    // Frozen issues the coordinator dropped are kept on record.
    for (const p of prev?.issues ?? []) {
      if (p.status === 'dissent' && !issues.some((i: { id: string }) => i.id === p.id)) issues.push(p);
    }
    const next: ConvergeDraft = {
      version: (prev?.version ?? 0) + 1,
      summary: String(raw.summary || prev?.summary || ''),
      answer: String(raw.answer || prev?.answer || ''),
      points: (Array.isArray(raw.points) ? raw.points : []).map((p: any, n: number) => ({ id: String(p.id || `P${n + 1}`).toUpperCase(), text: String(p.text ?? p) })),
      issues,
      nextSteps: strArr(raw.nextSteps),
      assumptions: strArr(raw.assumptions),
      changed: true,
      writtenBy: brainLabel(),
    };
    next.changed = !prev || draftFingerprint(next) !== draftFingerprint(prev);
    // Identical text is not a new version, and the draft keeps the exact words the panel and the referee checked
    // (a re-cased or re-spaced copy used to replace them and drop the "unconfirmed" caveats; study 2, 15 Nov).
    if (next.changed) workflow.draft = next;
    else prev!.changed = false;
    workflow.logs.push({
      id: uid('log'),
      timestamp: new Date().toISOString(),
      level: 'info',
      source: 'Coordinator',
      message: next.changed
        ? `Draft v${next.version}: ${next.points.length} agreed point(s), ${issues.filter((i: { status: string }) => i.status === 'open').length} open issue(s), ${issues.filter((i: { status: string }) => i.status === 'dissent').length} recorded dissent(s).`
        : 'Draft unchanged after this round (fixed point).',
    });
  } catch (err: any) {
    if (signal?.aborted) throw err;
    if (prev) prev.changed = false;
    workflow.logs.push({
      id: uid('log'),
      timestamp: new Date().toISOString(),
      level: 'warn',
      source: 'Coordinator',
      message: `Coordinator could not produce a new draft (${err?.message ?? err}). The draft stays as it was.`,
    });
  }
}

// ---------------------------------------------------------------
// Stop rules
// ---------------------------------------------------------------

export function stopDecision(workflow: Workflow): { stop: boolean; consensus: boolean; reason: string } {
  const reviews = workflow.rounds.filter((r) => r.ratification);
  const last = reviews[reviews.length - 1]?.ratification;
  if (last?.ratified) {
    const unchecked = last.refereeUnchecked ? ` (${last.refereeUnchecked} not checked — the referee gave no answer, so those rest on the agents' own votes)` : '';
    const ref = last.refereeConfirmed !== undefined ? ` The Laya referee independently confirmed all ${last.refereeConfirmed} endorsements it checked.${unchecked}` : ' (The Laya referee was unreachable, so this rests on the agents\' own votes.)';
    return { stop: true, consensus: true, reason: `Every agent signed off on the draft (average ${last.mean}, lowest ${last.min}).${ref}` };
  }
  if (reviews.length >= 1 && workflow.draft && !workflow.draft.changed) {
    return { stop: true, consensus: false, reason: 'The draft stopped changing — further rounds could not move it.' };
  }
  const stalled = stagnation(workflow);
  if (stalled) return { stop: true, consensus: false, reason: stalled };
  return { stop: false, consensus: false, reason: '' };
}

/** The stagnation stop on its own: why sign-off stopped improving, or null. Known before the coordinator runs. */
export function stagnation(workflow: Workflow): string | null {
  const reviews = workflow.rounds.filter((r) => r.ratification);
  if (reviews.length < 2) return null;
  const last = reviews[reviews.length - 1].ratification!.mean;
  const prevMean = reviews[reviews.length - 2].ratification!.mean;
  return last != null && prevMean != null && last - prevMean < STAGNATION_DELTA ? `Sign-off scores stopped improving (${prevMean} → ${last}).` : null;
}

/** Points of the final draft the referee could not confirm (from the last review). */
export function unconfirmedPoints(workflow: Workflow): Set<string> {
  const lastReview = [...workflow.rounds].reverse().find((r) => r.ratification);
  return new Set((lastReview?.pointSupport ?? []).filter((s) => s.support < POINT_SUPPORTED).map((s) => s.text));
}
