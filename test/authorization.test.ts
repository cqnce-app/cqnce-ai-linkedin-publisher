import { describe, it, expect, beforeAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { initSchema, db } from '../src/db/client.js';
import { drafts } from '../src/db/schema.js';
import { createDraft, getDraftOrThrow, updateDraft, reopenForEditing } from '../src/services/draftService.js';
import { CqnceAuthorizationService, getLatestAuthorization } from '../src/services/authorizationService.js';
import { MockCqnceGateway } from '../src/cqnce/mockGateway.js';
import { publishDraft } from '../src/services/publishService.js';
import { MockLinkedInPublisher } from '../src/linkedin/mockLinkedinPublisher.js';
import { InvalidTransitionError } from '../src/domain/stateMachine.js';
import { ValidationError } from '../src/domain/errors.js';
import { env } from '../src/config/env.js';
import { signWebhookBody, buildWebhookBody } from './helpers.js';

beforeAll(() => {
  initSchema();
});

function newService() {
  const gateway = new MockCqnceGateway(env.CQNCE_WEBHOOK_SECRET || env.APP_SECRET);
  return { gateway, service: new CqnceAuthorizationService(gateway) };
}

describe('CqnceAuthorizationService', () => {
  it('a REJECTED decision does not publish', async () => {
    const { service } = newService();
    const draft = createDraft({ text: 'Post A' }, 'test');
    const auth = await service.requestApproval(draft.id, 'test');

    const body = buildWebhookBody({
      event: 'request.rejected',
      requestId: auth.cqnceRequestId,
      status: 'REJECTED',
      decision: { reason: 'not today' },
    });
    const result = await service.handleWebhook(Buffer.from(body), signWebhookBody(body));

    expect(result.ok).toBe(true);
    expect(result.approved).toBeFalsy();
    expect(getDraftOrThrow(draft.id).status).toBe('REJECTED');
  });

  it('an EXPIRED decision does not publish', async () => {
    const { service } = newService();
    const draft = createDraft({ text: 'Post B' }, 'test');
    const auth = await service.requestApproval(draft.id, 'test');

    const body = buildWebhookBody({ event: 'request.expired', requestId: auth.cqnceRequestId, status: 'EXPIRED' });
    const result = await service.handleWebhook(Buffer.from(body), signWebhookBody(body));

    expect(result.ok).toBe(true);
    expect(getDraftOrThrow(draft.id).status).toBe('EXPIRED');
  });

  it('the application-level timeout expires a pending authorization even with no webhook at all', async () => {
    // cQnce's own EXPIRED status depends on an admin-configured routing-rule
    // timeout we don't control from this app (see README "Gaps in the cQnce
    // API"), so this app enforces its own expiresAt. We simulate "time has
    // passed" by backdating the stored deadline directly.
    const { service } = newService();
    const draft = createDraft({ text: 'Post B-timeout' }, 'test');
    const auth = await service.requestApproval(draft.id, 'test');

    const { authorizations } = await import('../src/db/schema.js');
    db.update(authorizations)
      .set({ expiresAt: new Date(Date.now() - 1000).toISOString() })
      .where(eq(authorizations.id, auth.id))
      .run();

    service.syncExpiry(draft.id);
    expect(getDraftOrThrow(draft.id).status).toBe('EXPIRED');
  });

  it('an invalid webhook signature is rejected and leaves state untouched', async () => {
    const { service } = newService();
    const draft = createDraft({ text: 'Post C' }, 'test');
    const auth = await service.requestApproval(draft.id, 'test');

    const body = buildWebhookBody({
      event: 'request.approved',
      requestId: auth.cqnceRequestId,
      status: 'APPROVED',
      decision: { approvedBy: 'attacker' },
    });
    const result = await service.handleWebhook(
      Buffer.from(body),
      'sha256=0000000000000000000000000000000000000000000000000000000000000000',
    );

    expect(result.ok).toBe(false);
    expect(result.reason).toBe('invalid_signature');
    expect(getDraftOrThrow(draft.id).status).toBe('APPROVAL_PENDING');
  });

  it('a content hash mismatch invalidates the authorization instead of approving', async () => {
    const { service } = newService();
    const draft = createDraft({ text: 'Original text' }, 'test');
    const auth = await service.requestApproval(draft.id, 'test');

    // Simulate tampering after the freeze — the state machine already blocks
    // updateDraft() here, so we go around it via the DB layer directly, the
    // way a bug or a direct DB write could.
    db.update(drafts).set({ text: 'Tampered text' }).where(eq(drafts.id, draft.id)).run();

    const body = buildWebhookBody({
      event: 'request.approved',
      requestId: auth.cqnceRequestId,
      status: 'APPROVED',
      decision: { approvedBy: 'reviewer' },
    });
    const result = await service.handleWebhook(Buffer.from(body), signWebhookBody(body));

    expect(result.approved).toBe(false);
    expect(getDraftOrThrow(draft.id).status).toBe('DRAFT');
    expect(getLatestAuthorization(draft.id)?.status).toBe('INVALIDATED');
  });

  it('a genuine APPROVED decision verifies the hash and allows publishing exactly once', async () => {
    const { service } = newService();
    const draft = createDraft({ text: 'Approved post' }, 'test');
    const auth = await service.requestApproval(draft.id, 'test');

    const body = buildWebhookBody({
      event: 'request.approved',
      requestId: auth.cqnceRequestId,
      status: 'APPROVED',
      decision: { approvedBy: 'reviewer@example.com' },
    });
    const result = await service.handleWebhook(Buffer.from(body), signWebhookBody(body));

    expect(result.approved).toBe(true);
    expect(getDraftOrThrow(draft.id).status).toBe('APPROVED');

    const publication = await publishDraft(draft.id, 'reviewer@example.com', new MockLinkedInPublisher());
    expect(publication.status).toBe('PUBLISHED');
    expect(getDraftOrThrow(draft.id).status).toBe('PUBLISHED');
  });

  it('cannot publish directly from DRAFT', async () => {
    const draft = createDraft({ text: 'Not approved yet' }, 'test');
    await expect(publishDraft(draft.id, 'test', new MockLinkedInPublisher())).rejects.toThrow(ValidationError);
  });

  it('cannot edit a draft once it is APPROVAL_PENDING', async () => {
    const { service } = newService();
    const draft = createDraft({ text: 'Frozen post' }, 'test');
    await service.requestApproval(draft.id, 'test');
    expect(() => updateDraft(draft.id, { text: 'Sneaky edit' }, 'test')).toThrow(ValidationError);
  });

  it('editing after APPROVAL_PENDING requires reopening, which invalidates the authorization and needs a brand new request', async () => {
    const { service } = newService();
    const draft = createDraft({ text: 'Will be reopened' }, 'test');
    const firstAuth = await service.requestApproval(draft.id, 'test');

    const reopened = reopenForEditing(draft.id, 'test');
    expect(reopened.status).toBe('DRAFT');
    expect(getLatestAuthorization(draft.id)?.status).toBe('INVALIDATED');

    updateDraft(draft.id, { text: 'Edited after reopen' }, 'test');
    const secondAuth = await service.requestApproval(draft.id, 'test');

    expect(secondAuth.id).not.toBe(firstAuth.id);
    expect(secondAuth.cqnceRequestId).not.toBe(firstAuth.cqnceRequestId);
    expect(secondAuth.contentHashAtRequest).not.toBe(firstAuth.contentHashAtRequest);
  });

  it('requestApproval cannot be called twice on an already-pending draft', async () => {
    const { service } = newService();
    const draft = createDraft({ text: 'Double request' }, 'test');
    await service.requestApproval(draft.id, 'test');
    await expect(service.requestApproval(draft.id, 'test')).rejects.toThrow(InvalidTransitionError);
  });
});
