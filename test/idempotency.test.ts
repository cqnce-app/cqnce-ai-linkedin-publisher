import { describe, it, expect, beforeAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { initSchema, db } from '../src/db/client.js';
import { publications } from '../src/db/schema.js';
import { createDraft } from '../src/services/draftService.js';
import { CqnceAuthorizationService } from '../src/services/authorizationService.js';
import { MockCqnceGateway } from '../src/cqnce/mockGateway.js';
import { publishDraft } from '../src/services/publishService.js';
import { MockLinkedInPublisher } from '../src/linkedin/mockLinkedinPublisher.js';
import { env } from '../src/config/env.js';
import { signWebhookBody, buildWebhookBody } from './helpers.js';

beforeAll(() => {
  initSchema();
});

function newService() {
  const gateway = new MockCqnceGateway(env.CQNCE_WEBHOOK_SECRET || env.APP_SECRET);
  return { gateway, service: new CqnceAuthorizationService(gateway) };
}

describe('idempotency', () => {
  it('a duplicate webhook delivery (identical body replayed) does not produce a second publication', async () => {
    const { service } = newService();
    const draft = createDraft({ text: 'Duplicate webhook test' }, 'test');
    const auth = await service.requestApproval(draft.id, 'test');

    const body = buildWebhookBody({
      event: 'request.approved',
      requestId: auth.cqnceRequestId,
      status: 'APPROVED',
      decision: { approvedBy: 'reviewer' },
    });
    const signature = signWebhookBody(body);
    const publisher = new MockLinkedInPublisher();

    const first = await service.handleWebhook(Buffer.from(body), signature);
    if (first.approved) await publishDraft(draft.id, 'reviewer', publisher);

    // Exact same delivery, replayed (e.g. cQnce retrying after a slow ack).
    const second = await service.handleWebhook(Buffer.from(body), signature);
    expect(second.reason).toBe('duplicate_ignored');
    if (second.approved) await publishDraft(draft.id, 'reviewer', publisher);

    const rows = db.select().from(publications).where(eq(publications.draftId, draft.id)).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe('PUBLISHED');
  });

  it('two concurrent publishDraft() calls for the same approval only create one publication', async () => {
    const { service } = newService();
    const draft = createDraft({ text: 'Concurrent publish test' }, 'test');
    const auth = await service.requestApproval(draft.id, 'test');
    const body = buildWebhookBody({
      event: 'request.approved',
      requestId: auth.cqnceRequestId,
      status: 'APPROVED',
      decision: { approvedBy: 'reviewer' },
    });
    await service.handleWebhook(Buffer.from(body), signWebhookBody(body));

    const publisher = new MockLinkedInPublisher();
    const [a, b] = await Promise.all([
      publishDraft(draft.id, 'reviewer', publisher),
      publishDraft(draft.id, 'reviewer', publisher),
    ]);

    expect(a.id).toBe(b.id);
    const rows = db.select().from(publications).where(eq(publications.draftId, draft.id)).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe('PUBLISHED');
  });

  it('retrying publishDraft() after a successful publish is safe and returns the same result', async () => {
    const { service } = newService();
    const draft = createDraft({ text: 'Retry test' }, 'test');
    const auth = await service.requestApproval(draft.id, 'test');
    const body = buildWebhookBody({
      event: 'request.approved',
      requestId: auth.cqnceRequestId,
      status: 'APPROVED',
      decision: { approvedBy: 'reviewer' },
    });
    await service.handleWebhook(Buffer.from(body), signWebhookBody(body));

    const publisher = new MockLinkedInPublisher();
    const first = await publishDraft(draft.id, 'reviewer', publisher);
    const retry = await publishDraft(draft.id, 'reviewer', publisher);

    expect(retry.id).toBe(first.id);
    expect(retry.linkedinPostId).toBe(first.linkedinPostId);

    const rows = db.select().from(publications).where(eq(publications.draftId, draft.id)).all();
    expect(rows).toHaveLength(1);
  });
});
