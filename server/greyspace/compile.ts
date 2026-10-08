import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ROOT_DIR } from '../config.ts';

// ---------------------------------------------------------------
// Greyspace compile gate (docs/GREYSPACE-ORCHESTRATION.md §3, step 4).
// Overlays drafted files onto the real project's scripts and compiles everything with the
// C# compiler bundled in the Unity Editor, against the engine and the project's package
// assemblies — what an IDE does. The project is only READ; output goes to a temp folder.
// ponytail: player config only (Editor/ folders skipped, defines approximated); Play-mode
// behaviour needs the official Unity CLI.
// ---------------------------------------------------------------

export interface CompileResult {
  checked: boolean;
  ok: boolean | null;
  errors: string[];
  reason?: string;
  ms?: number;
}

interface GreyspaceConfig { projectPath: string; editorScripting: string; defines?: string }

function config(): GreyspaceConfig | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'config', 'greyspace.json'), 'utf8'));
  } catch {
    return null;
  }
}

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'Editor') out.push(...sources(p));
    } else if (e.name.endsWith('.cs')) out.push(p);
  }
  return out;
}

/** Compile the project with `files` added or replacing same-named scripts. */
export async function compileGreyspace(files: Array<{ name: string; code: string }>): Promise<CompileResult> {
  const cfg = config();
  const csc = cfg && path.join(cfg.editorScripting, 'DotNetSdkRoslyn', 'csc.dll');
  const dotnet = cfg && path.join(cfg.editorScripting, 'NetCoreRuntime', 'dotnet');
  if (!cfg || !fs.existsSync(csc!) || !fs.existsSync(path.join(cfg.projectPath, 'Assets'))) {
    return { checked: false, ok: null, errors: [], reason: 'Unity Editor or the Greyspace project is not on this machine.' };
  }
  const started = Date.now();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-compile-'));
  try {
    const overlay = new Map(files.map((f) => [path.basename(f.name), f.code]));
    const srcs = sources(path.join(cfg.projectPath, 'Assets')).filter((p) => !overlay.has(path.basename(p)));
    for (const [name, code] of overlay) {
      const p = path.join(tmp, name);
      fs.writeFileSync(p, code);
      srcs.push(p);
    }
    const managed = path.join(cfg.editorScripting, 'Managed', 'UnityEngine');
    const packages = path.join(cfg.projectPath, 'Library', 'ScriptAssemblies');
    // NUnit for EditMode test files (com.unity.test-framework pulls com.unity.ext.nunit into PackageCache).
    const cache = path.join(cfg.projectPath, 'Library', 'PackageCache');
    const nunit = fs.existsSync(cache)
      ? fs.readdirSync(cache).filter((d) => d.startsWith('com.unity.ext.nunit@')).map((d) => path.join(cache, d, 'net40', 'unity-custom', 'nunit.framework.dll')).filter((p) => fs.existsSync(p))
      : [];
    // NUnit is built for .NET Framework: add Unity's netfx shims (mscorlib & co.), as Unity itself does.
    const shims = path.join(cfg.editorScripting, 'NetStandard', 'compat', '2.1.0', 'shims', 'netfx');
    const netfx = nunit.length && fs.existsSync(shims) ? fs.readdirSync(shims).filter((f) => f.endsWith('.dll')).map((f) => path.join(shims, f)) : [];
    const refs = [
      path.join(cfg.editorScripting, 'NetStandard', 'ref', '2.1.0', 'netstandard.dll'),
      ...nunit, ...netfx,
      ...fs.readdirSync(managed).filter((f) => f.endsWith('.dll')).map((f) => path.join(managed, f)),
      ...(fs.existsSync(packages) ? fs.readdirSync(packages).filter((f) => f.endsWith('.dll') && !f.startsWith('Assembly-CSharp') && !f.includes('Editor')).map((f) => path.join(packages, f)) : []),
    ];
    const q = (s: string) => `"${s}"`;
    const rsp = [
      '-target:library', '-nostdlib+', '-nologo', '-langversion:9.0', '-nowarn:CS0414,CS0649,CS0169,CS0618',
      q(`-out:${path.join(tmp, 'out.dll')}`), `-define:${cfg.defines ?? ''}`,
      ...refs.map((r) => q(`-r:${r}`)), ...srcs.map(q),
    ].join('\n');
    fs.writeFileSync(path.join(tmp, 'c.rsp'), rsp);
    const { code, out } = await new Promise<{ code: number; out: string }>((resolve) => {
      execFile(dotnet!, [csc!, `@${path.join(tmp, 'c.rsp')}`], { timeout: 120_000, maxBuffer: 8 << 20 }, (err, stdout, stderr) =>
        resolve({ code: err ? ((err as any).code ?? 1) : 0, out: `${stdout}${stderr}` }));
    });
    const errors = out.split('\n').filter((l) => /\berror CS\d+/.test(l)).map((l) => l.replace(tmp + path.sep, '').replace(cfg.projectPath + path.sep, '').trim());
    return { checked: true, ok: code === 0 && errors.length === 0, errors: errors.slice(0, 20), ms: Date.now() - started };
  } catch (e) {
    return { checked: false, ok: null, errors: [], reason: e instanceof Error ? e.message : String(e) };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
