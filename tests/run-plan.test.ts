import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { entersOwed, staysInside } from '../shared/runPlan.ts';
import { call, testServer } from './helpers.ts';

// Phase 5d (NC-1 v3, NC-2): Enters owed on the Before-you-start card, and seats that repeat a tool.
const qwen = { key: 'cloud:alibaba' }, claude = { key: 'cloud:claude' }, kimi = { key: 'cloud:kimi' }, agy = { key: 'cloud:gemini' }, local = { key: 'local:ollama-macbook/x' };

test('Enters owed: one per owner-driven turn; debates per round; a Kimi judge scores too; Kimi starts with two', () => {
  const d = entersOwed({ mode: 'debate', rounds: 3, judging: 'standard', seats: [qwen, claude], judge: kimi });
  assert.deepEqual(d.parts, [{ who: 'Qwen', n: 3 }, { who: 'Kimi', n: 3 }]); // Kimi: score r2 + verdict + 1 to start
  assert.equal(d.total, 6);
  assert.equal(entersOwed({ mode: 'debate', rounds: 3, judging: 'thorough', seats: [claude, local], judge: kimi }).total, 4);
  assert.equal(entersOwed({ mode: 'single', rounds: 1, seats: [agy] }).total, 1);
  assert.equal(entersOwed({ mode: 'all', rounds: 1, seats: [qwen, qwen, claude] }).total, 2);
  assert.equal(entersOwed({ mode: 'duel', rounds: 1, seats: [local, claude] }).total, 0);
  assert.equal(staysInside({ product: 'Manifold' }), true);
  assert.equal(staysInside({ product: 'Greyspace' }), false);
  assert.equal(staysInside(null), false);
});

const srv = testServer(3912);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-plan-'));
before(() => srv.start({ NEXUSHUB_RUNS_DIR: path.join(dir, 'runs'), NEXUSHUB_WORKSPACE_FILE: path.join(dir, 'workspace.json') }));
after(() => srv.stop());

test('two seats of one tool on different models keep their own seats; the view is set at creation', async () => {
  const q = (role: string, model: string) => ({ role, key: 'cloud:alibaba', label: 'Qwen', kind: 'cloud', model });
  const c = (await call(srv.base, 'POST', '/api/v1/workspace/chats', { title: 'two qwens', mode: 'debate', rounds: 2, view: 'track', slots: [q('For', 'qwen3.8-max'), q('Against', 'qwen3.8-plus')] })).body.chat;
  assert.deepEqual(c.slots.map((s: any) => [s.seat, s.model]), [['s1', 'qwen3.8-max'], ['s2', 'qwen3.8-plus']]);
  assert.equal(c.view, 'track');
  const d = (await call(srv.base, 'POST', '/api/v1/workspace/chats', { title: 'odd view', mode: 'single', view: 'grid', slots: [q('AI', 'qwen3.8-max')] })).body.chat;
  assert.equal(d.view, 'sentences', 'an unknown view falls back to Your defaults (phase 5f)');
});
