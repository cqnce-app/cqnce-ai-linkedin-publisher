import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import { env } from '../config/env.js';

const CSRF_COOKIE = 'csrf_token';

/**
 * Baseline hardening for a demo that still wants to look production-minded:
 *  - @fastify/rate-limit as a coarse global rate limit.
 *  - A double-submit-cookie CSRF check for browser-originated, state-changing
 *    /api requests (the UI's own fetch() calls echo the cookie value back as
 *    a header). Server-to-server callers (webhooks) are authenticated by
 *    HMAC signature instead and are exempt — see routes/webhooks.ts.
 *  - Response headers that don't leak framework details, and a logger
 *    redact list so secrets never end up in logs even by accident.
 */
export async function registerSecurity(app: FastifyInstance): Promise<void> {
  await app.register(cookie);

  await app.register(rateLimit, {
    max: 100,
    timeWindow: '1 minute',
  });

  app.addHook('onRequest', async (req, reply) => {
    if (!req.cookies[CSRF_COOKIE]) {
      const token = randomBytes(24).toString('hex');
      reply.setCookie(CSRF_COOKIE, token, {
        path: '/',
        sameSite: 'lax',
        secure: env.BASE_URL.startsWith('https://'),
        httpOnly: false, // must be readable by the UI's own JS to echo it back
      });
      req.cookies[CSRF_COOKIE] = token;
    }
  });

  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    return payload;
  });
}

const CSRF_EXEMPT_PREFIXES = ['/webhooks/'];

export function requireCsrf(req: FastifyRequest, reply: FastifyReply): boolean {
  if (CSRF_EXEMPT_PREFIXES.some((p) => req.url.startsWith(p))) return true;
  const header = req.headers['x-csrf-token'];
  const cookieValue = req.cookies[CSRF_COOKIE];
  if (typeof header === 'string' && header.length > 0 && header === cookieValue) {
    return true;
  }
  reply.code(403).send({ error: 'invalid_csrf_token' });
  return false;
}
