import net from 'net';
import { config } from './config.ts';

// ---------------------------------------------------------------
// Outbound-URL guard (SSRF). The server fetches URLs that arrive via
// the API (provider baseUrl, node IPs, webhooks); without a guard a
// caller can aim it at anything the host can reach.
//
// ponytail: literal-host checks only — a hostname that RESOLVES to a
// private address is not caught (DNS rebinding). Upgrade path: resolve
// with dns.lookup and re-check the address before each fetch.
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

export function assertIp(raw: unknown): string {
  if (typeof raw !== 'string' || net.isIP(raw) === 0) throw new Error(`"${String(raw)}" is not a valid IP address`);
  return raw;
}
