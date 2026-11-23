// Re-score saved answers from Ashbound exam runs with the current exam file (same answers, same checker), e.g. after
// a fairness fix. Usage: npx tsx scripts/rescore-ashbound.ts <run.json>...   (run JSON from GET /api/v1/exams/runs/:id)
import fs from 'node:fs';
import path from 'node:path';
import { checkAshbound, type AshCase } from '../server/exams/ashbound.ts';

const def = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'exams', 'ashbound.engine_code.json'), 'utf8'));
for (const f of process.argv.slice(2)) {
  const run = JSON.parse(fs.readFileSync(f, 'utf8')).run;
  const rows: Array<Record<string, unknown>> = [];
  for (const c of run.cases) {
    const brief = def.cases.find((x: AshCase) => x.id === c.id);
    if (!brief || c.error || !c.output) { rows.push({ id: c.id, ok: false, error: c.error ?? 'no saved answer' }); continue; }
    const r = await checkAshbound(c.output, brief, def);
    const ok = r.codeBlock && r.rulesClean && r.specComplete && r.compiles !== false && (r.behaviour === null || r.behaviour === 4);
    rows.push({ id: c.id, ok, compiles: r.compiles, behaviour: r.behaviour, rules: r.rulesBroken.join('; '), missing: r.missing.join('; '), seconds: Math.round((c.latencyMs ?? 0) / 100) / 10, firstError: (r.compileErrors[0] ?? '').replace(/^.*?\/src\//, 'src/').slice(0, 140) });
  }
  const passed = rows.filter((r) => r.ok).length;
  console.log(`\n${run.label} · exam v${def.version} · ${passed}/${rows.length} passed`);
  for (const r of rows) console.log(`  ${r.ok ? 'PASS' : 'FAIL'} ${r.id}${r.ok ? '' : ` · ${r.error ?? [r.compiles === false ? 'type check fails' : '', r.behaviour === 0 ? 'behaviour fails' : '', r.rules, r.missing ? `missing: ${r.missing}` : ''].filter(Boolean).join(' · ')}`}${r.firstError ? ` · ${r.firstError}` : ''}`);
  fs.writeFileSync(f.replace(/\.json$/, '.rescored.json'), JSON.stringify({ label: run.label, version: def.version, passed, total: rows.length, rows }, null, 1));
}
