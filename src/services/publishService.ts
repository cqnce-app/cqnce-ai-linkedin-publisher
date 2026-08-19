import { randomUUID } from 'node:crypto';
import { eq, and, desc } from 'drizzle-orm';
import { db } from '../db/client.js';
import { drafts, publications } from '../db/schema.js';
import { computeContentHash } from '../domain/contentHash.js';
import { ConflictError, ValidationError } from '../domain/errors.js';
import type { Publication, PublicationStatus, MediaType } from '../domain/types.js';
import { getDraftOrThrow } from './draftService.js';
import { getLatestAuthorization } from './authorizationService.js';
import { recordAuditEvent } from './auditService.js';
import type { LinkedInPublisher } from '../linkedin/linkedinPublisher.js';

function rowToPublication(row: typeof publications.$inferSelect): Publication {
  return {
    id: row.id,
    draftId: row.draftId,
    authorizationId: row.authorizationId,
    linkedinPostId: row.linkedinPostId,
    linkedinPostUrl: row.linkedinPostUrl,
    status: row.status as PublicationStatus,
    publishedAt: row.publishedAt,
    error: row.error,
    idempotencyKey: row.idempotencyKey,
    createdAt: row.createdAt,
  };
}

export function getPublicationForDraft(draftId: string): Publication | null {
  const row = db.select().from(publications).where(eq(publications.draftId, draftId)).orderBy(desc(publications.createdAt)).get();
  return row ? rowToPublication(row) : null;
}

function getPublicationByIdempotencyKey(key: string): Publication | null {
  const row = db.select().from(publications).where(eq(publications.idempotencyKey, key)).get();
  return row ? rowToPublication(row) : null;
}

/**
 * Publishes an APPROVED draft to LinkedIn. Exactly-once, even if called
 * twice concurrently (e.g. the webhook's auto-publish racing a manual
 * POST /api/drafts/:id/publish):
 *
 *   1. A single idempotencyKey is derived from (draftId, authorizationId) —
 *      the same approval can never produce two publications.
 *   2. The APPROVED -> PUBLISHING transition is a compare-and-swap UPDATE
 *      (`WHERE status = 'APPROVED'`); only the caller that flips the row
 *      proceeds, everyone else gets back the existing (or in-flight)
 *      Publication instead of starting a second LinkedIn call.
 *   3. `idempotency_key` also carries a UNIQUE constraint at the DB level
 *      as a second, storage-enforced guarantee.
 */
export async function publishDraft(draftId: string, actor: string, linkedinPublisher: LinkedInPublisher): Promise<Publication> {
  const draft = getDraftOrThrow(draftId);

  if (draft.status === 'PUBLISHED') {
    const existing = getPublicationForDraft(draftId);
    if (existing) return existing;
  }
  // PUBLISHING is allowed through here too: a second caller racing the one
  // that just performed the APPROVED -> PUBLISHING compare-and-swap (see
  // below) must be able to look up the same in-flight Publication by
  // idempotencyKey instead of being rejected outright.
  if (draft.status !== 'APPROVED' && draft.status !== 'PUBLISHING') {
    throw new ValidationError(`Draft ${draftId} cannot be published from status ${draft.status} (must be APPROVED).`);
  }

  const auth = getLatestAuthorization(draftId);
  if (!auth || auth.status !== 'APPROVED') {
    throw new ValidationError(`Draft ${draftId} has no APPROVED authorization.`);
  }

  // Re-verify exact action binding one more time, independent of the check
  // already performed when the approval webhook arrived: this code path is
  // also reachable directly via POST /api/drafts/:id/publish.
  const recomputed = computeContentHash({
    linkedinAccountId: draft.linkedinAccountId,
    text: draft.text,
    firstComment: draft.firstComment,
    mediaUrl: draft.mediaUrl,
    mediaType: draft.mediaType as MediaType,
    externalUrl: draft.externalUrl,
  });
  if (recomputed !== auth.contentHashAtRequest) {
    throw new ConflictError(
      `Content hash mismatch for draft ${draftId}: draft was modified after approval. Publishing refused; request a new authorization.`,
    );
  }

  const idempotencyKey = `publish:${draftId}:${auth.id}`;
  const existingByKey = getPublicationByIdempotencyKey(idempotencyKey);
  if (existingByKey) return existingByKey;

  const now = new Date().toISOString();
  const cas = db
    .update(drafts)
    .set({ status: 'PUBLISHING', updatedAt: now })
    .where(and(eq(drafts.id, draftId), eq(drafts.status, 'APPROVED')))
    .run();

  if (cas.changes === 0) {
    // Lost the race — another call already moved the draft past APPROVED.
    const winner = getPublicationByIdempotencyKey(idempotencyKey);
    if (winner) return winner;
    throw new ConflictError(`Draft ${draftId} publish is already in progress.`);
  }

  recordAuditEvent(draftId, 'PUBLISH_STARTED', actor, { authorizationId: auth.id, idempotencyKey });

  const publicationId = randomUUID();
  try {
    db.insert(publications)
      .values({ id: publicationId, draftId, authorizationId: auth.id, status: 'PUBLISHING', idempotencyKey, createdAt: now })
      .run();
  } catch {
    // UNIQUE(idempotency_key) tripped by a concurrent insert that won the race.
    const winner = getPublicationByIdempotencyKey(idempotencyKey);
    if (winner) return winner;
    throw new ConflictError(`Draft ${draftId} publish is already in progress.`);
  }

  try {
    const result = await linkedinPublisher.publish({
      linkedinAccountId: draft.linkedinAccountId,
      text: draft.text,
      firstComment: draft.firstComment,
      externalUrl: draft.externalUrl,
      mediaUrl: draft.mediaUrl,
      idempotencyKey,
    });

    const publishedAt = new Date().toISOString();
    db.update(publications)
      .set({
        status: 'PUBLISHED',
        linkedinPostId: result.linkedinPostId,
        linkedinPostUrl: result.linkedinPostUrl,
        publishedAt,
      })
      .where(eq(publications.id, publicationId))
      .run();
    db.update(drafts).set({ status: 'PUBLISHED', updatedAt: publishedAt }).where(eq(drafts.id, draftId)).run();

    recordAuditEvent(draftId, 'PUBLISH_SUCCEEDED', actor, {
      linkedinPostId: result.linkedinPostId,
      linkedinPostUrl: result.linkedinPostUrl,
      firstCommentPublished: result.firstCommentPublished,
      firstCommentError: result.firstCommentError,
    });

    return getPublicationByIdempotencyKey(idempotencyKey)!;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    db.update(publications).set({ status: 'PUBLISH_FAILED', error: message }).where(eq(publications.id, publicationId)).run();
    db.update(drafts).set({ status: 'PUBLISH_FAILED', updatedAt: new Date().toISOString() }).where(eq(drafts.id, draftId)).run();
    recordAuditEvent(draftId, 'PUBLISH_FAILED', actor, { error: message });
    throw err;
  }
}
