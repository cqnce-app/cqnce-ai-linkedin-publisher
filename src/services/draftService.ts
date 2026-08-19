import { randomUUID } from 'node:crypto';
import { eq, desc, and, inArray } from 'drizzle-orm';
import { db } from '../db/client.js';
import { drafts, authorizations } from '../db/schema.js';
import { computeContentHash } from '../domain/contentHash.js';
import { assertTransition, isEditable } from '../domain/stateMachine.js';
import { NotFoundError, ValidationError } from '../domain/errors.js';
import type { Draft, MediaType } from '../domain/types.js';
import { env } from '../config/env.js';
import { recordAuditEvent } from './auditService.js';

export interface CreateDraftInput {
  title?: string | null;
  text: string;
  firstComment?: string | null;
  externalUrl?: string | null;
  mediaUrl?: string | null;
  linkedinAccountId?: string;
}

export interface UpdateDraftInput {
  title?: string | null;
  text?: string;
  firstComment?: string | null;
  externalUrl?: string | null;
  mediaUrl?: string | null;
  linkedinAccountId?: string;
}

function rowToDraft(row: typeof drafts.$inferSelect): Draft {
  return {
    id: row.id,
    title: row.title,
    text: row.text,
    firstComment: row.firstComment,
    externalUrl: row.externalUrl,
    mediaUrl: row.mediaUrl,
    mediaType: row.mediaType as MediaType,
    linkedinAccountId: row.linkedinAccountId,
    contentHash: row.contentHash,
    status: row.status as Draft['status'],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function hashFor(fields: {
  linkedinAccountId: string;
  text: string;
  firstComment: string | null;
  mediaUrl: string | null;
  externalUrl: string | null;
}): string {
  return computeContentHash({
    linkedinAccountId: fields.linkedinAccountId,
    text: fields.text,
    firstComment: fields.firstComment,
    mediaUrl: fields.mediaUrl,
    mediaType: fields.mediaUrl ? 'IMAGE' : 'NONE',
    externalUrl: fields.externalUrl,
  });
}

export function createDraft(input: CreateDraftInput, actor: string): Draft {
  if (!input.text || input.text.trim() === '') {
    throw new ValidationError('text is required');
  }
  const now = new Date().toISOString();
  const id = randomUUID();
  const linkedinAccountId = input.linkedinAccountId ?? env.LINKEDIN_ACCOUNT_ID;
  const mediaUrl = input.mediaUrl ?? null;
  const firstComment = input.firstComment ?? null;
  const externalUrl = input.externalUrl ?? null;
  const contentHash = hashFor({ linkedinAccountId, text: input.text, firstComment, mediaUrl, externalUrl });

  db.insert(drafts)
    .values({
      id,
      title: input.title ?? null,
      text: input.text,
      firstComment,
      externalUrl,
      mediaUrl,
      mediaType: mediaUrl ? 'IMAGE' : 'NONE',
      linkedinAccountId,
      contentHash,
      status: 'DRAFT',
      createdAt: now,
      updatedAt: now,
    })
    .run();

  recordAuditEvent(id, 'DRAFT_CREATED', actor, { title: input.title ?? null });
  return getDraftOrThrow(id);
}

export function getDraft(id: string): Draft | null {
  const row = db.select().from(drafts).where(eq(drafts.id, id)).get();
  return row ? rowToDraft(row) : null;
}

export function getDraftOrThrow(id: string): Draft {
  const draft = getDraft(id);
  if (!draft) throw new NotFoundError('Draft', id);
  return draft;
}

export function listDrafts(): Draft[] {
  return db.select().from(drafts).orderBy(desc(drafts.createdAt)).all().map(rowToDraft);
}

export function updateDraft(id: string, input: UpdateDraftInput, actor: string): Draft {
  const current = getDraftOrThrow(id);
  if (!isEditable(current.status)) {
    throw new ValidationError(
      `Draft ${id} cannot be edited in status ${current.status}. Reopen it for editing first (this invalidates any pending authorization).`,
    );
  }

  const text = input.text ?? current.text;
  if (!text || text.trim() === '') throw new ValidationError('text cannot be empty');

  const firstComment = input.firstComment !== undefined ? input.firstComment : current.firstComment;
  const externalUrl = input.externalUrl !== undefined ? input.externalUrl : current.externalUrl;
  const mediaUrl = input.mediaUrl !== undefined ? input.mediaUrl : current.mediaUrl;
  const linkedinAccountId = input.linkedinAccountId ?? current.linkedinAccountId;
  const title = input.title !== undefined ? input.title : current.title;

  const contentHash = hashFor({ linkedinAccountId, text, firstComment, mediaUrl, externalUrl });
  const now = new Date().toISOString();

  db.update(drafts)
    .set({
      title,
      text,
      firstComment,
      externalUrl,
      mediaUrl,
      mediaType: mediaUrl ? 'IMAGE' : 'NONE',
      linkedinAccountId,
      contentHash,
      updatedAt: now,
    })
    .where(eq(drafts.id, id))
    .run();

  recordAuditEvent(id, 'DRAFT_UPDATED', actor, { contentHash });
  return getDraftOrThrow(id);
}

/** DRAFT -> READY_FOR_APPROVAL. Purely a UI/workflow checkpoint before freezing. */
export function markReadyForApproval(id: string, actor: string): Draft {
  const current = getDraftOrThrow(id);
  assertTransition(current.status, 'READY_FOR_APPROVAL');
  const now = new Date().toISOString();
  db.update(drafts).set({ status: 'READY_FOR_APPROVAL', updatedAt: now }).where(eq(drafts.id, id)).run();
  recordAuditEvent(id, 'DRAFT_UPDATED', actor, { status: 'READY_FOR_APPROVAL' });
  return getDraftOrThrow(id);
}

/**
 * Forces a draft that is no longer editable (APPROVAL_PENDING, APPROVED,
 * REJECTED, EXPIRED, PUBLISH_FAILED) back to DRAFT so it can be edited
 * again. Any authorization tied to it stops being usable — there is no
 * in-place edit path for an already-frozen or decided draft, only
 * "go back to DRAFT and request a brand new authorization."
 */
export function reopenForEditing(id: string, actor: string): Draft {
  const current = getDraftOrThrow(id);
  if (current.status === 'PUBLISHING' || current.status === 'PUBLISHED') {
    throw new ValidationError(`Draft ${id} cannot be reopened for editing in status ${current.status}.`);
  }
  assertTransition(current.status, 'DRAFT');

  const now = new Date().toISOString();
  db.update(drafts).set({ status: 'DRAFT', updatedAt: now }).where(eq(drafts.id, id)).run();

  // Only invalidate authorizations that are still "active" — never overwrite
  // the historical status of one that's already REJECTED/EXPIRED/etc.
  db.update(authorizations)
    .set({ status: 'INVALIDATED' })
    .where(and(eq(authorizations.draftId, id), inArray(authorizations.status, ['PENDING', 'APPROVED'])))
    .run();

  recordAuditEvent(id, 'DRAFT_UPDATED', actor, { status: 'DRAFT', reason: 'reopened_for_editing' });
  return getDraftOrThrow(id);
}

export { hashFor as computeDraftContentHash };
