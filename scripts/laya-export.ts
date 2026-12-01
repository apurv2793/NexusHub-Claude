/**
 * Export labelled examples for Laya's evaluation tool (`laya-evals run`) from
 * real Converge debates on a running NexusHub. Each review reply becomes:
 *   { state, questions: { endorses: noul }, expected: { endorses: bool }, tags }
 * and each draft point becomes a "do the reviewers accept it?" row.
 *
 * Labels come from the agents' own structured votes (ENDORSE/AMEND = endorses,
 * OBJECT = does not; a point with any OBJECT verdict = not accepted). They are
 * weak labels — review and correct them before using the file to calibrate or
 * train anything (docs/CONVERGE-PROTOCOL.md, "Measuring the referee").
 *
 * Usage: npx tsx scripts/laya-export.ts [out.jsonl]   (BASE / NEXUSHUB_ADMIN_TOKEN from env)
 */
import fs from 'fs';
import { parseReview } from '../server/engine/converge.ts';
import { barredFromTraining } from '../server/services/retention.ts';

const BASE = process.env.NEXUSHUB_URL || `http://localhost:${process.env.PORT || 3200}`;
const out = process.argv[2] || 'data/laya-evals.jsonl';
const headers: Record<string, string> = process.env.NEXUSHUB_ADMIN_TOKEN ? { Authorization: `Bearer ${process.env.NEXUSHUB_ADMIN_TOKEN}` } : {};

// Same wording the live referee uses (server/engine/converge.ts).
const ENDORSE_Q = 'Does the reviewer endorse the draft without a blocking objection?';
const POINT_Q = 'Do all reviewers accept this point without objection?';

const { workflows } = await (await fetch(`${BASE}/api/v1/workflows`, { headers })).json();
const rows: string[] = [];
// Owner, 29-30 Nov: Claude's and Kimi's answers never train a model; every row quotes the draft or all seats, so the whole debate is skipped.
const barredSeat = (w: any) => (w.agents ?? []).some((a: any) => barredFromTraining(`${a.modelId ?? ''} ${a.providerId ?? ''}`));
for (const w of workflows.filter((x: any) => x.protocol === 'converge' && x.draft && !x.dryRun && !barredSeat(x))) {
  for (const r of w.rounds.filter((x: any) => x.ratification)) {
    for (const t of r.turns) {
      const { vote } = parseReview(t.content);
      if (vote === 'none') continue; // no structured vote → no label
      rows.push(JSON.stringify({
        state: `Shared draft under review: ${w.draft.summary}\n\nReviewer reply:\n${t.content.slice(0, 1400)}`,
        questions: { endorses: { type: 'noul', instructions: ENDORSE_Q } },
        expected: { endorses: vote !== 'object' },
        tags: ['endorse', `vote:${vote}`, w.id],
      }));
    }
    for (const s of r.pointSupport ?? []) {
      const verdicts = r.turns.map((t: any) => {
        const line = t.content.split('\n').find((l: string) => new RegExp(`^\\s*\\**\\s*${s.id}\\b\\s*\\**\\s*:`, 'i').test(l));
        return `${t.agentName}: ${line ? line.trim() : '(no verdict)'}`;
      });
      rows.push(JSON.stringify({
        state: `Point ${s.id}: ${s.text}\n\nReviewer verdicts on this point:\n${verdicts.join('\n')}`,
        questions: { accepted: { type: 'noul', instructions: POINT_Q } },
        expected: { accepted: !verdicts.some((v: string) => /:\s*\**\s*OBJECT\b/i.test(v.split(': ').slice(1).join(': '))) },
        tags: ['point', w.id],
      }));
    }
  }
}
fs.mkdirSync('data', { recursive: true });
fs.writeFileSync(out, rows.join('\n') + (rows.length ? '\n' : ''));
console.log(`wrote ${rows.length} labelled rows to ${out}`);
