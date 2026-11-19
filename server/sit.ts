import type { Response } from './http.ts';
import { config } from './config.ts';

/** In SIT, answer a fleet-changing action with a dry run and return true (the caller stops). Prod: false. */
export function sitDryRun(res: Response, action: string): boolean {
  if (!config.sit) return false;
  res.json({ success: true, dryRun: true, message: `SIT test copy: "${action}" was not done. It only runs on the live NexusHub.` });
  return true;
}
