/**
 * Phone alert (owner, 20 Oct): one ntfy notice when a machine NexusHub depends on has been unreachable for 15 minutes,
 * one when it is back. Same channel and quiet hours as Manifold's alerts (19 Oct: the Mac lost 419c for 8.5 h
 * unnoticed). NH-5: watches every provider the deployment map uses as a primary, plus the Laya referee; the outage
 * state is kept in data/phone-alert-state.json so a restart mid-outage neither re-alerts nor forgets.
 * Settings: data/alerts.json {"ntfyTopicUrl": "...", "quietHours": {"fromHour": 23, "toHour": 7}} — owner-written,
 * never returned by any endpoint. No file → no alerts. Quiet hours (with fromMin/toMin) can also be set from
 * Settings › Notifications (28 Nov); the address is never shown or changed there.
 */
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT_DIR } from '../config.ts';
import { deployments, writeJsonAtomic } from '../modelRegistry.ts';

export const OUTAGE_ALERT_AFTER_MS = 15 * 60_000;

export interface OutageState { downSince: number | null; alerted: boolean }
/** fromMin/toMin (28 Nov) come from Settings › Alert quiet hours; files written before have whole hours only. */
type Quiet = { fromHour: number; toHour: number; fromMin?: number; toMin?: number } | null;

/** `hour` may carry minutes as a fraction (06:45 = 6.75). */
const inQuiet = (q: Quiet, hour: number) => {
  if (!q) return false;
  const from = q.fromHour + (q.fromMin ?? 0) / 60, to = q.toHour + (q.toMin ?? 0) / 60;
  return from <= to ? hour >= from && hour < to : hour >= from || hour < to;
};
const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' });

/** Pure: the next state and the message to send now (null = nothing). Quiet hours delay the down notice, never drop it. */
export function nextOutage(s: OutageState, online: boolean, now: number, quiet: Quiet, hour: number, name = '419c'): { state: OutageState; message: string | null } {
  if (online) {
    const message = s.alerted && s.downSince != null ? `${name} is back (down ${Math.round((now - s.downSince) / 60_000)} min, since ${hhmm(s.downSince)} UAE).` : null;
    return { state: { downSince: null, alerted: false }, message };
  }
  const downSince = s.downSince ?? now;
  if (!s.alerted && now - downSince >= OUTAGE_ALERT_AFTER_MS && !inQuiet(quiet, hour)) {
    return { state: { downSince, alerted: true }, message: `${name} unreachable from the Mac since ${hhmm(downSince)} UAE: NexusHub services that use it are down. Check the Mac is home, awake and on Wi-Fi.` };
  }
  return { state: { downSince, alerted: s.alerted }, message: null };
}

const STATE_FILE = () => process.env.NEXUSHUB_ALERT_STATE_FILE || path.join(ROOT_DIR, 'data', 'phone-alert-state.json');
let states: Record<string, OutageState> | null = null; // plus `backup: { alertedFor }` (21 Oct)
function loadStates(): Record<string, OutageState> {
  if (!states) {
    try { states = JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8')); } catch { states = {}; }
  }
  return states!;
}

/** Providers some deployment uses as its primary (Kimi skipped while NexusHub is local-only), by id. */
export function watchedProviders(providers: Array<{ id: string; enabled: boolean }>): string[] {
  const primaries = new Set(Object.values(deployments()).map((d) => d.primary?.provider).filter(Boolean) as string[]);
  return providers.filter((p) => p.enabled && primaries.has(p.id) && !(config.localOnly && p.id.startsWith('kimi'))).map((p) => p.id);
}

async function layaUp(): Promise<boolean> {
  try { return (await fetch(`${config.laya.baseUrl}/health`, { signal: AbortSignal.timeout(5000) })).ok; } catch { return false; }
}

export const phoneAlertStatus: { configured: boolean; lastSentAt: string | null; lastError: string | null } = { configured: false, lastSentAt: null, lastError: null };

export const ALERTS_FILE = () => process.env.NEXUSHUB_ALERTS_FILE || path.join(ROOT_DIR, 'data', 'alerts.json');
const pad = (n: number) => String(n).padStart(2, '0');
/** The alert quiet hours as "HH:MM–HH:MM" (null = none set). Never the channel address. */
export function quietWords(): string | null {
  try {
    const q = JSON.parse(fs.readFileSync(ALERTS_FILE(), 'utf8')).quietHours as Quiet;
    return q ? `${pad(q.fromHour)}:${pad(q.fromMin ?? 0)}–${pad(q.toHour)}:${pad(q.toMin ?? 0)}` : null;
  } catch { return null; }
}
/** Settings › Alert quiet hours: write "HH:MM–HH:MM" (or null to clear) into the alerts file, keeping everything else. */
export function setQuiet(words: string | null): void {
  let s: Record<string, unknown> = {};
  try { s = JSON.parse(fs.readFileSync(ALERTS_FILE(), 'utf8')); } catch { /* no file yet: quiet hours wait for a channel */ }
  const m = words?.match(/^(\d\d):(\d\d)–(\d\d):(\d\d)$/);
  if (m) s.quietHours = { fromHour: +m[1], fromMin: +m[2], toHour: +m[3], toMin: +m[4] }; else delete s.quietHours;
  writeJsonAtomic(ALERTS_FILE(), s);
}

export function settings(): { url: string; quiet: Quiet } | null {
  try {
    const s = JSON.parse(fs.readFileSync(ALERTS_FILE(), 'utf8'));
    return typeof s.ntfyTopicUrl === 'string' && s.ntfyTopicUrl.startsWith('https://') ? { url: s.ntfyTopicUrl, quiet: s.quietHours ?? null } : null;
  } catch {
    return null;
  }
}

/** 21 Oct: the 04:00 backup failed ("disk is full") and nobody knew. After 08:00 UAE, if data/backup.log has no
 *  success line for today, one notice that day with the last line of the log (the reason). Pure for the test. */
export function backupNotice(log: string, today: string, hour: number, alertedFor: string | null): string | null {
  if (hour < 8 || alertedFor === today) return null;
  const lines = log.trim().split('\n');
  if (lines.some((l) => l.startsWith(today) && l.includes('backed up to') && l.includes('integrity ok'))) return null;
  const last = (lines.filter((l) => l.trim()).at(-1) ?? 'no backup log').trim().slice(0, 160);
  return `NexusHub backup for ${today} has not succeeded. Last log line: ${last}`;
}

/** Called after every provider refresh (30 s). */
export async function checkOutage(providers: Array<{ id: string; enabled: boolean; status: string }>, now = Date.now()): Promise<void> {
  const cfg = settings();
  phoneAlertStatus.configured = !!cfg;
  if (!cfg) return;
  const hour = Number(new Date(now).toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Dubai' }));
  const quietHour = hour + new Date(now).getUTCMinutes() / 60; // UAE is a whole-hour offset, so UTC minutes are UAE minutes
  const watch: Array<[string, boolean]> = watchedProviders(providers).map((id) => [id, providers.find((p) => p.id === id)!.status === 'online']);
  watch.push(['laya-referee', await layaUp()]);
  const all = loadStates();
  let changed = false;
  for (const [id, online] of watch) {
    const before = all[id] ?? { downSince: null, alerted: false };
    const r = nextOutage(before, online, now, cfg.quiet, quietHour,id === 'ollama-419c' ? '419c' : id);
    if (JSON.stringify(r.state) !== JSON.stringify(before)) { all[id] = r.state; changed = true; }
    if (r.message) await send(cfg.url, r.message, now);
  }
  const today = new Date(now).toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });
  let log = '';
  try { log = fs.readFileSync(process.env.NEXUSHUB_BACKUP_LOG || path.join(ROOT_DIR, 'data', 'backup.log'), 'utf8').slice(-20_000); } catch { /* no log yet */ }
  const backupState = (all.backup as unknown as { alertedFor?: string } | undefined) ?? {};
  const msg = backupNotice(log, today, hour, backupState.alertedFor ?? null);
  if (msg) {
    (all as Record<string, unknown>).backup = { alertedFor: today };
    changed = true;
    await send(cfg.url, msg, now);
  }
  if (changed) {
    try { writeJsonAtomic(STATE_FILE(), all); } catch (e) { console.error('[phone-alert] state not saved:', e); }
  }
}

export async function send(url: string, message: string, now: number): Promise<void> {
  try {
    const res = await fetch(url, { method: 'POST', body: message, headers: { Title: 'NexusHub', Priority: message.includes(' is back ') ? 'default' : 'high' }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    phoneAlertStatus.lastSentAt = new Date(now).toISOString();
    phoneAlertStatus.lastError = null;
  } catch (e) {
    phoneAlertStatus.lastError = e instanceof Error ? e.message : String(e);
    console.error('[phone-alert] not delivered:', phoneAlertStatus.lastError);
  }
}
