import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../config/env.js';
import { createState, consumeState, buildAuthorizationUrl, exchangeCodeForToken, fetchUserInfo } from '../linkedin/oauth.js';
import { saveToken } from '../linkedin/tokenStore.js';

/**
 * LinkedIn OAuth 2.0 Authorization Code flow. Always registered (so the
 * demo can explain what "real" mode needs even while running in mock),
 * but every step fails clearly if LINKEDIN_CLIENT_ID/SECRET/REDIRECT_URI
 * are not configured — see .env.example and README "LinkedIn setup".
 */
export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/auth/linkedin', async (_req, reply) => {
    if (!env.LINKEDIN_CLIENT_ID || !env.LINKEDIN_CLIENT_SECRET || !env.LINKEDIN_REDIRECT_URI) {
      reply.code(400).send({
        error: 'linkedin_not_configured',
        message: 'Set LINKEDIN_CLIENT_ID, LINKEDIN_CLIENT_SECRET and LINKEDIN_REDIRECT_URI to connect a real LinkedIn account.',
      });
      return;
    }
    const state = createState();
    reply.redirect(buildAuthorizationUrl(state));
  });

  app.get('/auth/linkedin/callback', async (req, reply) => {
    try {
      const query = z
        .object({ code: z.string().optional(), state: z.string().optional(), error: z.string().optional() })
        .parse(req.query);

      if (query.error) {
        reply.code(400).send({ error: 'linkedin_authorization_denied', message: query.error });
        return;
      }
      if (!query.code || !query.state || !consumeState(query.state)) {
        reply
          .code(400)
          .send({ error: 'invalid_state', message: 'Missing or unrecognized OAuth state (possible CSRF or expired flow).' });
        return;
      }

      const token = await exchangeCodeForToken(query.code);
      const userInfo = await fetchUserInfo(token.access_token);
      const expiresAt = new Date(Date.now() + token.expires_in * 1000).toISOString();

      saveToken({
        accountId: env.LINKEDIN_ACCOUNT_ID,
        accessToken: token.access_token,
        refreshToken: token.refresh_token ?? null,
        expiresAt,
        personUrn: `urn:li:person:${userInfo.sub}`,
        scope: token.scope ?? null,
      });

      reply.redirect('/?linkedin=connected');
    } catch (err) {
      req.log.error({ err }, 'linkedin oauth callback failed');
      reply.code(500).send({ error: 'linkedin_oauth_failed', message: err instanceof Error ? err.message : String(err) });
    }
  });
}
