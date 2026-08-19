import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.js';
import { env } from '../config/env.js';

function openDatabase(databaseUrl: string): Database.Database {
  if (databaseUrl !== ':memory:') {
    mkdirSync(dirname(resolve(databaseUrl)), { recursive: true });
  }
  const sqlite = new Database(databaseUrl);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  return sqlite;
}

export const sqlite = openDatabase(env.DATABASE_URL);
export const db = drizzle(sqlite, { schema });

/**
 * Idempotent schema bootstrap so `npm install && npm run dev` works with no
 * separate migration step. This mirrors the shape of src/db/schema.ts; if
 * you change the schema, update both (or switch to `drizzle-kit generate` +
 * `db:migrate` for production use).
 */
export function initSchema(): void {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS drafts (
      id TEXT PRIMARY KEY,
      title TEXT,
      text TEXT NOT NULL,
      first_comment TEXT,
      external_url TEXT,
      media_url TEXT,
      media_type TEXT NOT NULL DEFAULT 'NONE',
      linkedin_account_id TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'DRAFT',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS authorizations (
      id TEXT PRIMARY KEY,
      draft_id TEXT NOT NULL,
      cqnce_request_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      approved_by TEXT,
      approved_at TEXT,
      decision_payload TEXT,
      signed_decision TEXT,
      content_hash_at_request TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_authorizations_draft_id ON authorizations(draft_id);
    CREATE INDEX IF NOT EXISTS idx_authorizations_cqnce_request_id ON authorizations(cqnce_request_id);

    CREATE TABLE IF NOT EXISTS publications (
      id TEXT PRIMARY KEY,
      draft_id TEXT NOT NULL,
      authorization_id TEXT NOT NULL,
      linkedin_post_id TEXT,
      linkedin_post_url TEXT,
      status TEXT NOT NULL DEFAULT 'PUBLISHING',
      published_at TEXT,
      error TEXT,
      idempotency_key TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_publications_draft_id ON publications(draft_id);

    CREATE TABLE IF NOT EXISTS audit_events (
      id TEXT PRIMARY KEY,
      draft_id TEXT NOT NULL,
      type TEXT NOT NULL,
      actor TEXT NOT NULL,
      metadata TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_events_draft_id ON audit_events(draft_id);

    CREATE TABLE IF NOT EXISTS webhook_deliveries (
      id TEXT PRIMARY KEY,
      cqnce_request_id TEXT NOT NULL,
      event_id TEXT,
      received_at TEXT NOT NULL,
      raw_body_hash TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_request_id ON webhook_deliveries(cqnce_request_id);

    CREATE TABLE IF NOT EXISTS linkedin_tokens (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL UNIQUE,
      access_token TEXT NOT NULL,
      refresh_token TEXT,
      expires_at TEXT NOT NULL,
      scope TEXT,
      person_urn TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS oauth_states (
      state TEXT PRIMARY KEY,
      code_verifier TEXT,
      created_at TEXT NOT NULL
    );
  `);
}
