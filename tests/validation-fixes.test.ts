import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import http from 'node:http';
import { assertWebhookTarget, postWebhook } from '../server/net.ts';
import { stripThinking } from '../server/services/brain.ts';
import { badLimit } from '../server/routes/publishedApis.ts';
import { JSON_ADMIN, testServer } from './helpers.ts';

// Independent validation 2026-10-09 (N1-N13): each fix that can be checked offline keeps a guard here.

const srv = testServer(3999);
before(() => srv.start());
after(() => srv.stop());
const post = (p: string, body: unknown) => fetch(srv.base + p, { method: 'POST', headers: JSON_ADMIN, body: JSON.stringify(body) });

test('N1: reasoning blocks never reach a debate transcript', () => {
  assert.equal(stripThinking('<think>secret plan</think>\nARGUMENT: ship it'), 'ARGUMENT: ship it');
  assert.equal(stripThinking('<THINK>a</THINK>x<think>b</think>y'), 'xy');
  assert.equal(stripThinking('<think>\nThe user wants a prompt. Let me'), '', 'thinking cut off by the word limit is not an answer');
  assert.equal(stripThinking('Answer <think>half'), 'Answer');
});

test('N4: a published API limit of 0 (or junk) is refused; 1..10000 accepted', async () => {
  assert.match(badLimit({ rateLimitPerMinute: 0 })!, /1 to 10000/);
  assert.match(badLimit({ concurrencyLimit: 10001 })!, /1 to 10000/);
  assert.match(badLimit({ rateLimitPerMinute: 2.5 })!, /whole number/);
  assert.equal(badLimit({ rateLimitPerMinute: 60, concurrencyLimit: 3 }), null);
  assert.equal(badLimit({}), null);
  const wf = await (await post('/api/v1/workflows', { title: 't', taskDescription: 'd' })).json();
  const created = await post('/api/v1/published-apis', { name: 'n4', workflowTemplateId: wf.workflow.id, rateLimitPerMinute: 0 });
  assert.equal(created.status, 400);
  const ok = await (await post('/api/v1/published-apis', { name: 'n4b', workflowTemplateId: wf.workflow.id })).json();
  const put = await fetch(`${srv.base}/api/v1/published-apis/${ok.api.id}`, { method: 'PUT', headers: JSON_ADMIN, body: JSON.stringify({ concurrencyLimit: 0 }) });
  assert.equal(put.status, 400);
});

test('N8: a debate with an unknown protocol or provider is refused up front', async () => {
  assert.equal((await post('/api/v1/workflows', { title: 't', taskDescription: 'd', protocol: 'shouting' })).status, 400);
  const bad = await post('/api/v1/workflows', {
    title: 't', taskDescription: 'd',
    agents: [{ name: 'A', providerId: 'no-such-provider', modelId: 'x', temperature: 0.5 }],
  });
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).error, /not a known provider/);
  assert.equal((await post('/api/v1/workflows', { title: 't', taskDescription: 'd', protocol: 'converge' })).status, 201);
});

test('N9: quick generate uses real fleet seats and invents no agreement figure', async () => {
  const res = await post('/api/v1/templates/generate-from-prompt', { prompt: 'Should we red team the payments API?' });
  const body = await res.json();
  const tpl = body.template ?? body;
  const providers = tpl.agents.map((a: { providerId: string }) => a.providerId);
  for (const p of providers) assert.ok(!['ollama-local', 'lmstudio-local', 'local-simulated'].includes(p), p);
  assert.doesNotMatch(JSON.stringify(tpl), /\d+% alignment/);
});

test('N7: referee outages are counted and visible on the health endpoint', async () => {
  const h = await (await fetch(srv.base + '/api/v1/system/health')).json();
  for (const part of ['referee', 'heads', 'judge']) assert.equal(typeof h.referee[part].failures, 'number');
});

test('N11: a webhook name that resolves to a private address is refused', async () => {
  const toPrivate = (async () => [{ address: '10.0.0.5', family: 4 }]) as never;
  const toPublic = (async () => [{ address: '93.184.216.34', family: 4 }]) as never;
  await assert.rejects(assertWebhookTarget('https://rebind.example.com/hook', toPrivate), /resolves to private address/);
  assert.equal(await assertWebhookTarget('https://ok.example.com/hook', toPublic), 'https://ok.example.com/hook');
});

test('NH-01: a webhook that answers with a redirect is not followed', async () => {
  let reached = false;
  const inner = http.createServer((_q, s) => { reached = true; s.end('ok'); });
  const outer = http.createServer((_q, s) => { s.writeHead(307, { Location: `http://127.0.0.1:${(inner.address() as any).port}/` }); s.end(); });
  await Promise.all([inner, outer].map((x) => new Promise<void>((r) => x.listen(0, '127.0.0.1', () => r()))));
  try {
    const res = await postWebhook(`http://127.0.0.1:${(outer.address() as any).port}/hook`, 'test', { ok: true });
    assert.equal(res.status, 307);
    assert.equal(reached, false, 'the redirect target was called');
  } finally {
    inner.close();
    outer.close();
  }
});
