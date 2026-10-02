import crypto from 'crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import { config } from './config.ts';

// ---------------------------------------------------------------
// Admin auth for the management surface (/api/*) + key primitives
// shared with the published-API gateway (/v1/*).
// ---------------------------------------------------------------

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/** Constant-time string compare (hash first so lengths always match). */
export function safeEqual(a: string, b: string): boolean {
  return crypto.timingSafeEqual(
    crypto.createHash('sha256').update(a).digest(),
    crypto.createHash('sha256').update(b).digest(),
  );
}

/** Gateway key for a published API: 192 bits from the OS CSPRNG. */
export function generateApiKey(): string {
  return `nx_live_${crypto.randomBytes(24).toString('base64url')}`;
}

/** How a key is shown after creation: enough to recognise, useless to call with. */
export function keyPrefix(key: string): string {
  return `${key.slice(0, 12)}…`;
}

export function isLoopbackHost(host: string): boolean {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

const COOKIE = 'nx_admin';

function readCookie(req: Request, name: string): string {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return '';
}

function presentedToken(req: Request): string {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7);
  return readCookie(req, COOKIE);
}

/**
 * Gate for every /api/* route.
 *  - NEXUSHUB_ADMIN_TOKEN set  → required (Bearer header, or the HttpOnly
 *    cookie set by POST /api/v1/auth/login — the browser UI and its SSE
 *    stream use the cookie, since EventSource cannot send headers).
 *  - token unset               → open, but only possible when bound to
 *    loopback (index.ts refuses to boot otherwise).
 */
export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!config.adminToken) {
    next();
    return;
  }
  const token = presentedToken(req);
  if (!token || !safeEqual(token, config.adminToken)) {
    res.status(401).json({ error: 'Admin token required', code: 'admin_auth_required' });
    return;
  }
  next();
}

/** Public auth endpoints — must be registered BEFORE requireAdmin. */
export function registerAuthRoutes(app: Express) {
  app.get('/api/v1/auth/status', (req: Request, res: Response) => {
    const token = presentedToken(req);
    res.json({
      authRequired: Boolean(config.adminToken),
      authenticated: !config.adminToken || (Boolean(token) && safeEqual(token, config.adminToken)),
    });
  });

  app.post('/api/v1/auth/login', (req: Request, res: Response) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    if (!config.adminToken || !token || !safeEqual(token, config.adminToken)) {
      res.status(401).json({ error: 'Invalid admin token' });
      return;
    }
    // SameSite=Strict: other sites cannot ride this cookie (CSRF).
    res.setHeader(
      'Set-Cookie',
      `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=2592000`,
    );
    res.json({ authenticated: true });
  });

  app.post('/api/v1/auth/logout', (_req: Request, res: Response) => {
    res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0`);
    res.json({ authenticated: false });
  });
}
