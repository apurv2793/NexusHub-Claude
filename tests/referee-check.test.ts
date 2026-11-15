import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';

// A referee timeout is "not checked", never "doesn't endorse" (external audit, 2026-10-14): before the fix a
// reply Laya couldn't answer scored p = 0 and vetoed an otherwise unanimous round.
const seen = new Map<string, number>();
let server: http.Server;
let refereeCheck: typeof import('../server/engine/converge.ts').refereeCheck;

before(async () => {
  server = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      if (req.url === '/v1/heads/nexushub.referee.point_support') { // shadow-only use case: p null + candidates
        res.setHeader('Content-Type', 'application/json');
        return void res.end(JSON.stringify({ version: null, p: null, shadow: [{ name: 'l2', p: 0.2, threshold: 0.5, endorses: false }] }));
      }
      if (!req.url?.startsWith('/v1/systemone')) return void res.writeHead(404).end(); // endorse shadow heads: none here
      const text = JSON.parse(b).state.body as string;
      const key = /AGENT-(\w+)/.exec(text)![1];
      seen.set(key, (seen.get(key) ?? 0) + 1);
      // FLAKY fails the first time only; DOWN never answers; everyone else endorses.
      if ((key === 'FLAKY' && seen.get(key) === 1) || key === 'DOWN') return void res.writeHead(500).end('{}');
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ answers: { q: { noul: 0.9, answer_confidence: 0.9 } } }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.LAYA_BASE_URL = url;
  process.env.LAYA_HEADS_URL = url;
  ({ refereeCheck } = await import('../server/engine/converge.ts'));
});
after(() => server.close());

const round = (names: string[]) => ({ turns: names.map((n) => ({ agentId: n, agentName: n, content: `VOTE: ENDORSE\nSCORE: 90\nP1: AGREE AGENT-${n}` })) });

test('referee: a reply that fails once is asked again and counts', async () => {
  const rat: any = { votes: [], of: 2, ratified: true };
  await refereeCheck({ draft: { summary: 'd', points: [] } } as any, round(['OK', 'FLAKY']) as any, rat);
  assert.equal(seen.get('FLAKY'), 2);
  assert.deepEqual([rat.referee.length, rat.refereeConfirmed, rat.refereeUnchecked, rat.ratified], [2, 2, 0, true]);
});

test('referee: a reply it never answers is left out, not counted as a "no"', async () => {
  const rat: any = { votes: [], of: 2, ratified: true };
  await refereeCheck({ draft: { summary: 'd', points: [] } } as any, round(['OK2', 'DOWN']) as any, rat);
  assert.deepEqual([rat.referee.map((r: any) => r.agentId), rat.refereeUnchecked, rat.ratified], [['OK2'], 1, true]);
});

test('point shadow: candidates are recorded per point beside the stock check, never deciding', async () => {
  const rat: any = { votes: [], of: 1, ratified: true };
  const draft: any = { summary: 'd', points: [{ id: 'P1', text: 'AGENT-PT point' }] };
  await refereeCheck({ draft } as any, round(['PT']) as any, rat);
  assert.deepEqual(rat.pointShadow, [{ pointId: 'P1', live: 0.9, shadow: [{ name: 'l2', p: 0.2, threshold: 0.5, endorses: false }] }]);
  assert.equal(draft.points[0].support, 0.9); // the stock check still sets support
  assert.equal(rat.ratified, true);
});

// Study 2 (15 Nov): the review format asks for "I1: <choice> — <reason>", but the ledger only counted "I1: OBJECT"
// right after the colon, so repeat objections never froze an issue. The choice is what counts, not a passing mention.
test('converge parser: an issue objection is read from the choice the format asks for', async () => {
  const { parseReview, REVIEW_FORMAT } = await import('../server/engine/converge.ts');
  assert.match(REVIEW_FORMAT, /I1: <your choice> — <one-line reason>.*OBJECT/);
  const review = [
    'VOTE: AMEND', 'SCORE: 60', 'P1: OBJECT: not this', // a point objection is not an issue objection
    'I1: OBJECT — the budget is still unknown',
    '- **I2**: Object — same as before',
    'I3 (hosting): disagree — neither option works',
    'I4: Option A — no objection to the rest',
    'I5: Keep the draft — fine',
    '**I6:** **OBJECT**: still blocked',
    'I7: OBJECTIVE first — not an objection',
  ].join('\n');
  assert.deepEqual(parseReview(review).objections, ['I1', 'I2', 'I3', 'I6']);
});
