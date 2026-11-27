import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';
import { send, settings } from './phoneAlert.ts';
import { needsToAlert } from '../../shared/needs.ts';

type Item = { key: string; stops: boolean; at: string | null; title?: string; why?: string };

// Phase 10 (page 9 Notifications): a run that stops for the owner may reach the phone (Settings: on by default), once per
// item and only while fresh; "when you have time" items stay in the app. Quiet hours don't hold these back: they are
// exactly the "unless a run is stopped" case. Same ntfy channel as the machine-down alert; no alerts file, no alerts.
const FILE = () => process.env.NEXUSHUB_NEEDS_ALERT_STATE_FILE || path.join(ROOT_DIR, 'data', 'needs-alert-state.json');
const read = (): string[] => { try { return (JSON.parse(fs.readFileSync(FILE(), 'utf8')) as { alerted: string[] }).alerted; } catch { return []; } };

export async function checkNeeds(items: Item[], on: boolean, now = Date.now()) {
  const cfg = settings();
  const before = read(), r = needsToAlert(items, before, now);
  if (cfg && on) for (const x of r.send) await send(cfg.url, `⛔ ${x.title ?? 'A run waits for you'}${x.why ? `: ${x.why}` : ''}`, now);
  if (JSON.stringify(r.alerted) !== JSON.stringify(before)) writeJsonAtomic(FILE(), { alerted: r.alerted, at: new Date(now).toISOString() });
}
let timer: NodeJS.Timeout | null = null;
export function startNeedsAlerts(get: () => Item[], on: () => boolean) {
  timer ??= setInterval(() => { try { void checkNeeds(get(), on()).catch(() => undefined); } catch { /* a bad read never stops the loop */ } }, 60_000);
  timer.unref();
}
