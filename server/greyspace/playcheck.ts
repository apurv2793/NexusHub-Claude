import { execFile } from 'child_process';
import fs from 'fs';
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

const run = (cmd: string, args: string[], cwd: string, timeoutMs: number) =>
  new Promise<{ code: number; out: string }>((resolve) => {
    // The runner calls `unity` by name: put the CLI's folder on PATH.
    const bin = cfg().unityCli ? path.dirname(cfg().unityCli!) : '';
    execFile(cmd, args, { cwd, timeout: timeoutMs, maxBuffer: 16 << 20, env: { ...process.env, UNITY_NON_INTERACTIVE: '1', PATH: `${bin}:${process.env.PATH}` } }, (err, stdout, stderr) =>
      resolve({ code: err ? ((err as any).code ?? 1) : 0, out: `${stdout}${stderr}` }));
  });

let queue: Promise<unknown> = Promise.resolve();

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
  const u = (args: string[], t = 120_000) => run(unity, ['--non-interactive', ...args], gate, t);
  const tracked = (await run('git', ['ls-files', 'Assets'], gate, 30_000)).out.split('\n');
  try {
    for (const f of files) {
      const existing = tracked.find((p) => path.basename(p) === f.name);
      fs.writeFileSync(path.join(gate, existing ?? path.join('Assets', tests ? path.join('Tests', 'Editor') : 'Scripts', f.name)), f.code);
    }
    await u(['command', '--result-only', 'editor_stop']);
    await u(['command', '--result-only', 'recompile']);
    let compiled: any = null;
    for (let i = 0; i < 60 && !compiled; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      const s = await u(['command', '--result-only', 'recompile_status'], 30_000);
      try {
        const j = JSON.parse(s.out.slice(s.out.indexOf('{')));
        if (j.status === 'completed') compiled = j;
      } catch {
        /* still compiling */
      }
    }
    if (!compiled) return { checked: false, score: null, reason: 'Gate Editor did not finish compiling in 3 min.' };
    if (compiled.compilationFailed) return { checked: true, score: 0, status: 'compile-failed', steps: (compiled.errors ?? []).map(String).slice(0, 5) };
    const r = await run('python3', ['Tools/briefcheck/run_behaviour.py', examFile, '--project', gate, '--ids', caseId], gate, 900_000);
    if (/INVALID RUN/.test(r.out)) return { checked: false, score: null, reason: 'Invalid run: frames not advancing on the gate Editor (not a model failure).' };
    const line = r.out.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('{') && l.includes(`"${caseId}"`)).pop();
    if (!line) return { checked: false, score: null, reason: `Runner gave no result: ${r.out.slice(-300)}` };
    const res = JSON.parse(line);
    if (res.status === 'skipped') return { checked: false, score: null, status: 'skipped', reason: res.reason };
    if (tests) {
      const summary = `${res.passed ?? 0} passed, ${res.failed ?? 0} failed${res.errors ? ` — ${String(res.errors).slice(0, 200)}` : ''}`;
      return { checked: true, score: testsScore(res.status, res.passed ?? 0, res.failed ?? 0, res.errors ?? null), status: res.status, steps: [summary] };
    }
    const steps: string[] = (res.steps ?? []).map(String);
    return { checked: true, score: behaviourScore(res.status, steps), status: res.status, steps: steps.slice(0, 8) };
  } catch (e) {
    return { checked: false, score: null, reason: e instanceof Error ? e.message : String(e) };
  } finally {
    // Back to a clean gate: drafts reverted, new files (and their .meta) removed, Editor recompiled.
    await run('git', ['checkout', '-q', '--', 'Assets'], gate, 30_000);
    await run('git', ['clean', '-qfd', 'Assets/Scripts', 'Assets/Tests'], gate, 30_000);
    await u(['command', '--result-only', 'editor_stop']);
    await u(['command', '--result-only', 'recompile']);
  }
}
