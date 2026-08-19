export type DraftStatus =
  | 'DRAFT'
  | 'READY_FOR_APPROVAL'
  | 'APPROVAL_PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'PUBLISHING'
  | 'PUBLISHED'
  | 'PUBLISH_FAILED';

export type MediaType = 'IMAGE' | 'NONE';

export interface Draft {
  id: string;
  title: string | null;
  text: string;
  firstComment: string | null;
  externalUrl: string | null;
  mediaUrl: string | null;
  mediaType: MediaType;
  linkedinAccountId: string;
  contentHash: string;
  status: DraftStatus;
  createdAt: string;
  updatedAt: string;
}

export type AuthorizationStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'CANCELLED' | 'INVALIDATED';

export interface Authorization {
  id: string;
  draftId: string;
  cqnceRequestId: string;
  status: AuthorizationStatus;
  approvedBy: string | null;
  approvedAt: string | null;
  decisionPayload: string | null;
  signedDecision: string | null;
  contentHashAtRequest: string;
  expiresAt: string;
  createdAt: string;
}

export type PublicationStatus = 'PUBLISHING' | 'PUBLISHED' | 'PUBLISH_FAILED';

export interface Publication {
  id: string;
  draftId: string;
  authorizationId: string;
  linkedinPostId: string | null;
  linkedinPostUrl: string | null;
  status: PublicationStatus;
  publishedAt: string | null;
  error: string | null;
  idempotencyKey: string;
  createdAt: string;
}

export type AuditEventType =
  | 'DRAFT_CREATED'
  | 'DRAFT_UPDATED'
  | 'DRAFT_FROZEN'
  | 'AUTHORIZATION_REQUESTED'
  | 'AUTHORIZATION_APPROVED'
  | 'AUTHORIZATION_REJECTED'
  | 'AUTHORIZATION_EXPIRED'
  | 'AUTHORIZATION_INVALIDATED'
  | 'CONTENT_HASH_VERIFIED'
  | 'CONTENT_HASH_MISMATCH'
  | 'PUBLISH_STARTED'
  | 'PUBLISH_SUCCEEDED'
  | 'PUBLISH_FAILED';

export interface AuditEvent {
  id: string;
  draftId: string;
  type: AuditEventType;
  actor: string;
  metadata: string | null;
  createdAt: string;
}

/** The exact set of fields that define "the action" — hashed for exact action binding. */
export interface ActionContent {
  action: 'linkedin.publish';
  linkedinAccount: string;
  text: string;
  firstComment: string | null;
  media: { type: MediaType; url: string | null };
  externalUrl: string | null;
}
