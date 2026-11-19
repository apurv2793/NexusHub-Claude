import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { GUARDRAILS } from '../shared/guardrails.ts';

// Owner, 19 Nov: a guardrail is one entry with its plain words, where the code enforces it and the test that
// proves it. CI fails if an entry points at a file that does not exist.
const ROOT = path.resolve(import.meta.dirname, '..');

test('every guardrail names an enforcing file and a test file that exist', () => {
  assert.ok(GUARDRAILS.length >= 6);
  for (const g of GUARDRAILS) {
    assert.match(g.id, /^[a-z][a-z0-9-]+$/, g.id);
    assert.ok(g.words.length > 5, g.id);
    assert.ok(fs.existsSync(path.join(ROOT, g.enforcedIn)), `${g.id}: missing ${g.enforcedIn}`);
    assert.ok(fs.existsSync(path.join(ROOT, g.provenBy)), `${g.id}: missing ${g.provenBy}`);
  }
});

test('guardrail ids are unique', () => {
  const ids = GUARDRAILS.map((g) => g.id);
  assert.equal(new Set(ids).size, ids.length);
});
