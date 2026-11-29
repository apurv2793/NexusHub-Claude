import { execFile } from 'node:child_process';
import fs from 'node:fs';

// Machines page (spec: Machines FINAL features, 19 Nov): 419c's GPU temperature and power, and the CI runner tile.
// Both are read-only and cached, so the page's 15-second refresh never hammers 419c or GitHub. Anything that could not
// be read is null (shown as "—") with the reason, never 0 or a guess.

export type GpuReading = { tempC: number | null; watts: number | null };
export type Gpu = GpuReading & { at: string | null; why: string | null };
/** Runs a command and returns its output (tests inject one; nothing real is ever started from a test). */
export type Exec = (bin: string, args: string[]) => Promise<string>;

/** One line of `nvidia-smi --query-gpu=temperature.gpu,power.draw --format=csv,noheader,nounits`; "[N/A]" → null. */
export function parseNvidiaSmi(text: string): GpuReading {
  const [t, w] = (text.trim().split('\n')[0] ?? '').split(',').map((x) => Number.parseFloat(x.trim()));
  return { tempC: Number.isFinite(t) ? t : null, watts: Number.isFinite(w) ? w : null };
}

export const NO_ACCESS = 'Not read: no ssh login to 419c is set for NexusHub (NEXUSHUB_419C_SSH).';
/** Owner, 29 Nov (open item 5): one read-only command over the Mac's existing ssh login to 419c (host alias "419c"),
 *  at most every 5 minutes. Nothing is installed or changed on 419c. Tests and SIT may set NEXUSHUB_419C_SSH="" (off). */
const SSH_HOST = () => process.env.NEXUSHUB_419C_SSH ?? '419c';
const sshRun: Exec = (bin, args) => new Promise((ok, no) => execFile(bin, args, { timeout: 15_000 }, (e, out) => (e ? no(new Error(e.message.split('\n')[0])) : ok(out))));
export async function read419cGpu(exec: Exec = sshRun): Promise<GpuReading | null> {
  if (!SSH_HOST()) return null;
  return parseNvidiaSmi(await exec('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', SSH_HOST(), 'nvidia-smi --query-gpu=temperature.gpu,power.draw --format=csv,noheader,nounits']));
}

let gpuCache: { until: number; v: Gpu } | null = null;
/** 419c's GPU numbers, read at most once every 5 minutes. */
export async function gpu419c(read: () => Promise<GpuReading | null> = read419cGpu, now = Date.now()): Promise<Gpu> {
  if (gpuCache && now < gpuCache.until) return gpuCache.v;
  let v: Gpu;
  try {
    const r = await read();
    v = r ? { ...r, at: new Date(now).toISOString(), why: null } : { tempC: null, watts: null, at: null, why: NO_ACCESS };
  } catch (e) {
    v = { tempC: null, watts: null, at: null, why: `419c did not answer: ${e instanceof Error ? e.message : String(e)}` };
  }
  gpuCache = { until: now + 5 * 60_000, v };
  return v;
}

// ---- CI runner (419c) tile: the self-hosted runner and the last CI run, read with the gh CLI already logged in here.
const REPO = 'apurv2793/NexusHub-Claude';
export type Ci = {
  runner: { name: string; online: boolean; busy: boolean } | null; runnerWhy: string | null;
  lastRun: { name: string; status: string; conclusion: string | null; at: string; branch: string | null; url: string | null } | null; runWhy: string | null;
  at: string;
};
const ghBin = () => process.env.NEXUSHUB_GH_BIN || ['/opt/homebrew/bin/gh', '/usr/local/bin/gh'].find((p) => fs.existsSync(p)) || 'gh';
export const ghExec: Exec = (bin, args) => new Promise((resolve, reject) => execFile(bin, args, { timeout: 10_000, env: { ...process.env, NO_COLOR: '1', GH_PROMPT_DISABLED: '1' } }, (err, out, errOut) => (err ? reject(new Error(String(errOut || err.message).trim().split('\n')[0])) : resolve(out))));
const why = (e: unknown) => `Could not read it with gh: ${e instanceof Error ? e.message : String(e)}`;

let ciCache: { until: number; v: Ci } | null = null;
/** Runner status and the newest CI run, cached 2 minutes. */
export async function ciStatus(exec: Exec = ghExec, now = Date.now()): Promise<Ci> {
  if (ciCache && now < ciCache.until) return ciCache.v;
  const [rn, rs] = await Promise.allSettled([exec(ghBin(), ['api', `repos/${REPO}/actions/runners`]), exec(ghBin(), ['api', `repos/${REPO}/actions/runs?per_page=1`])]);
  const v: Ci = { runner: null, runnerWhy: null, lastRun: null, runWhy: null, at: new Date(now).toISOString() };
  try {
    if (rn.status === 'rejected') throw rn.reason;
    const list = (JSON.parse(rn.value) as { runners?: Array<{ name: string; status: string; busy: boolean; labels?: Array<{ name: string }> }> }).runners ?? [];
    const r = list.find((x) => /419c|edgexpert|gb10/i.test([x.name, ...(x.labels ?? []).map((l) => l.name)].join(' '))) ?? list[0];
    if (r) v.runner = { name: r.name, online: r.status === 'online', busy: !!r.busy };
    else v.runnerWhy = 'GitHub lists no self-hosted runner for this repository.';
  } catch (e) { v.runnerWhy = why(e); }
  try {
    if (rs.status === 'rejected') throw rs.reason;
    const r = (JSON.parse(rs.value) as { workflow_runs?: Array<{ name: string; status: string; conclusion: string | null; created_at: string; head_branch?: string; html_url?: string }> }).workflow_runs?.[0];
    if (r) v.lastRun = { name: r.name, status: r.status, conclusion: r.conclusion, at: r.created_at, branch: r.head_branch ?? null, url: r.html_url ?? null };
    else v.runWhy = 'No CI run yet.';
  } catch (e) { v.runWhy = why(e); }
  ciCache = { until: now + 120_000, v };
  return v;
}
/** Tests only: forget the cached readings. */
export const clearReadingCaches = () => { gpuCache = null; ciCache = null; };
