/**
 * Content services foundation (owner, 25 Oct: "build the MiniMax H3 service", then CineForge's E2 + E3):
 * - E3 files both ways: callers upload reference files (raw bytes, content-addressed by sha256, scoped to the caller,
 *   50 MB cap) and download results; everything kept 30 days in <db dir>/content/.
 * - E2 async jobs: 202 + statusUrl; queued → waiting_window → running → done | failed | cancelled; idempotent by
 *   options.callerRef; stable ids; persisted, so a restart keeps queued jobs and marks running ones failed.
 * Engines (LTX-2.5 for video since the 27 Oct engine decision, FLUX, Gemma vision) plug in as executors, one job at
 * a time per service; the content-window scheduler (E6) decides when a job may run. Until an engine is set up, its
 * jobs wait honestly with window.reason saying so — nothing is faked. Tests register a fake engine (NEXUSHUB_CONTENT_FAKE=1).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.ts';
import { state } from '../state.ts';
import { uid } from '../util.ts';
import type { ContentFile, ContentJob, ContentResultFile } from '../../shared/types.ts';

export const CONTENT_KEEP_DAYS = 30;
export const UPLOAD_MAX_BYTES = 50 * 1024 * 1024;
export const UPLOAD_MIME = /^(image\/(png|jpeg|webp)|video\/(mp4|webm)|audio\/(wav|mpeg|mp4))$/;

const ROOT = () => path.join(path.dirname(config.dbPath), 'content');
const blobPath = (sha: string) => path.join(ROOT(), 'blobs', sha);
const resultPath = (jobId: string, name: string) => path.join(ROOT(), 'results', jobId, name);

// ---------------------------------------------------------------- files (E3)

/** Store an upload; the same bytes give the same fileId (no duplicate storage); the caller is added to its owners. */
export function putFile(bytes: Buffer, mime: string, caller: string, now = Date.now()): ContentFile {
  const sha = crypto.createHash('sha256').update(bytes).digest('hex');
  const id = `file_${sha.slice(0, 32)}`;
  fs.mkdirSync(path.dirname(blobPath(sha)), { recursive: true });
  if (!fs.existsSync(blobPath(sha))) fs.writeFileSync(blobPath(sha), bytes);
  const expiresAt = new Date(now + CONTENT_KEEP_DAYS * 86_400_000).toISOString();
  let f = state.contentFiles.find((x) => x.id === id);
  if (!f) {
    f = { id, sha256: sha, bytes: bytes.length, mime, owners: [caller], createdAt: new Date(now).toISOString(), expiresAt };
    state.contentFiles.push(f);
  } else {
    if (!f.owners.includes(caller)) f.owners.push(caller);
    f.expiresAt = expiresAt; // a fresh upload keeps it another 30 days
  }
  return f;
}

/** A file this caller may use (uploaded it, or the same bytes), else undefined. */
export function fileFor(id: string, caller: string): ContentFile | undefined {
  const f = state.contentFiles.find((x) => x.id === id);
  return f && f.owners.includes(caller) && fs.existsSync(blobPath(f.sha256)) ? f : undefined;
}
export const filePath = (f: ContentFile) => blobPath(f.sha256);

// ---------------------------------------------------------------- jobs (E2)

export type ContentInput = Record<string, unknown>;
export interface EngineResult { files: Array<{ name: string; mime: string; bytes: Buffer }>; provenance: Record<string, unknown> }
export type Executor = (job: ContentJob, signal: AbortSignal) => Promise<EngineResult>;
/** May the job run now? null = yes; otherwise why not and when it may next try (null = unknown). */
export type WindowGate = (job: ContentJob) => { reason: string; nextStart: string | null } | null;

const executors = new Map<string, Executor>();
const gates = new Map<string, WindowGate>();
export function registerEngine(service: string, run: Executor, gate?: WindowGate): void {
  executors.set(service, run);
  if (gate) gates.set(service, gate);
}

const running = new Map<string, AbortController>(); // jobId → its abort switch
export const engineReady = (service: string) => executors.has(service);

/** Idempotent create: the same caller + callerRef returns the existing job instead of a second one. */
export function createJob(service: string, caller: string, input: ContentInput, options: Record<string, unknown>, now = Date.now()): { job: ContentJob; existing: boolean } {
  const callerRef = typeof options.callerRef === 'string' && options.callerRef ? options.callerRef : null;
  const prior = callerRef ? state.contentJobs.find((j) => j.service === service && j.caller === caller && j.callerRef === callerRef) : undefined;
  if (prior) return { job: prior, existing: true };
  const job: ContentJob = {
    id: uid('cjob'), service, caller, callerRef, status: 'queued', input, options, window: null, etaSeconds: null,
    createdAt: new Date(now).toISOString(), startedAt: null, finishedAt: null, attempts: 0, result: null, error: null,
    expiresAt: new Date(now + CONTENT_KEEP_DAYS * 86_400_000).toISOString(),
  };
  state.contentJobs.push(job);
  void pump(service);
  return { job, existing: false };
}

export function jobFor(service: string, jobId: string, caller: string): ContentJob | undefined {
  return state.contentJobs.find((j) => j.id === jobId && j.service === service && j.caller === caller);
}

/** Position among jobs still waiting for this service (1 = next), null once it has started or finished. */
export function queuePosition(job: ContentJob): number | null {
  if (job.status !== 'queued' && job.status !== 'waiting_window') return null;
  const waiting = state.contentJobs.filter((j) => j.service === job.service && (j.status === 'queued' || j.status === 'waiting_window'));
  return waiting.findIndex((j) => j.id === job.id) + 1;
}

export function cancelJob(job: ContentJob, now = Date.now()): ContentJob {
  if (job.status === 'done' || job.status === 'failed' || job.status === 'cancelled') return job;
  running.get(job.id)?.abort();
  job.status = 'cancelled';
  job.finishedAt = new Date(now).toISOString();
  job.window = null;
  void pump(job.service);
  return job;
}

const pumping = new Set<string>();
/** One job at a time per service, oldest first; a gated job waits (waiting_window) and is retried by the timer. */
export async function pump(service: string): Promise<void> {
  if (pumping.has(service)) return;
  pumping.add(service);
  try {
    for (;;) {
      const job = state.contentJobs.find((j) => j.service === service && (j.status === 'queued' || j.status === 'waiting_window'));
      if (!job) return;
      const run = executors.get(service);
      if (!run) {
        job.status = 'waiting_window';
        job.window = { reason: 'This engine is not set up on NexusHub yet; the job waits and runs once it is.', nextStart: null };
        return;
      }
      const blocked = gates.get(service)?.(job) ?? null;
      if (blocked) {
        job.status = 'waiting_window';
        job.window = blocked;
        return;
      }
      await execute(job, run);
    }
  } finally {
    pumping.delete(service);
  }
}

async function execute(job: ContentJob, run: Executor): Promise<void> {
  const ac = new AbortController();
  running.set(job.id, ac);
  job.status = 'running';
  job.window = null;
  job.startedAt = new Date().toISOString();
  job.attempts += 1;
  try {
    const out = await run(job, ac.signal);
    if ((job.status as string) === 'cancelled') return;
    // An engine that "finishes" with nothing to show has failed; done always means a usable file.
    if (out.files.length === 0 || out.files.some((f) => f.bytes.length === 0)) {
      job.status = 'failed';
      job.error = { type: 'empty_result', message: 'The engine finished but returned no usable file (none, or an empty one).' };
      return;
    }
    // An engine names its files; only a plain file name is kept, so a name can never write outside this job's folder.
    const names = out.files.map((f) => path.basename(f.name));
    const bad = out.files.find((_f, i) => !names[i] || names[i] === '.' || names[i] === '..' || names.indexOf(names[i]) !== i);
    if (bad) {
      job.status = 'failed';
      job.error = { type: 'bad_result_name', message: `The engine returned a file name NexusHub will not use ("${bad.name}").` };
      return;
    }
    const files: ContentResultFile[] = out.files.map((f, i) => {
      const name = names[i];
      const p = resultPath(job.id, name);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, f.bytes);
      return { name, mime: f.mime, bytes: f.bytes.length, sha256: crypto.createHash('sha256').update(f.bytes).digest('hex') };
    });
    job.result = { files, provenance: out.provenance };
    job.status = 'done';
  } catch (e) {
    if ((job.status as string) !== 'cancelled') {
      job.status = 'failed';
      job.error = { type: 'engine_error', message: e instanceof Error ? e.message : String(e) };
    }
  } finally {
    running.delete(job.id);
    job.finishedAt = job.finishedAt ?? new Date().toISOString();
  }
}

export const resultFile = (job: ContentJob, name: string) =>
  job.result?.files.some((f) => f.name === name) && fs.existsSync(resultPath(job.id, name)) ? resultPath(job.id, name) : undefined;

/** Startup: a job that was running when NexusHub stopped can't resume half-way — failed, honestly; queued ones go on. */
export function recoverJobs(): void {
  for (const j of state.contentJobs) {
    if (j.status === 'running') {
      j.status = 'failed';
      j.error = { type: 'restarted', message: 'NexusHub restarted while this job ran. Submit it again (same callerRef gives a new job only after this one is cleared).' };
      j.finishedAt = new Date().toISOString();
    }
  }
}

/** Daily: drop jobs, results and uploads past their 30 days (blobs still used by a live file are kept). */
export function sweepContent(now = Date.now()): { jobs: number; files: number } {
  const iso = new Date(now).toISOString();
  const oldJobs = state.contentJobs.filter((j) => j.expiresAt < iso && j.status !== 'running');
  for (const j of oldJobs) fs.rmSync(path.join(ROOT(), 'results', j.id), { recursive: true, force: true });
  state.contentJobs = state.contentJobs.filter((j) => !oldJobs.includes(j));
  const oldFiles = state.contentFiles.filter((f) => f.expiresAt < iso);
  state.contentFiles = state.contentFiles.filter((f) => !oldFiles.includes(f));
  for (const f of oldFiles) fs.rmSync(blobPath(f.sha256), { force: true });
  return { jobs: oldJobs.length, files: oldFiles.length };
}

/** Timer: retries waiting jobs (a window may have opened) and sweeps expired content once a day. */
export function startContentWorker(): void {
  recoverJobs();
  const tick = () => { for (const s of new Set(state.contentJobs.map((j) => j.service))) void pump(s); };
  setTimeout(tick, 1000).unref?.();
  setInterval(tick, 60_000).unref?.();
  setInterval(() => sweepContent(), 24 * 3600_000).unref?.();
  if (process.env.NEXUSHUB_CONTENT_FAKE === '1') registerFakeEngines();
}

/** Tests only: a stand-in engine that "renders" a small labelled file, so the job flow can be checked offline. */
function registerFakeEngines(): void {
  registerEngine('nexushub.content_video', async (job, signal) => {
    await new Promise((r, j) => { const t = setTimeout(r, Number(job.options.fakeDelayMs ?? 50)); signal.addEventListener('abort', () => { clearTimeout(t); j(new Error('cancelled')); }); });
    if (job.input.prompt === 'FAIL') throw new Error('fake engine failure');
    if (job.input.prompt === 'EMPTY') return { files: [], provenance: { engine: 'fake', simulated: true } };
    return { files: [{ name: typeof job.input.fakeName === 'string' ? job.input.fakeName : 'clip.mp4', mime: 'video/mp4', bytes: Buffer.from(`FAKE CLIP for ${job.id}`) }], provenance: { engine: 'fake', simulated: true } };
  }, (job) => (job.input.prompt === 'WAIT' ? { reason: 'test window closed', nextStart: '2030-01-01T00:00:00Z' } : null));
}
