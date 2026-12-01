import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';

// Ashbound Vaults engine exam (exams/ashbound.engine_code.json, kind code-ts; owner, 24 Nov 2026: the game baseline is
// now the Ashbound modular engine). NexusHub only READS the game: every answer is type-checked inside a throwaway copy
// of its src/ (assets left out: image imports are typed by vite/client, so the files aren't needed) with the game's own
// tsconfig and TypeScript, then, where the brief has one, a behaviour check runs the answer's pure functions with tsx.
export type AshRule = { id?: string; re: string; msg: string };
export type AshCase = { id: string; kind: string; path: string | null; prompt: string; mustContain?: string[]; mustContainAny?: string[][]; forbid?: AshRule[]; behaviour?: string; outputFormat?: 'json' };
export type AshDef = { engineRules?: AshRule[] };
export type AshResult = {
  codeBlock: boolean; rulesClean: boolean; rulesBroken: string[]; specComplete: boolean; missing: string[];
  compiles: boolean | null; compileErrors: string[]; behaviour: 0 | 4 | null; behaviourSteps: string[]; behaviourNote: string | null;
};

export const ashboundProject = (): string | null => {
  const p = process.env.NEXUSHUB_ASHBOUND_PATH || (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'config', 'ashbound.json'), 'utf8')).projectPath as string; } catch { return ''; } })();
  return p && fs.existsSync(path.join(p, 'tsconfig.json')) && fs.existsSync(path.join(p, 'node_modules', '.bin', 'tsc')) ? p : null;
};

/** The last fenced block of the wanted kind (models sometimes show a draft first). */
export function lastBlock(text: string, langs: string[]): string | null {
  const re = /```([a-zA-Z]*)\s*\n([\s\S]*?)```/g;
  let found: string | null = null;
  for (let m = re.exec(text); m; m = re.exec(text)) if (!m[1] || langs.includes(m[1].toLowerCase())) found = m[2];
  return found;
}

const squash = (s: string) => s.replace(/\s+/g, ' ');
const run = (bin: string, args: string[], cwd: string, ms: number, signal?: AbortSignal) => new Promise<{ code: number | null; out: string }>((resolve) =>
  execFile(bin, args, { cwd, timeout: ms, signal, maxBuffer: 4_000_000, env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: os.tmpdir() } }, (err, stdout, stderr) =>
    resolve({ code: err ? (typeof (err as NodeJS.ErrnoException & { code?: unknown }).code === 'number' ? (err as unknown as { code: number }).code : 1) : 0, out: `${stdout}${stderr}` })));

/** Static checks only (no game needed): block, rules, required parts. */
export function staticCheck(text: string, c: AshCase, def: AshDef): Omit<AshResult, 'compiles' | 'compileErrors' | 'behaviour' | 'behaviourSteps' | 'behaviourNote'> & { code: string } {
  if (c.outputFormat === 'json') {
    const raw = lastBlock(text, ['json']) ?? text.trim();
    let ok = false;
    try { JSON.parse(raw); ok = true; } catch { /* not JSON */ }
    const low = raw.toLowerCase();
    const missing = (c.mustContainAny ?? []).filter((alts) => !alts.some((a) => low.includes(a.toLowerCase()))).map((alts) => alts.join(' | '));
    return { code: raw, codeBlock: ok, rulesClean: true, rulesBroken: [], specComplete: missing.length === 0, missing };
  }
  const code = lastBlock(text, ['ts', 'typescript', 'tsx']) ?? '';
  const rules = [...(c.path?.startsWith('src/engine/') ? def.engineRules ?? [] : []), ...(c.forbid ?? [])];
  const rulesBroken = code ? rules.filter((r) => new RegExp(r.re).test(code)).map((r) => r.msg) : [];
  const missing = (c.mustContain ?? []).filter((m) => !squash(code).includes(squash(m)));
  return { code, codeBlock: code.trim().length > 0, rulesClean: rulesBroken.length === 0, rulesBroken, specComplete: missing.length === 0, missing };
}

/** Full check: static, then type-check in a throwaway copy of the game, then behaviour. */
export async function checkAshbound(text: string, c: AshCase, def: AshDef, signal?: AbortSignal): Promise<AshResult> {
  const s = staticCheck(text, c, def);
  const base = { codeBlock: s.codeBlock, rulesClean: s.rulesClean, rulesBroken: s.rulesBroken, specComplete: s.specComplete, missing: s.missing };
  if (c.outputFormat === 'json' || !c.path) return { ...base, compiles: null, compileErrors: [], behaviour: null, behaviourSteps: [], behaviourNote: null };
  const project = ashboundProject();
  if (!project) return { ...base, compiles: null, compileErrors: [], behaviour: null, behaviourSteps: [], behaviourNote: 'Ashbound is not on this machine: type check and behaviour not run' };
  if (!s.codeBlock) return { ...base, compiles: false, compileErrors: ['no ```ts block in the answer'], behaviour: c.behaviour ? 0 : null, behaviourSteps: [], behaviourNote: null };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-ashbound-'));
  try {
    fs.copyFileSync(path.join(project, 'tsconfig.json'), path.join(tmp, 'tsconfig.json'));
    fs.symlinkSync(path.join(project, 'node_modules'), path.join(tmp, 'node_modules'));
    fs.cpSync(path.join(project, 'src'), path.join(tmp, 'src'), { recursive: true, filter: (p) => !p.includes(`${path.sep}src${path.sep}assets`) });
    fs.mkdirSync(path.join(tmp, 'src', 'assets'), { recursive: true });
    const file = path.join(tmp, c.path);
    if (!file.startsWith(path.join(tmp, 'src') + path.sep)) throw new Error('answer path must stay inside src/');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, s.code);
    const tc = await run(path.join(project, 'node_modules', '.bin', 'tsc'), ['--noEmit', '-p', tmp], tmp, 180_000, signal);
    const compileErrors = tc.out.split('\n').filter((l) => /error TS\d+/.test(l)).map((l) => l.trim());
    const compiles = tc.code === 0 && compileErrors.length === 0;
    if (!compiles || !c.behaviour) return { ...base, compiles, compileErrors: compileErrors.slice(0, 8), behaviour: c.behaviour ? (compiles ? null : 0) : null, behaviourSteps: [], behaviourNote: null };
    // Behaviour: the brief's checks run against the answer's module (imported as `m`).
    const lines = c.behaviour.split('\n'), imports = lines.filter((l) => l.startsWith('import ')), body = lines.filter((l) => !l.startsWith('import '));
    const mod = './' + c.path.replace(/\.tsx?$/, '');
    fs.writeFileSync(path.join(tmp, '__check.ts'), [`import * as m from '${mod}';`, ...imports, 'const out: string[] = [];', 'const check = (ok: boolean, msg: string) => out.push((ok ? "PASS " : "FAIL ") + msg);', 'try {', ...body, '} catch (e) { out.push("FAIL threw: " + (e instanceof Error ? e.message : String(e))); }', 'console.log(out.join("\\n"));'].join('\n'));
    const br = await run(path.join(ROOT_DIR, 'node_modules', '.bin', 'tsx'), ['__check.ts'], tmp, 60_000);
    const steps = br.out.split('\n').filter((l) => /^(PASS|FAIL) /.test(l));
    const passed = steps.length > 0 && steps.every((l) => l.startsWith('PASS '));
    return { ...base, compiles, compileErrors: [], behaviour: passed ? 4 : 0, behaviourSteps: steps, behaviourNote: steps.length ? null : `behaviour check produced no result: ${br.out.trim().slice(-300)}` };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const examFile = () => JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'exams', 'ashbound.engine_code.json'), 'utf8'));
/** The exam's instructions are the live service's instructions too, so exam scores describe live behaviour. */
export const ashboundSystemPrompt = (): string => examFile().system;
export const ashboundEngineRules = (): AshRule[] => examFile().engineRules ?? [];

export const ashboundPathOk = (p: string) => /^src\/[\w./-]+\.tsx?$/.test(p) && !p.includes('..');
/** Live check for one engine file: block, engine rules, type check (no brief-specific parts or behaviour). `pass` is
 *  null when the type check could not run (no game here, or the compiler itself stopped): not measured, never a pass. */
export async function checkAshboundFile(text: string, filePath: string, signal?: AbortSignal) {
  if (!ashboundPathOk(filePath)) throw new Error('path must be a .ts/.tsx file under src/');
  const r = await checkAshbound(text, { id: 'live', kind: 'live', path: filePath, prompt: '' }, { engineRules: ashboundEngineRules() }, signal);
  const compiles = r.compiles === false && r.codeBlock && !r.compileErrors.length ? null : r.compiles;
  return { pass: !r.codeBlock || !r.rulesClean ? false : compiles, compiles, rulesBroken: r.rulesBroken, compileErrors: r.compileErrors, note: r.behaviourNote };
}
