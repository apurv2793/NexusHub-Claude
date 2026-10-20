/**
 * Phone alert (owner, 20 Oct): one ntfy notice when 419c's models have been unreachable for 15 minutes, one when they
 * are back. Same channel and quiet hours as Manifold's alerts (19 Oct: the Mac lost 419c for 8.5 h unnoticed).
 * Settings: data/alerts.json {"ntfyTopicUrl": "...", "quietHours": {"fromHour": 23, "toHour": 7}} — owner-written,
 * never returned by any endpoint. No file → no alerts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';

export const OUTAGE_ALERT_AFTER_MS = 15 * 60_000;
const WATCHED = 'ollama-419c';

export interface OutageState { downSince: number | null; alerted: boolean }
type Quiet = { fromHour: number; toHour: number } | null;

const inQuiet = (q: Quiet, hour: number) => !!q && (q.fromHour <= q.toHour ? hour >= q.fromHour && hour < q.toHour : hour >= q.fromHour || hour < q.toHour);
const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' });

/** Pure: the next state and the message to send now (null = nothing). Quiet hours delay the down notice, never drop it. */
export function nextOutage(s: OutageState, online: boolean, now: number, quiet: Quiet, hour: number): { state: OutageState; message: string | null } {
  if (online) {
    const message = s.alerted && s.downSince != null ? `419c is back (down ${Math.round((now - s.downSince) / 60_000)} min, since ${hhmm(s.downSince)} UAE).` : null;
    return { state: { downSince: null, alerted: false }, message };
  }
  const downSince = s.downSince ?? now;
  if (!s.alerted && now - downSince >= OUTAGE_ALERT_AFTER_MS && !inQuiet(quiet, hour)) {
    return { state: { downSince, alerted: true }, message: `419c unreachable from the Mac since ${hhmm(downSince)} UAE: NexusHub's 419c models are down for Manifold. Check the Mac is home, awake and on Wi-Fi.` };
  }
  return { state: { downSince, alerted: s.alerted }, message: null };
}

let state: OutageState = { downSince: null, alerted: false };
export const phoneAlertStatus: { configured: boolean; lastSentAt: string | null; lastError: string | null } = { configured: false, lastSentAt: null, lastError: null };

function settings(): { url: string; quiet: Quiet } | null {
  try {
    const s = JSON.parse(fs.readFileSync(process.env.NEXUSHUB_ALERTS_FILE || path.join(ROOT_DIR, 'data', 'alerts.json'), 'utf8'));
    return typeof s.ntfyTopicUrl === 'string' && s.ntfyTopicUrl.startsWith('https://') ? { url: s.ntfyTopicUrl, quiet: s.quietHours ?? null } : null;
  } catch {
    return null;
  }
}

/** Called after every provider refresh (30 s). */
export async function checkOutage(providers: Array<{ id: string; enabled: boolean; status: string }>, now = Date.now()): Promise<void> {
  const p = providers.find((x) => x.id === WATCHED && x.enabled);
  const cfg = settings();
  phoneAlertStatus.configured = !!cfg;
  if (!p || !cfg) return;
  const hour = Number(new Date(now).toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Dubai' }));
  const r = nextOutage(state, p.status === 'online', now, cfg.quiet, hour);
  state = r.state;
  if (!r.message) return;
  try {
    const res = await fetch(cfg.url, { method: 'POST', body: r.message, headers: { Title: 'NexusHub', Priority: r.message.startsWith('419c is back') ? 'default' : 'high' }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    phoneAlertStatus.lastSentAt = new Date(now).toISOString();
    phoneAlertStatus.lastError = null;
  } catch (e) {
    phoneAlertStatus.lastError = e instanceof Error ? e.message : String(e);
    console.error('[phone-alert] not delivered:', phoneAlertStatus.lastError);
  }
}
