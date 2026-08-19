import { randomUUID } from 'node:crypto';
import { eq, asc } from 'drizzle-orm';
import { db } from '../db/client.js';
import { auditEvents } from '../db/schema.js';
import type { AuditEvent, AuditEventType } from '../domain/types.js';

export function recordAuditEvent(draftId: string, type: AuditEventType, actor: string, metadata?: Record<string, unknown>): void {
  db.insert(auditEvents)
    .values({
      id: randomUUID(),
      draftId,
      type,
      actor,
      metadata: metadata ? JSON.stringify(metadata) : null,
      createdAt: new Date().toISOString(),
    })
    .run();
}

export function listAuditEvents(draftId: string): AuditEvent[] {
  return db
    .select()
    .from(auditEvents)
    .where(eq(auditEvents.draftId, draftId))
    .orderBy(asc(auditEvents.createdAt))
    .all()
    .map((row) => ({ ...row, type: row.type as AuditEventType }));
}
