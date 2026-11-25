import fs from 'fs';
import os from 'os';
import path from 'path';
import readline from 'readline';

// ---------------------------------------------------------------
// Qwen Code usage, read-only (docs/QWEN-CODE.md). The owner's Qwen Code CLI writes one JSONL file per session:
// <qwen dir>/projects/<project>/<sessionId>.jsonl. One model reply is several "assistant" lines that share
// message.id; the last of them carries message.usage (input_tokens, output_tokens, cache_read_input_tokens).
// Only those numbers, the model name, the provider id and the time are read. Message text is never kept,
// logged or returned, and settings.json / oauth_creds.json (keys) are never opened.
// ---------------------------------------------------------------

/** Where Qwen Code keeps its data; NEXUSHUB_QWEN_DIR points tests at a fake folder. */
export const QWEN_DIR = () => process.env.NEXUSHUB_QWEN_DIR || path.join(os.homedir(), '.qwen');

export const TOKEN_PLAN = {
  plan: 'Token Plan Standard',
  monthlyCredits: 25000,
  note: 'credits per request vary by model; check the Token Plan console for exact credits',
} as const;

export interface QwenUsageRow {
  day: string;
  model: string;
  /** Qwen Code's provider id for the call (e.g. "token-plan", or "nexushub" for the local doorway); null when unrecorded. */
  provider: string | null;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  /** Part of the input served from the provider's cache, as Qwen Code recorded it. */
  cachedInputTokens: number;
}

const DAY = 86_400_000;
const uaeDay = (ms: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);

/** Session files under projects/ (a few levels deep, so sub-agent files count too), changed since `since`. */
function sessionFiles(dir: string, since: number, depth = 0): string[] {
  if (depth > 4) return [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return sessionFiles(p, since, depth + 1);
    if (!e.isFile() || !e.name.endsWith('.jsonl')) return [];
    try {
      return fs.statSync(p).mtimeMs >= since ? [p] : [];
    } catch {
      return [];
    }
  });
}

/** Requests and tokens per UAE day and model, for the last `days` days (today included). */
export async function qwenCodeUsage(dir = QWEN_DIR(), now = new Date(), days = 30) {
  const to = uaeDay(now.getTime());
  const from = uaeDay(now.getTime() - (days - 1) * DAY);
  const projects = path.join(dir, 'projects');
  const found = fs.existsSync(projects);
  const files = found ? sessionFiles(projects, now.getTime() - (days + 1) * DAY) : [];
  const seen = new Set<string>();
  const rows = new Map<string, QwenUsageRow>();
  for (const file of files) {
    const lines = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
    for await (const line of lines) {
      if (!line.includes('"usage"')) continue; // most lines carry no usage: skip them without parsing
      let o: any;
      try {
        o = JSON.parse(line);
      } catch {
        continue;
      }
      const m = o?.type === 'assistant' ? o.message : undefined;
      const u = m?.usage;
      if (!u || typeof u !== 'object') continue;
      const id = `${o.sessionId ?? file}|${m.id ?? u.request_id ?? o.uuid}`;
      if (seen.has(id)) continue; // a resumed session can repeat a reply
      seen.add(id);
      const at = typeof o.timestamp === 'number' ? o.timestamp : Date.parse(o.timestamp);
      if (!Number.isFinite(at)) continue;
      const day = uaeDay(at);
      if (day < from || day > to) continue;
      const model = typeof m.model === 'string' && m.model ? m.model : 'unknown';
      const provider = typeof o.customProviderId === 'string' ? o.customProviderId : null;
      const key = `${day}|${provider}|${model}`;
      const r = rows.get(key) ?? { day, model, provider, requests: 0, inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 };
      r.requests += 1;
      r.inputTokens += count(u.input_tokens);
      r.outputTokens += count(u.output_tokens);
      r.cachedInputTokens += count(u.cache_read_input_tokens);
      rows.set(key, r);
    }
  }
  const list = [...rows.values()].sort((a, b) => a.day.localeCompare(b.day) || a.model.localeCompare(b.model));
  const sum = (k: 'requests' | 'inputTokens' | 'outputTokens' | 'cachedInputTokens') => list.reduce((n, r) => n + r[k], 0);
  return {
    ...TOKEN_PLAN,
    found,
    timezone: 'Asia/Dubai',
    from,
    to,
    sessionFiles: files.length,
    days: list,
    totals: { requests: sum('requests'), inputTokens: sum('inputTokens'), outputTokens: sum('outputTokens'), cachedInputTokens: sum('cachedInputTokens') },
  };
}

/** Phase 2: tokens Qwen Code itself recorded for requests made from `cwd` between `since` and `until` (ms).
 *  NexusHub matches them to one seat's turn by its folder and the time window ("attributed by time"); only usage
 *  numbers are read. null when nothing matched (shown as "—"). */
export async function qwenUsageFor(cwd: string, since: number, until: number, dir = QWEN_DIR()) {
  const real = (p: string) => { try { return fs.realpathSync(p); } catch { return p; } };
  const want = real(cwd), projects = path.join(dir, 'projects');
  if (!fs.existsSync(projects)) return null;
  const seen = new Set<string>();
  const t = { requests: 0, inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 };
  for (const file of sessionFiles(projects, since - 60_000)) {
    const lines = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
    for await (const line of lines) {
      if (!line.includes('"usage"')) continue;
      let o: any;
      try { o = JSON.parse(line); } catch { continue; }
      const m = o?.type === 'assistant' ? o.message : undefined, u = m?.usage;
      if (!u || typeof u !== 'object' || typeof o.cwd !== 'string' || real(o.cwd) !== want) continue;
      const at = typeof o.timestamp === 'number' ? o.timestamp : Date.parse(o.timestamp);
      if (!Number.isFinite(at) || at < since || at > until) continue;
      const id = `${o.sessionId ?? file}|${m.id ?? u.request_id ?? o.uuid}`;
      if (seen.has(id)) continue;
      seen.add(id);
      t.requests += 1; t.inputTokens += count(u.input_tokens); t.outputTokens += count(u.output_tokens); t.cachedInputTokens += count(u.cache_read_input_tokens);
    }
  }
  return t.requests ? t : null;
}
