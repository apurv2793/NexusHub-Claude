import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ashboundProject, checkAshbound, staticCheck, type AshCase } from '../server/exams/ashbound.ts';

// The Ashbound engine exam is fair: every reference answer passes every check, and the classic mistakes fail.
// The type check and behaviour need the game on this machine; on the CI runner (no game) those parts are skipped.
const ROOT = path.resolve(import.meta.dirname, '..');
const def = JSON.parse(fs.readFileSync(path.join(ROOT, 'exams', 'ashbound.engine_code.json'), 'utf8'));
const ref = (c: AshCase) => {
  const json = path.join(ROOT, 'exams', 'ashbound', `${c.id}.json`);
  if (fs.existsSync(json)) return '```json\n' + fs.readFileSync(json, 'utf8') + '\n```';
  return '```ts\n' + fs.readFileSync(path.join(ROOT, 'exams', 'ashbound', `${c.id}.ts.txt`), 'utf8') + '\n```';
};
const hasGame = !!ashboundProject();

test('the exam has 8 briefs, each with a reference answer', () => {
  assert.equal(def.cases.length, 8);
  for (const c of def.cases) assert.ok(ref(c).length > 50, c.id);
});

test('every reference answer passes the static checks (block, engine rules, required parts)', () => {
  for (const c of def.cases as AshCase[]) {
    const s = staticCheck(ref(c), c, def);
    assert.ok(s.codeBlock && s.rulesClean && s.specComplete, `${c.id}: ${JSON.stringify({ broken: s.rulesBroken, missing: s.missing })}`);
  }
});

test('classic mistakes fail: Math.random in the engine, a boss name in the engine, a missing part', () => {
  const c1 = def.cases.find((c: AshCase) => c.id === 'ab-01-rarity-roll');
  assert.equal(staticCheck(ref(c1).replace('rng.next() * total', 'Math.random() * total'), c1, def).rulesClean, false);
  const c5 = def.cases.find((c: AshCase) => c.id === 'ab-05-boss-banner-names');
  assert.equal(staticCheck("```ts\nexport function bossBannerText() { return 'Scorch Warlord awakens'; }\n```", c5, def).rulesClean, false);
  assert.equal(staticCheck('```ts\nexport const x = 1;\n```', c1, def).specComplete, false);
});

test('every reference answer type-checks in the real game and passes its behaviour check', { skip: hasGame ? false : 'Ashbound is not on this machine' }, async () => {
  for (const c of def.cases as AshCase[]) {
    const r = await checkAshbound(ref(c), c, def);
    assert.notEqual(r.compiles, false, `${c.id} type check: ${r.compileErrors.join(' | ')}`);
    if (c.behaviour) assert.equal(r.behaviour, 4, `${c.id} behaviour: ${r.behaviourSteps.join(' | ')} ${r.behaviourNote ?? ''}`);
  }
});

test('a wrong answer that type-checks still fails its behaviour check', { skip: hasGame ? false : 'Ashbound is not on this machine' }, async () => {
  const c = def.cases.find((x: AshCase) => x.id === 'ab-02-element-multiplier');
  const r = await checkAshbound(ref(c).replace('return 1.5;', 'return 2;'), c, def);
  assert.equal(r.compiles, true);
  assert.equal(r.behaviour, 0);
});

test('v1.1: a valid export list at the end of the file counts (it was wrongly failed in v1)', () => {
  const c = def.cases.find((x: AshCase) => x.id === 'ab-04-region-pack');
  const alt = ref(c).replace(/export (interface|const|function) /g, '$1 ').replace('```\n', '').replace(/\n```$/, '\nexport { REGIONS, REGION_MAP, regionName };\nexport type { RegionEntry };\n```');
  assert.equal(staticCheck(alt, c, def).specComplete, true);
});

test('live check: an engine rule broken is caught; a path outside src/ is refused', async () => {
  const { checkAshboundFile } = await import('../server/exams/ashbound.ts');
  const r = await checkAshboundFile('```ts\nexport const x = Math.random();\n```', 'src/engine/x.ts');
  assert.equal(r.pass, false);
  assert.ok(r.rulesBroken.length > 0);
  await assert.rejects(checkAshboundFile('```ts\n```', '../etc/x.ts'));
});

test('live check: not measured is never a pass; a broken rule is still a measured failure', async () => {
  const { checkAshboundFile } = await import('../server/exams/ashbound.ts');
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const good = '```ts\nexport const x = 1;\n```', was = process.env.NEXUSHUB_ASHBOUND_PATH;
  try {
    process.env.NEXUSHUB_ASHBOUND_PATH = '/nonexistent';
    assert.deepEqual([(await checkAshboundFile(good, 'src/engine/x.ts')).pass, (await checkAshboundFile(good, 'src/engine/x.ts')).compiles], [null, null], 'no game here');
    assert.equal((await checkAshboundFile('```ts\nexport const x = Math.random();\n```', 'src/engine/x.ts')).pass, false);
    assert.equal((await checkAshboundFile('no code', 'src/engine/x.ts')).pass, false);
    // A game whose compiler dies without reporting a type error: the checker failed, not the answer.
    const game = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-game-'));
    fs.mkdirSync(path.join(game, 'node_modules', '.bin'), { recursive: true });
    fs.mkdirSync(path.join(game, 'src'));
    fs.writeFileSync(path.join(game, 'tsconfig.json'), '{}');
    const tsc = (body: string) => fs.writeFileSync(path.join(game, 'node_modules', '.bin', 'tsc'), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    process.env.NEXUSHUB_ASHBOUND_PATH = game;
    tsc('exit 1');
    assert.equal((await checkAshboundFile(good, 'src/engine/x.ts')).pass, null);
    tsc('echo "src/engine/x.ts(1,1): error TS2322: no"; exit 2');
    assert.equal((await checkAshboundFile(good, 'src/engine/x.ts')).pass, false);
    tsc('exit 0');
    assert.equal((await checkAshboundFile(good, 'src/engine/x.ts')).pass, true);
    // A stopped check ends at once instead of running to the end.
    tsc('exec sleep 20');
    const stop = new AbortController(), t0 = Date.now();
    setTimeout(() => stop.abort(), 100);
    await checkAshboundFile(good, 'src/engine/x.ts', stop.signal);
    assert.ok(Date.now() - t0 < 10_000);
  } finally {
    if (was === undefined) delete process.env.NEXUSHUB_ASHBOUND_PATH; else process.env.NEXUSHUB_ASHBOUND_PATH = was;
  }
});
