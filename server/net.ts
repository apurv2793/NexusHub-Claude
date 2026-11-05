import dns from 'dns/promises';
import net from 'net';
import { Agent, setGlobalDispatcher } from 'undici';
import { config } from './config.ts';

// ---------------------------------------------------------------
// Outbound-URL guard (SSRF). The server fetches URLs that arrive via
// the API (provider baseUrl, node IPs, webhooks); without a guard a
// caller can aim it at anything the host can reach.
//
// N11: webhooks (the only outbound URL a caller can point at an arbitrary
// public host) are also resolved right before each call and refused when
// any address is private (assertWebhookTarget). Provider URLs are an
// allowlist (loopback, tailnet, named hosts), so they need no lookup.
// ponytail: fetch re-resolves after the check (small rebinding window);
// pin the checked address with a custom agent if webhooks ever go to untrusted hosts.
// ---------------------------------------------------------------

function extraHosts(): string[] {
  return (process.env.ALLOWED_PROVIDER_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

function isLoopback(host: string): boolean {
  return host === 'localhost' || host === '::1' || host.startsWith('127.');
}

/** Tailscale's address range (CGNAT 100.64.0.0/10) — the fleet lives here. */
function isTailnet(host: string): boolean {
  if (net.isIP(host) !== 4) return false;
  const [a, b] = host.split('.').map(Number);
  return a === 100 && b >= 64 && b <= 127;
}

function isPrivateOrSpecial(host: string): boolean {
  if (isLoopback(host)) return true;
  if (net.isIP(host) === 6) return true; // ponytail: v6 literals refused outright; allowlist one if needed
  if (net.isIP(host) !== 4) return false;
  const [a, b] = host.split('.').map(Number);
  return (
    a === 10 || a === 0 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) || // link-local incl. cloud metadata
    (a === 100 && b >= 64 && b <= 127)
  );
}

function parseHttpUrl(raw: unknown): URL {
  if (typeof raw !== 'string' || !raw) throw new Error('URL is required');
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error(`"${raw}" is not a valid URL`);
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Only http/https URLs are allowed');
  return u;
}

/**
 * Model-provider endpoints: loopback, the tailnet, the configured Kimi host,
 * and anything listed in ALLOWED_PROVIDER_HOSTS. Everything else is refused.
 */
export function assertProviderUrl(raw: unknown): string {
  const u = parseHttpUrl(raw);
  const host = u.hostname.toLowerCase();
  const kimiHost = new URL(config.kimi.baseUrl).hostname.toLowerCase();
  if (isLoopback(host) || isTailnet(host) || host === kimiHost || extraHosts().includes(host)) return u.toString().replace(/\/$/, '');
  throw new Error(`Host "${host}" is not allowed for providers. Add it to ALLOWED_PROVIDER_HOSTS in .env to permit it.`);
}

/** Webhooks go OUT to other systems: public hosts only, unless explicitly allowlisted. */
export function assertWebhookUrl(raw: unknown): string {
  const u = parseHttpUrl(raw);
  const host = u.hostname.toLowerCase();
  if (isPrivateOrSpecial(host) && !extraHosts().includes(host)) {
    throw new Error(`Webhook host "${host}" is a private/loopback address. Add it to ALLOWED_PROVIDER_HOSTS in .env to permit it.`);
  }
  return u.toString();
}

/** N11: assertWebhookUrl plus a DNS check — a public name that resolves to a private address is refused. */
export async function assertWebhookTarget(raw: unknown, lookup = dns.lookup): Promise<string> {
  const url = assertWebhookUrl(raw);
  const host = new URL(url).hostname.toLowerCase();
  if (net.isIP(host) || extraHosts().includes(host)) return url;
  const addrs = await lookup(host, { all: true });
  const bad = addrs.find((a) => isPrivateOrSpecial(a.address));
  if (bad) throw new Error(`Webhook host "${host}" resolves to private address ${bad.address}; refused.`);
  return url;
}

/**
 * NH-01: POST a workflow event to a webhook URL that already passed assertWebhookTarget.
 * Redirects are never followed: a public receiver could otherwise bounce the request to a
 * private address the check above refused. Bounded so a slow receiver cannot hold a run open.
 */
export function postWebhook(url: string, event: string, body: unknown): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
    headers: { 'Content-Type': 'application/json', 'X-NexusHub-Event': event },
    body: JSON.stringify(body),
  });
}

export function assertIp(raw: unknown): string {
  if (typeof raw !== 'string' || net.isIP(raw) === 0) throw new Error(`"${String(raw)}" is not a valid IP address`);
  return raw;
}

// ---------------------------------------------------------------
// HTTP client ceiling. Node's fetch gives up when no response headers arrive within 5 minutes (undici's
// headersTimeout default). Ollama with stream:false sends its headers only when the whole answer is done, so every
// answer that took longer than 5 minutes failed at ~301 s — under 600 s service deadlines and 420 s debate turns
// (found 14 Oct: all six Ornith "errors" since 12 Oct). Every model call carries its own AbortSignal deadline; this
// ceiling only has to be longer than the longest of them.
// ---------------------------------------------------------------
export const HTTP_CLIENT_CEILING_MS = 20 * 60_000;

export function configureHttpClient(ceilingMs = HTTP_CLIENT_CEILING_MS): void {
  setGlobalDispatcher(new Agent({ headersTimeout: ceilingMs, bodyTimeout: ceilingMs }));
}
