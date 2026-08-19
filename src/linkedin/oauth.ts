import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { oauthStates } from '../db/schema.js';
import { env } from '../config/env.js';

/**
 * LinkedIn OAuth 2.0 Authorization Code flow (3-legged), per LinkedIn's
 * documented authentication flow. LinkedIn does not require or support
 * PKCE for this flow; anti-CSRF protection is the `state` parameter,
 * generated per-attempt and consumed exactly once.
 *
 * Scopes: `openid profile` (Sign In with LinkedIn using OpenID Connect,
 * used only to resolve the member's URN for the `author` field) plus
 * `w_member_social` (Share on LinkedIn, required to create posts on behalf
 * of a member). Posting to a company page instead requires
 * `w_organization_social` and that the authenticated member be an
 * administrator of that page — see README "Limitations".
 */
const AUTHORIZE_URL = 'https://www.linkedin.com/oauth/v2/authorization';
const TOKEN_URL = 'https://www.linkedin.com/oauth/v2/accessToken';
const USERINFO_URL = 'https://api.linkedin.com/v2/userinfo';
export const DEFAULT_SCOPES = 'openid profile w_member_social';

export function createState(): string {
  const state = randomBytes(24).toString('hex');
  db.insert(oauthStates).values({ state, codeVerifier: null, createdAt: new Date().toISOString() }).run();
  return state;
}

/** Consumes (single-use) and validates a state value from the callback. */
export function consumeState(state: string): boolean {
  const row = db.select().from(oauthStates).where(eq(oauthStates.state, state)).get();
  if (!row) return false;
  db.delete(oauthStates).where(eq(oauthStates.state, state)).run();
  return true;
}

export function buildAuthorizationUrl(state: string): string {
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', env.LINKEDIN_CLIENT_ID ?? '');
  url.searchParams.set('redirect_uri', env.LINKEDIN_REDIRECT_URI ?? '');
  url.searchParams.set('state', state);
  url.searchParams.set('scope', DEFAULT_SCOPES);
  return url.toString();
}

interface TokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  refresh_token_expires_in?: number;
  scope?: string;
}

export async function exchangeCodeForToken(code: string): Promise<TokenResponse> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: env.LINKEDIN_REDIRECT_URI ?? '',
    client_id: env.LINKEDIN_CLIENT_ID ?? '',
    client_secret: env.LINKEDIN_CLIENT_SECRET ?? '',
  });

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!res.ok) {
    throw new Error(`LinkedIn token exchange failed: HTTP ${res.status}: ${await res.text()}`);
  }
  return (await res.json()) as TokenResponse;
}

interface UserInfoResponse {
  sub: string;
  name?: string;
}

export async function fetchUserInfo(accessToken: string): Promise<UserInfoResponse> {
  const res = await fetch(USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`LinkedIn userinfo request failed: HTTP ${res.status}: ${await res.text()}`);
  }
  return (await res.json()) as UserInfoResponse;
}
