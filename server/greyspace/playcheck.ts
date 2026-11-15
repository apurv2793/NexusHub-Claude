import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ROOT_DIR } from '../config.ts';

// ---------------------------------------------------------------
// Greyspace behaviour gate (docs/GREYSPACE-ORCHESTRATION.md §3, owner 2026-10-09: option A).
// A draft that compiled is written into a separate gate copy of the project (its own Editor,
// opened with the official Unity CLI), recompiled, and played with the brief's behaviour steps
// by the Greyspace session's runner (Tools/briefcheck/run_behaviour.py). The gate copy is reset
// after every brief. One brief at a time: the gate has one Editor.
// ---------------------------------------------------------------

export interface PlayResult {
  checked: boolean;
  score: number | null; // 4 all checks pass · 2 partial, no exceptions · 0 exception / nothing passes
  status?: string;
  steps?: string[];
  reason?: string;
}

/** The protocol's scoring (Greyspace exam v2 behaviourProtocol). */
export function behaviourScore(status: string, steps: string[]): number {
  if (status === 'pass') return 4;
  const exception = steps.some((s) => /^FAIL: (eval error|unparseable)/.test(s));
  return !exception && steps.some((s) => s === 'PASS') ? 2 : 0;
}

interface Cfg { gateProjectPath?: string; unityCli?: string }
const cfg = (): Cfg => {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'config', 'greyspace.json'), 'utf8'));
  } catch {
    return {};
  }
};

export type Exec = (cmd: string, args: string[], cwd: string, timeoutMs: number) => Promise<{ code: number; out: string }>;

const run: Exec = (cmd, args, cwd, timeoutMs) =>
  new Promise<{ code: number; out: string }>((resolve) => {
    // The runner calls `unity` by name: put the CLI's folder on PATH.
    const bin = cfg().unityCli ? path.dirname(cfg().unityCli!) : '';
    execFile(cmd, args, { cwd, timeout: timeoutMs, maxBuffer: 16 << 20, env: { ...process.env, UNITY_NON_INTERACTIVE: '1', PATH: `${bin}:${process.env.PATH}` } }, (err, stdout, stderr) =>
      resolve({ code: err ? ((err as any).code ?? 1) : 0, out: `${stdout}${stderr}` }));
  });

let queue: Promise<unknown> = Promise.resolve();

// ---------------------------------------------------------------- Unity CLI calls
// Names from the Greyspace session's map (live on CLI 1.0.0-beta.13, 5–9 Nov, 93/93; this Mac has beta.17, whose help
// text was read but not run live). Every `command` call names the gate project, so no other open Editor is targeted.
// ponytail: OLD_NAMES + the retry in editorCommand are a bridge until beta.17 is checked live on the gate — if the CLI
// says a new name is unknown, the old flat name is tried once and the one that answered is logged and kept. Delete
// OLD_NAMES, `resolved` and the retry once the log shows only new names.
const OLD_NAMES: Record<string, string> = {
  'editor.playmode stop': 'editor_stop',
  'script recompile': 'recompile',
  'script recompile_status': 'recompile_status',
};
const UNKNOWN_COMMAND = /unknown (pipeline )?command|command\b[^\n]{0,80}\bnot (found|registered|recognized)|no (such )?command (named|called)|unrecognized command/i;
const resolved = new Map<string, string>();

/** `unity --non-interactive command --project-path <gate> [--timeout S] --result-only <name...> [args]` on the gate Editor. */
export async function editorCommand(exec: Exec, unity: string, gate: string, name: string, opts: { args?: string[]; timeoutS?: number; timeoutMs?: number } = {}) {
  const call = (n: string) => exec(unity, ['--non-interactive', 'command', '--project-path', gate, ...(opts.timeoutS ? ['--timeout', String(opts.timeoutS)] : []), '--result-only', ...n.split(' '), ...(opts.args ?? [])], gate, opts.timeoutMs ?? 120_000);
  const known = resolved.get(name);
  if (known) return call(known);
  const r = await call(name);
  const old = OLD_NAMES[name];
  if (!old || !UNKNOWN_COMMAND.test(r.out)) {
    resolved.set(name, name);
    return r;
  }
  const o = await call(old);
  const oldWorked = !UNKNOWN_COMMAND.test(o.out);
  if (oldWorked) resolved.set(name, old);
  console.warn(`[playcheck] unity command "${name}" is unknown to this CLI; old name "${old}" ${oldWorked ? 'answered — using it' : 'is unknown too'}`);
  return oldWorked ? o : r;
}

/** Counts from the NUnit3 report `unity test --output` writes (the root <test-run> element). null = no usable report. */
export function parseTestReport(xml: string): { passed: number; failed: number; total: number } | null {
  const tag = /<test-run\b[^>]*>/.exec(xml)?.[0];
  if (!tag) return null;
  const n = (k: string) => Number(new RegExp(`\\s${k}="(\\d+)"`).exec(tag)?.[1] ?? NaN);
  const [passed, failed, total] = [n('passed'), n('failed'), n('total')];
  if ([passed, failed].some(Number.isNaN)) return null;
  return { passed, failed, total: Number.isNaN(total) ? passed + failed : total };
}

/** 'tests' briefs (GS-1, Greyspace B1 011f32b): the draft is an EditMode NUnit test file, run with the brief's filter.
 *  4 = every test passes and the counts match the brief; 2 = some pass, none error; 0 = errors or nothing passes. */
export function testsScore(status: string, passed: number, failed: number, errors: string | null): number {
  if (status === 'pass') return 4;
  return !errors && passed > 0 ? 2 : 0;
}

/** Play-check one brief's draft on the gate copy. Serialized: callers wait their turn.
 *  `tests`: the draft is a test file — it goes to Assets/Tests/Editor (B1) and the brief's tests are run instead of played. */
export function playCheck(examFile: string, caseId: string, files: Array<{ name: string; code: string }>, tests = false): Promise<PlayResult> {
  const job = queue.then(() => playCheckNow(examFile, caseId, files, tests));
  queue = job.catch(() => undefined);
  return job;
}

async function playCheckNow(examFile: string, caseId: string, files: Array<{ name: string; code: string }>, tests: boolean): Promise<PlayResult> {
  const { gateProjectPath: gate, unityCli: unity } = cfg();
  if (!gate || !unity || !fs.existsSync(path.join(gate, 'Assets')) || !fs.existsSync(unity)) {
    return { checked: false, score: null, reason: 'Greyspace gate copy or Unity CLI not set up on this machine.' };
  }
  const cmd = (name: string, timeoutMs?: number) => editorCommand(run, unity, gate, name, { timeoutMs });
  const tracked = (await run('git', ['ls-files', 'Assets'], gate, 30_000)).out.split('\n');
  try {
    for (const f of files) {
      const existing = tracked.find((p) => path.basename(p) === f.name);
      fs.writeFileSync(path.join(gate, existing ?? path.join('Assets', tests ? path.join('Tests', 'Editor') : 'Scripts', f.name)), f.code);
    }
    await cmd('editor.playmode stop');
    await cmd('script recompile');
    let compiled: any = null;
    for (let i = 0; i < 60 && !compiled; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      const s = await cmd('script recompile_status', 30_000);
      try {
        const j = JSON.parse(s.out.slice(s.out.indexOf('{')));
        if (j.status === 'completed') compiled = j;
      } catch {
        /* still compiling */
      }
    }
    if (!compiled) return { checked: false, score: null, reason: 'Gate Editor did not finish compiling in 3 min.' };
    if (compiled.compilationFailed) return { checked: true, score: 0, status: 'compile-failed', steps: (compiled.errors ?? []).map(String).slice(0, 5) };
    if (tests) return await runTestsOnGate(run, unity, gate, examFile, caseId);
    const r = await run('python3', ['Tools/briefcheck/run_behaviour.py', examFile, '--project', gate, '--ids', caseId], gate, 900_000);
    if (/INVALID RUN/.test(r.out)) return { checked: false, score: null, reason: 'Invalid run: frames not advancing on the gate Editor (not a model failure).' };
    const line = r.out.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('{') && l.includes(`"${caseId}"`)).pop();
    if (!line) return { checked: false, score: null, reason: `Runner gave no result: ${r.out.slice(-300)}` };
    const res = JSON.parse(line);
    if (res.status === 'skipped') return { checked: false, score: null, status: 'skipped', reason: res.reason };
    const steps: string[] = (res.steps ?? []).map(String);
    return { checked: true, score: behaviourScore(res.status, steps), status: res.status, steps: steps.slice(0, 8) };
  } catch (e) {
    return { checked: false, score: null, reason: e instanceof Error ? e.message : String(e) };
  } finally {
    // Back to a clean gate: drafts reverted, new files (and their .meta) removed, Editor recompiled.
    await run('git', ['checkout', '-q', '--', 'Assets'], gate, 30_000);
    await run('git', ['clean', '-qfd', 'Assets/Scripts', 'Assets/Tests'], gate, 30_000);
    await cmd('editor.playmode stop');
    await cmd('script recompile');
  }
}

/** 'tests' briefs: `unity --non-interactive test <gate> --mode M [--filter X] --timeout 600 --output <xml>` — the form
 *  Greyspace's own runner (Tools/briefcheck/run_behaviour.py) uses, passing on beta.13; beta.17's `unity test --help`
 *  shows the same `test [options] [project]` with no `run` subcommand. Counts come from the NUnit report, not stdout.
 *  ponytail: `unity test` drives the Editor's batch test runner, and older CLIs refused a project that is already open
 *  (the gate Editor stays open for the Play-mode checks). If it writes no report, the tests are run once more inside the
 *  open Editor with the old `command run_tests` (JSON summary) and that is logged. Delete the fallback once a live
 *  beta.17 run on the gate writes a report.
 *  Pass = no error, nothing failed, something passed, and the counts match the brief's "expect". */
export async function runTestsOnGate(exec: Exec, unity: string, gate: string, examFile: string, caseId: string): Promise<PlayResult> {
  const c = (JSON.parse(fs.readFileSync(examFile, 'utf8')).cases as any[]).find((x) => x.id === caseId);
  const spec = c?.behaviour?.runTests ?? {};
  const mode = spec.mode ?? 'EditMode';
  const filter = spec.filter ? ['--filter', String(spec.filter)] : [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-gate-tests-'));
  const xml = path.join(dir, 'results.xml');
  let passed = 0, failed = 0, errors: string | null = null;
  try {
    const r = await exec(unity, ['--non-interactive', 'test', gate, '--mode', mode, ...filter, '--timeout', '600', '--output', xml], gate, 660_000);
    const report = fs.existsSync(xml) ? parseTestReport(fs.readFileSync(xml, 'utf8')) : null;
    if (report) {
      ({ passed, failed } = report);
      if (report.total === 0) errors = `no tests matched the filter "${spec.filter}"`;
    } else {
      const o = await editorCommand(exec, unity, gate, 'run_tests', { args: ['--mode', mode, ...filter], timeoutS: 600, timeoutMs: 660_000 });
      console.warn(`[playcheck] unity test wrote no report (exit ${r.code}); ran the brief's tests in the open gate Editor with "command run_tests"`);
      try {
        const j = JSON.parse(o.out.slice(o.out.indexOf('{')));
        passed = j.Summary?.Passed ?? 0;
        failed = j.Summary?.Failed ?? 0;
        if (!j.Summary || (j.Summary.Total ?? 0) === 0) errors = `no tests matched the filter "${spec.filter}"`;
      } catch {
        errors = `no test result from the gate: ${(r.out.slice(-150) + ' | ' + o.out.slice(-150)).trim()}`;
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const m = /(\d+)\s+passed,\s*(\d+)\s+failed/i.exec(String(c?.behaviour?.expect ?? ''));
  const matches = !m || (Number(m[1]) === passed && Number(m[2]) === failed);
  const status = !errors && failed === 0 && passed > 0 && matches ? 'pass' : 'fail';
  const summary = `${passed} passed, ${failed} failed${m && !matches ? ` (brief expects ${m[0]})` : ''}${errors ? ` — ${errors.slice(0, 200)}` : ''}`;
  return { checked: true, score: testsScore(status, passed, failed, errors), status, steps: [summary] };
}
