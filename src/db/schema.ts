import { sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const drafts = sqliteTable('drafts', {
  id: text('id').primaryKey(),
  title: text('title'),
  text: text('text').notNull(),
  firstComment: text('first_comment'),
  externalUrl: text('external_url'),
  mediaUrl: text('media_url'),
  mediaType: text('media_type').notNull().default('NONE'),
  linkedinAccountId: text('linkedin_account_id').notNull(),
  contentHash: text('content_hash').notNull(),
  status: text('status').notNull().default('DRAFT'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const authorizations = sqliteTable('authorizations', {
  id: text('id').primaryKey(),
  draftId: text('draft_id').notNull(),
  cqnceRequestId: text('cqnce_request_id').notNull(),
  status: text('status').notNull().default('PENDING'),
  approvedBy: text('approved_by'),
  approvedAt: text('approved_at'),
  decisionPayload: text('decision_payload'),
  signedDecision: text('signed_decision'),
  contentHashAtRequest: text('content_hash_at_request').notNull(),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull(),
});

export const publications = sqliteTable('publications', {
  id: text('id').primaryKey(),
  draftId: text('draft_id').notNull(),
  authorizationId: text('authorization_id').notNull(),
  linkedinPostId: text('linkedin_post_id'),
  linkedinPostUrl: text('linkedin_post_url'),
  status: text('status').notNull().default('PUBLISHING'),
  publishedAt: text('published_at'),
  error: text('error'),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  createdAt: text('created_at').notNull(),
});

export const auditEvents = sqliteTable('audit_events', {
  id: text('id').primaryKey(),
  draftId: text('draft_id').notNull(),
  type: text('type').notNull(),
  actor: text('actor').notNull(),
  metadata: text('metadata'),
  createdAt: text('created_at').notNull(),
});

export const webhookDeliveries = sqliteTable('webhook_deliveries', {
  id: text('id').primaryKey(),
  cqnceRequestId: text('cqnce_request_id').notNull(),
  eventId: text('event_id'),
  receivedAt: text('received_at').notNull(),
  rawBodyHash: text('raw_body_hash').notNull(),
});

export const linkedinTokens = sqliteTable('linkedin_tokens', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull().unique(),
  accessToken: text('access_token').notNull(),
  refreshToken: text('refresh_token'),
  expiresAt: text('expires_at').notNull(),
  scope: text('scope'),
  personUrn: text('person_urn'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const oauthStates = sqliteTable('oauth_states', {
  state: text('state').primaryKey(),
  codeVerifier: text('code_verifier'),
  createdAt: text('created_at').notNull(),
});
