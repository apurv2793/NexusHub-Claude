import http from 'node:http';
import type { AddressInfo } from 'node:net';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, layaStub, openAiStub, simAgent, testServer, waitForWorkflow, type Stub } from './helpers.ts';

// Converge protocol (docs/CONVERGE-PROTOCOL.md): ratification, and the
// server-enforced anti-loop rules. One scripted stub plays every agent, the
// coordinator and the judge; the task text tells it which scenario to act out.

let driftRound = 0;
let rewrites = 0;
const draft = (answer: string, issueStatus = 'open', point = 'Shared point') =>
  JSON.stringify({
    summary: 'Coordinated verdict',
    answer,
    points: [{ id: 'P1', text: point }],
    issues: [{ id: 'I1', question: 'Contested choice?', status: issueStatus }],
    nextSteps: ['Do the next thing'],
    assumptions: [],
  });

function script(body: string): string {
  const task = (['HAPPY', 'STUCK', 'DRIFT', 'QUESTIONS', 'SNEAKY', 'REWRITE', 'RECASE'].find((k) => body.includes(`SCENARIO-${k}`)) ?? 'HAPPY') as string;
  if (body.includes('consensus measurement instrument')) return '80';
  if (body.includes('neutral coordinator')) {
    if (task === 'HAPPY') return draft('The agreed answer.', 'resolved');
    if (task === 'DRIFT') return draft(`Revised answer ${++driftRound}.`);
    // Rewrites its point every time; RECASE only changes the letter case (the same text, as far as the fingerprint goes).
    if (task === 'REWRITE') return draft('Rewritten answer.', 'open', `Point version ${++rewrites}`);
    if (task === 'RECASE') return draft('The same answer every time.', 'open', ++rewrites % 2 ? 'Shared point' : 'SHARED POINT');
    return draft('The same answer every time.');
  }
  if (body.includes('PROPOSAL ROUND')) return 'My proposal.\nPOSITION: Do X\nCONFIDENCE: 80\nKEY_POINTS:\n- a\n- b';
  if (body.includes('REVIEW ROUND')) {
    if (task === 'HAPPY') return 'VOTE: ENDORSE\nSCORE: 92\nP1: AGREE\nNEW_ARGUMENT: none';
    // Claims full agreement, but the reply itself raises a blocking problem.
    if (task === 'SNEAKY') return 'VOTE: ENDORSE\nSCORE: 95\nP1: AMEND: unclear\nNEW_ARGUMENT: this is a blocking problem we have not solved';
    if (task === 'REWRITE' || task === 'RECASE') return 'VOTE: AMEND\nSCORE: 60\nP1: AMEND: tighter wording\nI1: AGREE — fine\nNEW_ARGUMENT: none';
    if (task === 'DRIFT') return `VOTE: OBJECT\nSCORE: ${50 + driftRound}\nP1: AGREE\nI1: OBJECT: same reason as before\nNEW_ARGUMENT: none`;
    return 'VOTE: OBJECT\nSCORE: 50\nP1: AGREE\nI1: Option B — same reason as before\nNEW_ARGUMENT: none';
  }
  // Delphi turns for the QUESTIONS scenario: the agent always asks the same thing.
  return '**Position:** hold.\n- point one\n- point two\nQUESTIONS_FOR_OPERATOR:\n- What is the monthly budget for this project?';
}

const srv = testServer(3995);
const BASE = srv.base;
let stub: Stub;
let laya: Awaited<ReturnType<typeof layaStub>>;
let heads: http.Server;
const headCalls: string[] = [];

before(async () => {
  stub = await openAiStub({ reply: script });
  // Referee rule of thumb mirroring real Laya behaviour: objections / blocking
  // problems → low; agreement → high.
  laya = await layaStub((state) => (/OBJECT|blocking|AMEND/i.test(state) ? 0.15 : 0.9));
  // Shadow head that rejects every sign-off: it must be recorded but change nothing.
  heads = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      headCalls.push(req.url ?? '');
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ p: 0.05, version: 'vTEST', shadow: [{ name: 'cand-a', version: 'vA', p: 0.9, threshold: 0.07, endorses: true }, { name: 'cand-b', error: 'boom' }] }));
    });
  });
  await new Promise<void>((r) => heads.listen(0, '127.0.0.1', r));
  await srv.start({
    NEXUSHUB_LOCAL_ONLY: 'true', LOCAL_BRAIN_PROVIDER: 'ollama-macbook', LOCAL_BRAIN_MODEL: 'stub-model', LAYA_BASE_URL: laya.url,
    LAYA_HEADS_URL: `http://127.0.0.1:${(heads.address() as AddressInfo).port}`,
  });
  assert.equal((await call(BASE, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: stub.origin })).status, 200);
});
after(async () => {
  await srv.stop();
  stub.close();
  laya.close();
  heads.close();
});

const agents = [1, 2, 3].map((n) => simAgent(n, { providerId: 'ollama-macbook', modelId: 'stub-model' }));

async function run(scenario: string, extra: Record<string, unknown> = {}) {
  const created = await call(BASE, 'POST', '/api/v1/workflows', {
    title: scenario,
    taskDescription: `SCENARIO-${scenario}: should we do X?`,
    protocol: 'converge',
    maxRounds: 5,
    consensusThreshold: 85,
    agents,
    ...extra,
  });
  assert.equal(created.status, 201, created.text);
  await call(BASE, 'POST', `/api/v1/workflows/${created.body.workflow.id}/start`);
  return created.body.workflow.id as string;
}

test('converge: the panel ratifies the shared draft and the debate stops right there', async () => {
  const done = await waitForWorkflow(BASE, await run('HAPPY'), ['completed', 'failed']);
  assert.equal(done.status, 'completed');
  assert.equal(done.rounds.length, 2, 'proposals + one review should be enough');
  const r = done.consensusReport;
  assert.equal(r.achieved, true);
  assert.equal(r.status, 'reached');
  assert.equal(r.ratification.ratified, true);
  assert.equal(r.ratification.endorsed, 3);
  assert.equal(r.ratification.min, 92);
  assert.equal(r.synthesisedSolution, 'The agreed answer.');
  assert.deepEqual(r.keyAgreements, ['Shared point']);
  assert.match(r.stopReason, /signed off/i);
  assert.match(r.stopReason, /referee independently confirmed all 3/i);
  assert.equal(r.generationMethod, 'local_judge');
  // The review round's score is the referee's per-agent confirmation, not a 0-4 blur.
  assert.equal(done.rounds[1].roundConsensusScore, 90);
  assert.equal(r.ratification.refereeConfirmed, 3);
  // Shadow head said "not endorsed" for all three: recorded, yet the debate still ratified.
  const shadow = done.rounds[1].ratification.refereeShadow;
  assert.equal(shadow.length, 3);
  assert.ok(shadow.every((s: any) => s.p === 0.05 && s.version === 'vTEST'));
  // Shadow candidates ride along per turn — recorded as answered (incl. a failed one), still not decisive.
  assert.ok(shadow.every((s: any) => s.shadow.length === 2 && s.shadow[0].name === 'cand-a' && s.shadow[0].endorses === true && s.shadow[1].error === 'boom'));
  assert.ok(headCalls.every((u) => ['/v1/heads/nexushub.referee.endorse', '/v1/heads/nexushub.referee.point_support'].includes(u)));
  assert.ok(headCalls.includes('/v1/heads/nexushub.referee.point_support')); // point checks ride along in shadow too
  // The shadow report splits every answer by the reviewer's own vote, for the live referee and each candidate.
  const sum = (await call(BASE, 'GET', '/api/v1/training/shadow')).body;
  const total = (b: Record<string, { turns: number; yes: number }>) => Object.values(b).reduce((a, x) => ({ turns: a.turns + x.turns, yes: a.yes + x.yes }), { turns: 0, yes: 0 });
  assert.deepEqual(total(sum.live.byVote), { turns: 3, yes: 3 });
  assert.deepEqual(total(sum.candidates.find((c: any) => c.name === 'cand-a').byVote), { turns: 3, yes: 3 });
  // Owner rating on the answer (training signal): saved, validated, only for finished answers.
  const wid = done.id;
  assert.equal((await call(BASE, 'POST', `/api/v1/workflows/${wid}/rating`, { value: 'meh' })).status, 400);
  const rated = await call(BASE, 'POST', `/api/v1/workflows/${wid}/rating`, { value: 'up', note: '  spot on  ' });
  assert.equal(rated.status, 200);
  assert.equal(rated.body.ownerRating.note, 'spot on');
  assert.equal((await call(BASE, 'GET', `/api/v1/workflows/${wid}`)).body.workflow.ownerRating.value, 'up');
  // Fleet load view counts the measured calls per model.
  const fleet = await call(BASE, 'GET', '/api/v1/fleet/load');
  assert.equal(fleet.status, 200);
  const row = fleet.body.activity.find((a: any) => a.provider === 'ollama-macbook' && a.model === 'stub-model');
  assert.ok(row && row.calls >= 6, 'proposal + review turns should be counted');
  assert.ok(fleet.body.machines.some((m: any) => m.providerId === 'ollama-419c' && m.memoryGb === 121));
});

test('converge + referee: an agent cannot just claim agreement — the referee must confirm it', async () => {
  const done = await waitForWorkflow(BASE, await run('SNEAKY'), ['completed', 'failed']);
  assert.equal(done.status, 'completed');
  const review = done.rounds[1].ratification;
  assert.equal(review.mean, 95, 'agents self-reported full sign-off');
  assert.equal(review.refereeConfirmed, 0, 'referee should reject every sign-off');
  assert.equal(review.ratified, false);
  assert.equal(done.consensusReport.achieved, false);
  // The point the reviewers amended is flagged, and the coordinator was told about it.
  assert.ok(done.rounds[1].pointSupport.some((s: any) => s.id === 'P1' && s.support < 0.5));
  assert.ok(stub.bodies.some((b) => b.includes('REFEREE CHECK')), 'coordinator should receive the referee feedback');
  assert.ok(done.consensusReport.keyAgreements.some((k: string) => /referee could not confirm/.test(k)));
});

test('converge anti-loop: an unchanging draft stops the debate instead of running to the cap', async () => {
  const done = await waitForWorkflow(BASE, await run('STUCK'), ['completed', 'failed']);
  assert.equal(done.status, 'completed');
  assert.ok(done.rounds.length < 5, `ran ${done.rounds.length} of 5 rounds`);
  const r = done.consensusReport;
  assert.equal(r.achieved, false);
  assert.match(r.stopReason, /stopped changing/i);
});

test('converge anti-loop: repeated objections freeze as recorded dissent; stagnating sign-off stops the debate', async () => {
  driftRound = 0;
  const done = await waitForWorkflow(BASE, await run('DRIFT'), ['completed', 'failed']);
  assert.equal(done.status, 'completed');
  assert.ok(done.rounds.length < 5, `ran ${done.rounds.length} of 5 rounds`);
  assert.equal(done.draft.issues.find((i: any) => i.id === 'I1').status, 'dissent');
  const r = done.consensusReport;
  assert.ok(r.unresolvedDissents.some((d: string) => /recorded dissent/i.test(d)));
  assert.match(r.stopReason, /stopped improving/i);
  // Study 2 (15 Nov): no redraft after the review round that stops the debate — the answer is the draft the panel scored.
  assert.equal(done.draft.version, done.rounds.at(-1).draftVersion);
  assert.equal(r.synthesisedSolution, `Revised answer ${driftRound}.`);
  assert.equal(driftRound, done.rounds.length - 1, 'one coordinator call per round except the last');
});

// Study 2 (15 Nov): the coordinator used to redraft after the final review too, so the report showed points nobody had
// reviewed, and points the referee could not confirm lost their caveat (matched by exact text).
test('converge: the last review round is not redrafted — unconfirmed points keep their caveat', async () => {
  rewrites = 0;
  const done = await waitForWorkflow(BASE, await run('REWRITE', { maxRounds: 2 }), ['completed', 'failed']);
  assert.equal(done.status, 'completed');
  assert.equal(rewrites, 1, 'the coordinator drafts after the proposals only');
  const r = done.consensusReport;
  assert.equal(r.status, 'partial');
  assert.match(r.stopReason, /2-round limit/);
  assert.deepEqual(r.keyAgreements, ['Point version 1 (the referee could not confirm every reviewer accepts this)']);
  assert.equal(done.draft.version, done.rounds[1].draftVersion);
});

test('converge: a fixed-point stop keeps the exact words the panel checked', async () => {
  rewrites = 0;
  const done = await waitForWorkflow(BASE, await run('RECASE'), ['completed', 'failed']);
  assert.equal(done.status, 'completed');
  assert.match(done.consensusReport.stopReason, /stopped changing/i);
  assert.deepEqual(done.consensusReport.keyAgreements, ['Shared point (the referee could not confirm every reviewer accepts this)']);
});

// Study 2 (15 Nov): debate turns on a raw-mode model (Qwen) went through /api/chat, where Ollama's Qwen tool-call
// reader can crash; they now take the same raw path as every other Qwen call, with the turn's own options.
test('executor: a Qwen seat on Ollama takes raw mode, with its temperature, turn cap and token count', async () => {
  const before = stub.bodies.length;
  const qwen = [1, 2].map((n) => simAgent(n, { providerId: 'ollama-macbook', modelId: 'qwen3.8:27b', temperature: 0.4 }));
  const done = await waitForWorkflow(BASE, await run('QUESTIONS', { protocol: 'dialectic', maxRounds: 1, humanInLoop: false, agents: qwen }), ['completed', 'failed']);
  assert.equal(done.status, 'completed', JSON.stringify(done.logs?.slice(-3)));
  const sent = stub.bodies.slice(before).map((b) => JSON.parse(b)).find((b) => b.model === 'qwen3.8:27b');
  assert.ok(sent, 'the Qwen turn reached the stub');
  assert.equal(sent.raw, true);
  assert.equal(sent.messages, undefined, 'not the chat API');
  assert.match(sent.prompt, /^<\|im_start\|>system\n[\s\S]*<\|im_start\|>assistant\n$/);
  assert.deepEqual(sent.options, { temperature: 0.4, num_predict: 6144 });
  assert.equal(done.rounds[0].turns[0].tokenCount, 3, 'eval_count from the raw reply');
});

test('questions: a declined question is never asked again', async () => {
  const before = stub.bodies.length;
  const id = await run('QUESTIONS', { protocol: 'delphi', maxRounds: 3, humanInLoop: true, maxClarifications: 3 });
  await waitForWorkflow(BASE, id, ['awaiting_input']);
  await call(BASE, 'POST', `/api/v1/workflows/${id}/respond`, { skip: true });
  const done = await waitForWorkflow(BASE, id, ['completed', 'failed', 'awaiting_input']);
  assert.equal(done.status, 'completed', 'the same question must not pause the debate again');
  assert.equal(done.clarifications.length, 1);
  assert.ok(stub.bodies.slice(before).some((b) => b.includes('Do NOT ask them again')), 'agents should be told not to re-ask');
});

test('turn metadata: no invented key points, no headings mistaken for points', async () => {
  const id = await run('QUESTIONS', { protocol: 'dialectic', maxRounds: 1, humanInLoop: false });
  const done = await waitForWorkflow(BASE, id, ['completed', 'failed']);
  const t = done.rounds[0].turns[0];
  assert.deepEqual(t.argumentNode.keyAssertions, ['point one', 'point two']);
  assert.ok(!JSON.stringify(done).includes('asserts primary constraint validation'));
});

// Think Tank as a service (docs/SERVICES.md): the standard envelope, an honest
// "unsure" when the panel doesn't sign off, and the service's own key.
test('service: nexushub.decide runs Think Tank and answers in the standard envelope', async () => {
  const backing = await call(BASE, 'POST', '/api/v1/workflows', {
    title: 'Think Tank service', taskDescription: 'set per request', protocol: 'converge', maxRounds: 5, consensusThreshold: 85, agents,
  });
  assert.equal(backing.status, 201, backing.text);
  const pub = await call(BASE, 'POST', '/api/v1/published-apis', { name: 'Think Tank', slug: 'think-tank', workflowTemplateId: backing.body.workflow.id });
  assert.equal(pub.status, 201, pub.text);
  const key = pub.body.apiKey as string;
  const svc = async (body: unknown, apiKey?: string) => {
    const r = await fetch(`${BASE}/v1/services/nexushub.decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(apiKey ? { 'x-api-key': apiKey } : {}) },
      body: JSON.stringify(body),
    });
    return { status: r.status, body: await r.json() };
  };

  const list = await (await fetch(`${BASE}/v1/services`)).json();
  assert.ok(list.services.some((s: any) => s.id === 'nexushub.decide' && s.available && s.kind === 'workflow'));
  assert.equal((await svc({ input: { question: 'x' } })).status, 401, 'the service key is required');
  assert.equal((await svc({ input: {} }, key)).status, 400, 'a question is required');

  const ok = await svc({ input: { question: 'SCENARIO-HAPPY: should we do X?' }, options: { wait: true } }, key);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.status, 'ok');
  assert.equal(ok.body.result.answer, 'The agreed answer.');
  assert.equal(ok.body.result.ratification.ratified, true);
  assert.equal(ok.body.provenance.panel.length, 3);
  assert.equal(ok.body.provenance.usedFallback, false);
  assert.ok(ok.body.provenance.latencyMs > 0);
  const polled = await fetch(`${BASE}${ok.body.statusUrl}`, { headers: { 'x-api-key': key } });
  assert.equal((await polled.json()).result.answer, 'The agreed answer.');

  // Agents claim agreement but the referee rejects it: finished, yet "unsure" — never a fake "ok".
  const sneaky = await svc({ input: { question: 'SCENARIO-SNEAKY: should we do X?' }, options: { wait: true } }, key);
  assert.equal(sneaky.body.status, 'unsure');
});
