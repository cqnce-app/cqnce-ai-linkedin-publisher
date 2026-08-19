import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { linkedinTokens } from '../db/schema.js';

export interface StoredLinkedInToken {
  accountId: string;
  accessToken: string;
  refreshToken: string | null;
  expiresAt: string;
  personUrn: string | null;
  scope: string | null;
}

/**
 * Local storage for LinkedIn OAuth tokens, keyed by our internal
 * `linkedinAccountId`. For this demo, tokens are stored in SQLite in
 * plaintext — see README "Production considerations" for why that is not
 * acceptable outside a local demo (tokens must be encrypted at rest).
 */
export function saveToken(input: {
  accountId: string;
  accessToken: string;
  refreshToken: string | null;
  expiresAt: string;
  personUrn: string | null;
  scope: string | null;
}): void {
  const now = new Date().toISOString();
  const existing = db.select().from(linkedinTokens).where(eq(linkedinTokens.accountId, input.accountId)).get();

  if (existing) {
    db.update(linkedinTokens)
      .set({
        accessToken: input.accessToken,
        refreshToken: input.refreshToken,
        expiresAt: input.expiresAt,
        personUrn: input.personUrn,
        scope: input.scope,
        updatedAt: now,
      })
      .where(eq(linkedinTokens.accountId, input.accountId))
      .run();
    return;
  }

  db.insert(linkedinTokens)
    .values({
      id: randomUUID(),
      accountId: input.accountId,
      accessToken: input.accessToken,
      refreshToken: input.refreshToken,
      expiresAt: input.expiresAt,
      personUrn: input.personUrn,
      scope: input.scope,
      createdAt: now,
      updatedAt: now,
    })
    .run();
}

export function getToken(accountId: string): StoredLinkedInToken | null {
  const row = db.select().from(linkedinTokens).where(eq(linkedinTokens.accountId, accountId)).get();
  if (!row) return null;
  return {
    accountId: row.accountId,
    accessToken: row.accessToken,
    refreshToken: row.refreshToken,
    expiresAt: row.expiresAt,
    personUrn: row.personUrn,
    scope: row.scope,
  };
}
