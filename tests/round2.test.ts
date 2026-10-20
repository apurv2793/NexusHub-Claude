import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { unsupportedSchemaKeywords } from '../server/exams/scoring.ts';
import { loadSchema } from '../server/modelRegistry.ts';
import { OLLAMA_TURN_MAX_TOKENS, turnMaxTokens } from '../server/engine/executor.ts';
import { nextOutage } from '../server/services/phoneAlert.ts';
import { testServer, TOKEN } from './helpers.ts';

// Round-2 validation fixes (20 Oct): NH-4 drain, NH-5 alert names, NH-7 schema keywords, NH-9 per-model cap.
const srv = testServer(3988);
before(() => srv.start());
after(() => srv.stop());

test('NH-4: while draining, new service calls get 503 + Retry-After; health says so', async () => {
  const d = await fetch(`${srv.base}/api/v1/system/drain`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ seconds: 5 }) });
  assert.equal(d.status, 200);
  const r = await fetch(`${srv.base}/v1/services/manifold.strategy_generation`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 503);
  assert.equal(r.headers.get('retry-after'), '15');
  assert.equal((await r.json()).error.type, 'draining');
  assert.equal((await (await fetch(`${srv.base}/api/v1/system/health`)).json()).draining, true);
  const bad = await fetch(`${srv.base}/api/v1/system/drain`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ seconds: -1 }) });
  assert.equal(bad.status, 400);
});

test('NH-5: the notice names the machine that is down', () => {
  const t = Date.parse('2026-10-20T10:00:00Z');
  const r = nextOutage({ downSince: t, alerted: false }, false, t + 16 * 60_000, null, 14, 'lmstudio-macbook');
  assert.match(r.message!, /^lmstudio-macbook unreachable/);
});

test('NH-7: schemas using keywords the checker does not implement are refused; the recipe schema is clean', () => {
  assert.deepEqual(unsupportedSchemaKeywords(loadSchema('config/schemas/manifold.strategy_generation.recipe.json')), []);
  assert.deepEqual(unsupportedSchemaKeywords({ type: 'object', properties: { name: { type: 'string', pattern: '^a', minLength: 1 } } }).sort(), ['minLength', 'pattern']);
  assert.deepEqual(unsupportedSchemaKeywords({ properties: { pattern: { type: 'string' } } }), [], 'a property named "pattern" is data, not a keyword');
});

test('NH-9: debate-turn cap comes from the registry per model, else the reasoning-sized default', () => {
  assert.equal(turnMaxTokens('no-such-model:latest'), OLLAMA_TURN_MAX_TOKENS);
  assert.equal(turnMaxTokens('ornith-1.5:35b'), OLLAMA_TURN_MAX_TOKENS, 'no cap set: unchanged');
});
