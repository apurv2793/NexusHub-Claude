// Claude Code ⇄ NexusHub bridge (roadmap W1, docs/CLAUDE-CODE-BRIDGE.md): a stdio MCP server, written by hand
// (JSON-RPC 2.0, one message per line; no SDK), that gives Claude Code two tools:
//   nexushub_ask     one answer from the claude.assist service (local models only)
//   nexushub_status  is NexusHub up, and what each machine has loaded
// Run: node --experimental-strip-types scripts/mcp/nexushub-mcp.ts
// The key is read from data/service-keys/claude.assist.key on every call (a rotated key needs no restart) and is
// never printed. NEXUSHUB_URL and NEXUSHUB_KEY_DIR override the defaults (tests point them at a test server).
// The machine view is an admin route: open on this Mac (no admin token set, loopback is trusted); where a token is set,
// NEXUSHUB_ADMIN_TOKEN is sent for that one read-only call, as scripts/rotate-service-key.py does.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SERVICE = 'claude.assist';
const VERSIONS = ['2024-11-05', '2025-03-26', '2025-06-18'];
const base = () => (process.env.NEXUSHUB_URL || 'http://127.0.0.1:3200').replace(/\/+$/, '');
export const keyFile = () => path.join(process.env.NEXUSHUB_KEY_DIR || path.join(ROOT, 'data', 'service-keys'), 'claude.assist.key');

/** The models claude.assist may be pinned to, read from the registry (so the tool list never drifts from it). */
function serviceModels(): string[] {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'model-registry.json'), 'utf8')).deployments?.[SERVICE];
    return [d?.primary, ...(d?.fallbacks ?? [])].filter(Boolean).map((t: { model: string }) => t.model);
  } catch {
    return [];
  }
}

const TOOLS = () => [
  {
    name: 'nexushub_ask',
    description: 'Hand a heavy, low-risk job to a local model on NexusHub (bulk drafting, summarising long logs, test scaffolds, first-pass reviews) and get its answer back to review. Never send secrets. Answers can take minutes.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'The task, with everything the model needs (it sees nothing else).' },
        system: { type: 'string', description: 'Optional system instruction.' },
        model: { type: 'string', enum: serviceModels().length ? serviceModels() : undefined, description: 'Optional: pin one model. A pinned call never falls back; unset = the service default and its fallbacks.' },
        json: { type: 'boolean', description: 'Ask for a JSON answer (checked).' },
        maxTokens: { type: 'integer', minimum: 1, description: 'Optional cap on the answer length.' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'nexushub_status',
    description: 'Is NexusHub up, is the hand-off service available, and which models each machine has loaded right now.',
    inputSchema: { type: 'object', properties: {} },
  },
];

/** The claude.assist request for the tool's arguments (docs/SERVICES.md: {input, options}). Throws on bad arguments. */
export function buildAskRequest(args: Record<string, unknown>) {
  const prompt = typeof args.prompt === 'string' ? args.prompt : '';
  if (!prompt.trim()) throw new Error('prompt (text) is required.');
  const options: Record<string, unknown> = { callerRef: 'claude-code:nexushub_ask' };
  if (typeof args.model === 'string' && args.model.trim()) options.model = args.model.trim();
  if (args.json === true) options.json = true;
  if (Number.isInteger(args.maxTokens) && (args.maxTokens as number) > 0) options.maxTokens = args.maxTokens;
  return {
    url: `${base()}/v1/services/${SERVICE}`,
    body: { input: { ...(typeof args.system === 'string' && args.system.trim() ? { system: args.system } : {}), prompt }, options },
  };
}

/** Plain node:http (no fetch): fetch gives up waiting for headers after 300 s, and a local answer may take 600. */
function request(method: string, url: string, headers: Record<string, string> = {}, body?: unknown): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(url, { method, headers: { ...headers, ...(data ? { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(data)) } : {}) } }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (text += c));
      res.on('end', () => {
        let json: any = null;
        try {
          json = JSON.parse(text);
        } catch {
          /* not JSON: reported by the caller */
        }
        resolve({ status: res.statusCode ?? 0, json });
      });
    });
    req.setTimeout(660_000, () => req.destroy(new Error('no reply within 660 s')));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

const down = (e: unknown) => `NexusHub is not reachable at ${base()} (${e instanceof Error ? e.message : String(e)}). Is it running on this Mac?`;
const secs = (ms: unknown) => (typeof ms === 'number' ? `${(ms / 1000).toFixed(1)} s` : '—');
const errText = (j: any) => (typeof j?.error === 'string' ? j.error : j?.error?.message ?? null);

async function ask(args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  let built;
  try {
    built = buildAskRequest(args);
  } catch (e) {
    return { text: e instanceof Error ? e.message : String(e), isError: true };
  }
  let key: string;
  try {
    key = fs.readFileSync(keyFile(), 'utf8').trim();
  } catch {
    key = '';
  }
  if (!key) return { text: `No NexusHub key: ${keyFile()} is missing or empty. The owner makes it once (docs/CLAUDE-CODE-BRIDGE.md, "The key").`, isError: true };
  let r;
  try {
    r = await request('POST', built.url, { 'x-api-key': key }, built.body);
  } catch (e) {
    return { text: down(e), isError: true };
  }
  if (r.status === 401) return { text: `NexusHub refused the key in ${keyFile()} (revoked, or not a ${SERVICE} key).`, isError: true };
  const p = r.json?.provenance;
  const line = p ? `[${p.model ?? '—'} on ${p.provider ?? '—'}, ${secs(p.latencyMs)}${p.usedFallback ? `, fallback: ${p.reason ?? 'primary unavailable'}` : p.reason ? `, ${p.reason}` : ''}]` : null;
  if (r.json?.status === 'ok') {
    const answer = args.json === true && r.json.result?.json != null ? JSON.stringify(r.json.result.json, null, 2) : String(r.json.result?.text ?? '');
    return { text: `${answer}\n\n${line}`, isError: false };
  }
  const why = errText(r.json) ?? `HTTP ${r.status}`;
  const partial = r.json?.result?.text ? `\n\nWhat the model returned:\n${r.json.result.text}` : '';
  return { text: `NexusHub could not answer (HTTP ${r.status}): ${why}${line ? `\n${line}` : ''}${partial}`, isError: true };
}

async function status(): Promise<{ text: string; isError: boolean }> {
  let health;
  try {
    health = await request('GET', `${base()}/api/v1/system/health`);
  } catch (e) {
    return { text: down(e), isError: true };
  }
  const h = health.json ?? {};
  const busy = h.busy ? `busy: ${h.busy.serviceCalls ?? 0} service call(s), ${h.busy.debates ?? 0} debate(s), ${h.busy.exams ?? 0} exam(s)` : 'busy: —';
  const lines = [`NexusHub ${h.status ?? `HTTP ${health.status}`}${h.commit ? ` (commit ${h.commit})` : ''}${h.draining ? ', restarting for an update' : ''}; local models only: ${h.localOnly ? 'yes' : 'no'}; ${busy}.`];
  try {
    const svc = (await request('GET', `${base()}/v1/services`)).json?.services?.find((s: { id: string }) => s.id === SERVICE);
    lines.push(svc ? `${SERVICE}: ${svc.available ? 'available' : 'not available (no listed model can serve now)'}.` : `${SERVICE}: not on this NexusHub yet (deploy needed).`);
    const admin = process.env.NEXUSHUB_ADMIN_TOKEN;
    const load = await request('GET', `${base()}/api/v1/fleet/load`, admin ? { Authorization: `Bearer ${admin}` } : {});
    if (load.status === 401) lines.push('Loaded models: unknown (this NexusHub wants its admin token; set NEXUSHUB_ADMIN_TOKEN for the bridge).');
    for (const m of load.json?.machines ?? []) {
      const loaded = m.loaded === null ? 'loaded models unknown' : m.loaded.length ? `loaded: ${m.loaded.map((x: { model: string; gb: number | null }) => (x.gb != null ? `${x.model} (${x.gb} GB)` : x.model)).join(', ')}` : 'nothing loaded';
      lines.push(`- ${m.label ?? m.providerId} [${m.providerId}]: ${m.online ? 'online' : 'offline'}, ${loaded}${m.maxLoadedModels ? ` (max ${m.maxLoadedModels} at once)` : ''}${m.windowNow ? `, window now: ${m.windowNow.name}` : ''}.`);
    }
  } catch (e) {
    lines.push(`Could not read the machines: ${e instanceof Error ? e.message : String(e)}.`);
  }
  return { text: lines.join('\n'), isError: false };
}

/** One JSON-RPC message in, the reply out (null for notifications). */
export async function handle(msg: any): Promise<object | null> {
  const id = msg?.id;
  const reply = (result: object) => ({ jsonrpc: '2.0', id, result });
  const fault = (code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fault(-32600, 'Invalid request');
  if (id === undefined) return null; // notifications (notifications/initialized, cancelled …) need no reply
  switch (msg.method) {
    case 'initialize': {
      const asked = msg.params?.protocolVersion;
      return reply({ protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS.at(-1), capabilities: { tools: {} }, serverInfo: { name: 'nexushub', version: '1.0.0' } });
    }
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: TOOLS() });
    case 'tools/call': {
      const name = msg.params?.name;
      const args = msg.params?.arguments ?? {};
      if (name !== 'nexushub_ask' && name !== 'nexushub_status') return fault(-32602, `Unknown tool "${name}"`);
      const out = name === 'nexushub_ask' ? await ask(args) : await status();
      return reply({ content: [{ type: 'text', text: out.text }], isError: out.isError });
    }
    default:
      return fault(-32601, `Method not found: ${msg.method}`);
  }
}

function main() {
  const send = (m: object) => process.stdout.write(JSON.stringify(m) + '\n');
  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    }
    // Calls run side by side: a slow nexushub_ask never holds up a ping or tools/list.
    void handle(msg).then((r) => r && send(r), (e) => send({ jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32603, message: e instanceof Error ? e.message : String(e) } }));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
