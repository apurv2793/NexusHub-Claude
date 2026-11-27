import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agyFamilies, agyFamily, AGY_FAMILIES } from '../shared/runPlan.ts';

// Phase 8c (MD-3 A, owner 25 Nov): Antigravity also serves Claude and GPT-OSS models. They are listed under the
// Antigravity tile by family, and a seat on one reads "Antigravity · <model>". Owner-driven like any paste tool.
test('Antigravity models group by family; an unknown name is "Other", never dropped', () => {
  assert.deepEqual(['gemini-3.8-flash-high', 'claude-sonnet-4-6', 'Claude-Opus-5', 'gpt-oss-120b', 'GPT-OSS 20B', 'mystery-1'].map(agyFamily), ['Gemini', 'Claude', 'Claude', 'GPT-OSS', 'GPT-OSS', 'Other']);
  assert.deepEqual(AGY_FAMILIES, ['Gemini', 'Claude', 'GPT-OSS']);
  assert.deepEqual(agyFamilies(['gemini-4-neon-high', 'claude-sonnet-4-6', 'gemini-3.8-flash-low', 'x']), [['Gemini', ['gemini-4-neon-high', 'gemini-3.8-flash-low']], ['Claude', ['claude-sonnet-4-6']], ['GPT-OSS', []], ['Other', ['x']]]);
  assert.deepEqual(agyFamilies(['gemini-a']).map(([f, ms]) => [f, ms.length]), [['Gemini', 1], ['Claude', 0], ['GPT-OSS', 0]], '"Other" only when there is one');
});
