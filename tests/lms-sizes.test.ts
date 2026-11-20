import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { lmsSizes } from '../server/routes/modelPlatform.ts';

// Home › Memory (owner, 20 Nov): the Mac's free memory needs LM Studio's loaded model sizes, read from `lms ps --json`.
test('lms sizes: read from lms ps; missing tool means unmeasured, not zero', async () => {
  const bin = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lms-')), 'lms');
  fs.writeFileSync(bin, `#!/bin/sh\necho '[{"identifier":"poolside/laguna-s-2.1","modelKey":"poolside/laguna-s-2.1","sizeBytes":71163115283}]'\n`, { mode: 0o755 });
  process.env.NEXUSHUB_LMS_BIN = bin;
  assert.deepEqual(await lmsSizes(), { 'poolside/laguna-s-2.1': 71.2 });
  process.env.NEXUSHUB_LMS_BIN = '/nonexistent/lms';
  assert.deepEqual(await lmsSizes(), {});
});
