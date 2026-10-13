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
      if (!req.url?.startsWith('/v1/systemone')) return void res.writeHead(404).end(); // shadow heads: none here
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
