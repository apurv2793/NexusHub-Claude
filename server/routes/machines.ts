import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from '../http.ts';
import { ROOT_DIR } from '../config.ts';
import { state } from '../state.ts';
import { assertModelAllowed, isYugaModel, modelRegistry, writeJsonAtomic } from '../modelRegistry.ts';
import { loadedOn } from './modelPlatform.ts';
import { sitDryRun } from '../sit.ts';
import type { ModelProvider } from '../../shared/types.ts';
import { lineup, moveToFront } from '../services/machineQueue.ts';
import { ciStatus, gpu419c } from '../services/machineReadings.ts';

// Studio v2 › Machines (spec: Machines FINAL features, owner 19 Nov):
//  - Book a window: checks quiet hours and clashes, suggests the next free slot, saves only on the owner's Confirm.
//  - Load a model: refused if the machine would drop under the 24 GB memory floor (or past its model limit).

export const FLOOR_GB = 24;
/** Owner rule: 419c quiet hours, UAE time (UTC+4, no daylight saving). */
export const QUIET: Record<string, Array<[string, string]>> = { 'ollama-419c': [['04:30', '07:45'], ['18:10', '18:45']] };
const UAE_MS = 4 * 3600_000;
const OWNER_FILE = () => process.env.NEXUSHUB_BOOKINGS_FILE || path.join(ROOT_DIR, 'data', 'bookings.json');

type Booking = { what: string; provider: string; start: string; end: string; effect?: string; approvedBy?: string };
const readJson = (f: string): { bookings?: Booking[] } => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } };
/** Bookings the owner made in the Studio (config/bookings.json holds the ones written by hand). */
export const ownerBookings = (): Booking[] => readJson(OWNER_FILE()).bookings ?? [];
const allBookings = (): Booking[] => [...(readJson(path.join(ROOT_DIR, 'config', 'bookings.json')).bookings ?? []), ...ownerBookings()];

const overlaps = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 && b0 < a1;
/** The quiet-hour table; NEXUSHUB_QUIET (JSON, tests only) adds to it. */
const quietTable = (): Record<string, Array<[string, string]>> => { try { return { ...QUIET, ...JSON.parse(process.env.NEXUSHUB_QUIET || '{}') }; } catch { return QUIET; } };
/** Quiet-hour intervals (ms) touching [from, to] on this provider. */
function quietIn(provider: string, from: number, to: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let d = Math.floor((from + UAE_MS) / 86_400_000) - 1; d <= Math.floor((to + UAE_MS) / 86_400_000); d++) {
    for (const [a, b] of quietTable()[provider] ?? []) {
      const at = (hm: string) => d * 86_400_000 - UAE_MS + (Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3))) * 60_000;
      out.push([at(a), at(b)]);
    }
  }
  return out;
}
/** Product extras step 3 (planner): the busy intervals on a machine between two times — quiet hours and every
 *  booking (the owner's and the hand-written ones, e.g. Manifold's GPU window). */
export function busyIn(provider: string, from: number, to: number): Array<[number, number]> {
  const q = quietIn(provider, from, to);
  const b = allBookings().filter((x) => x.provider === provider).map((x) => [Date.parse(x.start), Date.parse(x.end)] as [number, number]).filter(([a, z]) => a < to && from < z);
  return [...q, ...b];
}
function checks(provider: string, from: number, to: number) {
  const quiet = quietIn(provider, from, to).some(([a, b]) => overlaps(from, to, a, b));
  const clash = allBookings().find((b) => b.provider === provider && overlaps(from, to, Date.parse(b.start), Date.parse(b.end)));
  return { quiet, clash };
}
const iso = (ms: number) => new Date(ms + UAE_MS).toISOString().slice(0, 16) + '+04:00';

// ---- phase 3b: the checks a machine's chat-turn line uses (server/services/machineQueue.ts) ----
/** End (ms) of the quiet interval `now` falls in on this provider, or null. */
export function quietUntil(providerId: string, now = Date.now()): number | null {
  const hit = quietIn(providerId, now, now).find(([a, b]) => a <= now && now < b);
  return hit ? hit[1] : null;
}
/** May a chat turn run this model now without breaking the 24 GB floor? null = yes; otherwise the plain reason it
 *  waits. A loaded model needs no new memory. Fails closed: anything that can't be measured means "wait". */
export async function turnFits(provider: ModelProvider, model: string): Promise<string | null> {
  const on = await loadedOn(provider.baseUrl, provider.type);
  if (on?.some((m) => m.model === model)) return null;
  const hosts = modelRegistry().hosts ?? {}, host = hosts[provider.id];
  if (!host?.memoryGb) return `memory can't be checked: ${provider.name}'s memory size is not recorded`;
  if (on === null) return `memory can't be checked: ${provider.name} doesn't say what it has loaded`;
  let size: number | undefined;
  if (provider.type === 'ollama') {
    try {
      const r = await fetch(provider.baseUrl.replace(/\/+$/, '') + '/api/tags', { signal: AbortSignal.timeout(6000) });
      size = r.ok ? ((await r.json()) as { models?: Array<{ name: string; size?: number }> }).models?.find((m) => m.name === model)?.size : undefined;
    } catch { size = undefined; }
  }
  if (!size) return `memory can't be checked: the size of ${model} is not known, so loading it might break the ${FLOOR_GB} GB floor`;
  let usedGb = 0;
  for (const [pid, h] of Object.entries(hosts)) {
    if (pid !== provider.id && (!host.machine || h.machine !== host.machine)) continue;
    const p = state.providers.find((x) => x.id === pid);
    const l = pid === provider.id ? on : p ? await loadedOn(p.baseUrl, p.type) : [];
    if (l === null || l.some((m) => m.gb === null)) return `memory can't be checked: ${p?.name ?? pid} shares this machine and its use can't be measured`;
    usedGb += l.reduce((n, m) => n + (m.gb ?? 0), 0);
  }
  const freeAfter = host.memoryGb - usedGb - size / 1e9;
  return freeAfter < FLOOR_GB ? `waiting for memory: loading ${model} would leave ${Math.max(0, freeAfter).toFixed(0)} GB, under the ${FLOOR_GB} GB floor` : null;
}

export function registerMachineRoutes(app: Express) {
  // 419c's GPU temperature/power (read at most once a minute) and the CI runner tile (cached 2 min); null = "—" + why.
  app.get('/api/v1/system/machines/readings', async (_req: Request, res: Response) => {
    const [gpu, ci] = await Promise.all([gpu419c(), ciStatus()]);
    res.json({ gpu, ci });
  });
  // Phase 3b: each machine's chat-turn line (what runs, what waits, why the head waits) and the owner's Move to front.
  app.get('/api/v1/system/lineup', (_req: Request, res: Response) => { res.json({ lanes: lineup() }); });
  app.post('/api/v1/system/lineup/:id/front', (req: Request, res: Response) => {
    if (!moveToFront(req.params.id)) return void res.status(404).json({ error: 'That turn is not waiting in a line (it may be running or done).' });
    res.json({ lanes: lineup() });
  });
  app.post('/api/v1/bookings', (req: Request, res: Response) => {
    const { provider, start, end, what, dryRun } = (req.body ?? {}) as Record<string, unknown>;
    const from = Date.parse(String(start)), to = Date.parse(String(end));
    if (typeof provider !== 'string' || !modelRegistry().hosts?.[provider]) return void res.status(400).json({ error: 'Pick a machine.' });
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return void res.status(400).json({ error: 'The window needs a start before its end.' });
    if (to - from > 12 * 3600_000) return void res.status(400).json({ error: 'A window can be at most 12 hours.' });
    if (from < Date.now() - 5 * 60_000) return void res.status(400).json({ error: 'The window has already started.' });
    if (typeof what !== 'string' || !what.trim() || what.length > 200) return void res.status(400).json({ error: 'Say what the window is for (up to 200 characters).' });

    const { quiet, clash } = checks(provider, from, to);
    const result = {
      checks: [
        { id: 'quiet', ok: !quiet, words: quiet ? `Clashes with quiet hours (${(QUIET[provider] ?? []).map((q) => q.join('–')).join(', ')} UAE)` : 'Outside quiet hours' },
        { id: 'clash', ok: !clash, words: clash ? `Clashes with "${clash.what}"` : 'No other booking' },
        // ponytail: what a job will need is only known when it starts, so the floor is checked then, not guessed now.
        { id: 'floor', ok: null, words: `The ${FLOOR_GB} GB memory floor is checked again when the job starts` },
      ],
      nextFree: null as null | { start: string; end: string },
    };
    if (quiet || clash) {
      // ponytail: 15-minute steps over 7 days; fine for a handful of bookings.
      for (let s = from + 15 * 60_000; s < from + 7 * 86_400_000; s += 15 * 60_000) {
        const c = checks(provider, s, s + (to - from));
        if (!c.quiet && !c.clash) { result.nextFree = { start: iso(s), end: iso(s + (to - from)) }; break; }
      }
      return void res.status(dryRun ? 200 : 409).json({ ok: false, ...result });
    }
    if (dryRun) return void res.json({ ok: true, ...result });
    const booking: Booking = { what: what.trim(), provider, start: iso(from), end: iso(to), effect: 'slower, not unavailable (live calls first)', approvedBy: `owner in the Studio ${new Date().toISOString().slice(0, 10)}` };
    writeJsonAtomic(OWNER_FILE(), { bookings: [...ownerBookings(), booking] });
    res.json({ ok: true, booking, ...result });
  });

  app.post('/api/v1/system/providers/:id/load', async (req: Request, res: Response) => {
    const provider = state.providers.find((p) => p.id === req.params.id);
    const model = typeof req.body?.model === 'string' ? req.body.model : '';
    if (!provider) return void res.status(404).json({ error: 'No such machine.' });
    if (provider.type !== 'ollama') return void res.status(422).json({ error: 'Loading from the Studio works for Ollama machines only.' });
    if (!model) return void res.status(400).json({ error: 'Pick a model to load.' });
    if (isYugaModel(model)) return void res.status(400).json({ error: 'YUGA models are never touched.' });
    try { assertModelAllowed(model, 'local.chat'); } catch (e) { return void res.status(400).json({ error: e instanceof Error ? e.message : String(e) }); }
    const host = modelRegistry().hosts?.[provider.id];
    if (!host?.memoryGb) return void res.status(409).json({ error: `${provider.name}'s memory size is not recorded, so the ${FLOOR_GB} GB floor can't be checked. Not loaded.` });
    try {
      const get = async (p: string) => { const r = await fetch(provider.baseUrl.replace(/\/+$/, '') + p, { signal: AbortSignal.timeout(6000) }); if (!r.ok) throw new Error(`${p} returned ${r.status}`); return r.json() as Promise<{ models?: Array<{ name: string; size?: number; size_vram?: number }> }>; };
      const [ps, tags] = await Promise.all([get('/api/ps'), get('/api/tags')]);
      const loaded = ps.models ?? [];
      if (loaded.some((m) => m.name === model)) return void res.json({ success: true, message: `${model} is already loaded.` });
      const size = tags.models?.find((m) => m.name === model)?.size;
      if (!size) return void res.status(404).json({ error: `${model} is not on ${provider.name}. Download it first.` });
      // The same machine's other model apps (Mac: LM Studio beside Ollama) share this memory, so they count too.
      // ponytail: fail closed: if a sibling's use can't be measured, the floor can't be checked, so nothing loads.
      let siblingGb = 0;
      for (const [sid, h] of Object.entries(modelRegistry().hosts ?? {})) {
        if (sid === provider.id || !host.machine || h.machine !== host.machine) continue;
        const sp = state.providers.find((p) => p.id === sid);
        const on = sp ? await loadedOn(sp.baseUrl, sp.type) : [];
        if (on === null || on.some((m) => m.gb === null)) return void res.status(409).json({ error: `Not loaded: ${sp?.name ?? sid} shares this machine's memory and its use can't be measured right now, so the ${FLOOR_GB} GB floor can't be checked.` });
        siblingGb += on.reduce((n, m) => n + (m.gb ?? 0), 0);
      }
      const usedGb = loaded.reduce((n, m) => n + (m.size_vram ?? m.size ?? 0), 0) / 1e9 + siblingGb;
      const freeAfter = host.memoryGb - usedGb - size / 1e9;
      if (freeAfter < FLOOR_GB) return void res.status(409).json({ error: `Not loaded: ${provider.name} would have ${Math.max(0, freeAfter).toFixed(0)} GB free, under the ${FLOOR_GB} GB floor. Unload something first.` });
      if (host.maxLoadedModels && loaded.length >= host.maxLoadedModels) return void res.status(409).json({ error: `Not loaded: ${provider.name} already holds its limit of ${host.maxLoadedModels} models. Unload one first.` });
      if (sitDryRun(res, `load ${model}`)) return;
      // An empty generate loads the model and keeps it as the machine's own keep-alive setting says.
      const r = await fetch(provider.baseUrl.replace(/\/+$/, '') + '/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model }), signal: AbortSignal.timeout(300_000) });
      if (!r.ok) throw new Error(`load returned ${r.status}`);
      res.json({ success: true, message: `${model} loaded on ${provider.name}; about ${freeAfter.toFixed(0)} GB left above use.` });
    } catch (e) {
      res.status(502).json({ error: `${provider.name} did not answer: ${e instanceof Error ? e.message : String(e)}. Nothing was changed.` });
    }
  });
}
