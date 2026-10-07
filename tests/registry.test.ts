import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertModelAllowed } from '../server/modelRegistry.ts';

// Role locks (config/model-registry.json): a live model reserved for one job is
// never quietly reused for another. Owner, 2026-10-07: "qwen3-koinon-t1 is not
// supposed to be used for coding".

test('registry: MANAS T1 (koinon) refuses debate/coding work, with or without its tag', () => {
  for (const id of ['qwen3-koinon-t1', 'qwen3-koinon-t1:latest', 'QWEN3-KOINON-T1:latest']) {
    assert.throws(() => assertModelAllowed(id, 'nexushub.debate'), /role-locked to yuga\.manas\.signal/);
  }
});

test('registry: MANAS T1 is allowed its own job; unlisted models are unrestricted', () => {
  assert.doesNotThrow(() => assertModelAllowed('qwen3-koinon-t1:latest', 'yuga.manas.signal'));
  assert.doesNotThrow(() => assertModelAllowed('qwen3:30b-a3b-q4_K_M', 'nexushub.debate'));
  assert.doesNotThrow(() => assertModelAllowed(undefined, 'nexushub.debate'));
});
