import { randomUUID, createHash } from 'node:crypto';
import { eq, desc, and } from 'drizzle-orm';
import { db } from '../db/client.js';
import { authorizations, drafts, webhookDeliveries } from '../db/schema.js';
import { env } from '../config/env.js';
import { assertTransition } from '../domain/stateMachine.js';
import { computeContentHash, shortHash } from '../domain/contentHash.js';
import { NotFoundError, ValidationError } from '../domain/errors.js';
import type { Authorization, AuthorizationStatus, MediaType } from '../domain/types.js';
import { recordAuditEvent } from './auditService.js';
import { getDraftOrThrow } from './draftService.js';
import type { CqnceGateway } from '../cqnce/gateway.js';
import { CallbackVerifier } from '@cqnce/sdk';

function rowToAuthorization(row: typeof authorizations.$inferSelect): Authorization {
  return {
    id: row.id,
    draftId: row.draftId,
    cqnceRequestId: row.cqnceRequestId,
    status: row.status as AuthorizationStatus,
    approvedBy: row.approvedBy,
    approvedAt: row.approvedAt,
    decisionPayload: row.decisionPayload,
    signedDecision: row.signedDecision,
    contentHashAtRequest: row.contentHashAtRequest,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
  };
}

export function getLatestAuthorization(draftId: string): Authorization | null {
  const row = db
    .select()
    .from(authorizations)
    .where(eq(authorizations.draftId, draftId))
    .orderBy(desc(authorizations.createdAt))
    .limit(1)
    .get();
  return row ? rowToAuthorization(row) : null;
}

function getAuthorizationByCqnceRequestId(requestId: string): Authorization | null {
  const row = db.select().from(authorizations).where(eq(authorizations.cqnceRequestId, requestId)).get();
  return row ? rowToAuthorization(row) : null;
}

/**
 * Application-level expiry check. cQnce's own EXPIRED status is driven by
 * the routing rule's server-side timeoutMs (an admin-only setting — see
 * README "Gaps in the cQnce API"), so this app also enforces its own
 * `expiresAt` on the Authorization row and treats it as authoritative:
 * a decision that arrives after this deadline is not honored even if
 * cQnce itself is still showing PENDING.
 */
function isPastExpiry(auth: Authorization): boolean {
  return Date.now() > new Date(auth.expiresAt).getTime();
}

/**
 * CqnceAuthorizationService — everything that turns a frozen Draft into a
 * verified human decision. Owns: submitting the authorization request,
 * polling/webhook-driven status sync, signature verification, replay
 * protection, expiration, and binding the decision back to the exact
 * content that was authorized (contentHash comparison).
 */
export class CqnceAuthorizationService {
  constructor(private readonly gateway: CqnceGateway) {}

  /** Freezes the draft and submits the exact-action-binding authorization request to cQnce. */
  async requestApproval(draftId: string, actor: string): Promise<Authorization> {
    let draft = getDraftOrThrow(draftId);

    // The state machine only allows READY_FOR_APPROVAL -> APPROVAL_PENDING
    // directly. A single "Request approval" click from DRAFT walks both
    // explicit transitions (DRAFT -> READY_FOR_APPROVAL -> APPROVAL_PENDING)
    // rather than skipping a step — every hop is still individually valid.
    if (draft.status === 'DRAFT') {
      assertTransition('DRAFT', 'READY_FOR_APPROVAL');
      db.update(drafts)
        .set({ status: 'READY_FOR_APPROVAL', updatedAt: new Date().toISOString() })
        .where(eq(drafts.id, draftId))
        .run();
      recordAuditEvent(draftId, 'DRAFT_UPDATED', actor, { status: 'READY_FOR_APPROVAL' });
      draft = getDraftOrThrow(draftId);
    }
    assertTransition(draft.status, 'APPROVAL_PENDING');

    const now = new Date();
    const expiresAt = new Date(now.getTime() + env.CQNCE_APPROVAL_TIMEOUT_MS).toISOString();
    const hashPreview = shortHash(draft.contentHash);

    // Structured payload: every field a human needs to approve the EXACT
    // action, nothing more. This is what shows up on the cQnce app.
    const payload = {
      action: 'linkedin.publish',
      linkedinAccount: draft.linkedinAccountId,
      text: draft.text,
      firstComment: draft.firstComment,
      link: draft.externalUrl,
      media: draft.mediaUrl ? { type: draft.mediaType, url: draft.mediaUrl } : null,
      contentHash: draft.contentHash,
      contentHashPreview: hashPreview,
      draftId: draft.id,
      requestedAt: now.toISOString(),
      expiresAt,
      summary:
        `Action:\nPublish LinkedIn post\n\n` +
        `Account:\n${draft.linkedinAccountId}\n\n` +
        `Post:\n${draft.text}\n\n` +
        (draft.externalUrl ? `Link:\n${draft.externalUrl}\n\n` : '') +
        (draft.mediaUrl ? `Media:\n${draft.mediaUrl}\n\n` : '') +
        `Content hash:\n${hashPreview}\n\n` +
        `Requested at:\n${now.toISOString()}`,
    };

    // Two-step DB transition: freeze the draft first (DRAFT_FROZEN),
    // *then* submit — if the network call fails the draft is still
    // correctly frozen and the operator can retry the request.
    db.update(drafts).set({ status: 'APPROVAL_PENDING', updatedAt: now.toISOString() }).where(eq(drafts.id, draftId)).run();
    recordAuditEvent(draftId, 'DRAFT_FROZEN', actor, { contentHash: draft.contentHash });

    const submitted = await this.gateway.submitRequest({
      payload,
      metadata: { draftId: draft.id, contentHash: draft.contentHash, source: 'cqnce-ai-linkedin-publisher' },
      callbackUrl: `${env.BASE_URL}/webhooks/cqnce`,
    });

    const authorizationId = randomUUID();
    db.insert(authorizations)
      .values({
        id: authorizationId,
        draftId,
        cqnceRequestId: submitted.requestId,
        status: 'PENDING',
        contentHashAtRequest: draft.contentHash,
        expiresAt,
        createdAt: now.toISOString(),
      })
      .run();

    recordAuditEvent(draftId, 'AUTHORIZATION_REQUESTED', actor, {
      cqnceRequestId: submitted.requestId,
      expiresAt,
      contentHash: draft.contentHash,
    });

    return rowToAuthorization(db.select().from(authorizations).where(eq(authorizations.id, authorizationId)).get()!);
  }

  /**
   * Lazily applies application-level expiry to a pending authorization.
   * Called whenever a draft/authorization is read, so an expired approval
   * window is reflected even if no webhook or poll ever arrives.
   */
  syncExpiry(draftId: string): void {
    const draft = getDraftOrThrow(draftId);
    if (draft.status !== 'APPROVAL_PENDING') return;
    const auth = getLatestAuthorization(draftId);
    if (!auth || auth.status !== 'PENDING' || !isPastExpiry(auth)) return;

    db.update(authorizations).set({ status: 'EXPIRED' }).where(eq(authorizations.id, auth.id)).run();
    db.update(drafts).set({ status: 'EXPIRED', updatedAt: new Date().toISOString() }).where(eq(drafts.id, draftId)).run();
    recordAuditEvent(draftId, 'AUTHORIZATION_EXPIRED', 'system', {
      cqnceRequestId: auth.cqnceRequestId,
      reason: 'app_level_timeout',
    });
    void this.gateway.cancelRequest(auth.cqnceRequestId).catch(() => undefined);
  }

  /**
   * Verifies an incoming webhook (signature, replay, mapping to a known
   * authorization) and applies the decision. Returns a short status string
   * for logging; never throws for "expected" rejections (bad signature,
   * unknown request, duplicate delivery, etc.) — those are handled and
   * logged, not thrown, since a webhook endpoint must not reveal via
   * errors whether a given request ID exists.
   */
  async handleWebhook(
    rawBody: Buffer,
    signatureHeader: string | undefined,
  ): Promise<{ ok: boolean; reason: string; draftId?: string; approved?: boolean }> {
    const secret = env.CQNCE_WEBHOOK_SECRET || env.APP_SECRET;
    if (!CallbackVerifier.verify(rawBody, signatureHeader, secret)) {
      return { ok: false, reason: 'invalid_signature' };
    }

    let event: {
      event?: string;
      requestId?: string;
      status?: string;
      decision?: Record<string, unknown>;
      timestamp?: string;
    };
    try {
      event = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return { ok: false, reason: 'invalid_json' };
    }

    const requestId = event.requestId;
    if (!requestId || !event.status) {
      return { ok: false, reason: 'missing_fields' };
    }

    // Replay protection + idempotency: the same (requestId, body) delivery
    // is recorded once. A duplicate delivery is a no-op success, not an error.
    const bodyHash = createHash('sha256').update(rawBody).digest('hex');
    const alreadySeen = db
      .select()
      .from(webhookDeliveries)
      .where(and(eq(webhookDeliveries.cqnceRequestId, requestId), eq(webhookDeliveries.rawBodyHash, bodyHash)))
      .get();
    if (alreadySeen) {
      return { ok: true, reason: 'duplicate_ignored' };
    }
    db.insert(webhookDeliveries)
      .values({
        id: randomUUID(),
        cqnceRequestId: requestId,
        eventId: event.event ?? null,
        receivedAt: new Date().toISOString(),
        rawBodyHash: bodyHash,
      })
      .run();

    const auth = getAuthorizationByCqnceRequestId(requestId);
    if (!auth) {
      return { ok: false, reason: 'unknown_request_id' };
    }
    if (auth.status !== 'PENDING') {
      // Already resolved (or invalidated) — idempotent no-op.
      return { ok: true, reason: 'already_resolved' };
    }
    this.syncExpiry(auth.draftId);
    const fresh = getLatestAuthorization(auth.draftId);
    if (!fresh || fresh.id !== auth.id || fresh.status !== 'PENDING') {
      return { ok: true, reason: 'expired_before_decision' };
    }

    const status = event.status as AuthorizationStatus;
    if (status === 'APPROVED') {
      const approved = this.applyApproval(fresh, event.decision ?? {});
      return { ok: true, reason: 'processed', draftId: fresh.draftId, approved };
    } else if (status === 'REJECTED') {
      this.applyRejection(fresh, event.decision ?? {});
    } else {
      this.applyTerminal(fresh, 'EXPIRED', event.decision ?? {});
    }

    return { ok: true, reason: 'processed', draftId: fresh.draftId, approved: false };
  }

  /**
   * Applies an APPROVED decision. Does NOT publish — publishing is the
   * caller's responsibility (see routes/webhooks.ts), so this service
   * never depends on the LinkedIn publisher and stays testable in
   * isolation. Returns true if the draft is now genuinely APPROVED and
   * ready to publish, false if the hash mismatched and the authorization
   * was invalidated instead.
   */
  private applyApproval(auth: Authorization, decision: Record<string, unknown>): boolean {
    const draft = getDraftOrThrow(auth.draftId);

    // Exact action binding, re-verified: recompute the hash from the
    // CURRENT draft row and compare it to the hash captured at request
    // time. They can only differ if something mutated the draft after
    // freezing (defense in depth — the state machine already blocks edits
    // once APPROVAL_PENDING, so this should never fire in normal operation).
    const recomputed = computeContentHash({
      linkedinAccountId: draft.linkedinAccountId,
      text: draft.text,
      firstComment: draft.firstComment,
      mediaUrl: draft.mediaUrl,
      mediaType: draft.mediaType as MediaType,
      externalUrl: draft.externalUrl,
    });

    if (recomputed !== auth.contentHashAtRequest) {
      db.update(authorizations).set({ status: 'INVALIDATED' }).where(eq(authorizations.id, auth.id)).run();
      db.update(drafts).set({ status: 'DRAFT', updatedAt: new Date().toISOString() }).where(eq(drafts.id, draft.id)).run();
      recordAuditEvent(draft.id, 'CONTENT_HASH_MISMATCH', 'system', {
        expected: auth.contentHashAtRequest,
        actual: recomputed,
      });
      recordAuditEvent(draft.id, 'AUTHORIZATION_INVALIDATED', 'system', { cqnceRequestId: auth.cqnceRequestId });
      return false;
    }

    recordAuditEvent(draft.id, 'CONTENT_HASH_VERIFIED', 'system', { contentHash: recomputed });

    const approvedBy = typeof decision['approvedBy'] === 'string' ? decision['approvedBy'] : 'unknown';
    const approvedAt = typeof decision['approvedAt'] === 'string' ? decision['approvedAt'] : new Date().toISOString();
    const signedDecision = typeof decision['signedDecision'] === 'string' ? decision['signedDecision'] : null;

    db.update(authorizations)
      .set({
        status: 'APPROVED',
        approvedBy,
        approvedAt,
        decisionPayload: JSON.stringify(decision),
        signedDecision,
      })
      .where(eq(authorizations.id, auth.id))
      .run();

    assertTransition(draft.status, 'APPROVED');
    db.update(drafts).set({ status: 'APPROVED', updatedAt: new Date().toISOString() }).where(eq(drafts.id, draft.id)).run();
    recordAuditEvent(draft.id, 'AUTHORIZATION_APPROVED', approvedBy, { cqnceRequestId: auth.cqnceRequestId });
    return true;
  }

  private applyRejection(auth: Authorization, decision: Record<string, unknown>): void {
    const reason = typeof decision['reason'] === 'string' ? decision['reason'] : null;
    db.update(authorizations)
      .set({ status: 'REJECTED', decisionPayload: JSON.stringify(decision) })
      .where(eq(authorizations.id, auth.id))
      .run();
    assertTransition('APPROVAL_PENDING', 'REJECTED');
    db.update(drafts).set({ status: 'REJECTED', updatedAt: new Date().toISOString() }).where(eq(drafts.id, auth.draftId)).run();
    recordAuditEvent(auth.draftId, 'AUTHORIZATION_REJECTED', 'human', { cqnceRequestId: auth.cqnceRequestId, reason });
  }

  private applyTerminal(auth: Authorization, status: 'EXPIRED', decision: Record<string, unknown>): void {
    db.update(authorizations)
      .set({ status, decisionPayload: JSON.stringify(decision) })
      .where(eq(authorizations.id, auth.id))
      .run();
    assertTransition('APPROVAL_PENDING', 'EXPIRED');
    db.update(drafts).set({ status: 'EXPIRED', updatedAt: new Date().toISOString() }).where(eq(drafts.id, auth.draftId)).run();
    recordAuditEvent(auth.draftId, 'AUTHORIZATION_EXPIRED', 'system', { cqnceRequestId: auth.cqnceRequestId });
  }
}

export function assertAuthorizationExists(draftId: string): Authorization {
  const auth = getLatestAuthorization(draftId);
  if (!auth) throw new NotFoundError('Authorization for draft', draftId);
  return auth;
}

export function assertApprovable(draftId: string): void {
  const draft = getDraftOrThrow(draftId);
  if (draft.status !== 'DRAFT' && draft.status !== 'READY_FOR_APPROVAL') {
    throw new ValidationError(`Draft ${draftId} cannot request approval from status ${draft.status}`);
  }
}
